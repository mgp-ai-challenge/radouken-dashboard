// Lead Forensics (website visitor identification) client + intent analysis.
// API docs: https://leadforensics-api.readme.io/

const LF_BASE = "https://interact.leadforensics.com/WebApi_v2"

// ─── Raw API types ────────────────────────────────────────────────────────────

export type LFBusiness = {
  BusinessID: number
  Name: string
  Town: string
  County: string
  Country: string
  Telephone: string
  Website: string
  Industry: string
  EmployeeNumber: string
}

export type LFVisit = {
  BusinessID: number
  VisitID: number
  StartDateTime: string
  EndDateTime: string
  Keywords: string
  Pages: number
  ReferrerName: string
  ReferrerLink: string
}

export type LFPageView = {
  BusinessID: number
  VisitID: number
  PageVisitDateTime: string
  PageLocation: string
  PageTitle: string
}

// ─── Fetching ─────────────────────────────────────────────────────────────────

function lfHeaders(): HeadersInit {
  const clientId = process.env.LEAD_FORENSICS_CLIENT_ID
  const token = process.env.LEAD_FORENSICS_API_KEY
  if (!clientId || !token) {
    throw new Error("LEAD_FORENSICS_CLIENT_ID / LEAD_FORENSICS_API_KEY are not set")
  }
  return { ClientID: clientId, "Authorization-Token": token }
}

/** Lead Forensics expects "YYYY-MM-DD HH:mm:ss" */
function lfDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

async function fetchAllPages<T>(
  path: string,
  listKey: string,
  from: Date,
  to: Date,
  pageSize: number,
): Promise<T[]> {
  const out: T[] = []
  let pageNo = 1
  let pageCount = 1
  do {
    const url = new URL(`${LF_BASE}${path}`)
    url.searchParams.set("datefrom", lfDate(from))
    url.searchParams.set("dateto", lfDate(to))
    url.searchParams.set("pagesize", String(pageSize))
    url.searchParams.set("pageno", String(pageNo))
    let res = await fetch(url, { headers: lfHeaders(), cache: "no-store" })
    if (res.status >= 500) {
      await new Promise((r) => setTimeout(r, 1500))
      res = await fetch(url, { headers: lfHeaders(), cache: "no-store" })
    }
    if (!res.ok) throw new Error(`Lead Forensics ${path} → ${res.status}`)
    const data = await res.json()
    out.push(...((data[listKey] as T[] | undefined) ?? []))
    pageCount = Number(data.PageCount ?? 1)
    pageNo++
  } while (pageNo <= pageCount && pageNo <= 20) // hard stop: 20 pages
  return out
}

// Sequential on purpose: Lead Forensics returns 500s for concurrent requests
// from the same client.
export async function fetchLeadForensicsRange(from: Date, to: Date) {
  const businesses = await fetchAllPages<LFBusiness>("/Business/GetAllBusinesses", "BusinessList", from, to, 1000)
  const visits = await fetchAllPages<LFVisit>("/Visit/GetAllVisits", "SiteVisitList", from, to, 1000)
  const pages = await fetchAllPages<LFPageView>("/Page/GetPages", "PageVisitList", from, to, 5000)
  return { businesses, visits, pages }
}

// ─── Page classification ──────────────────────────────────────────────────────

export type PageCategory = "signup" | "solution" | "research" | "general" | "careers" | "legal"
export type Audience = "publisher" | "advertiser"

type PageRule = { prefix: string; category: PageCategory; audience?: Audience }

