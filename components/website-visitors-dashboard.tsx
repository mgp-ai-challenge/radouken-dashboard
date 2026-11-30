"use client"

import React, { useCallback, useEffect, useMemo, useState } from "react"
import {
  AlertCircle, ArrowUpRight, ChevronDown, ChevronRight, Download, Flame,
  Globe, RefreshCw, Search, Sparkles, UserX, Users,
} from "lucide-react"
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import type { CrmStatus, EnrichedVisitor } from "@/app/api/website-visitors/route"
import type { PageCategory } from "@/lib/lead-forensics"

// ─── Design system (matches g2-dashboard.tsx / self-serve-dashboard.tsx) ──────
const C = {
  bg:           "#020d07",
  card:         "#071510",
  cardAlt:      "#0a1d14",
  border:       "#0e2b1d",
  borderAccent: "rgba(5,199,155,0.18)",
  accent:       "#05c79b",
  accentDim:    "rgba(5,199,155,0.13)",
  sage:         "#c8ddd5",
  sageLight:    "#e8f3ef",
  muted:        "#3d6b56",
  slate:        "#7c8c94",
  amber:        "#f5a623",
  amberDim:     "rgba(245,166,35,0.12)",
  red:          "#ef4444",
  redDim:       "rgba(239,68,68,0.12)",
  blue:         "#4c9ef5",
  blueDim:      "rgba(76,158,245,0.12)",
  purple:       "#9b7ff5",
  purpleDim:    "rgba(155,127,245,0.12)",
  grid:         "rgba(5,199,155,0.045)",
}

// ─── Types ────────────────────────────────────────────────────────────────────

type ApiData = {
  days: number
  generatedAt: string
  crmError: string | null
  totals: { companies: number; visits: number; pageViews: number }
  zeroScoreCompanies: number
  companies: EnrichedVisitor[]
  topPages: { path: string; title: string; category: PageCategory; companies: number; highIntent: number }[]
  sources: { name: string; count: number }[]
  trend: { day: string; companies: number; intent: number }[]
}

type View = "dropoffs" | "pipeline" | "new" | "all"
type AudienceFilter = "all" | "publisher" | "advertiser"

const HIGH_INTENT = 50
const DROP_OFF_MIN = 40
const NEW_MIN = 40
const PIPELINE_MIN = 20

// ─── Helpers ──────────────────────────────────────────────────────────────────

function inView(c: EnrichedVisitor, view: View): boolean {
  switch (view) {
    case "dropoffs":
      return c.sawSignup && c.crmStatus !== "customer" && c.crmStatus !== "open_deal" && c.score >= DROP_OFF_MIN
    case "pipeline":
      return (c.crmStatus === "open_deal" || c.crmStatus === "customer") && c.score >= PIPELINE_MIN
    case "new":
      return c.crmStatus === "new" && c.score >= NEW_MIN
    case "all":
      return true
  }
}

function relTime(iso: string): string {
  if (!iso) return "—"
  const diff = Date.now() - new Date(iso).getTime()
  const h = Math.floor(diff / 3_600_000)
  if (h < 1) return "just now"
  if (h < 24) return `${h}h ago`
  const d = Math.floor(h / 24)
  if (d < 30) return `${d}d ago`
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" })
}

function fmtDate(iso: string): string {
  if (!iso) return "—"
  return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
}

const STATUS_META: Record<CrmStatus, { label: string; color: string; bg: string }> = {
  customer:       { label: "Customer",            color: C.accent, bg: C.accentDim },
  open_deal:      { label: "Open deal",           color: C.blue,   bg: C.blueDim },
  known_owned:    { label: "In HubSpot",          color: C.sage,   bg: "rgba(200,221,213,0.08)" },
  known_unworked: { label: "In HubSpot · unworked", color: C.amber, bg: C.amberDim },
  new:            { label: "Not in HubSpot",      color: C.purple, bg: C.purpleDim },
}

