import { useMemo, useState } from "react";
import { formatHours, pct } from "../format";
import type { GraphEdge, Report, ScoredCase } from "../mining";
import type { Activity } from "../types";

const LAYOUT: Record<Activity, { col: number; row: number }> = {
  "Order Received": { col: 0, row: 1 },
  "Credit Review": { col: 1, row: 0 },
  "Credit Hold": { col: 1, row: 2 },
  "Credit Released": { col: 2, row: 2 },
  Allocation: { col: 2, row: 0 },
  Pick: { col: 3, row: 0 },
  Pack: { col: 4, row: 0 },
  "Goods Issue": { col: 5, row: 0 },
  Shipment: { col: 6, row: 0 },
  "Invoice Issued": { col: 5, row: 2 },
  "Invoice Dispatched": { col: 6, row: 2 },
  "Payment Received": { col: 7, row: 1 },
  "Short Payment": { col: 7, row: 3 },
  "Cash Applied": { col: 8, row: 0 },
  "Dispute Opened": { col: 8, row: 2 },
  "Dispute Resolved": { col: 9, row: 2 },
  "Return Requested": { col: 3, row: 3 },
  "RMA Issued": { col: 4, row: 3 },
  "Goods Received": { col: 5, row: 3 },
  "Credit Memo": { col: 6, row: 3 },
  "Write-off": { col: 8, row: 3 },
  Closed: { col: 9, row: 0 },
};

const NODE_W = 126;
const NODE_H = 52;
const COL = 148;
const ROW = 84;
const PAD_X = 18;
const PAD_Y = 22;

function origin(activity: Activity) {
  const spot = LAYOUT[activity];
  return { x: PAD_X + spot.col * COL, y: PAD_Y + spot.row * ROW };
}

function labelLines(label: string): string[] {
  if (label.length <= 15) return [label];
  const parts = label.split(" ");
  if (parts.length < 2) return [label];
  return [parts.slice(0, -1).join(" "), parts[parts.length - 1]];
}

function edgeKey(from: Activity, to: Activity) {
  return `${from}→${to}`;
}

function curve(x1: number, y1: number, x2: number, y2: number) {
  if (x2 >= x1 - 4) {
    const dx = Math.max(28, (x2 - x1) / 2);
    return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
  }
  const drop = Math.max(y1, y2) + 46;
  return `M ${x1} ${y1} C ${x1} ${drop}, ${x2} ${drop}, ${x2} ${y2}`;
}

function waitColor(hours: number) {
  if (hours < 18) return "#9dcc96";
  if (hours < 48) return "#e2a45c";
  return "#e4836a";
}

