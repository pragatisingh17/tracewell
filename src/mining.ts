import { cents, formatHours, median, termsDays, WEEK_COUNT, WINDOW_START, csvEscape } from "./format";
import type {
  Activity,
  Conformance,
  Exception,
  OrderCase,
  Segment,
  Severity,
  Status,
  StepState,
} from "./types";

export const MODEL: Activity[] = [
  "Order Received",
  "Credit Review",
  "Allocation",
  "Pick",
  "Pack",
  "Goods Issue",
  "Shipment",
  "Invoice Issued",
  "Invoice Dispatched",
  "Payment Received",
  "Cash Applied",
  "Closed",
];

const CONTROLS: [Activity, Activity][] = [
  ["Credit Review", "Allocation"],
  ["Allocation", "Pick"],
  ["Pick", "Pack"],
  ["Pack", "Goods Issue"],
  ["Goods Issue", "Shipment"],
  ["Goods Issue", "Invoice Issued"],
  ["Shipment", "Invoice Issued"],
  ["Invoice Issued", "Invoice Dispatched"],
  ["Invoice Dispatched", "Payment Received"],
  ["Payment Received", "Cash Applied"],
  ["Cash Applied", "Closed"],
];

const ALLOW_REPEAT = new Set<Activity>(["Shipment"]);

const HOUR = 3_600_000;
const DAY = 86_400_000;
const WEEK = 7 * DAY;

export interface GraphEdge {
  from: Activity;
  to: Activity;
  count: number;
  medianHours: number;
}

export interface GraphNode {
  activity: Activity;
  count: number;
}

export interface ProcessGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface Variant {
  id: string;
  activities: Activity[];
  count: number;
  share: number;
  caseIds: string[];
  medianCycleHours: number | null;
  medianFitness: number;
}

export interface ScoredCase extends OrderCase {
  conformance: Conformance;
  exceptions: Exception[];
  status: Status;
  cycleHours: number | null;
  onTime: boolean | null;
  balance: number;
  unappliedCash: number;
}

export interface Kpis {
  orders: number;
  straightThrough: number;
  straightThroughCount: number;
  closed: number;
  medianCycleHours: number | null;
  openAr: number;
  onTimeShip: number | null;
  openExceptions: number;
  unapplied: number;
  bottlenecks: GraphEdge[];
  exceptionMix: { type: string; label: string; count: number; severity: Severity }[];
  segmentCycle: { segment: Segment; medianHours: number | null; count: number }[];
  weekly: number[];
  aging: { label: string; amount: number; count: number }[];
}

export interface Report {
  cases: ScoredCase[];
  graph: ProcessGraph;
  variants: Variant[];
  kpis: Kpis;
}

function firstIndex(activities: Activity[]): Map<Activity, number> {
  const found = new Map<Activity, number>();
  activities.forEach((activity, index) => {
    if (!found.has(activity)) found.set(activity, index);
  });
  return found;
}

export function conformance(activities: Activity[]): Conformance {
  const seen = firstIndex(activities);
  const counts = new Map<Activity, number>();
  for (const activity of activities) counts.set(activity, (counts.get(activity) ?? 0) + 1);

  const aheadOf = new Map<Activity, Activity>();
  for (const [before, after] of CONTROLS) {
    const beforeAt = seen.get(before);
    const afterAt = seen.get(after);
    if (beforeAt == null || afterAt == null) continue;
    if (beforeAt > afterAt && !aheadOf.has(after)) aheadOf.set(after, before);
  }

  const steps = MODEL.map((activity, index) => {
    const happened = seen.has(activity);
    const later = MODEL.slice(index + 1).some((next) => seen.has(next));
    let state: StepState;
    if (!happened) state = later ? "missing" : "pending";
    else if (aheadOf.has(activity)) state = "ahead";
    else if ((counts.get(activity) ?? 0) > 1 && !ALLOW_REPEAT.has(activity)) state = "rework";
    else state = "met";
    return { activity, state };
  });

  const notes: string[] = [];
  let penalty = 0;
  for (const step of steps) {
    if (step.state === "missing") {
      penalty += 0.1;
      notes.push(`${step.activity} never happened`);
    } else if (step.state === "ahead") {
      penalty += 0.12;
      notes.push(`${step.activity} ran ahead of ${aheadOf.get(step.activity)}`);
    } else if (step.state === "rework") {
      penalty += 0.08;
      notes.push(`${step.activity} was repeated`);
    }
  }

  return {
    fitness: Math.max(0, Math.round((1 - penalty) * 100) / 100),
    notes,
    steps,
  };
}

