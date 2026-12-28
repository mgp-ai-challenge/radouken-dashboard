// Sales plan: pipeline structure (here) + quotas, targets and checkpoints (local file).
//
// Quotas, targets, rep names and the plan link are NOT committed: this repo is public.
// They're read at runtime from data/sales-plan.local.json (git-ignored). To set up,
// copy data/sales-plan.example.json to data/sales-plan.local.json and fill it in.
// Everything else on the sales page (signed, pipeline, SQLs, contacts) is live from HubSpot.
import { readFile } from "node:fs/promises"
import path from "node:path"

export type Line = "ua" | "indirect" | "direct"
export type Segment = "gaming" | "non_gaming"

export const UA_DEFAULT_AMOUNT = 125_000 // UA bundles with no amount count at $125k

export type Quota = {
  indirect_non_gaming: number
  indirect_gaming: number
  direct_non_gaming: number
  direct_gaming: number
  ua_bundles: number
  ua_gp: number
  total: number
}

export type SalesPlan = {
  plan: { version: string; url: string; quarter: { label: string; start: string; end: string } }
  teamTarget: { total: number; indirect: number; direct: number; ua: number; uaBundles: number; sqls: number; customersContacted: number }
  team: Array<{ name: string; ownerId: string; quota: Quota }>
  me: {
    ownerId: string
    targets: { sqls: number; customersContacted: number }
    checkpoints: Array<{ date: string; uaBundles: number; sqls: number; customersContacted: number }>
  }
}

export const SALES_PLAN_FILE = "data/sales-plan.local.json"

/** Reads the local plan file on each call, so edits show up without a restart. */
export async function loadSalesPlan(): Promise<SalesPlan> {
  let raw: string
  try {
    raw = await readFile(path.join(process.cwd(), SALES_PLAN_FILE), "utf8")
  } catch {
    throw new Error(`Sales plan not found: copy data/sales-plan.example.json to ${SALES_PLAN_FILE} and fill in quotas and targets`)
  }
  const plan = JSON.parse(raw) as SalesPlan
  if (!plan.me?.ownerId || !Array.isArray(plan.team) || !plan.team.some((t) => t.ownerId === plan.me.ownerId)) {
    throw new Error(`${SALES_PLAN_FILE}: "me.ownerId" must match one of the "team" entries`)
  }
  return plan
}

// ─── Pipeline stages ──────────────────────────────────────────────────────────
// Stage IDs are unique across pipelines, so a stage ID alone tells us the line.
//   early   = before SQL (Lead → Sales Prospecting)
//   sqlPlus = SQL up to just before Signed: the "open pipeline SQL+" in the plan
//   signed  = the stage whose entry date counts as "signed this quarter"
//   outreachStage = "Started Outreach": entering it counts as a customer contacted
export const PIPELINES: Record<Line, { id: string; outreachStage: string; sqlStage: string; signedStage: string; early: string[]; sqlPlus: string[] }> = {
  ua: {
    id: "145970019",
    outreachStage: "1422061184",
    sqlStage: "1193765902",
    signedStage: "1193765907",
    early: ["1193765901", "1452908597", "1412577578", "1422061184", "1213426007"],
    sqlPlus: ["1193765902", "1193765903", "1193765904", "1193765905", "1193765906"],
  },
  indirect: {
    id: "961280",
    outreachStage: "1422061987",
    sqlStage: "1574904",
    signedStage: "961285",
    early: ["1278450782", "1343040315", "1157536", "1422061987", "1855526"],
    sqlPlus: ["1574904", "961283", "1295831362", "961284"],
  },
  direct: {
    id: "918902413",
    outreachStage: "1422061183",
    sqlStage: "1403129017",
    signedStage: "1403129091",
    early: ["1403129013", "1403129015", "1422061183", "1403129016"],
    sqlPlus: ["1403129017", "1403129088", "1403129089", "1403129090"],
  },
}

export const STAGE_LABELS: Record<string, string> = {
  // UA
  "1193765901": "Lead", "1452908597": "App2Web", "1412577578": "Marketing Qualified Lead",
  "1422061184": "Started Outreach", "1213426007": "Sales Prospecting", "1193765902": "Sales Qualified Lead",
  "1193765903": "Sales Proposal", "1193765904": "Request Approval", "1193765905": "Approved to Go Live",
  "1193765906": "Legal Review", "1193765907": "Signed / Ready to Onboard",
  // Indirect
  "1278450782": "Lead", "1343040315": "Lead with Peer SDK", "1157536": "Marketing Qualified Lead",
  "1422061987": "Started Outreach", "1855526": "Sales Prospecting", "1574904": "Sales Qualified Lead",
  "961283": "Sales Proposal", "1295831362": "Internal Review and Approval", "961284": "MSA Shared with Customer",
  "961285": "Signed",
  // Direct
  "1403129013": "Lead", "1403129015": "Marketing Qualified Lead", "1422061183": "Started Outreach",
  "1403129016": "Sales Prospecting", "1403129017": "Sales Qualified Lead", "1403129088": "Sales Proposal",
  "1403129089": "Internal Review and Approval", "1403129090": "MSA Shared with Customer", "1403129091": "Signed",
}

export function lineOfStage(stageId: string): Line | null {
  for (const [line, p] of Object.entries(PIPELINES) as Array<[Line, (typeof PIPELINES)[Line]]>) {
    if (p.early.includes(stageId) || p.sqlPlus.includes(stageId) || p.signedStage === stageId) return line
  }
  return null
}

/** HubSpot deal property gaming_or_non_gaming is "true" for Gaming, "false" for Non-Gaming. */
export function segmentOf(gamingFlag: string | null | undefined): Segment | null {
  if (gamingFlag === "true") return "gaming"
  if (gamingFlag === "false") return "non_gaming"
  return null
}
