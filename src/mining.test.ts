import { describe, expect, it } from "vitest";
import { NOW } from "./format";
import { analyze, conformance, MODEL } from "./mining";
import { CASES } from "./seed";

describe("conformance", () => {
  it("scores the reference path as a perfect fit", () => {
    const fit = conformance(MODEL);
    expect(fit.fitness).toBe(1);
    expect(fit.notes).toEqual([]);
    expect(fit.steps.every((step) => step.state === "met")).toBe(true);
  });

  it("flags an invoice that runs ahead of goods issue", () => {
    const fit = conformance([
      "Order Received",
      "Credit Review",
      "Allocation",
      "Pick",
      "Pack",
      "Invoice Issued",
      "Invoice Dispatched",
      "Goods Issue",
      "Shipment",
    ]);
    expect(fit.steps.find((step) => step.activity === "Invoice Issued")?.state).toBe("ahead");
    expect(fit.fitness).toBeLessThan(1);
    expect(fit.notes.join(" ")).toMatch(/Invoice Issued/);
  });

  it("does not punish steps that have not happened yet", () => {
    const fit = conformance(["Order Received", "Credit Review", "Allocation", "Pick"]);
    expect(fit.fitness).toBe(1);
    expect(fit.steps.some((step) => step.state === "pending")).toBe(true);
  });

  it("treats a skipped credit review as a missing step", () => {
    const fit = conformance(["Order Received", "Allocation", "Pick", "Pack"]);
    expect(fit.steps.find((step) => step.activity === "Credit Review")?.state).toBe("missing");
    expect(fit.notes).toContain("Credit Review never happened");
  });
});

describe("harbor ledger", () => {
  const report = analyze(CASES, NOW);

  it("balances every order and stays inside the quarter", () => {
    expect(CASES).toHaveLength(84);
    for (const order of CASES) {
      const lines = Math.round(order.lines.reduce((sum, line) => sum + line.qty * line.price, 0) * 100) / 100;
      expect(order.amount).toBeCloseTo(lines, 2);
      expect(order.events.length).toBeGreaterThan(2);
      for (let index = 1; index < order.events.length; index += 1) {
        expect(Date.parse(order.events[index].timestamp)).toBeGreaterThan(Date.parse(order.events[index - 1].timestamp));
      }
      const first = Date.parse(order.events[0].timestamp);
      const last = Date.parse(order.events[order.events.length - 1].timestamp);
      expect(first).toBeGreaterThanOrEqual(Date.parse("2026-10-01T00:00:00Z"));
      expect(last).toBeLessThanOrEqual(NOW);
      const paid = order.payments.reduce((sum, payment) => sum + payment.amount, 0);
      const credited = order.credits.reduce((sum, credit) => sum + credit.amount, 0);
      expect(paid + credited + order.writeOff).toBeLessThanOrEqual(order.amount + 0.02);
    }
  });

  it("contains the situations the desk is built for", () => {
    const types = new Set(report.cases.flatMap((order) => order.exceptions.map((item) => item.type)));
    for (const type of [
      "credit-hold",
      "maverick",
      "bill-before-ship",
      "missed-promise",
      "rework",
      "unapplied",
      "short-pay",
      "dispute",
      "overdue",
      "return-no-rma",
    ]) {
      expect(types.has(type)).toBe(true);
    }
    expect(report.kpis.closed).toBeGreaterThan(20);
    expect(report.kpis.openAr).toBeGreaterThan(0);
    expect(report.kpis.unapplied).toBeGreaterThan(0);
    expect(report.graph.edges.length).toBeGreaterThan(8);
    expect(report.variants[0].count).toBeGreaterThan(1);
  });
});
