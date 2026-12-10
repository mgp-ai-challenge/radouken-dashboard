import { NextResponse } from "next/server"
import {
  buildVisitorCompanies,
  fetchLeadForensicsRange,
  normalizeDomain,
  scoreFromParts,
  type VisitorCompany,
} from "@/lib/lead-forensics"
import { HUBSPOT_PORTAL_ID, hubspotOwnerInactive, hubspotOwnerName } from "@/lib/hubspot-owners"

export const dynamic = "force-dynamic"

// ─── HubSpot enrichment ───────────────────────────────────────────────────────

export type CrmStatus = "customer" | "open_deal" | "known_unworked" | "known_owned" | "new"

export type CrmMatch = {
  companyId: string
  name: string
  url: string
  lifecycleStage: string | null
  owner: string | null
  ownerLeft: boolean
  openDeals: number
  totalDeals: number
  lastContactedAt: string | null
}

export type EnrichedVisitor = VisitorCompany & { crm: CrmMatch | null; crmStatus: CrmStatus }

const HS_PROPS = [
  "name", "domain", "lifecyclestage", "hubspot_owner_id",
  "hs_num_open_deals", "num_associated_deals", "notes_last_contacted",
]

const UNWORKED_AFTER_DAYS = 90

async function hubspotSearchByDomains(domains: string[]): Promise<Map<string, CrmMatch>> {
  const token = process.env.HUBSPOT_ACCESS_TOKEN
  const out = new Map<string, CrmMatch>()
  if (!token || domains.length === 0) return out

  for (let i = 0; i < domains.length; i += 100) {
    const chunk = domains.slice(i, i + 100)
    let results: { id: string; properties: Record<string, string | null> }[] = []

    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await fetch("https://api.hubapi.com/crm/v3/objects/companies/search", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          filterGroups: [{ filters: [{ propertyName: "domain", operator: "IN", values: chunk }] }],
          properties: HS_PROPS,
          limit: 200,
        }),
        cache: "no-store",
      })
      if (res.status === 429) {
        await new Promise((r) => setTimeout(r, (Number(res.headers.get("Retry-After") ?? 1) + attempt) * 1000))
        continue
      }
      if (!res.ok) throw new Error(`HubSpot company search → ${res.status}`)
      results = (await res.json()).results ?? []
      break
    }

    for (const r of results) {
      const p = r.properties
      const domain = normalizeDomain(p.domain ?? "")
      if (!domain) continue
      const match: CrmMatch = {
        companyId: r.id,
        name: p.name ?? "",
        url: `https://app.hubspot.com/contacts/${HUBSPOT_PORTAL_ID}/company/${r.id}`,
        lifecycleStage: p.lifecyclestage ?? null,
        owner: hubspotOwnerName(p.hubspot_owner_id),
        ownerLeft: hubspotOwnerInactive(p.hubspot_owner_id),
        openDeals: Number(p.hs_num_open_deals ?? 0) || 0,
        totalDeals: Number(p.num_associated_deals ?? 0) || 0,
        lastContactedAt: p.notes_last_contacted ?? null,
      }
      // Several HubSpot companies can share a domain: keep the most "active" one.
      const prev = out.get(domain)
      if (
        !prev ||
        match.openDeals > prev.openDeals ||
        (match.openDeals === prev.openDeals && match.totalDeals > prev.totalDeals)
      ) {
        out.set(domain, match)
      }
    }
  }
  return out
}

function crmStatusFor(match: CrmMatch | null, now: Date): CrmStatus {
  if (!match) return "new"
  if (match.lifecycleStage === "customer") return "customer"
  if (match.openDeals > 0) return "open_deal"
  const contacted = match.lastContactedAt ? new Date(match.lastContactedAt).getTime() : 0
  const stale = !contacted || now.getTime() - contacted > UNWORKED_AFTER_DAYS * 86_400_000
  if (!match.owner || match.ownerLeft || stale) return "known_unworked"
  return "known_owned"
}

// ─── Summary helpers ──────────────────────────────────────────────────────────

function topPages(companies: VisitorCompany[]) {
  const map = new Map<string, { path: string; title: string; category: string; companies: number; highIntent: number }>()
  for (const c of companies) {
    for (const p of c.pages) {
      if (p.category === "legal" || p.category === "careers" || p.path === "/") continue
      const e = map.get(p.path) ?? { path: p.path, title: p.title, category: p.category, companies: 0, highIntent: 0 }
      e.companies++
      if (c.score >= 50) e.highIntent++
      map.set(p.path, e)
    }
  }
  return [...map.values()].sort((a, b) => b.companies - a.companies).slice(0, 10)
}