export function openBalance(order: OrderCase): number {
  if (!order.events.some((event) => event.activity === "Invoice Issued")) return 0;
  const applied = order.payments.filter((payment) => payment.applied).reduce((sum, payment) => sum + payment.amount, 0);
  const credited = order.credits.reduce((sum, credit) => sum + credit.amount, 0);
  return cents(Math.max(0, order.amount - applied - credited - order.writeOff));
}

export function unappliedAmount(order: OrderCase): number {
  return cents(order.payments.filter((payment) => !payment.applied).reduce((sum, payment) => sum + payment.amount, 0));
}

function at(order: OrderCase, activity: Activity): string | undefined {
  return order.events.find((event) => event.activity === activity)?.timestamp;
}

function countOf(order: OrderCase, activity: Activity): number {
  return order.events.filter((event) => event.activity === activity).length;
}

export function deriveStatus(order: OrderCase): Status {
  const names = new Set(order.events.map((event) => event.activity));
  if (names.has("Closed")) return "Closed";
  if (names.has("Dispute Opened") && !names.has("Dispute Resolved")) return "Disputed";
  if (names.has("Credit Hold") && !names.has("Credit Released")) return "Credit hold";
  if (names.has("Return Requested") && !names.has("Credit Memo")) return "Returning";
  if (names.has("Short Payment") && openBalance(order) > 1) return "Short paid";
  if (names.has("Payment Received") && !names.has("Cash Applied")) return "Unapplied cash";
  if (names.has("Invoice Issued") && !names.has("Payment Received")) return "Awaiting cash";
  return "In fulfillment";
}

function exception(
  order: OrderCase,
  type: string,
  label: string,
  severity: Severity,
  detail: string,
  impact: number,
  owner: string,
  action: string,
  openedAt: string,
): Exception {
  return {
    id: `${order.id}:${type}`,
    caseId: order.id,
    type,
    label,
    severity,
    detail,
    impact: cents(impact),
    owner,
    action,
    openedAt,
  };
}

