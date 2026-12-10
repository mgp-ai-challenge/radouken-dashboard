// app/api/g2/intent/route.ts
//
// G2 Buyer Intent companies, read from the HubSpot properties the G2 ↔ HubSpot
// integration writes (g2_buyer_intent_*).
//
// Notes on the data:
// - ~13k companies carry intent, ~85% of them "low activity / awareness". We only
//   pull the actionable slice (medium/high activity OR consideration/decision stage)
//   and rank it, instead of the 50 most recently *edited* records.
// - hs_lastmodifieddate changes on any CRM edit, so it is NOT the signal date.
//   The real G2 activity date is in g2_buyer_intent_details ("On August 17 2026 for …").
import { NextResponse } from "next/server"
import type { G2IntentCompany, G2SignalType } from "@/lib/g2"
import { HUBSPOT_PORTAL_ID, hubspotOwnerInactive, hubspotOwnerName } from "@/lib/hubspot-owners"

export const dynamic = "force-dynamic"

const PROPS = [
  "name", "domain", "lifecyclestage", "hubspot_owner_id", "hs_num_open_deals", "hs_lastmodifieddate",
  "g2_intent_score", "g2_buyer_intent_activity_level", "g2_buyer_intent_buying_stage",
  "g2_buyer_intent_details", "g2_buyer_intent_industry", "g2_product_name",
  "g2_buyer_intent_g2_signals_page", "g2_buyer_intent_related_products",
  "g2_buyer_intent_related_products_details",
]

const MAX_PAGES = 10      // 10 × 200 = 2,000 records max per load
const MAX_RETURNED = 100  // the table + Sensor Tower enrichment stay fast

interface HsCompany { id: string; properties: Record<string, string | null> }

function parseList(raw: string | null | undefined): string[] {
  if (!raw) return []
  return raw.split(/[;,\n]+/).map((s) => s.trim()).filter(Boolean)
}

const MONTHS = ["january","february","march","april","may","june","july","august","september","october","november","december"]

/** "On August 17 2026 for BidMachine: …" → Date (UTC midnight), or null */
function parseSignalDate(details: string | null): Date | null {
  const m = details?.match(/On\s+([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/)
  if (!m) return null
  const month = MONTHS.indexOf(m[1].toLowerCase())
  if (month < 0) return null
  return new Date(Date.UTC(Number(m[3]), month, Number(m[2])))
}

function classifySignal(details: string | null): G2SignalType {
  const d = (details ?? "").toLowerCase()
  if (!d) return "other"
  if (/\b0 pages? viewed/.test(d)) return "no_page_views"
  if (d.includes("alternatives") || d.includes("competitors page")) return "alternatives"
  if (d.includes("compar")) return "compare"
  if (d.includes("pricing")) return "pricing"
  if (d.includes("category page")) return "category"
  if (d.includes("profile") || d.includes("reviews page") || d.includes("product page")) return "profile"
  return "other"
}

async function searchPage(token: string, body: unknown): Promise<{ results: HsCompany[]; next?: string }> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch("https://api.hubapi.com/crm/v3/objects/companies/search", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    })
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, (Number(res.headers.get("Retry-After") ?? 1) + attempt) * 1000))
      continue
    }
    if (!res.ok) {
      const text = await res.text().catch(() => "")
      throw new Error(`HubSpot company search → ${res.status} ${text.slice(0, 200)}`)
    }
    const data = await res.json()
    return { results: data.results ?? [], next: data.paging?.next?.after }
  }
  throw new Error("HubSpot company search → rate limited")
}

async function searchIntentCompanies(sinceMs: number): Promise<{ companies: HsCompany[]; truncated: boolean }> {
  const token = process.env.HUBSPOT_ACCESS_TOKEN
  if (!token) throw new Error("HUBSPOT_ACCESS_TOKEN environment variable is not set")

  // A record whose signal is newer than `since` must also have been modified since then,
  // so hs_lastmodifieddate is a safe pre-filter (the exact filter happens on the parsed date).
  const recent = { propertyName: "hs_lastmodifieddate", operator: "GTE", value: String(sinceMs) }
  const filterGroups = [
    { filters: [recent, { propertyName: "g2_buyer_intent_activity_level", operator: "IN", values: ["medium", "high"] }] },
    { filters: [recent, { propertyName: "g2_buyer_intent_buying_stage", operator: "IN", values: ["consideration", "decision"] }] },
  ]

  const out: HsCompany[] = []
  let after: string | undefined
  for (let page = 0; page < MAX_PAGES; page++) {
    const { results, next } = await searchPage(token, {
      filterGroups,
      properties: PROPS,
      sorts: [{ propertyName: "g2_intent_score", direction: "DESCENDING" }],
      limit: 200,
      ...(after ? { after } : {}),
    })
    out.push(...results)
    if (!next) return { companies: out, truncated: false }
    after = next
  }
  return { companies: out, truncated: true }
}