// Order matters: first matching prefix wins.
const PAGE_RULES: PageRule[] = [
  // Sign-up / application forms: the strongest buying signal
  { prefix: "/sign-up-dsp-agency",         category: "signup",   audience: "advertiser" },
  { prefix: "/apply-bidder-form",          category: "signup",   audience: "advertiser" },
  { prefix: "/apply-fast-approval",        category: "signup",   audience: "publisher" },
  { prefix: "/sign-up",                    category: "signup",   audience: "publisher" },
  // Solution pages
  { prefix: "/for-gaming-publishers",      category: "solution", audience: "publisher" },
  { prefix: "/for-non-gaming-publishers",  category: "solution", audience: "publisher" },
  { prefix: "/ad-monetization",            category: "solution", audience: "publisher" },
  { prefix: "/ad-mediation",               category: "solution", audience: "publisher" },
  { prefix: "/direct-placements",          category: "solution", audience: "publisher" },
  { prefix: "/user-acquisition",           category: "solution", audience: "advertiser" },
  { prefix: "/dsp-ua",                     category: "solution", audience: "advertiser" },
  { prefix: "/for-marketers",              category: "solution", audience: "advertiser" },
  { prefix: "/for-dsps-agencies",          category: "solution", audience: "advertiser" },
  { prefix: "/private-marketplace",        category: "solution", audience: "advertiser" },
  { prefix: "/media-kit",                  category: "solution", audience: "advertiser" },
  { prefix: "/ad-exchange",                category: "solution" },
  { prefix: "/dpa",                        category: "solution" },
  // Research: blog posts, case studies, events
  { prefix: "/blog",                       category: "research" },
  { prefix: "/event",                      category: "research" },
  // Not buying signals
  { prefix: "/careers",                    category: "careers" },
  { prefix: "/privacy-policy",             category: "legal" },
  { prefix: "/ccpa-privacy-policy",        category: "legal" },
  { prefix: "/terms-of-service",           category: "legal" },
  { prefix: "/sdk-license-agreement",      category: "legal" },
  { prefix: "/responsible-vulnerability",  category: "legal" },
  { prefix: "/sellers.json",               category: "legal" },
  { prefix: "/app-ads.txt",                category: "legal" },
]

export function normalizePath(location: string): string | null {
  if (!location || location.startsWith("**")) return null
  const noQuery = location.split("?")[0].split("#")[0]
  const path = noQuery.replace(/^https?:\/\/[^/]+/i, "").replace(/\/{2,}/g, "/").replace(/\/$/, "")
  return (path || "/").toLowerCase()
}

export function classifyPath(path: string): { category: PageCategory; audience?: Audience } {
  for (const rule of PAGE_RULES) {
    if (path.startsWith(rule.prefix)) {
      return { category: rule.category, audience: rule.audience }
    }
  }
  return { category: "general" }
}

// ─── Company fit ──────────────────────────────────────────────────────────────

// Industries where BidMachine's buyers (app publishers, game studios, ad tech,
// advertisers running UA) usually sit.
const FIT_INDUSTRIES = [
  "computing", "computer software", "computer games", "internet", "information technology",
  "entertainment", "marketing and advertising", "publishing", "online media", "media",
  "telecommunications", "mobile", "games", "gambling", "leisure", "sports",
]

// Our own companies: excluded entirely.
const OWN_DOMAINS = ["appodeal.com", "bidmachine.com", "bidmachine.io"]

export function normalizeDomain(website: string): string {
  return website
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0]
}

export function isOwnDomain(domain: string): boolean {
  return OWN_DOMAINS.some((d) => domain === d || domain.endsWith("." + d))
}

// Industries whose "visits" are almost always staff browsing, students, or
// IP-range noise rather than buyers. Penalised, not hidden.
const UNLIKELY_INDUSTRIES = [
  "education", "government", "hospital", "healthcare", "charities", "non profit", "legal services",
  "machinery", "oil and energy", "insurance", "logistics", "research", "building", "automotive",
  "mining", "manufacturing", "construction", "fuelling station", "engineering", "aviation",
  "medical", "accounting", "architecture", "defence", "professional bodies", "chemicals",
  "environmental", "transportation", "veterinary", "package/freight", "real estate",
  "food and beverage production", "restaurants", "recreational facilities", "hotels",
  "staffing", "management consulting", "utilities", "agriculture", "religious",
]

export type IndustryFit = "fit" | "neutral" | "unlikely"

export function industryFit(industry: string): IndustryFit {
  const i = industry.toLowerCase()
  if (!i) return "neutral"
  if (FIT_INDUSTRIES.some((f) => i.includes(f))) return "fit"
  if (UNLIKELY_INDUSTRIES.some((f) => i.includes(f))) return "unlikely"
  return "neutral"
}