function sources(companies: VisitorCompany[]) {
  const map = new Map<string, number>()
  for (const c of companies) for (const r of c.referrers.length ? c.referrers : ["Direct"]) map.set(r, (map.get(r) ?? 0) + 1)
  return [...map.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 8)
}

function dailyTrend(companies: VisitorCompany[], from: Date, to: Date) {
  const all = new Map<string, Set<number>>()
  const hot = new Map<string, Set<number>>()
  for (const c of companies) {
    for (const s of c.sessions) {
      const day = s.startedAt.slice(0, 10)
      if (!all.has(day)) all.set(day, new Set())
      all.get(day)!.add(c.businessId)
    }
    for (const p of c.pages) {
      const day = p.lastViewedAt.slice(0, 10)
      if (!all.has(day)) all.set(day, new Set())
      all.get(day)!.add(c.businessId)
      if (p.category === "signup" || p.category === "solution") {
        if (!hot.has(day)) hot.set(day, new Set())
        hot.get(day)!.add(c.businessId)
      }
    }
  }
  const out: { day: string; companies: number; intent: number }[] = []
  for (let d = new Date(from); d <= to; d.setDate(d.getDate() + 1)) {
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
    out.push({ day: key, companies: all.get(key)?.size ?? 0, intent: hot.get(key)?.size ?? 0 })
  }
  return out
}

// ─── Route ────────────────────────────────────────────────────────────────────

const cache = new Map<number, { ts: number; body: unknown }>()
const CACHE_TTL = 10 * 60_000

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url)
  const days = [7, 30, 90].includes(Number(searchParams.get("days"))) ? Number(searchParams.get("days")) : 30
  const refresh = searchParams.get("refresh") === "1"

  const cached = cache.get(days)
  if (!refresh && cached && Date.now() - cached.ts < CACHE_TTL) return NextResponse.json(cached.body)

  try {
    const now = new Date()
    const from = new Date(now)
    from.setDate(from.getDate() - (days - 1))
    from.setHours(0, 0, 0, 0)

    const raw = await fetchLeadForensicsRange(from, now)
    const companies = buildVisitorCompanies(raw, now)

    // Only look up companies with some signal (keeps HubSpot calls small)
    const domains = [...new Set(companies.filter((c) => c.score > 0 && c.domain).map((c) => c.domain))].slice(0, 1500)
    let crmError: string | null = null
    let crm = new Map<string, CrmMatch>()
    try {
      crm = await hubspotSearchByDomains(domains)
    } catch (e) {
      console.error("[website-visitors] HubSpot enrichment failed:", e)
      crmError = "HubSpot lookup failed; CRM status is unavailable"
    }

    const enriched: EnrichedVisitor[] = companies.map((c): EnrichedVisitor => {
      const match = c.domain ? crm.get(c.domain) ?? null : null
      if (!match) return { ...c, crm: null, crmStatus: "new" as const }
      const isRealAccount = !!match.owner || match.totalDeals > 0 || match.lifecycleStage === "customer"
      if (!isRealAccount) return { ...c, crm: match, crmStatus: crmStatusFor(match, now) }
      // A worked HubSpot account (owner, deals, or customer) is relevant by
      // definition: drop the industry penalty and give a small boost.
      const scoreParts = [
        // keep the careers-only penalty; drop the noise penalties
        ...c.scoreParts.filter((p) => p.points > 0 || p.label.startsWith("Only looked at careers")),
        { label: "Already in HubSpot", points: 10 },
      ]
      return { ...c, scoreParts, score: scoreFromParts(scoreParts), crm: match, crmStatus: crmStatusFor(match, now) }
    })
    enriched.sort((a, b) => b.score - a.score || b.lastSeenAt.localeCompare(a.lastSeenAt))

    const body = {
      days,
      from: from.toISOString(),
      to: now.toISOString(),
      generatedAt: now.toISOString(),
      crmError,
      totals: {
        companies: enriched.length,
        visits: enriched.reduce((s, c) => s + c.visits, 0),
        pageViews: enriched.reduce((s, c) => s + c.pageViews, 0),
      },
      zeroScoreCompanies: enriched.filter((c) => c.score === 0).length,
      companies: enriched.filter((c) => c.score > 0),
      topPages: topPages(enriched),
      sources: sources(enriched.filter((c) => c.score > 0)),
      trend: dailyTrend(enriched, from, now),
    }

    cache.set(days, { ts: Date.now(), body })
    return NextResponse.json(body)
  } catch (e) {
    console.error("[website-visitors]", e)
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to load website visitors" }, { status: 500 })
  }
}
