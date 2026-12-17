# Tracewell

Live demo: [pragatisingh17.github.io/tracewell](https://pragatisingh17.github.io/tracewell/)

![Harbor Supply control tower](docs/control-tower.png)

Tracewell is an order-to-cash control tower for a wholesale distributor. It replays one quarter at Harbor Supply Co.: credit review, warehouse, shipment, invoice, cash application, disputes, and returns. The point is not another order form. Every sales order is a case, and the case is a trace.

The ledger is synthetic. The questions are the ones a billing desk actually has. Which orders left the path we claim to follow? Where does time sit between two steps? Which cash arrived and never got applied?

![Directly-follows map of the quarter](docs/process-map.png)

## What you can do

- Read the quarter from the control tower: straight-through rate, cycle time, open receivables, on-time shipment, exceptions, unapplied cash.
- Inspect a directly-follows graph. Arc thickness is volume. Color is the median wait, so one stuck order cannot repaint the quarter.
- Rank variants. Two orders share a variant when they walked the same activities in the same order.
- Open any case and see fitness against the reference path, the exception list, the timeline, the lines, and the cash.
- Replay a case across the map.
- Work the exception desk. Marking an item handled clears it in this browser. It does not rewrite the quarter.
- Download the event log as CSV (`case_id`, `activity`, `timestamp`, `resource`) and drop it into another process-mining tool.

## How the numbers are made

**Directly-follows graph.** For each case, every pair of consecutive activities becomes an arc. The arc stores the count and the median wait.

**Fitness.** The reference path is:

`Order Received → Credit Review → Allocation → Pick → Pack → Goods Issue → Shipment → Invoice Issued → Invoice Dispatched → Payment Received → Cash Applied → Closed`

A step that never happened costs 0.10. A step that ran before the activity it depends on costs 0.12. A repeated step costs 0.08, except a second shipment, which is a split delivery rather than rework. Steps that have not happened yet, because the order is still open, are pending. They are not deviations.

**Exceptions are a separate list.** An order can fit the path and still be on the desk: a missed promise, a short payment, a credit hold, cash that was never applied, a return with no RMA, an invoice raised before goods issue. Fitness answers "did the sequence match?" The desk answers "did someone need to intervene?"

Straight-through means a closed order with fitness 1 and an empty exception list.

## Run it

```bash
npm install
npm test
npm run dev
```

Open the local URL Vite prints. `npm run build` typechecks and writes `dist/`.

## Stack

React, TypeScript, and Vite. No UI kit and no backend. The quarter is generated from a fixed seed so the same 84 orders appear on every machine. Process mining is implemented in `src/mining.ts` and checked in `src/mining.test.ts`.