export function deriveExceptions(order: OrderCase, now: number): Exception[] {
  const found: Exception[] = [];
  const balance = openBalance(order);
  const held = at(order, "Credit Hold");
  const released = at(order, "Credit Released");
  if (held) {
    const until = released ? Date.parse(released) : now;
    const hours = (until - Date.parse(held)) / HOUR;
    if (hours > 24) {
      found.push(
        exception(
          order,
          "credit-hold",
          "Credit hold aging",
          hours > 72 ? "critical" : "high",
          released
            ? `The account sat on hold for ${formatHours(hours)} before Priya released it.`
            : `The account has been on hold for ${formatHours(hours)} and has not been released.`,
          order.amount,
          "Priya Shah",
          "Ask credit for a release, or take a deposit and re-date the promise.",
          held,
        ),
      );
    }
  }

  if (!at(order, "Credit Review") && at(order, "Allocation")) {
    const keyedBy = order.events[0]?.resource ?? "the desk";
    found.push(
      exception(
        order,
        "maverick",
        "Maverick release",
        "high",
        `${keyedBy} moved the order to allocation without a credit review.`,
        order.amount,
        keyedBy,
        "Record who waived credit, and why, before the order ships.",
        at(order, "Allocation") ?? order.events[0].timestamp,
      ),
    );
  }

  const invoicedAt = at(order, "Invoice Issued");
  const issuedAt = at(order, "Goods Issue");
  if (invoicedAt && issuedAt && Date.parse(invoicedAt) < Date.parse(issuedAt)) {
    found.push(
      exception(
        order,
        "bill-before-ship",
        "Billed before shipment",
        "critical",
        `Invoice ${order.invoiceId} was raised before goods issue. Revenue is ahead of the dock.`,
        order.amount,
        "Jordan Blake",
        "Hold the invoice until goods issue posts, then re-date it.",
        invoicedAt,
      ),
    );
  }

  const shippedAt = at(order, "Shipment");
  if (shippedAt && Date.parse(shippedAt) > Date.parse(order.promisedShip)) {
    const lateHours = (Date.parse(shippedAt) - Date.parse(order.promisedShip)) / HOUR;
    found.push(
      exception(
        order,
        "missed-promise",
        "Missed promise date",
        lateHours > 72 ? "high" : "medium",
        `Shipped ${formatHours(lateHours)} after the date the buyer was given.`,
        order.amount,
        "Marco Silva",
        "Tell the buyer the new date and reset the promise on the order.",
        shippedAt,
      ),
    );
  }

  if (countOf(order, "Pick") > 1) {
    found.push(
      exception(
        order,
        "rework",
        "Warehouse rework",
        "medium",
        "The order was picked twice. The first pass came up short.",
        cents(order.amount * 0.04),
        "Marco Silva",
        "Check the primary bin and the replenishment signal for that SKU.",
        order.events.filter((event) => event.activity === "Pick")[1]?.timestamp ?? order.events[0].timestamp,
      ),
    );
  }

  if (countOf(order, "Shipment") > 1) {
    found.push(
      exception(
        order,
        "split",
        "Split delivery",
        "low",
        "The order left the dock in two shipments. The buyer was invoiced once.",
        order.amount,
        "Marco Silva",
        "Confirm the backorder closed, or amend the invoice if a line was cancelled.",
        order.events.filter((event) => event.activity === "Shipment")[1].timestamp,
      ),
    );
  }

  if (at(order, "Return Requested") && !at(order, "RMA Issued")) {
    found.push(
      exception(
        order,
        "return-no-rma",
        "Return without an RMA",
        "high",
        "The buyer sent goods back and no return authorization was issued.",
        cents(order.amount * 0.15),
        "Riley Park",
        "Issue an RMA before the warehouse accepts the freight.",
        at(order, "Return Requested") ?? order.events[0].timestamp,
      ),
    );
  }

  const loose = unappliedAmount(order);
  if (loose > 1) {
    found.push(
      exception(
        order,
        "unapplied",
        "Unapplied cash",
        "high",
        `${formatMoneyPlain(loose)} landed in the lockbox and was never applied to ${order.invoiceId}. The invoice still looks open.`,
        loose,
        "Sam Okonkwo",
        `Apply the receipt to ${order.invoiceId} before the next dunning run.`,
        at(order, "Payment Received") ?? order.events[0].timestamp,
      ),
    );
  }

  if (order.payments.some((payment) => payment.applied) && balance > 1 && at(order, "Short Payment")) {
    found.push(
      exception(
        order,
        "short-pay",
        "Short payment",
        "high",
        `${order.customer} left ${formatMoneyPlain(balance)} open and claimed a deduction.`,
        balance,
        "Sam Okonkwo",
        "Match the deduction to a claim, or call the buyer and reject it.",
        at(order, "Short Payment") ?? order.events[0].timestamp,
      ),
    );
  }

  if (order.writeOff > 1) {
    found.push(
      exception(
        order,
        "write-off",
        "Residual written off",
        "medium",
        `${formatMoneyPlain(order.writeOff)} was written off to clear ${order.invoiceId}.`,
        order.writeOff,
        "Sam Okonkwo",
        "Leave it posted. Pull it into the month-end leakage review.",
        at(order, "Write-off") ?? order.events[0].timestamp,
      ),
    );
  }

  const disputed = at(order, "Dispute Opened");
  const resolved = at(order, "Dispute Resolved");
  if (disputed && !resolved) {
    found.push(
      exception(
        order,
        "dispute",
        "Open price dispute",
        "critical",
        "The buyer rejected the invoice price. Dunning should already be frozen.",
        balance > 1 ? balance : order.amount,
        "Riley Park",
        "Send the contract price schedule and keep collections off this invoice.",
        disputed,
      ),
    );
  }

  if (invoicedAt && balance > 1 && !(disputed && !resolved)) {
    const ageDays = (now - Date.parse(invoicedAt)) / DAY;
    const limit = termsDays(order.terms) + 3;
    if (ageDays > limit) {
      found.push(
        exception(
          order,
          "overdue",
          "Overdue receivable",
          ageDays > limit + 21 ? "critical" : "high",
          `${order.invoiceId} is ${Math.floor(ageDays)} days from invoice against ${order.terms}. ${formatMoneyPlain(balance)} is still open.`,
          balance,
          "Sam Okonkwo",
          "Collector call. Do it before another statement goes out.",
          invoicedAt,
        ),
      );
    }
  }

  const rank: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
  return found.sort((a, b) => rank[a.severity] - rank[b.severity] || b.impact - a.impact);
}

