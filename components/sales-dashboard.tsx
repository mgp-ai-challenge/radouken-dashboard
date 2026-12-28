"use client"

import { useCallback, useEffect, useState } from "react"

// ─── Types (shape of /api/sales) ──────────────────────────────────────────────
type Line = "ua" | "indirect" | "direct"
type LinePipe = { deals: number; open: number; weighted: number }
type Quota = { indirect_non_gaming: number; indirect_gaming: number; direct_non_gaming: number; direct_gaming: number; ua_bundles: number; ua_gp: number; total: number }
type OpenDeal = {
  id: string; name: string; url: string; line: Line | null; segment: "gaming" | "non_gaming" | null
  stage: string; isSqlPlus: boolean; probability: number
  amount: number; amountIsDefault: boolean; hasAmount: boolean; weighted: number
  closeDate: string | null; closeDateOverdue: boolean; lastContacted: string | null
}
type TeamRow = {
  name: string; ownerId: string; isMe: boolean; quota: Quota
  signedGp: number; uaBundles: number; sqls: number; contacted: number
  pipeline: Record<Line, LinePipe>; weightedTotal: number; coverage: number
}
type SalesData = {
  plan: { version: string; url: string; quarter: { label: string; start: string; end: string }; quarterStart: string; preview: boolean }
  generatedAt: string
  me: {
    name: string; quota: Quota
    targets: { sqls: number; customersContacted: number }
    checkpoints: Array<{ date: string; uaBundles: number; sqls: number; customersContacted: number }>
    signed: { ua_gp: number; ua_bundles: number; indirect_non_gaming: number; indirect_gaming: number; indirect_unknown: number; direct: number; total: number }
    sqls: number; customersContacted: number
    openDeals: OpenDeal[]
    pipeline: Record<Line, LinePipe>
  }
  team: TeamRow[]
  teamTarget: { total: number; indirect: number; direct: number; ua: number; uaBundles: number; sqls: number; customersContacted: number }
  teamTotals: { signedGp: number; uaBundles: number; sqls: number; contacted: number; weighted: Record<Line, number> }
}

// ─── Design tokens (same palette as the rest of the dashboard) ───────────────
const C = {
  bg: "#020d07", card: "#071510", cardAlt: "#0a1d14", border: "#0e2b1d",
  accent: "#05c79b", accentDim: "rgba(5,199,155,0.13)",
  sage: "#c8ddd5", sageLight: "#e8f3ef", muted: "#3d6b56", slate: "#7c8c94",
  amber: "#f5a623", amberDim: "rgba(245,166,35,0.13)",
  red: "#ef4444", redDim: "rgba(239,68,68,0.12)",
}
const MONO = "'JetBrains Mono', 'Cascadia Code', 'SF Mono', ui-monospace, monospace"
const LINE_LABEL: Record<Line, string> = { ua: "UA", indirect: "Indirect", direct: "Direct" }