const PAGE_LABELS: Record<string, string> = {
  "/sign-up": "Sign-up",
  "/sign-up-dsp-agency": "DSP sign-up",
  "/apply-fast-approval": "Fast approval",
  "/apply-fast-approval-form": "Fast approval form",
  "/apply-bidder-form": "Bidder form",
  "/user-acquisition": "User acquisition",
  "/for-gaming-publishers": "Gaming publishers",
  "/for-non-gaming-publishers": "Non-gaming publishers",
  "/ad-monetization": "Ad monetization",
  "/ad-mediation": "Ad mediation",
  "/ad-exchange": "Ad exchange",
  "/direct-placements": "Direct placements",
  "/private-marketplace": "PMP",
  "/for-marketers": "For marketers",
  "/for-dsps-agencies": "For DSPs",
  "/media-kit": "Media kit",
}

function pageLabel(path: string): string {
  if (PAGE_LABELS[path]) return PAGE_LABELS[path]
  const last = path.split("/").filter(Boolean).pop() ?? "Home"
  return last.replace(/-/g, " ").replace(/^\w/, (m) => m.toUpperCase())
}

const CATEGORY_COLOR: Record<PageCategory, string> = {
  signup: C.amber, solution: C.accent, research: C.blue, general: C.slate, careers: C.muted, legal: C.muted,
}

/** One-line recommended next step: the reason this page exists. */
function nextStep(c: EnrichedVisitor): { text: string; tone: string } {
  const top = c.signupPages[0] ? pageLabel(c.signupPages[0]) : c.pages.find((p) => p.category === "solution")
    ? pageLabel(c.pages.find((p) => p.category === "solution")!.path) : null
  const what = top ? ` (${top})` : ""
  const crm = c.crm
  switch (c.crmStatus) {
    case "open_deal":
      return { text: `Tell ${crm?.owner ?? "the deal owner"}: account is active on the site${what}`, tone: C.blue }
    case "customer":
      return { text: `Expansion signal: flag to ${crm?.owner ?? "the account owner"}${what}`, tone: C.accent }
    case "known_unworked":
      if (crm?.ownerLeft) return { text: `Owner ${crm.owner} has left: reassign and reach out`, tone: C.amber }
      if (!crm?.owner) return { text: "In HubSpot but unowned: assign an owner and reach out", tone: C.amber }
      return { text: `${crm.owner} hasn't contacted them in 90+ days: re-engage`, tone: C.amber }
    case "known_owned":
      return { text: `${crm?.owner} owns this: send them the visit context`, tone: C.sage }
    case "new":
      return { text: "Not in HubSpot: find a contact on LinkedIn and add the company", tone: C.purple }
  }
}

function scoreColor(score: number): string {
  if (score >= 75) return C.red
  if (score >= HIGH_INTENT) return C.amber
  if (score >= 25) return C.accent
  return C.slate
}