const ACTIVITY_RANK = { high: 3, medium: 2, low: 1 } as Record<string, number>
const STAGE_RANK = { decision: 3, consideration: 2, awareness: 1 } as Record<string, number>
const SIGNAL_RANK: Record<G2SignalType, number> = {
  alternatives: 3, compare: 3, pricing: 2, profile: 1, category: 1, other: 0, no_page_views: 0,
}

/** Higher = look at it first. Activity and stage come from G2; what they viewed breaks ties. */
function priority(c: G2IntentCompany): number {
  return (ACTIVITY_RANK[c.activityLevel ?? ""] ?? 0) * 1000
    + (STAGE_RANK[c.buyingStage ?? ""] ?? 0) * 100
    + SIGNAL_RANK[c.signalType] * 10
    + (c.intentScore ?? 0)
}

const cache = new Map<number, { ts: number; body: unknown }>()
const CACHE_TTL = 10 * 60_000

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url)
    const days = Math.min(Math.max(Number(searchParams.get("days") ?? 30) || 30, 1), 90)
    const refresh = searchParams.get("refresh") === "1"
    const cached = cache.get(days)
    if (!refresh && cached && Date.now() - cached.ts < CACHE_TTL) return NextResponse.json(cached.body)

    const now = new Date()
    const since = new Date(now)
    since.setUTCDate(since.getUTCDate() - days)
    since.setUTCHours(0, 0, 0, 0)

    const { companies: raw, truncated } = await searchIntentCompanies(since.getTime())

    const all: G2IntentCompany[] = []
    for (const c of raw) {
      const p = c.properties
      const details = p.g2_buyer_intent_details ?? null
      const parsed = parseSignalDate(details)
      const signalAt = parsed ?? (p.hs_lastmodifieddate ? new Date(p.hs_lastmodifieddate) : null)
      if (!signalAt || signalAt < since) continue // signal itself is older than the window

      all.push({
        id: c.id,
        name: p.name ?? "",
        domain: p.domain ?? "",
        intentScore: p.g2_intent_score ? Number(p.g2_intent_score) : null,
        activityLevel: (p.g2_buyer_intent_activity_level as G2IntentCompany["activityLevel"]) ?? null,
        buyingStage: (p.g2_buyer_intent_buying_stage as G2IntentCompany["buyingStage"]) ?? null,
        intentDetails: details,
        lastSignalAt: signalAt.toISOString(),
        signalDateIsEstimate: !parsed,
        signalType: classifySignal(details),
        owner: hubspotOwnerName(p.hubspot_owner_id),
        ownerLeft: hubspotOwnerInactive(p.hubspot_owner_id),
        openDeals: Number(p.hs_num_open_deals ?? 0) || 0,
        lifecycleStage: p.lifecyclestage ?? null,
        industry: p.g2_buyer_intent_industry ?? null,
        productName: p.g2_product_name ?? null,
        signalsPage: p.g2_buyer_intent_g2_signals_page ?? null,
        relatedProducts: parseList(p.g2_buyer_intent_related_products),
        relatedProductDetails: p.g2_buyer_intent_related_products_details ?? null,
      })
    }

    all.sort((a, b) => priority(b) - priority(a) || b.lastSignalAt.localeCompare(a.lastSignalAt))

    const daysAgo = (n: number) => now.getTime() - n * 86_400_000

    const body = {
      companies: all.slice(0, MAX_RETURNED),
      totalMatched: all.length,
      truncated,
      last7Days: all.filter((c) => new Date(c.lastSignalAt).getTime() >= daysAgo(7)).length,
      byActivity: {
        high: all.filter((c) => c.activityLevel === "high").length,
        medium: all.filter((c) => c.activityLevel === "medium").length,
      },
      comparingCompetitors: all.filter((c) => c.signalType === "alternatives" || c.signalType === "compare").length,
      hubspotPortalId: HUBSPOT_PORTAL_ID,
    }
    cache.set(days, { ts: Date.now(), body })
    return NextResponse.json(body)
  } catch (e) {
    console.error("[g2/intent]", e)
    return NextResponse.json({ error: "Failed to load G2 intent" }, { status: 500 })
  }
}