const money = (n: number) =>
  n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(2)}M` : n >= 1_000 ? `$${Math.round(n / 1_000)}k` : `$${Math.round(n)}`
const pct = (n: number) => `${Math.round(n * 100)}%`
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)
const todayIso = () => new Date().toISOString().slice(0, 10)

// ─── Deal health ──────────────────────────────────────────────────────────────
// What makes one of my open deals need attention. Tune the thresholds to taste.
type Flag = { label: string; tone: "red" | "amber" }
const STALE_CONTACT_DAYS = 14

function dealFlags(d: OpenDeal): Flag[] {
  const flags: Flag[] = []
  if (d.closeDateOverdue) flags.push({ label: "Close date passed", tone: "red" })
  if (!d.lastContacted) flags.push({ label: "Never contacted", tone: "red" })
  else if (daysBetween(d.lastContacted, todayIso()) > STALE_CONTACT_DAYS)
    flags.push({ label: `No contact ${daysBetween(d.lastContacted, todayIso())}d`, tone: "amber" })
  if (!d.hasAmount && d.line !== "ua") flags.push({ label: "No amount", tone: "amber" })
  if (d.line === "indirect" && !d.segment) flags.push({ label: "Gaming / non-gaming not set", tone: "amber" })
  return flags
}

// ─── Small building blocks ────────────────────────────────────────────────────
function Panel({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: 20 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, marginBottom: 14, flexWrap: "wrap" }}>
        <h2 style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: C.slate }}>{title}</h2>
        {right}
      </div>
      {children}
    </section>
  )
}

function Bar({ value, target, marker }: { value: number; target: number; marker?: number }) {
  const ratio = target > 0 ? Math.min(value / target, 1) : 0
  return (
    <div style={{ position: "relative", height: 6, borderRadius: 999, background: C.cardAlt, overflow: "hidden" }}>
      <div style={{ width: `${ratio * 100}%`, height: "100%", background: C.accent, borderRadius: 999 }} />
      {marker !== undefined && target > 0 && (
        <div title="Next checkpoint" style={{ position: "absolute", top: -2, bottom: -2, left: `${Math.min(marker / target, 1) * 100}%`, width: 2, background: C.amber }} />
      )}
    </div>
  )
}

function Kpi({ label, value, target, fmt, sub, marker }: {
  label: string; value: number; target: number; fmt: (n: number) => string; sub?: string; marker?: number
}) {
  return (
    <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, padding: 16, display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
      <span style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: C.slate }}>{label}</span>
      <div style={{ display: "flex", alignItems: "baseline", gap: 6, flexWrap: "wrap" }}>
        <span style={{ fontSize: 26, fontWeight: 700, color: C.sageLight, fontFamily: MONO, letterSpacing: "-0.02em" }}>{fmt(value)}</span>
        <span style={{ fontSize: 12, color: C.muted, fontFamily: MONO }}>/ {fmt(target)}</span>
      </div>
      <Bar value={value} target={target} marker={marker} />
      {sub && <span style={{ fontSize: 10.5, color: C.muted, lineHeight: 1.4 }}>{sub}</span>}
    </div>
  )
}

function Pill({ tone, children }: { tone: "red" | "amber" | "green" | "muted"; children: React.ReactNode }) {
  const map = { red: [C.redDim, C.red], amber: [C.amberDim, C.amber], green: [C.accentDim, C.accent], muted: [C.cardAlt, C.slate] }
  const [bg, fg] = map[tone]
  return <span style={{ background: bg, color: fg, padding: "2px 8px", borderRadius: 999, fontSize: 10.5, fontWeight: 600, whiteSpace: "nowrap" }}>{children}</span>
}

const th: React.CSSProperties = { textAlign: "left", fontSize: 9.5, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: C.slate, padding: "8px 10px", borderBottom: `1px solid ${C.border}`, whiteSpace: "nowrap" }
const td: React.CSSProperties = { fontSize: 12.5, color: C.sage, padding: "9px 10px", borderBottom: `1px solid ${C.border}`, verticalAlign: "top" }
const num: React.CSSProperties = { ...td, fontFamily: MONO, textAlign: "right", whiteSpace: "nowrap" }

// ─── Page ─────────────────────────────────────────────────────────────────────
export function SalesDashboard() {
  const [data, setData] = useState<SalesData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async (refresh = false) => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/sales${refresh ? "?refresh=1" : ""}`)
      const body = await res.json()
      if (!res.ok || body.error) throw new Error(body.error ?? `HTTP ${res.status}`)
      setData(body)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const today = todayIso()

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, color: C.sage, maxWidth: 1400 }}>
      {/* Header */}
      <header style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, color: C.sageLight, letterSpacing: "-0.01em" }}>
            {data ? `${data.plan.quarter.label} · ${data.me.name}` : "Sales"}
          </h1>
          {data && (
            <p style={{ fontSize: 12, color: C.muted, marginTop: 4 }}>
              {today < data.plan.quarter.start
                ? `Quarter starts in ${daysBetween(today, data.plan.quarter.start)} days · `
                : `${Math.max(daysBetween(today, data.plan.quarter.end), 0)} days left · `}
              Plan <a href={data.plan.url} target="_blank" rel="noreferrer" style={{ color: C.accent }}>{data.plan.version}</a>
              {" · "}weighted with HubSpot stage %
            </p>
          )}
        </div>
        <button
          onClick={() => load(true)}
          disabled={loading}
          style={{ background: "transparent", border: `1px solid ${C.border}`, borderRadius: 10, padding: "7px 14px", fontSize: 12, fontWeight: 600, color: C.sage, cursor: loading ? "wait" : "pointer" }}
        >
          {loading ? "Loading…" : "Refresh"}
        </button>
      </header>

      {error && <Panel title="Error"><p style={{ fontSize: 13, color: C.red }}>{error}</p></Panel>}
      {!data && loading && <p style={{ fontSize: 13, color: C.muted }}>Loading live HubSpot data (takes a few seconds)…</p>}

      {data && <MySection data={data} today={today} />}
      {data && <TeamSection data={data} />}

      {data && (
        <p style={{ fontSize: 10.5, color: C.muted, lineHeight: 1.6 }}>
          Signed = entered the Signed stage this quarter (UA bundles with no amount count at $125k). SQLs = entered
          Sales Qualified Lead this quarter. Customers contacted = deals that entered Started Outreach this quarter.
          Open pipeline = deals from SQL up to just before Signed, weighted by HubSpot stage %.
          Quotas and checkpoints come from the plan, not HubSpot. Updated {new Date(data.generatedAt).toLocaleTimeString()}.
        </p>
      )}
    </div>
  )
}

