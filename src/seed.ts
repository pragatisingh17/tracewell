import { addDays, cents, NOW, termsDays, WINDOW_START } from "./format";
import type { Activity, Line, OrderCase, Scenario, Segment, Terms, TraceEvent } from "./types";

const DAY = 86_400_000;
const HOUR = 3_600_000;

interface Account {
  id: string;
  name: string;
  segment: Segment;
  region: "Northeast" | "Midwest" | "South" | "West";
  terms: Terms;
}

const ACCOUNTS: Account[] = [
  { id: "C-014", name: "Helios Rail", segment: "Enterprise", region: "Midwest", terms: "Net 45" },
  { id: "C-022", name: "North Atlantic Foods", segment: "Enterprise", region: "Northeast", terms: "Net 30" },
  { id: "C-031", name: "Kite Municipal", segment: "Enterprise", region: "West", terms: "Net 45" },
  { id: "C-108", name: "Vellum Paper Co.", segment: "Mid-market", region: "Northeast", terms: "Net 30" },
  { id: "C-116", name: "Brightline Clinics", segment: "Mid-market", region: "South", terms: "Net 30" },
  { id: "C-124", name: "Sable Logistics", segment: "Mid-market", region: "Midwest", terms: "Net 30" },
  { id: "C-141", name: "Copper & Pine", segment: "Mid-market", region: "West", terms: "Net 15" },
  { id: "C-155", name: "Ardent Energy", segment: "Enterprise", region: "South", terms: "Net 45" },
  { id: "C-203", name: "Fieldnote Labs", segment: "SMB", region: "West", terms: "Net 15" },
  { id: "C-218", name: "Marlowe Hotels", segment: "Mid-market", region: "Northeast", terms: "Net 30" },
  { id: "C-227", name: "Isthmus Water", segment: "SMB", region: "Midwest", terms: "Net 15" },
  { id: "C-240", name: "Redbird Aviation", segment: "Enterprise", region: "South", terms: "Net 30" },
];

const PRODUCTS: Line[] = [
  { sku: "BRG-6204", name: "Deep-groove bearing 6204", qty: 1, price: 18.4 },
  { sku: "VLV-214", name: "Stainless ball valve 2 in", qty: 1, price: 86 },
  { sku: "SNS-88", name: "Pressure sensor 0–10 bar", qty: 1, price: 142 },
  { sku: "CBL-12", name: "Tray cable 12 AWG", qty: 1, price: 2.35 },
  { sku: "MTR-3HP", name: "TEFC motor 3 HP", qty: 1, price: 640 },
  { sku: "FLT-20", name: "Hydraulic filter element", qty: 1, price: 34 },
  { sku: "GSK-NBR", name: "NBR gasket kit", qty: 1, price: 12.5 },
  { sku: "PLC-IO", name: "16-point I/O slice", qty: 1, price: 210 },
  { sku: "BEL-A42", name: "Wedge belt A42", qty: 1, price: 9.75 },
  { sku: "PMP-25", name: "Centrifugal pump 25 mm", qty: 1, price: 890 },
];

const CREW: Record<Activity, readonly string[]> = {
  "Order Received": ["Mina Alvarez", "Chris Adelayo"],
  "Credit Review": ["Priya Shah"],
  "Credit Hold": ["Priya Shah"],
  "Credit Released": ["Priya Shah"],
  Allocation: ["Allocator"],
  Pick: ["Marco Silva", "Elena Voss"],
  Pack: ["Elena Voss", "Marco Silva"],
  "Goods Issue": ["Marco Silva"],
  Shipment: ["Lane Freight"],
  "Invoice Issued": ["Jordan Blake"],
  "Invoice Dispatched": ["Billing bot"],
  "Payment Received": ["Lockbox"],
  "Short Payment": ["Sam Okonkwo"],
  "Cash Applied": ["Sam Okonkwo"],
  "Dispute Opened": ["Riley Park"],
  "Dispute Resolved": ["Riley Park"],
  "Return Requested": ["Customer"],
  "RMA Issued": ["Riley Park"],
  "Goods Received": ["Elena Voss"],
  "Credit Memo": ["Jordan Blake"],
  "Write-off": ["Sam Okonkwo"],
  Closed: ["Billing bot"],
};

const WEIGHTS: [Scenario, number][] = [
  ["clean", 28],
  ["current", 8],
  ["overdue", 7],
  ["credit_hold", 5],
  ["late_ship", 5],
  ["short_pay", 5],
  ["dispute", 4],
  ["return", 5],
  ["bill_before_ship", 3],
  ["skip_credit", 3],
  ["rework", 3],
  ["split_ship", 3],
  ["unapplied", 3],
  ["writeoff", 2],
];

