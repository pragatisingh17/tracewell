import { useMemo, useState } from "react";
import { formatHours, money, pct, when, whenTime } from "../format";
import type { Report, ScoredCase } from "../mining";
import { MODEL } from "../mining";
import type { Severity, Status } from "../types";

function tone(status: Status) {
  if (status === "Closed") return "ok";
  if (status === "Disputed" || status === "Credit hold") return "bad";
  if (status === "Short paid" || status === "Unapplied cash" || status === "Returning") return "warn";
  return "neutral";
}

function severityTone(severity: Severity) {
  if (severity === "critical") return "bad";
  if (severity === "high") return "warn";
  if (severity === "medium") return "mid";
  return "neutral";
}

function Spark({ values }: { values: number[] }) {
  const max = Math.max(...values, 1);
  const width = 148;
  const height = 36;
  const step = width / Math.max(1, values.length - 1);
  const path = values
    .map((value, index) => `${index === 0 ? "M" : "L"} ${index * step} ${height - 2 - (value / max) * (height - 6)}`)
    .join(" ");
  return (
    <svg className="spark" viewBox={`0 0 ${width} ${height}`} width={width} height={height} aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

export function Tower({ report, onOpen }: { report: Report; onOpen: (id: string) => void }) {
  const { kpis } = report;
  const watch = report.cases
    .filter((order) => order.conformance.fitness < 1 || order.exceptions.some((item) => item.severity === "critical"))
    .slice()
    .sort((a, b) => a.conformance.fitness - b.conformance.fitness || b.balance - a.balance)
    .slice(0, 6);
  const maxMix = Math.max(...kpis.exceptionMix.map((item) => item.count), 1);
  const maxCycle = Math.max(...kpis.segmentCycle.map((item) => item.medianHours ?? 0), 1);

  return (
    <section className="view">
      <header className="top">
        <div>
          <p className="eyebrow">Harbor Supply Co. · wholesale MRO · Q4 FY26</p>
          <h1>Control tower</h1>
          <p className="lede">
            {kpis.orders} orders, from the purchase order to cash or a credit memo. The quarter is synthetic. The questions are the ones a billing desk actually asks.
          </p>
        </div>
        <div className="pulse">
          <Spark values={kpis.weekly} />
          <span>Orders opened each week</span>
        </div>
      </header>

      <div className="kpis">
        <article className="kpi">
          <span className="label">Straight-through</span>
          <strong className="value">{pct(kpis.straightThrough)}</strong>
          <span className="hint">
            {kpis.straightThroughCount} of {kpis.closed} closed orders matched the reference path with no exception
          </span>
        </article>
        <article className="kpi">
          <span className="label">Median cycle</span>
          <strong className="value">{formatHours(kpis.medianCycleHours)}</strong>
          <span className="hint">Order received to closed, closed orders only</span>
        </article>
        <article className="kpi">
          <span className="label">Open receivables</span>
          <strong className="value">{money(kpis.openAr)}</strong>
          <span className="hint">Invoiced balance not yet applied, credited, or written off</span>
        </article>
        <article className="kpi">
          <span className="label">On-time ship</span>
          <strong className="value">{pct(kpis.onTimeShip)}</strong>
          <span className="hint">First shipment against the promise given to the buyer</span>
        </article>
        <article className="kpi">
          <span className="label">Exceptions</span>
          <strong className="value">{kpis.openExceptions}</strong>
          <span className="hint">Policy breaks this quarter, including ones you have already handled</span>
        </article>
        <article className="kpi">
          <span className="label">Unapplied cash</span>
          <strong className="value">{money(kpis.unapplied)}</strong>
          <span className="hint">Receipts in the lockbox that nobody applied to an invoice</span>
        </article>
      </div>

      <div className="grid-2">
        <section className="panel">
          <h2>Longest waits</h2>
          <p className="panel-copy">Median wait on arcs that at least five orders walked. Invoice-to-cash includes the customer’s terms, not only clerk time.</p>
          <ul className="wait-list">
            {kpis.bottlenecks.map((edge) => (
              <li key={`${edge.from}-${edge.to}`}>
                <strong>
                  {edge.from} → {edge.to}
                </strong>
                <span>
                  {formatHours(edge.medianHours)} · {edge.count} handoffs
                </span>
              </li>
            ))}
          </ul>
        </section>
        <section className="panel">
          <h2>Exception mix</h2>
          <p className="panel-copy">A case can fit the reference path and still land here. Fitness and policy are different questions.</p>
          <ul className="mix">
            {kpis.exceptionMix.map((item) => (
              <li key={item.type}>
                <div className="mix-label">
                  <span className={`pill ${severityTone(item.severity)}`}>{item.severity}</span>
                  <span>{item.label}</span>
                  <em>{item.count}</em>
                </div>
                <div className="track">
                  <span style={{ width: `${(item.count / maxMix) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="grid-2">
        <section className="panel">
          <h2>Cycle time by segment</h2>
          <p className="panel-copy">Median order-to-close. Enterprise terms are longer, so a longer cycle is not automatically a failure.</p>
          <ul className="mix">
            {kpis.segmentCycle.map((item) => (
              <li key={item.segment}>
                <div className="mix-label">
                  <span>{item.segment}</span>
                  <em>
                    {formatHours(item.medianHours)} · {item.count} closed
                  </em>
                </div>
                <div className="track">
                  <span style={{ width: `${((item.medianHours ?? 0) / maxCycle) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </section>
        <section className="panel">
          <h2>Off the reference path</h2>
          <p className="panel-copy">Lowest fitness first, then the largest open balance.</p>
          <table className="table">
            <thead>
              <tr>
                <th>Case</th>
                <th>Customer</th>
                <th>Fitness</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {watch.map((order) => (
                <tr key={order.id}>
                  <td>
                    <button type="button" className="link" onClick={() => onOpen(order.id)}>
                      {order.id}
                    </button>
                  </td>
                  <td>{order.customer}</td>
                  <td>{pct(order.conformance.fitness)}</td>
                  <td>
                    <span className={`pill ${tone(order.status)}`}>{order.status}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </section>
  );
}

export function VariantsView({ report, onOpen }: { report: Report; onOpen: (id: string) => void }) {
  const [active, setActive] = useState(report.variants[0]?.id ?? "");
  const variant = report.variants.find((item) => item.id === active) ?? report.variants[0];

  return (
    <section className="view">
      <header className="top">
        <div>
          <p className="eyebrow">{report.variants.length} distinct traces</p>
          <h1>Variants</h1>
          <p className="lede">
            Two orders share a variant when they walked the same activities in the same order. The happy path should dominate. Everything else is a question for the desk.
          </p>
        </div>
      </header>
      <div className="split">
        <div className="variant-list">
          {report.variants.map((item, index) => (
            <button
              key={item.id}
              type="button"
              className={item.id === variant?.id ? "variant is-active" : "variant"}
              onClick={() => setActive(item.id)}
            >
              <span className="variant-index">{String(index + 1).padStart(2, "0")}</span>
              <span className="variant-body">
                <strong>
                  {item.count} {item.count === 1 ? "order" : "orders"} · {pct(item.share)}
                </strong>
                <span className="seq">
                  {item.activities.slice(0, 8).map((activity, activityIndex) => (
                    <em key={`${item.id}-${activityIndex}`}>{activity}</em>
                  ))}
                  {item.activities.length > 8 && <em>+{item.activities.length - 8}</em>}
                </span>
              </span>
              <span className="variant-fit">{pct(item.medianFitness)}</span>
            </button>
          ))}
        </div>
        {variant && (
          <aside className="panel variant-detail">
            <p className="eyebrow">Variant</p>
            <h2>
              {variant.count} {variant.count === 1 ? "case" : "cases"}
            </h2>
            <p className="panel-copy">
              Median fitness {pct(variant.medianFitness)}. Median cycle {formatHours(variant.medianCycleHours)}.
            </p>
            <div className="seq wrap">
              {variant.activities.map((activity, index) => (
                <em key={`${activity}-${index}`}>{activity}</em>
              ))}
            </div>
            <ul className="case-chips">
              {variant.caseIds.map((id) => (
                <li key={id}>
                  <button type="button" className="link" onClick={() => onOpen(id)}>
                    {id}
                  </button>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>
    </section>
  );
}

const FILTERS = [
  { id: "all", label: "All" },
  { id: "open", label: "Open" },
  { id: "closed", label: "Closed" },
  { id: "broken", label: "Off path" },
  { id: "cash", label: "Cash issues" },
  { id: "exceptions", label: "Has exceptions" },
] as const;

type FilterId = (typeof FILTERS)[number]["id"];

function matches(order: ScoredCase, filter: FilterId, query: string) {
  const haystack = `${order.id} ${order.customer} ${order.invoiceId} ${order.lines.map((line) => line.sku).join(" ")}`.toLowerCase();
  if (query && !haystack.includes(query.trim().toLowerCase())) return false;
  if (filter === "open") return order.status !== "Closed";
  if (filter === "closed") return order.status === "Closed";
  if (filter === "broken") return order.conformance.fitness < 1;
  if (filter === "cash") return order.balance > 1 || order.unappliedCash > 1 || order.status === "Disputed";
  if (filter === "exceptions") return order.exceptions.length > 0;
  return true;
}

export function CasesView({ report, onOpen }: { report: Report; onOpen: (id: string) => void }) {
  const [filter, setFilter] = useState<FilterId>("all");
  const [query, setQuery] = useState("");
  const rows = useMemo(
    () => report.cases.filter((order) => matches(order, filter, query)),
    [report.cases, filter, query],
  );

  return (
    <section className="view">
      <header className="top">
        <div>
          <p className="eyebrow">Case register</p>
          <h1>Cases</h1>
          <p className="lede">Every sales order in the quarter. Open one to see the timeline, the invoice, and where it left the reference path.</p>
        </div>
      </header>
      <div className="toolbar">
        <input
          className="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search case, customer, invoice, SKU"
          aria-label="Search cases"
        />
        <div className="chips" role="tablist" aria-label="Filter cases">
          {FILTERS.map((item) => (
            <button key={item.id} type="button" className={filter === item.id ? "chip is-on" : "chip"} onClick={() => setFilter(item.id)}>
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <div className="panel table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Case</th>
              <th>Customer</th>
              <th>Amount</th>
              <th>Status</th>
              <th>Fitness</th>
              <th>Cycle</th>
              <th>Open AR</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((order) => (
              <tr key={order.id}>
                <td>
                  <button type="button" className="link" onClick={() => onOpen(order.id)}>
                    {order.id}
                  </button>
                </td>
                <td>
                  <span className="customer-name">{order.customer}</span>
                  <span className="customer-meta">
                    {order.segment} · {order.region}
                  </span>
                </td>
                <td>{money(order.amount)}</td>
                <td>
                  <span className={`pill ${tone(order.status)}`}>{order.status}</span>
                </td>
                <td>
                  <span className={order.conformance.fitness < 1 ? "fit-bad" : "fit-ok"}>{pct(order.conformance.fitness)}</span>
                </td>
                <td>{formatHours(order.cycleHours)}</td>
                <td>{order.balance > 1 ? money(order.balance) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="empty">Nothing in this slice. Clear the search or switch filters.</p>}
      </div>
    </section>
  );
}

export function DeskView({
  report,
  handled,
  onOpen,
  onHandle,
  onReset,
}: {
  report: Report;
  handled: Set<string>;
  onOpen: (id: string) => void;
  onHandle: (id: string) => void;
  onReset: () => void;
}) {
  const items = report.cases.flatMap((order) =>
    order.exceptions.map((item) => ({ ...item, customer: order.customer, orderId: order.id })),
  );
  const open = items.filter((item) => !handled.has(item.id));
  const done = items.length - open.length;

  return (
    <section className="view">
      <header className="top">
        <div>
          <p className="eyebrow">{open.length} still on the desk · {done} handled in this browser</p>
          <h1>Exception desk</h1>
          <p className="lede">
            These are policy breaks, not just unusual paths. Marking one handled clears your queue. It does not rewrite the quarter.
          </p>
        </div>
        <div className="actions">
          <button type="button" className="ghost" onClick={onReset}>
            Restore the queue
          </button>
        </div>
      </header>
      {open.length === 0 ? (
        <div className="panel empty-block">
          <h2>Desk is clear</h2>
          <p>The quarter still happened. Restore the queue if you want the original list back.</p>
        </div>
      ) : (
        <ul className="desk">
          {open.map((item) => (
            <li key={item.id} className={`desk-card sev-${item.severity}`}>
              <div className="desk-top">
                <span className={`pill ${severityTone(item.severity)}`}>{item.severity}</span>
                <button type="button" className="link" onClick={() => onOpen(item.orderId)}>
                  {item.orderId}
                </button>
                <span className="desk-customer">{item.customer}</span>
                <strong className="desk-impact">{money(item.impact)}</strong>
              </div>
              <h2>{item.label}</h2>
              <p>{item.detail}</p>
              <div className="desk-foot">
                <span>
                  {item.owner} · opened {when(item.openedAt)}
                </span>
                <span className="action-line">{item.action}</span>
                <button type="button" className="solid" onClick={() => onHandle(item.id)}>
                  Mark handled
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function CashView({ report, onOpen }: { report: Report; onOpen: (id: string) => void }) {
  const { aging, unapplied, openAr } = report.kpis;
  const maxAge = Math.max(...aging.map((bucket) => bucket.amount), 1);
  const invoices = report.cases
    .filter((order) => order.events.some((event) => event.activity === "Invoice Issued"))
    .slice()
    .sort((a, b) => b.balance - a.balance || a.id.localeCompare(b.id));

  return (
    <section className="view">
      <header className="top">
        <div>
          <p className="eyebrow">Accounts receivable · as of 17 Dec 2026</p>
          <h1>Cash</h1>
          <p className="lede">
            {money(openAr)} is still open on invoices. Another {money(unapplied)} has arrived and is sitting unapplied, so those invoices look worse than the bank account does.
          </p>
        </div>
      </header>
      <div className="aging">
        {aging.map((bucket) => (
          <article key={bucket.label} className="panel age-card">
            <span className="label">{bucket.label}</span>
            <strong>{money(bucket.amount)}</strong>
            <span className="hint">
              {bucket.count} {bucket.count === 1 ? "invoice" : "invoices"}
            </span>
            <div className="track">
              <span style={{ width: `${(bucket.amount / maxAge) * 100}%` }} />
            </div>
          </article>
        ))}
      </div>
      <div className="panel table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Invoice</th>
              <th>Case</th>
              <th>Customer</th>
              <th>Terms</th>
              <th>Invoiced</th>
              <th>Balance</th>
              <th>Unapplied</th>
            </tr>
          </thead>
          <tbody>
            {invoices.map((order) => {
              const issued = order.events.find((event) => event.activity === "Invoice Issued");
              return (
                <tr key={order.id}>
                  <td>{order.invoiceId}</td>
                  <td>
                    <button type="button" className="link" onClick={() => onOpen(order.id)}>
                      {order.id}
                    </button>
                  </td>
                  <td>{order.customer}</td>
                  <td>{order.terms}</td>
                  <td>{issued ? when(issued.timestamp) : "—"}</td>
                  <td>{order.balance > 1 ? money(order.balance) : "—"}</td>
                  <td>{order.unappliedCash > 1 ? money(order.unappliedCash) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function Dossier({
  order,
  handled,
  onClose,
  onHandle,
  onReplay,
}: {
  order: ScoredCase;
  handled: Set<string>;
  onClose: () => void;
  onHandle: (id: string) => void;
  onReplay: () => void;
}) {
  const issued = order.events.find((event) => event.activity === "Invoice Issued");
  return (
    <>
      <button type="button" className="dossier-back" aria-label="Close case" onClick={onClose} />
      <aside className="dossier" role="dialog" aria-labelledby="dossier-title">
        <header className="dossier-head">
          <div>
            <p className="eyebrow">{order.customerId}</p>
            <h2 id="dossier-title">{order.id}</h2>
            <p className="side-customer">{order.customer}</p>
          </div>
          <button type="button" className="ghost" onClick={onClose}>
            Close
          </button>
        </header>
        <p className="dossier-facts">
          <span>{money(order.amount)}</span>
          <span>{order.terms}</span>
          <span>
            {order.segment} · {order.region}
          </span>
          <span className={`pill ${tone(order.status)}`}>{order.status}</span>
        </p>
        <p className="panel-copy">
          Promise {when(order.promisedShip)}
          {order.onTime == null ? "" : order.onTime ? " · shipped on time" : " · shipped late"}
          {issued ? ` · invoiced ${when(issued.timestamp)}` : " · not invoiced"}
          {order.balance > 1 ? ` · ${money(order.balance)} open` : ""}
        </p>

        <h3>Against the reference path</h3>
        <p className="fitness-line">Fitness {pct(order.conformance.fitness)}</p>
        <ol className="ref-path">
          {order.conformance.steps.map((step) => (
            <li key={step.activity} className={`step-${step.state}`}>
              {step.activity}
            </li>
          ))}
        </ol>
        {order.conformance.notes.length > 0 ? (
          <ul className="notes">
            {order.conformance.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        ) : (
          <p className="side-note">No sequence deviation on the steps that have happened. Pending steps are still ahead of this order.</p>
        )}

        <h3>Exceptions</h3>
        {order.exceptions.length === 0 && <p className="side-note">None on this case.</p>}
        <ul className="mini-exceptions">
          {order.exceptions.map((item) => (
            <li key={item.id}>
              <span className={`pill ${severityTone(item.severity)}`}>{item.severity}</span>
              <strong>{item.label}</strong>
              <p>{item.detail}</p>
              {handled.has(item.id) ? (
                <span className="handled">Handled in this browser</span>
              ) : (
                <button type="button" className="ghost" onClick={() => onHandle(item.id)}>
                  Mark handled
                </button>
              )}
            </li>
          ))}
        </ul>

        <div className="actions">
          <button type="button" className="solid" onClick={onReplay}>
            Replay on the map
          </button>
        </div>

        <h3>Timeline</h3>
        <ol className="timeline">
          {order.events.map((event) => (
            <li key={`${event.activity}-${event.timestamp}`}>
              <div>
                <strong>{event.activity}</strong>
                <span>
                  {whenTime(event.timestamp)} UTC · {event.resource}
                </span>
                {event.note && <em>{event.note}</em>}
              </div>
            </li>
          ))}
        </ol>

        <h3>Lines</h3>
        <table className="table compact">
          <thead>
            <tr>
              <th>SKU</th>
              <th>Item</th>
              <th>Qty</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>
            {order.lines.map((line) => (
              <tr key={line.sku}>
                <td>{line.sku}</td>
                <td>{line.name}</td>
                <td>{line.qty}</td>
                <td>{money(line.qty * line.price, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h3>Cash on this order</h3>
        <ul className="money-list">
          <li>
            <span>{order.invoiceId}</span>
            <strong>{issued ? money(order.amount) : "Not issued"}</strong>
          </li>
          {order.payments.map((payment) => (
            <li key={payment.id}>
              <span>
                {payment.id} · {when(payment.date)} · {payment.applied ? "applied" : "unapplied"}
              </span>
              <strong>{money(payment.amount, 2)}</strong>
            </li>
          ))}
          {order.credits.map((credit) => (
            <li key={credit.id}>
              <span>
                {credit.id} · {credit.reason}
              </span>
              <strong>−{money(credit.amount, 2)}</strong>
            </li>
          ))}
          {order.writeOff > 0 && (
            <li>
              <span>Write-off</span>
              <strong>−{money(order.writeOff, 2)}</strong>
            </li>
          )}
        </ul>
        <p className="model-foot">Reference path: {MODEL.join(" → ")}</p>
      </aside>
    </>
  );
}
