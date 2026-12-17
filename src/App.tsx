import { useEffect, useMemo, useState } from "react";
import { MapView } from "./components/MapView";
import { CashView, CasesView, DeskView, Dossier, Tower, VariantsView } from "./components/Views";
import { NOW } from "./format";
import { analyze, toEventLogCsv, type ScoredCase } from "./mining";
import { CASES } from "./seed";

const VIEWS = ["tower", "map", "variants", "cases", "desk", "cash"] as const;
type View = (typeof VIEWS)[number];

const NAV: { id: View; label: string; hint: string }[] = [
  { id: "tower", label: "Control tower", hint: "The quarter" },
  { id: "map", label: "Process map", hint: "Where time goes" },
  { id: "variants", label: "Variants", hint: "Paths taken" },
  { id: "cases", label: "Cases", hint: "84 sales orders" },
  { id: "desk", label: "Exception desk", hint: "Needs a person" },
  { id: "cash", label: "Cash", hint: "Aging and receipts" },
];

const STORAGE_KEY = "tracewell-desk-v1";

function readDesk(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : []);
  } catch {
    return new Set();
  }
}

function readHash(): { view: View; caseId: string | null } {
  const [viewPart, casePart] = window.location.hash.replace(/^#/, "").split("/");
  const view = VIEWS.includes(viewPart as View) ? (viewPart as View) : "tower";
  const caseId = casePart && /^SO-\d+$/.test(casePart) ? casePart : null;
  return { view, caseId };
}

export function App() {
  const report = useMemo(() => analyze(CASES, NOW), []);
  const initial = readHash();
  const [view, setView] = useState<View>(initial.view);
  const [caseId, setCaseId] = useState<string | null>(initial.caseId);
  const [handled, setHandled] = useState<Set<string>>(readDesk);
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(false);

  const selected = report.cases.find((order) => order.id === caseId) ?? null;
  const openQueue = report.cases.reduce(
    (sum, order) => sum + order.exceptions.filter((item) => !handled.has(item.id)).length,
    0,
  );

  useEffect(() => {
    const next = caseId ? `#${view}/${caseId}` : `#${view}`;
    if (window.location.hash !== next) history.replaceState(null, "", next);
    document.title = `Tracewell — ${NAV.find((item) => item.id === view)?.label ?? "Tracewell"}`;
  }, [view, caseId]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setCaseId(null);
    };
    const onHash = () => {
      const next = readHash();
      setView(next.view);
      setCaseId(next.caseId);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("hashchange", onHash);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("hashchange", onHash);
    };
  }, []);

  useEffect(() => {
    setCursor(0);
    setPlaying(false);
  }, [caseId]);

  useEffect(() => {
    if (!playing || !selected) return;
    if (cursor >= selected.events.length - 1) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => setCursor((value) => value + 1), 700);
    return () => window.clearTimeout(timer);
  }, [playing, cursor, selected]);

  function openCase(id: string) {
    setCaseId(id);
  }

  function handleException(id: string) {
    setHandled((current) => {
      const next = new Set(current);
      next.add(id);
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...next]));
      return next;
    });
  }

  function resetDesk() {
    localStorage.removeItem(STORAGE_KEY);
    setHandled(new Set());
  }

  function downloadLog() {
    const blob = new Blob([toEventLogCsv(CASES)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "harbor-supply-o2c-event-log.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  function replay() {
    if (!selected) {
      setView("cases");
      return;
    }
    setCursor(0);
    setPlaying(true);
    setView("map");
  }

  return (
    <div className="app">
      <aside className="rail">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path d="M3 7h18M3 12h13M3 17h8" />
            </svg>
          </span>
          <div>
            <strong>Tracewell</strong>
            <em>Harbor Supply Co.</em>
          </div>
        </div>
        <nav className="nav" aria-label="Sections">
          {NAV.map((item) => (
            <button key={item.id} type="button" aria-current={view === item.id ? "page" : undefined} onClick={() => setView(item.id)}>
              <span>{item.label}</span>
              <small>{item.id === "desk" ? `${openQueue} open` : item.hint}</small>
            </button>
          ))}
        </nav>
        <div className="rail-foot">
          <span>Synthetic quarter</span>
          <strong>1 Oct – 16 Dec 2026</strong>
          <span>{report.kpis.orders} sales orders</span>
        </div>
      </aside>

      <main className="main">
        {view === "tower" && <Tower report={report} onOpen={openCase} />}
        {view === "map" && (
          <MapView
            report={report}
            selected={selected}
            cursor={selected ? cursor : -1}
            playing={playing}
            onOpen={openCase}
            onReplay={replay}
            onDownload={downloadLog}
          />
        )}
        {view === "variants" && <VariantsView report={report} onOpen={openCase} />}
        {view === "cases" && <CasesView report={report} onOpen={openCase} />}
        {view === "desk" && <DeskView report={report} handled={handled} onOpen={openCase} onHandle={handleException} onReset={resetDesk} />}
        {view === "cash" && <CashView report={report} onOpen={openCase} />}
      </main>

      {selected && <Dossier order={selected} handled={handled} onClose={() => setCaseId(null)} onHandle={handleException} onReplay={replay} />}
    </div>
  );
}

export type { ScoredCase };
