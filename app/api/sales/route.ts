// app/api/sales/route.ts
//
// Sales view for the current plan quarter: my attainment vs quota, checkpoint
// progress, my open deals, and the team's quota + open SQL+ pipeline.
// Weighting uses the live HubSpot stage % (to match the plan / QBR numbers).
import { NextResponse } from "next/server"
import { getStageProbabilities, searchDealsOr, type HSDeal } from "@/lib/hubspot-deals"
import { HUBSPOT_PORTAL_ID } from "@/lib/hubspot-owners"
import { PIPELINES, STAGE_LABELS, UA_DEFAULT_AMOUNT, lineOfStage, loadSalesPlan, segmentOf, type Line } from "@/lib/sales-plan"

export const dynamic = "force-dynamic"

const LINES: Line[] = ["ua", "indirect", "direct"]
const DEAL_PROPS = [
  "dealname", "dealstage", "pipeline", "amount", "hubspot_owner_id", "closedate",
  "notes_last_contacted", "gaming_or_non_gaming",
]

const allOpenStages = LINES.flatMap((l) => [...PIPELINES[l].early, ...PIPELINES[l].sqlPlus])
const sqlPlusStages = LINES.flatMap((l) => PIPELINES[l].sqlPlus)

function amountOf(d: HSDeal, line: Line): number {
  const amt = parseFloat(d.properties.amount ?? "") || 0
  return line === "ua" && amt <= 0 ? UA_DEFAULT_AMOUNT : amt
}

// Which deals entered Signed / SQL / Started Outreach this quarter.
// Newer stages (all of Direct, every "Started Outreach") have no hs_v2_date_entered_*
// property, so we read the dealstage history instead, the same way for every line.
// Any deal that changed stage this quarter was modified this quarter, so
// hs_lastmodifieddate is a safe pre-filter.
type StageEntries = { signed: HSDeal[]; sqls: HSDeal[]; outreach: HSDeal[] }

async function readStageHistory(ids: string[]): Promise<Map<string, Array<{ value: string; timestamp: string }>>> {
  const out = new Map<string, Array<{ value: string; timestamp: string }>>()
  const chunks: string[][] = []
  for (let i = 0; i < ids.length; i += 50) chunks.push(ids.slice(i, i + 50))
  // a few batches at a time to stay under HubSpot's rate limit
  for (let i = 0; i < chunks.length; i += 4) {
    await Promise.all(chunks.slice(i, i + 4).map(async (chunk) => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const res = await fetch("https://api.hubapi.com/crm/v3/objects/deals/batch/read", {
          method: "POST",
          headers: { Authorization: `Bearer ${process.env.HUBSPOT_ACCESS_TOKEN}`, "Content-Type": "application/json" },
          body: JSON.stringify({ properties: ["dealstage"], propertiesWithHistory: ["dealstage"], inputs: chunk.map((id) => ({ id })) }),
          cache: "no-store",
        })
        if (res.status === 429) { await new Promise((r) => setTimeout(r, (attempt + 1) * 1000)); continue }
        if (!res.ok) throw new Error(`HubSpot deal history → ${res.status}`)
        for (const r of (await res.json()).results ?? []) out.set(String(r.id), r.propertiesWithHistory?.dealstage ?? [])
        return
      }
      throw new Error("HubSpot deal history → rate limited")
    }))
  }
  return out
}

async function stageEntries(ownerIds: string[], qStart: string): Promise<StageEntries> {
  const candidates = await searchDealsOr(
    [[
      { propertyName: "hubspot_owner_id", operator: "IN", values: ownerIds },
      { propertyName: "pipeline", operator: "IN", values: LINES.map((l) => PIPELINES[l].id) },
      { propertyName: "hs_lastmodifieddate", operator: "GTE", value: String(Date.parse(qStart + "T00:00:00Z")) },
    ]],
    DEAL_PROPS,
  )
  const history = await readStageHistory(candidates.map((d) => d.id))
  const result: StageEntries = { signed: [], sqls: [], outreach: [] }
  for (const deal of candidates) {
    const line = LINES.find((l) => PIPELINES[l].id === deal.properties.pipeline)
    if (!line) continue
    const hist = history.get(deal.id) ?? []
    const entered = (stage: string) => hist.some((h) => h.value === stage && h.timestamp.slice(0, 10) >= qStart)
    if (entered(PIPELINES[line].signedStage)) result.signed.push(deal)
    if (entered(PIPELINES[line].sqlStage)) result.sqls.push(deal)
    if (entered(PIPELINES[line].outreachStage)) result.outreach.push(deal)
  }
  return result
}

