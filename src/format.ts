import type { Terms } from "./types";

export const NOW = Date.parse("2026-12-17T12:00:00Z");
export const WINDOW_START = Date.parse("2026-10-01T00:00:00Z");
export const WINDOW_END = Date.parse("2026-12-16T18:00:00Z");
export const WEEK_COUNT = 11;

const DAY = 86_400_000;

export function termsDays(terms: Terms): number {
  if (terms === "Net 15") return 15;
  if (terms === "Net 30") return 30;
  return 45;
}

export function cents(n: number): number {
  return Math.round(n * 100) / 100;
}

export function money(n: number, digits = 0): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(n);
}

export function when(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(iso));
}

export function whenTime(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(new Date(iso));
}

export function formatHours(hours: number | null): string {
  if (hours == null || !Number.isFinite(hours)) return "—";
  if (Math.abs(hours) < 36) return `${Math.round(hours)}h`;
  const days = hours / 24;
  return `${days.toFixed(days >= 10 ? 0 : 1)}d`;
}

export function pct(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return `${Math.round(n * 100)}%`;
}

export function addDays(ms: number, days: number): string {
  return new Date(ms + days * DAY).toISOString();
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function csvEscape(value: string | number): string {
  const text = String(value);
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}