function toCsv(rows: EnrichedVisitor[]): string {
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`
  const header = ["Company", "Domain", "Score", "HubSpot status", "Owner", "Open deals", "Audience", "Key pages", "Last seen", "Industry", "Employees", "Country", "Next step", "HubSpot URL"]
  const lines = rows.map((c) => [
    c.name, c.domain, c.score, STATUS_META[c.crmStatus].label, c.crm?.owner ?? "", c.crm?.openDeals ?? "",
    c.audience ?? "", c.pages.filter((p) => p.category === "signup" || p.category === "solution").map((p) => pageLabel(p.path)).join("; "),
    c.lastSeenAt, c.industry, c.employees, c.country, nextStep(c).text, c.crm?.url ?? "",
  ].map(esc).join(","))
  return [header.map(esc).join(","), ...lines].join("\n")
}

// ─── Small building blocks ────────────────────────────────────────────────────

function Panel({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: 22, position: "relative", overflow: "hidden", ...style }}>
      <div style={{ position: "absolute", top: 0, left: "10%", right: "10%", height: 1, background: `linear-gradient(90deg, transparent, ${C.borderAccent}, transparent)`, pointerEvents: "none" }} />
      {children}
    </div>
  )
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <p style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.13em", textTransform: "uppercase", color: C.muted, margin: "0 0 16px" }}>{children}</p>
}

function Skeleton({ h }: { h: number }) {
  return (
    <div style={{
      height: h, borderRadius: 10, background: C.card,
      backgroundImage: `linear-gradient(90deg, ${C.card} 0%, ${C.cardAlt} 50%, ${C.card} 100%)`,
      backgroundSize: "200% 100%", animation: "bm-shimmer 1.6s ease infinite",
    }} />
  )
}

function Kpi({ label, value, hint, Icon, color, active, onClick }: {
  label: string; value: string; hint: string; Icon: typeof Users; color: string; active?: boolean; onClick?: () => void
}) {
  return (
    <button
      onClick={onClick}
      style={{
        textAlign: "left", cursor: onClick ? "pointer" : "default",
        background: active ? C.cardAlt : C.card, border: `1px solid ${active ? color : C.border}`,
        borderRadius: 14, padding: "16px 18px", display: "flex", flexDirection: "column", gap: 6,
      }}
    >
      <span style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 11, color: C.slate, fontWeight: 600 }}>
        <Icon size={13} color={color} /> {label}
      </span>
      <span style={{ fontSize: 26, fontWeight: 700, color: C.sageLight, letterSpacing: "-0.02em" }}>{value}</span>
      <span style={{ fontSize: 11, color: C.muted }}>{hint}</span>
    </button>
  )
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      style={{
        padding: "5px 12px", borderRadius: 999, fontSize: 12, fontWeight: 600, cursor: "pointer",
        border: `1px solid ${active ? C.borderAccent : "transparent"}`,
        background: active ? C.accentDim : "rgba(255,255,255,0.03)",
        color: active ? C.accent : C.slate,
      }}
    >
      {children}
    </button>
  )
}

function Tag({ color, bg, children }: { color: string; bg?: string; children: React.ReactNode }) {
  return (
    <span style={{ display: "inline-block", padding: "2px 8px", borderRadius: 6, fontSize: 11, fontWeight: 600, color, background: bg ?? "rgba(255,255,255,0.04)", whiteSpace: "nowrap" }}>
      {children}
    </span>
  )
}

// ─── Row ──────────────────────────────────────────────────────────────────────

function CompanyRow({ c, open, onToggle }: { c: EnrichedVisitor; open: boolean; onToggle: () => void }) {
  const status = STATUS_META[c.crmStatus]
  const step = nextStep(c)
  const keyPages = c.pages.filter((p) => p.category === "signup" || p.category === "solution").slice(0, 3)
  const linkedIn = `https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(c.name)}`

  return (
    <>
      <tr onClick={onToggle} style={{ cursor: "pointer", borderTop: `1px solid ${C.border}`, background: open ? C.cardAlt : "transparent" }}>
        <td style={{ padding: "12px 10px", width: 18, color: C.muted }}>{open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</td>
        <td style={{ padding: "12px 10px", minWidth: 200 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: C.sageLight }}>{c.name}</div>
          <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>
            {[c.domain, c.industry, c.employees && `${c.employees} emp.`, c.country].filter(Boolean).join(" · ")}
          </div>
        </td>
        <td style={{ padding: "12px 10px" }}>
          <span
            title={c.scoreParts.map((p) => `${p.points > 0 ? "+" : ""}${p.points}  ${p.label}`).join("\n")}
            style={{
              display: "inline-flex", alignItems: "center", justifyContent: "center", width: 38, height: 26, borderRadius: 8,
              fontSize: 13, fontWeight: 700, color: scoreColor(c.score), background: `${scoreColor(c.score)}1f`,
            }}
          >
            {c.score}
          </span>
        </td>
        <td style={{ padding: "12px 10px" }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            {keyPages.length === 0 && <span style={{ fontSize: 11, color: C.muted }}>{c.researchPages ? `${c.researchPages} blog post${c.researchPages > 1 ? "s" : ""}` : "Homepage / about"}</span>}
            {keyPages.map((p) => (
              <Tag key={p.path} color={CATEGORY_COLOR[p.category]}>{pageLabel(p.path)}</Tag>
            ))}
            {c.audience && <Tag color={C.slate}>{c.audience === "mixed" ? "Pub + Adv" : c.audience === "publisher" ? "Publisher" : "Advertiser"}</Tag>}
          </div>
        </td>
        <td style={{ padding: "12px 10px", fontSize: 12, color: C.sage, whiteSpace: "nowrap" }}>
          {relTime(c.lastSeenAt)}
          <div style={{ fontSize: 11, color: C.muted }}>{c.visits} visit{c.visits === 1 ? "" : "s"} · {c.activeDays}d</div>
        </td>
        <td style={{ padding: "12px 10px" }}>
          <Tag color={status.color} bg={status.bg}>{status.label}</Tag>
          {c.crm && (
            <div style={{ fontSize: 11, color: C.muted, marginTop: 4 }}>
              {c.crm.owner ? `${c.crm.owner}${c.crm.ownerLeft ? " (left)" : ""}` : "No owner"}
              {c.crm.openDeals > 0 && ` · ${c.crm.openDeals} open deal${c.crm.openDeals > 1 ? "s" : ""}`}
            </div>
          )}
        </td>
        <td style={{ padding: "12px 10px", fontSize: 12, color: step.tone, maxWidth: 280 }}>{step.text}</td>
        <td style={{ padding: "12px 10px", whiteSpace: "nowrap" }} onClick={(e) => e.stopPropagation()}>
          <div style={{ display: "flex", gap: 6 }}>
            {c.crm ? (
              <a href={c.crm.url} target="_blank" rel="noreferrer" style={linkBtn}>HubSpot <ArrowUpRight size={11} /></a>
            ) : (
              <a href={linkedIn} target="_blank" rel="noreferrer" style={linkBtn}>LinkedIn <ArrowUpRight size={11} /></a>
            )}
            {c.domain && <a href={`https://${c.domain}`} target="_blank" rel="noreferrer" style={linkBtn} title="Website"><Globe size={11} /></a>}
          </div>
        </td>
      </tr>
      {open && (
        <tr style={{ background: C.cardAlt }}>
          <td />
          <td colSpan={7} style={{ padding: "4px 10px 20px" }}>
            <div style={{ display: "grid", gridTemplateColumns: "minmax(220px, 1fr) minmax(300px, 1.6fr) minmax(220px, 1fr)", gap: 24 }}>
              <div>
                <SectionLabel>Why this score</SectionLabel>
                {c.scoreParts.map((p) => (
                  <div key={p.label} style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: 12, color: C.sage, padding: "3px 0" }}>
                    <span>{p.label}</span>
                    <span style={{ color: p.points < 0 ? C.red : C.accent, fontWeight: 600 }}>{p.points > 0 ? "+" : ""}{p.points}</span>
                  </div>
                ))}
              </div>
              <div>
                <SectionLabel>Pages viewed ({c.pages.length})</SectionLabel>
                {c.pages.slice(0, 12).map((p) => (
                  <div key={p.path} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, padding: "3px 0" }}>
                    <span style={{ width: 6, height: 6, borderRadius: 3, background: CATEGORY_COLOR[p.category], flexShrink: 0 }} />
                    <a href={`https://bidmachine.com${p.path === "/" ? "" : p.path}`} target="_blank" rel="noreferrer" style={{ color: C.sage, textDecoration: "none", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {p.title || p.path}
                    </a>
                    {p.views > 1 && <span style={{ color: C.muted }}>×{p.views}</span>}
                    <span style={{ color: C.muted, whiteSpace: "nowrap" }}>{fmtDate(p.lastViewedAt)}</span>
                  </div>
                ))}
              </div>
              <div>
                <SectionLabel>Visits</SectionLabel>
                {c.sessions.slice(0, 6).map((s) => (
                  <div key={s.visitId} style={{ fontSize: 12, color: C.sage, padding: "3px 0" }}>
                    {fmtDate(s.startedAt)} · {s.pages} page{s.pages === 1 ? "" : "s"}
                    <span style={{ color: C.muted }}> · {s.referrer || "Direct"}{s.keywords ? ` "${s.keywords}"` : ""}</span>
                  </div>
                ))}
                {(c.telephone || c.town) && (
                  <p style={{ fontSize: 11, color: C.muted, marginTop: 12 }}>{[c.town, c.telephone].filter(Boolean).join(" · ")}</p>
                )}
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  )
}

