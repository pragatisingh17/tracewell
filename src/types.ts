export const ACTIVITIES = [
  "Order Received",
  "Credit Review",
  "Credit Hold",
  "Credit Released",
  "Allocation",
  "Pick",
  "Pack",
  "Goods Issue",
  "Shipment",
  "Invoice Issued",
  "Invoice Dispatched",
  "Payment Received",
  "Short Payment",
  "Cash Applied",
  "Dispute Opened",
  "Dispute Resolved",
  "Return Requested",
  "RMA Issued",
  "Goods Received",
  "Credit Memo",
  "Write-off",
  "Closed",
] as const;

export type Activity = (typeof ACTIVITIES)[number];

export type Segment = "Enterprise" | "Mid-market" | "SMB";
export type Region = "Northeast" | "Midwest" | "South" | "West";
export type Terms = "Net 15" | "Net 30" | "Net 45";

export type Scenario =
  | "clean"
  | "current"
  | "overdue"
  | "credit_hold"
  | "late_ship"
  | "short_pay"
  | "dispute"
  | "return"
  | "bill_before_ship"
  | "skip_credit"
  | "rework"
  | "split_ship"
  | "unapplied"
  | "writeoff";

export interface TraceEvent {
  caseId: string;
  activity: Activity;
  timestamp: string;
  resource: string;
  note?: string;
}

export interface Line {
  sku: string;
  name: string;
  qty: number;
  price: number;
}

export interface Payment {
  id: string;
  date: string;
  amount: number;
  applied: boolean;
}

export interface CreditMemo {
  id: string;
  date: string;
  amount: number;
  reason: string;
}

export interface OrderCase {
  id: string;
  customerId: string;
  customer: string;
  segment: Segment;
  region: Region;
  terms: Terms;
  lines: Line[];
  amount: number;
  promisedShip: string;
  invoiceId: string;
  scenario: Scenario;
  events: TraceEvent[];
  payments: Payment[];
  credits: CreditMemo[];
  writeOff: number;
}

export type Severity = "critical" | "high" | "medium" | "low";

export interface Exception {
  id: string;
  caseId: string;
  type: string;
  label: string;
  severity: Severity;
  detail: string;
  impact: number;
  owner: string;
  action: string;
  openedAt: string;
}

export type Status =
  | "Closed"
  | "Disputed"
  | "Credit hold"
  | "Returning"
  | "Short paid"
  | "Unapplied cash"
  | "Awaiting cash"
  | "In fulfillment";

export type StepState = "met" | "missing" | "ahead" | "pending" | "rework";

export interface ConformanceStep {
  activity: Activity;
  state: StepState;
}

export interface Conformance {
  fitness: number;
  notes: string[];
  steps: ConformanceStep[];
}