function formatMoneyPlain(n: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: n < 100 ? 2 : 0,
  }).format(n);
}

export function scoreCase(order: OrderCase, now: number): ScoredCase {
  const started = Date.parse(order.events[0].timestamp);
  const closed = at(order, "Closed");
  const shipped = at(order, "Shipment");
  return {
    ...order,
    conformance: conformance(order.events.map((event) => event.activity)),
    exceptions: deriveExceptions(order, now),
    status: deriveStatus(order),
    cycleHours: closed ? (Date.parse(closed) - started) / HOUR : null,
    onTime: shipped ? Date.parse(shipped) <= Date.parse(order.promisedShip) : null,
    balance: openBalance(order),
    unappliedCash: unappliedAmount(order),
  };
}

export function directlyFollows(orders: OrderCase[]): ProcessGraph {
  const nodeCount = new Map<Activity, number>();
  const waits = new Map<string, number[]>();
  for (const order of orders) {
    const seen = new Set<Activity>();
    order.events.forEach((event, index) => {
      if (!seen.has(event.activity)) {
        nodeCount.set(event.activity, (nodeCount.get(event.activity) ?? 0) + 1);
        seen.add(event.activity);
      }
      if (index === 0) return;
      const prev = order.events[index - 1];
      const key = `${prev.activity}\u0000${event.activity}`;
      const list = waits.get(key) ?? [];
      list.push((Date.parse(event.timestamp) - Date.parse(prev.timestamp)) / HOUR);
      waits.set(key, list);
    });
  }

  const nodes = [...nodeCount.entries()]
    .map(([activity, count]) => ({ activity, count }))
    .sort((a, b) => b.count - a.count);
  const edges = [...waits.entries()].map(([key, samples]) => {
    const [from, to] = key.split("\u0000") as [Activity, Activity];
    return { from, to, count: samples.length, medianHours: median(samples) ?? 0 };
  });
  edges.sort((a, b) => b.count - a.count);
  return { nodes, edges };
}

export function buildVariants(cases: ScoredCase[]): Variant[] {
  const groups = new Map<string, ScoredCase[]>();
  for (const order of cases) {
    const id = order.events.map((event) => event.activity).join(" → ");
    const list = groups.get(id) ?? [];
    list.push(order);
    groups.set(id, list);
  }
  const variants = [...groups.entries()].map(([id, list]) => ({
    id,
    activities: list[0].events.map((event) => event.activity),
    count: list.length,
    share: list.length / cases.length,
    caseIds: list.map((order) => order.id),
    medianCycleHours: median(list.map((order) => order.cycleHours).filter((hours): hours is number => hours != null)),
    medianFitness: median(list.map((order) => order.conformance.fitness)) ?? 0,
  }));
  variants.sort((a, b) => b.count - a.count || b.medianFitness - a.medianFitness);
  return variants;
}