export function MapView({
  report,
  selected,
  cursor,
  playing,
  onOpen,
  onReplay,
  onDownload,
}: {
  report: Report;
  selected: ScoredCase | null;
  cursor: number;
  playing: boolean;
  onOpen: (id: string) => void;
  onReplay: () => void;
  onDownload: () => void;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const maxCount = Math.max(...report.graph.edges.map((edge) => edge.count), 1);
  const active = useMemo(() => {
    const pairs = new Set<string>();
    const nodes = new Set<Activity>();
    if (!selected) return { pairs, nodes, current: null as Activity | null };
    const events = selected.events.slice(0, Math.max(0, cursor) + 1);
    events.forEach((event, index) => {
      nodes.add(event.activity);
      if (index > 0) pairs.add(edgeKey(events[index - 1].activity, event.activity));
    });
    return { pairs, nodes, current: events[events.length - 1]?.activity ?? null };
  }, [selected, cursor]);

  const width = PAD_X * 2 + 10 * COL;
  const height = PAD_Y * 2 + 4 * ROW + 8;
  const hovered = report.graph.edges.find((edge) => edgeKey(edge.from, edge.to) === hover);

  return (
    <section className="view">
      <header className="top">
        <div>
          <p className="eyebrow">Directly-follows graph · median wait</p>
          <h1>Process map</h1>
          <p className="lede">
            An arc means one activity happened immediately after another. Thickness is how often. Color is how long the order sat between them.
          </p>
        </div>
        <div className="actions">
          <button type="button" className="ghost" onClick={onDownload}>
            Download event log
          </button>
          <button type="button" className="solid" onClick={onReplay} disabled={!selected}>
            {playing ? "Replaying" : "Replay case"}
          </button>
        </div>
      </header>

      <div className="map-layout">
        <div className="map-scroll panel">
          <svg className="map-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Directly-follows graph of the order-to-cash quarter">
            {report.graph.edges.map((edge) => {
              const from = origin(edge.from);
              const to = origin(edge.to);
              const forward = to.x >= from.x;
              const x1 = forward ? from.x + NODE_W : from.x + NODE_W / 2;
              const y1 = forward ? from.y + NODE_H / 2 : from.y + NODE_H;
              const x2 = forward ? to.x : to.x + NODE_W / 2;
              const y2 = forward ? to.y + NODE_H / 2 : to.y + NODE_H;
              const key = edgeKey(edge.from, edge.to);
              const onPath = active.pairs.has(key);
              const dim = selected != null && !onPath;
              return (
                <path
                  key={key}
                  d={curve(x1, y1, x2, y2)}
                  fill="none"
                  stroke={onPath ? "#f4f0e6" : waitColor(edge.medianHours)}
                  strokeWidth={1.2 + (edge.count / maxCount) * 5}
                  strokeOpacity={dim ? 0.08 : onPath ? 0.95 : 0.8}
                  onMouseEnter={() => setHover(key)}
                  onMouseLeave={() => setHover((current) => (current === key ? null : current))}
                >
                  <title>{`${edge.from} → ${edge.to}: ${edge.count} orders, median wait ${formatHours(edge.medianHours)}`}</title>
                </path>
              );
            })}
            {report.graph.nodes.map((node) => {
              const spot = origin(node.activity);
              const lines = labelLines(node.activity);
              const onPath = active.nodes.has(node.activity);
              const current = active.current === node.activity;
              const dim = selected != null && !onPath;
              return (
                <g key={node.activity} className={current ? "node current" : onPath ? "node onpath" : "node"} opacity={dim ? 0.28 : 1}>
                  <rect className="node-box" x={spot.x} y={spot.y} width={NODE_W} height={NODE_H} rx={8} />
                  {lines.map((line, index) => (
                    <text key={line} x={spot.x + 10} y={spot.y + (lines.length === 1 ? 22 : 18 + index * 14)} className="node-label">
                      {line}
                    </text>
                  ))}
                  <text x={spot.x + NODE_W - 10} y={spot.y + NODE_H - 8} textAnchor="end" className="node-count">
                    {node.count}
                  </text>
                </g>
              );
            })}
          </svg>
          <div className="legend">
            <span><i className="swatch fast" /> under 18h</span>
            <span><i className="swatch mid" /> 18–48h</span>
            <span><i className="swatch slow" /> over 48h</span>
            <span className="legend-note">Stroke weight is case volume. Counts on each node are distinct orders.</span>
          </div>
        </div>

        <aside className="map-side panel">
          {selected ? (
            <>
              <p className="eyebrow">Selected case</p>
              <h2>{selected.id}</h2>
              <p className="side-customer">{selected.customer}</p>
              <p className="side-meta">
                Fitness {pct(selected.conformance.fitness)} · {selected.status}
              </p>
              <ol className="trace">
                {selected.events.map((event, index) => (
                  <li key={`${event.activity}-${event.timestamp}`} className={index === cursor ? "is-current" : index < cursor ? "is-done" : ""}>
                    <span>{event.activity}</span>
                    <em>{event.resource}</em>
                  </li>
                ))}
              </ol>
              {selected.events[cursor]?.note && <p className="side-note">{selected.events[cursor].note}</p>}
              <button type="button" className="ghost wide" onClick={() => onOpen(selected.id)}>
                Open the dossier
              </button>
            </>
          ) : hovered ? (
            <EdgeFact edge={hovered} />
          ) : (
            <>
              <p className="eyebrow">Longest waits</p>
              <h2>Where orders sit</h2>
              <ul className="wait-list">
                {report.kpis.bottlenecks.map((edge) => (
                  <li key={edgeKey(edge.from, edge.to)}>
                    <strong>
                      {edge.from} → {edge.to}
                    </strong>
                    <span>
                      {formatHours(edge.medianHours)} median · {edge.count} cases
                    </span>
                  </li>
                ))}
              </ul>
              <p className="side-note">Pick a case from the register to lay its path over the map, then replay it.</p>
            </>
          )}
        </aside>
      </div>

      <details className="method">
        <summary>How this map is built</summary>
        <p>
          Each sales order is one case: the ordered list of activities that touched it. Whenever activity A is immediately followed by B, that pair gains one arc and one wait. The color uses the median wait, not the mean, so a single stuck order cannot paint the quarter. Fitness is separate. It walks the reference path — order, credit, allocation, pick, pack, goods issue, shipment, invoice, dispatch, payment, cash application, close — and marks a step that never happened, happened twice, or happened before the step it depends on. A second shipment is allowed. Steps that simply have not happened yet, because the order is still open, are not a deviation.
        </p>
      </details>
    </section>
  );
}

function EdgeFact({ edge }: { edge: GraphEdge }) {
  return (
    <>
      <p className="eyebrow">Arc</p>
      <h2>
        {edge.from} → {edge.to}
      </h2>
      <p className="side-meta">
        {edge.count} orders · median wait {formatHours(edge.medianHours)}
      </p>
      <p className="side-note">Hover another arc, or open a case to see one trace against the whole quarter.</p>
    </>
  );
}