interface Draft {
  activity: Activity;
  hours: number;
  note?: string;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gap(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

function pick<T>(rng: () => number, list: readonly T[]): T {
  return list[Math.floor(rng() * list.length)];
}

function shuffle<T>(rng: () => number, list: T[]): T[] {
  const copy = [...list];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(rng() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

function makeLines(rng: () => number, segment: Segment): Line[] {
  const count = 1 + Math.floor(rng() * 3);
  const pool = [...PRODUCTS];
  const scale = segment === "Enterprise" ? 4 + Math.floor(rng() * 6) : segment === "Mid-market" ? 2 + Math.floor(rng() * 3) : 1;
  const lines: Line[] = [];
  for (let index = 0; index < count; index += 1) {
    const choice = pool.splice(Math.floor(rng() * pool.length), 1)[0];
    const base = choice.price > 400 ? 1 + Math.floor(rng() * 3) : 2 + Math.floor(rng() * 14);
    lines.push({ sku: choice.sku, name: choice.name, qty: base * scale, price: choice.price });
  }
  return lines;
}

function promiseDays(scenario: Scenario): number {
  if (scenario === "late_ship") return 3;
  if (scenario === "credit_hold") return 10;
  if (scenario === "rework") return 8;
  return 6;
}

function leadDays(scenario: Scenario, terms: number): number {
  const base = terms * 1.05 + 16;
  if (scenario === "return") return base + 12;
  if (scenario === "credit_hold" || scenario === "late_ship") return base + 4;
  return base;
}

function pickStart(rng: () => number, scenario: Scenario, terms: number): number {
  if (scenario === "current") return NOW - (5 + rng() * 8) * DAY;
  if (scenario === "overdue") return WINDOW_START + rng() * 18 * DAY;
  if (scenario === "clean") return WINDOW_START + rng() * (NOW - WINDOW_START - 2 * DAY);
  const latest = NOW - leadDays(scenario, terms) * DAY;
  const span = Math.max(DAY, latest - WINDOW_START);
  return WINDOW_START + rng() * span * 0.9;
}

function pushFront(drafts: Draft[], rng: () => number, scenario: Scenario) {
  drafts.push({ activity: "Order Received", hours: 0 });
  if (scenario !== "skip_credit") {
    drafts.push({ activity: "Credit Review", hours: gap(rng, 2, 14) });
  }
  if (scenario === "credit_hold") {
    drafts.push({
      activity: "Credit Hold",
      hours: gap(rng, 1, 4),
      note: "Open invoices put the account over its limit",
    });
    drafts.push({
      activity: "Credit Released",
      hours: gap(rng, 30, 88),
      note: "Controller approved a one-time release",
    });
  }
  drafts.push({ activity: "Allocation", hours: gap(rng, 2, 12) });
  drafts.push({
    activity: "Pick",
    hours: scenario === "late_ship" ? gap(rng, 68, 104) : gap(rng, 4, 18),
    note: scenario === "late_ship" ? "Waiting on a transfer from the Columbus cage" : undefined,
  });
  if (scenario === "rework") {
    drafts.push({ activity: "Allocation", hours: gap(rng, 2, 8), note: "Short pick — primary bin empty" });
    drafts.push({ activity: "Pick", hours: gap(rng, 8, 18), note: "Second pick after replenishment" });
  }
  drafts.push({ activity: "Pack", hours: gap(rng, 1, 7) });
}

function pushShip(drafts: Draft[], rng: () => number, scenario: Scenario) {
  drafts.push({ activity: "Goods Issue", hours: gap(rng, 1, 5) });
  drafts.push({
    activity: "Shipment",
    hours: gap(rng, 4, 16),
    note: scenario === "split_ship" ? "Partial quantity — remainder backordered" : undefined,
  });
  if (scenario === "split_ship") {
    drafts.push({ activity: "Shipment", hours: gap(rng, 28, 64), note: "Backorder left the dock" });
  }
}

function pushInvoice(drafts: Draft[], rng: () => number, note?: string) {
  drafts.push({ activity: "Invoice Issued", hours: gap(rng, 2, 16), note });
  drafts.push({ activity: "Invoice Dispatched", hours: gap(rng, 0.4, 2.5) });
}

function pushCash(drafts: Draft[], rng: () => number, terms: number, kind: "full" | "short" | "unapplied" | "writeoff") {
  drafts.push({
    activity: "Payment Received",
    hours: terms * 24 * gap(rng, 0.42, 0.82),
    note: kind === "short" ? "Remittance did not match the invoice" : undefined,
  });
  if (kind === "short") {
    drafts.push({ activity: "Short Payment", hours: gap(rng, 1, 5), note: "Deduction claimed for freight" });
    drafts.push({ activity: "Cash Applied", hours: gap(rng, 3, 12), note: "Applied the amount received. The deduction is still open." });
    return;
  }
  if (kind === "unapplied") return;
  drafts.push({ activity: "Cash Applied", hours: gap(rng, 3, 16) });
  if (kind === "writeoff") {
    drafts.push({
      activity: "Write-off",
      hours: gap(rng, 2, 8),
      note: "Residual under the materiality line, cleared by the controller",
    });
  }
  drafts.push({ activity: "Closed", hours: gap(rng, 1, 5) });
}

function plan(scenario: Scenario, rng: () => number, terms: number, returnIndex: number, disputeIndex: number): Draft[] {
  const drafts: Draft[] = [];
  pushFront(drafts, rng, scenario);

  if (scenario === "bill_before_ship") {
    pushInvoice(drafts, rng, "Invoiced from the sales order, before the dock confirmed issue");
    pushShip(drafts, rng, scenario);
    pushCash(drafts, rng, terms, "full");
    return drafts;
  }

  pushShip(drafts, rng, scenario);
  pushInvoice(drafts, rng);

  if (scenario === "return") {
    drafts.push({
      activity: "Return Requested",
      hours: gap(rng, 30, 72),
      note: "Buyer received the wrong gasket specification",
    });
    if (returnIndex > 2) {
      drafts.push({ activity: "RMA Issued", hours: gap(rng, 4, 16) });
      drafts.push({ activity: "Goods Received", hours: gap(rng, 24, 60) });
      drafts.push({ activity: "Credit Memo", hours: gap(rng, 4, 14), note: "Credit for the returned gasket kit" });
    }
  }

  if (scenario === "dispute") {
    drafts.push({
      activity: "Dispute Opened",
      hours: gap(rng, 10, 30),
      note: "Buyer says the motor line does not match the October price schedule",
    });
    if (disputeIndex > 2) {
      drafts.push({
        activity: "Dispute Resolved",
        hours: gap(rng, 18, 40),
        note: "Price matched back to the contract schedule",
      });
      pushCash(drafts, rng, terms, "full");
    }
    return drafts;
  }

  if (scenario === "current" || scenario === "overdue") return drafts;
  if (scenario === "short_pay") {
    pushCash(drafts, rng, terms, "short");
    return drafts;
  }
  if (scenario === "unapplied") {
    pushCash(drafts, rng, terms, "unapplied");
    return drafts;
  }
  if (scenario === "writeoff") {
    pushCash(drafts, rng, terms, "writeoff");
    return drafts;
  }
  pushCash(drafts, rng, terms, "full");
  return drafts;
}

function materialize(drafts: Draft[], t0: number, caseId: string, rng: () => number, stopAtNow: boolean): TraceEvent[] {
  const events: TraceEvent[] = [];
  let cursor = t0;
  for (const draft of drafts) {
    const next = cursor + draft.hours * HOUR;
    if (stopAtNow && draft.hours > 0 && next > NOW) break;
    cursor = next;
    events.push({
      caseId,
      activity: draft.activity,
      timestamp: new Date(cursor).toISOString(),
      resource: pick(rng, CREW[draft.activity]),
      note: draft.note,
    });
  }
  return events;
}

function buildLedger(): OrderCase[] {
  const rng = mulberry32(20261017);
  const bag = WEIGHTS.flatMap(([scenario, count]) => Array.from({ length: count }, () => scenario));
  const scenarios = shuffle(rng, bag);
  let returns = 0;
  let disputes = 0;

  return scenarios.map((scenario, index) => {
    const account = pick(rng, ACCOUNTS);
    const terms = termsDays(account.terms);
    const lines = makeLines(rng, account.segment);
    const amount = cents(lines.reduce((sum, line) => sum + line.qty * line.price, 0));
    const t0 = pickStart(rng, scenario, terms);
    if (scenario === "return") returns += 1;
    if (scenario === "dispute") disputes += 1;
    const drafts = plan(scenario, rng, terms, returns, disputes);
    const id = `SO-${10421 + index}`;
    const stopAtNow = scenario === "clean" || scenario === "current";
    const events = materialize(drafts, t0, id, rng, stopAtNow);
    const has = (activity: Activity) => events.some((event) => event.activity === activity);
    const creditAmt = has("Credit Memo") ? cents(amount * gap(rng, 0.08, 0.22)) : 0;
    let paid = 0;
    if (has("Payment Received")) {
      if (scenario === "short_pay") paid = cents(amount * gap(rng, 0.74, 0.9));
      else if (scenario === "writeoff") paid = cents(amount * gap(rng, 0.62, 0.86));
      else paid = cents(amount - creditAmt);
    }
    const writeOff = has("Write-off") ? cents(Math.max(0, amount - paid - creditAmt)) : 0;
    const payEvent = events.find((event) => event.activity === "Payment Received");
    const creditEvent = events.find((event) => event.activity === "Credit Memo");
    const applied = has("Cash Applied");

    return {
      id,
      customerId: account.id,
      customer: account.name,
      segment: account.segment,
      region: account.region,
      terms: account.terms,
      lines,
      amount,
      promisedShip: addDays(t0, promiseDays(scenario)),
      invoiceId: `INV-${77110 + index}`,
      scenario,
      events,
      payments: payEvent
        ? [{ id: `PMT-${91020 + index}`, date: payEvent.timestamp, amount: paid, applied }]
        : [],
      credits: creditEvent
        ? [{ id: `CM-${3310 + index}`, date: creditEvent.timestamp, amount: creditAmt, reason: creditEvent.note ?? "Return" }]
        : [],
      writeOff,
    };
  });
}

export const CASES: OrderCase[] = buildLedger();