export function analyze(orders: OrderCase[], now: number): Report {
  const cases = orders.map((order) => scoreCase(order, now));
  const graph = directlyFollows(orders);
  const variants = buildVariants(cases);
  const closed = cases.filter((order) => order.status === "Closed");
  const straight = closed.filter((order) => order.conformance.fitness === 1 && order.exceptions.length === 0);
  const shipped = cases.filter((order) => order.onTime != null);
  const onTime = shipped.filter((order) => order.onTime).length;
  const weekly = Array.from({ length: WEEK_COUNT }, () => 0);
  for (const order of cases) {
    const index = Math.floor((Date.parse(order.events[0].timestamp) - WINDOW_START) / WEEK);
    if (index >= 0 && index < WEEK_COUNT) weekly[index] += 1;
  }

  const aging = [
    { label: "0–30 days", amount: 0, count: 0 },
    { label: "31–60", amount: 0, count: 0 },
    { label: "61–90", amount: 0, count: 0 },
    { label: "90+", amount: 0, count: 0 },
  ];
  for (const order of cases) {
    if (order.balance <= 1) continue;
    const invoicedAt = at(order, "Invoice Issued");
    if (!invoicedAt) continue;
    const age = (now - Date.parse(invoicedAt)) / DAY;
    const bucket = age <= 30 ? 0 : age <= 60 ? 1 : age <= 90 ? 2 : 3;
    aging[bucket].amount = cents(aging[bucket].amount + order.balance);
    aging[bucket].count += 1;
  }

  const mix = new Map<string, { type: string; label: string; count: number; severity: Severity }>();
  for (const order of cases) {
    for (const item of order.exceptions) {
      const current = mix.get(item.type) ?? { type: item.type, label: item.label, count: 0, severity: item.severity };
      current.count += 1;
      mix.set(item.type, current);
    }
  }

  const segments: Segment[] = ["Enterprise", "Mid-market", "SMB"];
  const kpis: Kpis = {
    orders: cases.length,
    straightThrough: closed.length ? straight.length / closed.length : 0,
    straightThroughCount: straight.length,
    closed: closed.length,
    medianCycleHours: median(closed.map((order) => order.cycleHours).filter((hours): hours is number => hours != null)),
    openAr: cents(cases.reduce((sum, order) => sum + order.balance, 0)),
    onTimeShip: shipped.length ? onTime / shipped.length : null,
    openExceptions: cases.reduce((sum, order) => sum + order.exceptions.length, 0),
    unapplied: cents(cases.reduce((sum, order) => sum + order.unappliedCash, 0)),
    bottlenecks: [...graph.edges].filter((edge) => edge.count >= 5).sort((a, b) => b.medianHours - a.medianHours).slice(0, 5),
    exceptionMix: [...mix.values()].sort((a, b) => b.count - a.count),
    segmentCycle: segments.map((segment) => {
      const list = closed.filter((order) => order.segment === segment);
      return {
        segment,
        count: list.length,
        medianHours: median(list.map((order) => order.cycleHours).filter((hours): hours is number => hours != null)),
      };
    }),
    weekly,
    aging,
  };

  return { cases, graph, variants, kpis };
}

export function toEventLogCsv(orders: OrderCase[]): string {
  const rows = [["case_id", "activity", "timestamp", "resource", "customer", "amount_usd"]];
  for (const order of orders) {
    for (const event of order.events) {
      rows.push([
        order.id,
        event.activity,
        event.timestamp,
        event.resource,
        order.customer,
        order.amount.toFixed(2),
      ]);
    }
  }
  return rows.map((row) => row.map(csvEscape).join(",")).join("\n");
}