const cache = new Map<string, { ts: number; body: unknown }>()
const CACHE_TTL = 5 * 60_000

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url)
  // ?start=YYYY-MM-DD previews the page against another quarter start (e.g. before Q1 begins)
  let salesPlan
  try {
    salesPlan = await loadSalesPlan()
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Sales plan missing" }, { status: 500 })
  }
  const { plan: PLAN, team: TEAM, me: ME, teamTarget: TEAM_TARGET } = salesPlan
  const teamIds = TEAM.map((t) => t.ownerId)
  const qStart = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.get("start") ?? "") ? searchParams.get("start")! : PLAN.quarter.start
  const refresh = searchParams.get("refresh") === "1"
  const cache_key = `${qStart}|${JSON.stringify(salesPlan)}`
  const cached = cache.get(cache_key)
  if (!refresh && cached && Date.now() - cached.ts < CACHE_TTL) return NextResponse.json(cached.body)

  try {
    const owners = { propertyName: "hubspot_owner_id", operator: "IN", values: teamIds }
    const mine = { propertyName: "hubspot_owner_id", operator: "EQ", value: ME.ownerId }

    const [teamOpen, myOpen, entries, stageProb] = await Promise.all([
      searchDealsOr([[owners, { propertyName: "dealstage", operator: "IN", values: sqlPlusStages }]], DEAL_PROPS),
      searchDealsOr([[mine, { propertyName: "dealstage", operator: "IN", values: allOpenStages }]], DEAL_PROPS),
      stageEntries(teamIds, qStart),
      getStageProbabilities().catch(() => new Map<string, number>()),
    ])
    const { signed, sqls, outreach } = entries

    const prob = (stage: string) => stageProb.get(stage) ?? 0
    const lineOfDeal = (d: HSDeal): Line | null =>
      LINES.find((l) => PIPELINES[l].id === d.properties.pipeline) ?? lineOfStage(d.properties.dealstage ?? "")

    // ── Team table: quota, signed, open SQL+ pipeline per line ────────────────
    const team = TEAM.map((t) => {
      const pipeline = Object.fromEntries(LINES.map((l) => [l, { deals: 0, open: 0, weighted: 0 }])) as Record<Line, { deals: number; open: number; weighted: number }>
      for (const d of teamOpen) {
        if (d.properties.hubspot_owner_id !== t.ownerId) continue
        const line = lineOfDeal(d)
        if (!line) continue
        const amt = amountOf(d, line)
        pipeline[line].deals++
        pipeline[line].open += amt
        pipeline[line].weighted += amt * prob(d.properties.dealstage ?? "")
      }
      let signedGp = 0
      let uaBundles = 0
      for (const d of signed) {
        if (d.properties.hubspot_owner_id !== t.ownerId) continue
        const line = lineOfDeal(d)
        if (!line) continue
        signedGp += amountOf(d, line)
        if (line === "ua") uaBundles++
      }
      const sqlCount = sqls.filter((d) => d.properties.hubspot_owner_id === t.ownerId).length
      const contactedCount = outreach.filter((d) => d.properties.hubspot_owner_id === t.ownerId).length
      const weightedTotal = LINES.reduce((s, l) => s + pipeline[l].weighted, 0)
      return {
        name: t.name, ownerId: t.ownerId, isMe: t.ownerId === ME.ownerId, quota: t.quota,
        signedGp: Math.round(signedGp), uaBundles, sqls: sqlCount, contacted: contactedCount,
        pipeline: Object.fromEntries(LINES.map((l) => [l, { ...pipeline[l], open: Math.round(pipeline[l].open), weighted: Math.round(pipeline[l].weighted) }])) as Record<Line, { deals: number; open: number; weighted: number }>,
        weightedTotal: Math.round(weightedTotal),
        // signed + weighted pipeline vs quota: a rough "on track" signal
        coverage: t.quota.total ? (signedGp + weightedTotal) / t.quota.total : 0,
      }
    })

    // ── My attainment by quota bucket ─────────────────────────────────────────
    const me = TEAM.find((t) => t.ownerId === ME.ownerId)!
    const mySigned = signed.filter((d) => d.properties.hubspot_owner_id === ME.ownerId)
    const bucket = { ua_gp: 0, ua_bundles: 0, indirect_non_gaming: 0, indirect_gaming: 0, indirect_unknown: 0, direct: 0 }
    for (const d of mySigned) {
      const line = lineOfDeal(d)
      if (!line) continue
      const amt = amountOf(d, line)
      if (line === "ua") { bucket.ua_gp += amt; bucket.ua_bundles++ }
      else if (line === "indirect") {
        const seg = segmentOf(d.properties.gaming_or_non_gaming)
        if (seg === "gaming") bucket.indirect_gaming += amt
        else if (seg === "non_gaming") bucket.indirect_non_gaming += amt
        else bucket.indirect_unknown += amt
      } else bucket.direct += amt
    }
    const mySqls = sqls.filter((d) => d.properties.hubspot_owner_id === ME.ownerId).length

    // ── My open deals (all stages up to Signed) ───────────────────────────────
    const today = new Date().toISOString().slice(0, 10)
    const openDeals = myOpen.map((d) => {
      const line = lineOfDeal(d)
      const stage = d.properties.dealstage ?? ""
      const rawAmt = parseFloat(d.properties.amount ?? "") || 0
      const amount = line ? amountOf(d, line) : rawAmt
      const closeDate = d.properties.closedate?.slice(0, 10) ?? null
      const lastContacted = d.properties.notes_last_contacted?.slice(0, 10) ?? null
      return {
        id: d.id,
        name: d.properties.dealname ?? `Deal ${d.id}`,
        url: `https://app.hubspot.com/contacts/${HUBSPOT_PORTAL_ID}/record/0-3/${d.id}`,
        line, segment: segmentOf(d.properties.gaming_or_non_gaming),
        stage: STAGE_LABELS[stage] ?? stage,
        isSqlPlus: sqlPlusStages.includes(stage),
        probability: prob(stage),
        amount, amountIsDefault: line === "ua" && rawAmt <= 0, hasAmount: rawAmt > 0,
        weighted: Math.round(amount * prob(stage)),
        closeDate, closeDateOverdue: !!closeDate && closeDate < today,
        lastContacted,
      }
    }).sort((a, b) => b.probability - a.probability || b.amount - a.amount)

    const body = {
      plan: { ...PLAN, quarterStart: qStart, preview: qStart !== PLAN.quarter.start },
      generatedAt: new Date().toISOString(),
      me: {
        name: me.name, quota: me.quota, targets: ME.targets, checkpoints: ME.checkpoints,
        signed: { ...bucket, total: bucket.ua_gp + bucket.indirect_non_gaming + bucket.indirect_gaming + bucket.indirect_unknown + bucket.direct },
        sqls: mySqls,
        // deals that entered "Started Outreach" this quarter
        customersContacted: outreach.filter((d) => d.properties.hubspot_owner_id === ME.ownerId).length,
        openDeals,
        pipeline: team.find((t) => t.isMe)!.pipeline,
      },
      team,
      teamTarget: TEAM_TARGET,
      teamTotals: {
        signedGp: team.reduce((s, t) => s + t.signedGp, 0),
        uaBundles: team.reduce((s, t) => s + t.uaBundles, 0),
        sqls: team.reduce((s, t) => s + t.sqls, 0),
        contacted: team.reduce((s, t) => s + t.contacted, 0),
        weighted: Object.fromEntries(LINES.map((l) => [l, team.reduce((s, t) => s + t.pipeline[l].weighted, 0)])),
      },
    }
    cache.set(cache_key, { ts: Date.now(), body })
    return NextResponse.json(body)
  } catch (e) {
    console.error("[sales]", e)
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to load sales data" }, { status: 500 })
  }
}