// ─── Aggregation + scoring ────────────────────────────────────────────────────

export type VisitorPage = {
  path: string
  title: string
  category: PageCategory
  views: number
  lastViewedAt: string
}

export type VisitorSession = {
  visitId: number
  startedAt: string
  pages: number
  referrer: string
  keywords: string
}

export type ScorePart = { label: string; points: number }

export type VisitorCompany = {
  businessId: number
  name: string
  domain: string
  website: string
  industry: string
  employees: string
  country: string
  town: string
  telephone: string
  visits: number
  pageViews: number
  activeDays: number
  firstSeenAt: string
  lastSeenAt: string
  audience: Audience | "mixed" | null
  sawSignup: boolean
  signupPages: string[]
  solutionPages: number
  researchPages: number
  careersOnly: boolean
  fit: IndustryFit
  referrers: string[]
  keywords: string[]
  pages: VisitorPage[]
  sessions: VisitorSession[]
  score: number
  scoreParts: ScorePart[]
}

export function scoreFromParts(parts: ScorePart[]): number {
  return Math.max(0, Math.min(100, parts.reduce((s, p) => s + p.points, 0)))
}

function daysAgo(iso: string, now: Date): number {
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return Infinity
  return (now.getTime() - t) / 86_400_000
}

export function buildVisitorCompanies(
  data: { businesses: LFBusiness[]; visits: LFVisit[]; pages: LFPageView[] },
  now = new Date(),
): VisitorCompany[] {
  // Lead Forensics often has several BusinessIDs for one company (one per
  // office). Group them by website domain so each company appears once.
  const groupKeyOf = new Map<number, string>()
  const groups = new Map<string, LFBusiness>()
  for (const b of data.businesses) {
    const domain = normalizeDomain(b.Website ?? "")
    const key = domain || `id:${b.BusinessID}`
    groupKeyOf.set(b.BusinessID, key)
    const prev = groups.get(key)
    // Keep the record with the most detail as the representative
    const detail = (x: LFBusiness) => [x.Industry, x.EmployeeNumber, x.Town, x.Telephone].filter(Boolean).length
    if (!prev || detail(b) > detail(prev)) groups.set(key, b)
  }

  const visitsByKey = new Map<string, LFVisit[]>()
  for (const v of data.visits) {
    const key = groupKeyOf.get(v.BusinessID)
    if (!key) continue
    const list = visitsByKey.get(key) ?? []
    list.push(v)
    visitsByKey.set(key, list)
  }

  const pagesByKey = new Map<string, LFPageView[]>()
  for (const p of data.pages) {
    const key = groupKeyOf.get(p.BusinessID)
    if (!key) continue
    const list = pagesByKey.get(key) ?? []
    list.push(p)
    pagesByKey.set(key, list)
  }

  const out: VisitorCompany[] = []

  for (const [key, biz] of groups) {
    const bid = biz.BusinessID
    const domain = key.startsWith("id:") ? "" : key
    if (domain && isOwnDomain(domain)) continue
    if (/^(appodeal|bidmachine)\b/i.test(biz.Name ?? "")) continue

    const visits = (visitsByKey.get(key) ?? []).sort((a, b) => b.StartDateTime.localeCompare(a.StartDateTime))
    const views = pagesByKey.get(key) ?? []

    // Aggregate pages
    const pageMap = new Map<string, VisitorPage>()
    const audiences = new Set<Audience>()
    for (const v of views) {
      const path = normalizePath(v.PageLocation)
      if (!path) continue
      const { category, audience } = classifyPath(path)
      if (audience) audiences.add(audience)
      const existing = pageMap.get(path)
      if (existing) {
        existing.views++
        if (v.PageVisitDateTime > existing.lastViewedAt) existing.lastViewedAt = v.PageVisitDateTime
      } else {
        pageMap.set(path, {
          path,
          title: (v.PageTitle ?? "").replace(/\s*\|\s*BidMachine.*$/i, "").trim(),
          category,
          views: 1,
          lastViewedAt: v.PageVisitDateTime,
        })
      }
    }
    const pages = [...pageMap.values()].sort((a, b) => b.lastViewedAt.localeCompare(a.lastViewedAt))

    const signupPages = pages.filter((p) => p.category === "signup").map((p) => p.path)
    const solutionPages = pages.filter((p) => p.category === "solution").length
    const researchPages = pages.filter((p) => p.category === "research").length
    const meaningful = pages.filter((p) => p.category !== "legal" && p.path !== "/")
    const careersOnly = meaningful.length > 0 && meaningful.every((p) => p.category === "careers")

    const timestamps = [
      ...visits.map((v) => v.StartDateTime),
      ...views.map((v) => v.PageVisitDateTime),
    ].filter(Boolean).sort()
    const firstSeenAt = timestamps[0] ?? ""
    const lastSeenAt = timestamps[timestamps.length - 1] ?? ""
    const activeDays = new Set(timestamps.map((t) => t.slice(0, 10))).size

    const referrers = [...new Set(visits.map((v) => v.ReferrerName).filter((r) => r && r !== "Internal Link"))]
    const keywords = [...new Set(visits.map((v) => v.Keywords?.trim()).filter(Boolean))]
    const fit = industryFit(biz.Industry ?? "")

    // ── Score (0-100). Every part is shown in the UI so reps can trust it.
    const parts: ScorePart[] = []
    if (signupPages.length > 0) parts.push({ label: "Viewed sign-up / application form", points: 40 })
    if (solutionPages > 0) parts.push({ label: `${solutionPages} solution page${solutionPages > 1 ? "s" : ""}`, points: Math.min(solutionPages * 8, 24) })
    if (researchPages > 0) parts.push({ label: `${researchPages} blog / case stud${researchPages > 1 ? "ies" : "y"}`, points: Math.min(researchPages * 4, 12) })
    if (activeDays > 1) parts.push({ label: `Came back on ${activeDays} different days`, points: Math.min((activeDays - 1) * 5, 15) })
    if (lastSeenAt && daysAgo(lastSeenAt, now) <= 3) parts.push({ label: "Active in the last 3 days", points: 10 })
    if (keywords.some((k) => /bid\s*machine/i.test(k))) parts.push({ label: "Searched for BidMachine", points: 5 })
    if (fit === "fit") parts.push({ label: `Relevant industry (${biz.Industry})`, points: 10 })
    if (fit === "unlikely") parts.push({ label: `Unlikely buyer industry (${biz.Industry})`, points: -30 })
    if (/10,?000\+/.test(biz.EmployeeNumber ?? "")) parts.push({ label: "10,000+ employees (visits are often staff browsing)", points: -20 })
    if (careersOnly) parts.push({ label: "Only looked at careers pages", points: -100 })

    const score = scoreFromParts(parts)

    const audience: VisitorCompany["audience"] =
      audiences.size === 0 ? null : audiences.size > 1 ? "mixed" : [...audiences][0]

    out.push({
      businessId: bid,
      name: biz.Name ?? "",
      domain,
      website: biz.Website ?? "",
      industry: biz.Industry ?? "",
      employees: biz.EmployeeNumber ?? "",
      country: biz.Country ?? "",
      town: biz.Town ?? "",
      telephone: biz.Telephone ?? "",
      visits: visits.length,
      pageViews: views.length,
      activeDays,
      firstSeenAt,
      lastSeenAt,
      audience,
      sawSignup: signupPages.length > 0,
      signupPages,
      solutionPages,
      researchPages,
      careersOnly,
      fit,
      referrers,
      keywords,
      pages,
      sessions: visits.slice(0, 20).map((v) => ({
        visitId: v.VisitID,
        startedAt: v.StartDateTime,
        pages: v.Pages,
        referrer: v.ReferrerName,
        keywords: v.Keywords,
      })),
      score,
      scoreParts: parts,
    })
  }

  return out.sort((a, b) => b.score - a.score || b.lastSeenAt.localeCompare(a.lastSeenAt))
}