// ─── Me ───────────────────────────────────────────────────────────────────────
function MySection({ data, today }: { data: SalesData; today: string }) {
  const { me } = data
  const next = me.checkpoints.find((c) => c.date >= today) ?? me.checkpoints[me.checkpoints.length - 1]
  const myWeighted = (["ua", "indirect", "direct"] as Line[]).reduce((s, l) => s + me.pipeline[l].weighted, 0)
  const openEarly = me.openDeals.filter((d) => !d.isSqlPlus)

  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12 }}>
        <Kpi label="Quota attainment" value={me.signed.total} target={me.quota.total} fmt={money}
          sub={`${pct(me.quota.total ? me.signed.total / me.quota.total : 0)} signed · ${money(myWeighted)} weighted SQL+ pipeline`} />
        <Kpi label="UA bundles" value={me.signed.ua_bundles} target={me.quota.ua_bundles} fmt={(n) => String(n)} marker={next.uaBundles}
          sub={`${money(me.signed.ua_gp)} of ${money(me.quota.ua_gp)} UA GP · next checkpoint ${next.uaBundles}`} />
        <Kpi label="Indirect non-gaming" value={me.signed.indirect_non_gaming} target={me.quota.indirect_non_gaming} fmt={money}
          sub={me.signed.indirect_unknown > 0 ? `+ ${money(me.signed.indirect_unknown)} signed with no gaming flag` : undefined} />
        <Kpi label="Indirect gaming" value={me.signed.indirect_gaming} target={me.quota.indirect_gaming} fmt={money} />
        <Kpi label="SQLs" value={me.sqls} target={me.targets.sqls} fmt={(n) => String(n)} marker={next.sqls}
          sub={`Next checkpoint ${next.sqls} by ${next.date.slice(5)}`} />
        <Kpi label="Customers contacted" value={me.customersContacted} target={me.targets.customersContacted} fmt={(n) => String(n)} marker={next.customersContacted}
          sub={`Next checkpoint ${next.customersContacted} by ${next.date.slice(5)}`} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 2fr)", gap: 16 }} className="sales-two-col">
        <Panel title="Checkpoints">
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr><th style={th}>By</th><th style={{ ...th, textAlign: "right" }}>Bundles</th><th style={{ ...th, textAlign: "right" }}>SQLs</th><th style={{ ...th, textAlign: "right" }}>Contacted</th></tr></thead>
              <tbody>
                {me.checkpoints.map((c) => {
                  const isNext = c === next
                  const past = c.date < today
                  const cell = (have: number, need: number) => (
                    <span style={{ color: past ? (have >= need ? C.accent : C.red) : C.sage }}>{isNext || past ? `${have} / ${need}` : need}</span>
                  )
                  return (
                    <tr key={c.date} style={{ background: isNext ? C.cardAlt : undefined }}>
                      <td style={td}>{c.date.slice(5)}{isNext && <span style={{ marginLeft: 6 }}><Pill tone="amber">next</Pill></span>}</td>
                      <td style={num}>{cell(me.signed.ua_bundles, c.uaBundles)}</td>
                      <td style={num}>{cell(me.sqls, c.sqls)}</td>
                      <td style={num}>{cell(me.customersContacted, c.customersContacted)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel title={`My open deals (${me.openDeals.length})`}
          right={openEarly.length > 0 ? <span style={{ fontSize: 11, color: C.muted }}>{openEarly.length} still before SQL</span> : undefined}>
          {me.openDeals.length === 0 ? (
            <p style={{ fontSize: 13, color: C.muted }}>No open deals.</p>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr>
                  <th style={th}>Deal</th><th style={th}>Stage</th>
                  <th style={{ ...th, textAlign: "right" }}>Amount</th><th style={{ ...th, textAlign: "right" }}>Weighted</th>
                  <th style={th}>Close</th><th style={th}>Needs attention</th>
                </tr></thead>
                <tbody>
                  {me.openDeals.map((d) => {
                    const flags = dealFlags(d)
                    return (
                      <tr key={d.id}>
                        <td style={td}>
                          <a href={d.url} target="_blank" rel="noreferrer" style={{ color: C.sageLight, textDecoration: "none", fontWeight: 600 }}>{d.name}</a>
                          <div style={{ fontSize: 10.5, color: C.muted, marginTop: 2 }}>
                            {d.line ? LINE_LABEL[d.line] : "?"}{d.segment ? ` · ${d.segment === "gaming" ? "Gaming" : "Non-gaming"}` : ""}
                          </div>
                        </td>
                        <td style={td}>{d.stage}<div style={{ fontSize: 10.5, color: C.muted, marginTop: 2 }}>{pct(d.probability)}</div></td>
                        <td style={num}>{d.amount ? money(d.amount) : "—"}{d.amountIsDefault && <div style={{ fontSize: 10, color: C.muted }}>default</div>}</td>
                        <td style={num}>{money(d.weighted)}</td>
                        <td style={{ ...td, whiteSpace: "nowrap", color: d.closeDateOverdue ? C.red : C.sage }}>{d.closeDate ?? "—"}</td>
                        <td style={td}>
                          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                            {flags.length ? flags.map((f) => <Pill key={f.label} tone={f.tone}>{f.label}</Pill>) : <Pill tone="green">OK</Pill>}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
      <style>{`@media (max-width: 900px) { .sales-two-col { grid-template-columns: minmax(0, 1fr) !important; } }`}</style>
    </>
  )
}

// ─── Team ─────────────────────────────────────────────────────────────────────
function TeamSection({ data }: { data: SalesData }) {
  const { team, teamTarget, teamTotals } = data
  const rows = [...team].sort((a, b) => Number(b.isMe) - Number(a.isMe) || b.signedGp + b.weightedTotal - (a.signedGp + a.weightedTotal))
  const sum = (f: (t: TeamRow) => number) => team.reduce((s, t) => s + f(t), 0)

  return (
    <Panel title="Team" right={<span style={{ fontSize: 11, color: C.muted }}>Target {money(teamTarget.total)} · {teamTarget.uaBundles} UA bundles · {teamTarget.sqls} SQLs</span>}>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 860 }}>
          <thead><tr>
            <th style={th}>Rep</th>
            <th style={{ ...th, textAlign: "right" }}>Quota</th>
            <th style={{ ...th, textAlign: "right" }}>Signed</th>
            <th style={{ ...th, textAlign: "right" }}>UA wtd</th>
            <th style={{ ...th, textAlign: "right" }}>Indirect wtd</th>
            <th style={{ ...th, textAlign: "right" }}>Direct wtd</th>
            <th style={{ ...th, textAlign: "right" }} title="(Signed + weighted SQL+ pipeline) ÷ quota">Coverage</th>
            <th style={{ ...th, textAlign: "right" }}>Bundles</th>
            <th style={{ ...th, textAlign: "right" }}>SQLs</th>
            <th style={{ ...th, textAlign: "right" }}>Contacted</th>
          </tr></thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.ownerId} style={{ background: t.isMe ? C.cardAlt : undefined }}>
                <td style={{ ...td, fontWeight: t.isMe ? 700 : 400, color: t.isMe ? C.sageLight : C.sage }}>{t.name}{t.isMe && " (me)"}</td>
                <td style={num}>{money(t.quota.total)}</td>
                <td style={num}>{money(t.signedGp)}</td>
                <td style={num}>{t.pipeline.ua.deals ? <>{money(t.pipeline.ua.weighted)} <span style={{ color: C.muted }}>({t.pipeline.ua.deals})</span></> : "—"}</td>
                <td style={num}>{t.pipeline.indirect.deals ? <>{money(t.pipeline.indirect.weighted)} <span style={{ color: C.muted }}>({t.pipeline.indirect.deals})</span></> : "—"}</td>
                <td style={num}>{t.pipeline.direct.deals ? <>{money(t.pipeline.direct.weighted)} <span style={{ color: C.muted }}>({t.pipeline.direct.deals})</span></> : "—"}</td>
                <td style={num}><Pill tone={t.coverage >= 1 ? "green" : t.coverage >= 0.5 ? "amber" : "red"}>{pct(t.coverage)}</Pill></td>
                <td style={num}>{t.quota.ua_bundles ? `${t.uaBundles} / ${t.quota.ua_bundles}` : "—"}</td>
                <td style={num}>{t.sqls}</td>
                <td style={num}>{t.contacted}</td>
              </tr>
            ))}
            <tr>
              <td style={{ ...td, fontWeight: 700, color: C.sageLight }}>Team</td>
              <td style={num}>{money(sum((t) => t.quota.total))}</td>
              <td style={num}>{money(teamTotals.signedGp)}</td>
              <td style={num}>{money(teamTotals.weighted.ua)}</td>
              <td style={num}>{money(teamTotals.weighted.indirect)}</td>
              <td style={num}>{money(teamTotals.weighted.direct)}</td>
              <td style={num}>{pct((teamTotals.signedGp + teamTotals.weighted.ua + teamTotals.weighted.indirect + teamTotals.weighted.direct) / teamTarget.total)}</td>
              <td style={num}>{teamTotals.uaBundles} / {teamTarget.uaBundles}</td>
              <td style={num}>{teamTotals.sqls} / {teamTarget.sqls}</td>
              <td style={num}>{teamTotals.contacted} / {teamTarget.customersContacted}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </Panel>
  )
}