const linkBtn: React.CSSProperties = {
  display: "inline-flex", alignItems: "center", gap: 3, padding: "4px 9px", borderRadius: 7,
  border: `1px solid ${C.border}`, color: C.accent, fontSize: 11, fontWeight: 600, textDecoration: "none",
}

// ─── Main ─────────────────────────────────────────────────────────────────────

const VIEW_COPY: Record<View, { title: string; hint: string }> = {
  dropoffs: { title: "Sign-up drop-offs", hint: "Opened a sign-up or application form, but no open deal and not a customer. The warmest leads you're not working." },
  pipeline: { title: "Pipeline accounts on the site", hint: "Customers and open deals researching BidMachine right now. Tell the owner while it's fresh." },
  new:      { title: "New to HubSpot", hint: "High-intent companies that don't exist in the CRM yet." },
  all:      { title: "All identified companies", hint: "Every company with a buying signal, ranked by intent score." },
}

export function WebsiteVisitorsDashboard() {
  const [days, setDays] = useState(30)
  const [data, setData] = useState<ApiData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState<View>("dropoffs")
  const [audience, setAudience] = useState<AudienceFilter>("all")
  const [query, setQuery] = useState("")
  const [openId, setOpenId] = useState<number | null>(null)
  const [limit, setLimit] = useState(50)

  const load = useCallback(async (refresh = false) => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/website-visitors?days=${days}${refresh ? "&refresh=1" : ""}`)
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`)
      setData(json)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load")
    } finally {
      setLoading(false)
    }
  }, [days])

  useEffect(() => { load() }, [load])
  useEffect(() => { setLimit(50); setOpenId(null) }, [view, audience, query, days])

  const counts = useMemo(() => {
    const cs = data?.companies ?? []
    return {
      dropoffs: cs.filter((c) => inView(c, "dropoffs")).length,
      pipeline: cs.filter((c) => inView(c, "pipeline")).length,
      new: cs.filter((c) => inView(c, "new")).length,
      all: cs.length,
      highIntent: cs.filter((c) => c.score >= HIGH_INTENT).length,
      ownerLeft: cs.filter((c) => inView(c, "dropoffs") && c.crm?.ownerLeft).length,
    }
  }, [data])

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (data?.companies ?? []).filter((c) =>
      inView(c, view) &&
      (audience === "all" || c.audience === audience || c.audience === "mixed") &&
      (!q || c.name.toLowerCase().includes(q) || c.domain.includes(q) || (c.crm?.owner ?? "").toLowerCase().includes(q)),
    )
  }, [data, view, audience, query])

  function exportCsv() {
    const blob = new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `website-visitors-${view}-${days}d.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const trend = (data?.trend ?? []).map((t) => ({ ...t, label: new Date(t.day).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) }))
  const maxSource = Math.max(1, ...(data?.sources ?? []).map((s) => s.count))

  return (
    <div style={{ background: C.bg, minHeight: "100vh", padding: "32px 36px", fontFamily: "system-ui, sans-serif" }}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, flexWrap: "wrap", marginBottom: 28 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: C.sageLight, letterSpacing: "-0.02em", margin: 0 }}>Website Visitors</h1>
          <p style={{ fontSize: 12, color: C.muted, marginTop: 4 }}>
            Companies on bidmachine.com (Lead Forensics), scored by intent and matched to HubSpot
          </p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {[7, 30, 90].map((d) => <Chip key={d} active={days === d} onClick={() => setDays(d)}>{d} days</Chip>)}
          {data && <span style={{ fontSize: 11, color: C.muted, marginLeft: 6 }}>Updated {relTime(data.generatedAt)}</span>}
          <button
            onClick={() => load(true)} disabled={loading}
            style={{ display: "flex", alignItems: "center", gap: 6, background: "transparent", border: `1px solid ${C.borderAccent}`, borderRadius: 8, padding: "7px 14px", color: loading ? C.muted : C.accent, fontSize: 12, fontWeight: 600, cursor: loading ? "not-allowed" : "pointer" }}
          >
            <RefreshCw size={12} strokeWidth={2.5} style={{ animation: loading ? "wv-spin 1s linear infinite" : "none" }} />
            {loading ? "Loading…" : "Refresh"}
          </button>
        </div>
      </div>
      <style>{`@keyframes wv-spin { to { transform: rotate(360deg) } }`}</style>

      {error && (
        <Panel style={{ marginBottom: 20, display: "flex", alignItems: "center", gap: 8, color: C.sage, fontSize: 13 }}>
          <AlertCircle size={15} color={C.red} /> Could not load Lead Forensics data: {error}
        </Panel>
      )}
      {data?.crmError && (
        <Panel style={{ marginBottom: 20, display: "flex", alignItems: "center", gap: 8, color: C.amber, fontSize: 12 }}>
          <AlertCircle size={14} /> {data.crmError}
        </Panel>
      )}

      {/* KPIs: also act as view switchers */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 14, marginBottom: 24 }}>
        <Kpi Icon={Flame} color={C.amber} label="Sign-up drop-offs" value={data ? String(counts.dropoffs) : "—"}
          hint={counts.ownerLeft ? `${counts.ownerLeft} owned by someone who left` : "Not customers, no open deal"}
          active={view === "dropoffs"} onClick={() => setView("dropoffs")} />
        <Kpi Icon={Users} color={C.blue} label="Pipeline accounts active" value={data ? String(counts.pipeline) : "—"}
          hint="Customers & open deals on the site" active={view === "pipeline"} onClick={() => setView("pipeline")} />
        <Kpi Icon={UserX} color={C.purple} label="New to HubSpot" value={data ? String(counts.new) : "—"}
          hint={`Score ≥ ${NEW_MIN}, not in the CRM`} active={view === "new"} onClick={() => setView("new")} />
        <Kpi Icon={Sparkles} color={C.accent} label="Companies with intent" value={data ? String(counts.all) : "—"}
          hint={data ? `${counts.highIntent} high intent · ${data.zeroScoreCompanies} noise filtered out` : ""}
          active={view === "all"} onClick={() => setView("all")} />
      </div>

      {/* Main list */}
      <Panel style={{ marginBottom: 24, padding: 0 }}>
        <div style={{ padding: "20px 22px 14px", display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 16, flexWrap: "wrap" }}>
          <div style={{ maxWidth: 620 }}>
            <h2 style={{ fontSize: 15, fontWeight: 700, color: C.sageLight, margin: 0 }}>{VIEW_COPY[view].title} <span style={{ color: C.muted, fontWeight: 500 }}>· {rows.length}</span></h2>
            <p style={{ fontSize: 12, color: C.muted, margin: "4px 0 0" }}>{VIEW_COPY[view].hint}</p>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {(["all", "publisher", "advertiser"] as AudienceFilter[]).map((a) => (
              <Chip key={a} active={audience === a} onClick={() => setAudience(a)}>{a === "all" ? "All audiences" : a === "publisher" ? "Publishers" : "Advertisers"}</Chip>
            ))}
            <label style={{ display: "flex", alignItems: "center", gap: 6, border: `1px solid ${C.border}`, borderRadius: 8, padding: "5px 10px" }}>
              <Search size={12} color={C.muted} />
              <input
                value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Company, domain, owner"
                style={{ background: "transparent", border: "none", outline: "none", color: C.sage, fontSize: 12, width: 160 }}
              />
            </label>
            <button onClick={exportCsv} disabled={!rows.length} style={{ ...linkBtn, background: "transparent", cursor: rows.length ? "pointer" : "not-allowed", padding: "6px 10px" }}>
              <Download size={12} /> CSV
            </button>
          </div>
        </div>

        {loading && !data ? (
          <div style={{ padding: 22 }}><Skeleton h={320} /></div>
        ) : rows.length === 0 ? (
          <p style={{ fontSize: 13, color: C.muted, textAlign: "center", padding: "40px 0" }}>No companies match this view.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ textAlign: "left", fontSize: 10, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: C.muted }}>
                  <th />
                  <th style={{ padding: "8px 10px" }}>Company</th>
                  <th style={{ padding: "8px 10px" }} title="0-100. Hover a score for the breakdown.">Intent</th>
                  <th style={{ padding: "8px 10px" }}>Looked at</th>
                  <th style={{ padding: "8px 10px" }}>Last seen</th>
                  <th style={{ padding: "8px 10px" }}>HubSpot</th>
                  <th style={{ padding: "8px 10px" }}>Next step</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, limit).map((c) => (
                  <CompanyRow key={c.businessId} c={c} open={openId === c.businessId} onToggle={() => setOpenId(openId === c.businessId ? null : c.businessId)} />
                ))}
              </tbody>
            </table>
            {rows.length > limit && (
              <div style={{ textAlign: "center", padding: 14, borderTop: `1px solid ${C.border}` }}>
                <button onClick={() => setLimit(limit + 50)} style={{ ...linkBtn, background: "transparent", cursor: "pointer" }}>
                  Show {Math.min(50, rows.length - limit)} more
                </button>
              </div>
            )}
          </div>
        )}
      </Panel>

      {/* Context panels */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 14 }}>
        <Panel style={{ gridColumn: "span 2", minWidth: 0 }}>
          <SectionLabel>Companies per day</SectionLabel>
          {data ? (
            <ResponsiveContainer width="100%" height={200}>
              <AreaChart data={trend} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid stroke={C.grid} vertical={false} />
                <XAxis dataKey="label" tick={{ fill: C.muted, fontSize: 10 }} axisLine={false} tickLine={false} minTickGap={24} />
                <YAxis tick={{ fill: C.muted, fontSize: 10 }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip contentStyle={{ background: C.cardAlt, border: `1px solid ${C.border}`, borderRadius: 8, fontSize: 12 }} labelStyle={{ color: C.sage }} />
                <Area type="monotone" dataKey="companies" name="All companies" isAnimationActive={false} stroke={C.slate} fill={C.slate} fillOpacity={0.08} strokeWidth={1.5} />
                <Area type="monotone" dataKey="intent" name="Viewed sign-up / solution pages" isAnimationActive={false} stroke={C.accent} fill={C.accent} fillOpacity={0.15} strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          ) : <Skeleton h={200} />}
        </Panel>

        <Panel>
          <SectionLabel>Where they came from</SectionLabel>
          {(data?.sources ?? []).map((s) => (
            <div key={s.name} style={{ marginBottom: 9 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: C.sage, marginBottom: 3 }}>
                <span>{s.name}</span><span style={{ color: C.muted }}>{s.count}</span>
              </div>
              <div style={{ height: 4, borderRadius: 2, background: C.border }}>
                <div style={{ height: 4, borderRadius: 2, width: `${(s.count / maxSource) * 100}%`, background: C.accent }} />
              </div>
            </div>
          ))}
          {!data && <Skeleton h={160} />}
        </Panel>

        <Panel style={{ gridColumn: "1 / -1" }}>
          <SectionLabel>Pages that attract companies</SectionLabel>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "6px 28px" }}>
            {(data?.topPages ?? []).map((p) => (
              <div key={p.path} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, padding: "5px 0", borderBottom: `1px solid ${C.border}` }}>
                <span style={{ width: 6, height: 6, borderRadius: 3, background: CATEGORY_COLOR[p.category], flexShrink: 0 }} />
                <span style={{ color: C.sage, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={p.path}>{pageLabel(p.path)}</span>
                <span style={{ color: C.sage, fontWeight: 600 }}>{p.companies}</span>
                <span style={{ color: C.muted, width: 92, textAlign: "right" }}>{p.highIntent} high intent</span>
              </div>
            ))}
          </div>
          {!data && <Skeleton h={120} />}
        </Panel>
      </div>
    </div>
  )
}
