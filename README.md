# GPU Infrastructure Finance Simulator

[![Watch the 91-second demo](docs/demo/demo-still.jpg)](https://github.com/ZolekaCoder/gpuifs/blob/main/docs/demo/gpuifs-demo-captioned.mp4)

**[▶ Watch the 91-second demo](https://github.com/ZolekaCoder/gpuifs/blob/main/docs/demo/gpuifs-demo-captioned.mp4)**: a captioned 1080p recording of the running app, filmed with the deterministic Mozaik replay. It is also available [with a scratch voice track](https://github.com/ZolekaCoder/gpuifs/blob/main/docs/demo/gpuifs-demo-scratch-voice.mp4); the timed captions are in [SRT](docs/demo/gpuifs-demo.srt).

A desktop simulation for the Mozaik multi-agent finance hackathon. A GPU cloud operator's finance director faces a four-week delay in Site A utility power and compares two responses:

- **Wait** for Site A power.
- **Relocate** four of the eight racks to Site B.

Three [Mozaik](https://www.npmjs.com/package/@mozaik-ai/core) agents negotiate one shared proposal: Operations, Lab Commercial and Treasury. A deterministic, event-sourced cash ledger computes every balance and makes the ranking.

## How it works: edit → agents → decision

Commit **one edit** in one of three places:
- the commissioning schedule (graphite, left),
- the commercial agreement (signed terms beside the proposed amendment),
- the payment timeline (drag a receipt or change its date or intraday order).

You can also type it into **Change one thing**.

Each commit creates a scenario revision. The engine validates it, and the Electron main process starts a Mozaik run for that revision. Five agents each own objects:

| Agent | Owns |
| --- | --- |
| Operations | Deployment schedule and rack placement |
| Procurement | Supplier quote and relocation payment |
| Contracts | Signed contract versus proposed amendment |
| Lab Commercial | Early-service invoices, acceptance and deposit |
| Treasury | Settlement schedule, minimum cash and ranking |

An agent wakes **only** if the edit touches a field it watches or another agent hands it work. It then appears as an annotation attached by a leader line to the exact field it is examining. Handoffs draw a brief trace between the two affected objects.

Every accepted consequence is emitted as an event: revision, agent, object ID, field, previous value, new value and evidence ID. The owning panel animates only after that event arrives. Late events from superseded revisions are discarded. The full event stream lives in the on-demand **Audit trail** drawer.

### Acceptance runs (audit drawer closed)

| | |
| --- | --- |
| ![Before](docs/screenshots/1-before-edit.png) | ![Ripple](docs/screenshots/2-commissioning-ripple.png) |
| 1. Agreed deal (amendment and $20k deposit before payment): **Relocate +$2,000** | 2. Commissioning 7 → 14 days. Operations moves PHY-COM-B01 to 18 Jan. Lab strikes **RCV-ES-W2 ($24,000)**: week 2 is no longer billable. The Lab → Treasury trace runs |
| ![Settled](docs/screenshots/3-commissioning-settled-wait-wins.png) | ![Deposit](docs/screenshots/4-deposit-after-same-day-breach.png) |
| 3. Treasury: Relocate $78,000 vs Wait $100,000. **Wait wins by $22,000**. Procurement and Contracts stay idle | 4. Deposit moved after the supplier payment. Only Treasury acts: **$20,000 below minimum at PAY-REL-001 (same day)**. The equipment scene stays still. Lab attaches an *unsigned* proposal |

Every frame of both runs is in `docs/run1-commissioning/` and `docs/run2-deposit/`. Regenerate them with:

```bash
npm run build && npx electron . --capture=commission --out=docs/run1-commissioning
npm run build && npx electron . --capture=deposit --out=docs/run2-deposit
```

## Launch

```bash
npm install
npm start          # builds the renderer and Electron bundles, then opens the app (1440 × 900)
```

It needs Node 20 or later. The app opens directly into **Scenario 01 · Site A power delay** with the signed-contract case loaded and the relocation payment selected.

| Command | Purpose |
| --- | --- |
| `npm start` | Build and launch the desktop app |
| `npm test` | Acceptance tests (engine) and Mozaik negotiation tests (replay) |
| `npm run ripple` | Run both acceptance edits through Mozaik in the terminal and print the event stream |
| `npm run ripple -- --live` | The same with a live model (needs `ANTHROPIC_API_KEY`) |

### Run modes

| Mode | What runs | Credentials |
| --- | --- | --- |
| **Recorded replay** (default) | The real Mozaik runtime: participants, situation handlers, concurrent agent loops, tool calls and events. The only difference is the inference runner. A **deterministic, scripted model** (`src/agents/replayModel.ts`) is plugged in through `inferenceRunnerConfig.runner`. It calls each phase's tools in a fixed order and writes the handoff from the tool outputs using fixed rules. | None |
| **Live Mozaik** | The same runtime with Mozaik's default inference runner. The default model is `claude-sonnet-5-5`; override it with `MOZAIK_MODEL`. Agents return structured JSON that matches a strict schema. | `ANTHROPIC_API_KEY` in the environment or in `.env` (see `.env.example`) |

The replay is clearly labelled in the UI: in the header toggle, the Agent decisions tab and the footer. It is reproducible run to run (tested).

## Screen

```
┌ header: title · scenario · case · revision · sim date · USD · run mode ─────────────┐
├──────────────────────────────── 70% ──────────────────────┬──────── 30% ────────────┤
│ 3D cutaway, Site A | Site B  (≈ ⅓ height)                  │ Engine verdict          │
├────────────────────────────────────────────────────────────┤ Terms: signed vs Rnn    │
│ Equipment lane  · milestones                               │ Tabs: Event | Evidence  │
│ Invoices/settlements lane · draggable proposed receipts    │       | Agent decisions │
│ Operator cash step chart: Wait ┄ Relocate ─ Min rule ━     │                         │
├ footer: clock · ◀ ▶/❚❚ ▶ · reset · scrubber · Run / Re-run agents ──────────────────┤
```

**Interactions**

- **Move racks.** Click movable racks (A5–A8) to select one to four. Then either drag a selected rack onto a free Site B bay, or use **Move selected racks** in the Event tab (keyboard accessible). Before you commit, the preview shows destination capacity, relocation cost (or *Supplier quote required*) and the earliest commissioning date. Committing creates a *proposed* deployment as a new revision. Racks change physical state only when the clock reaches `PHY-MOV-001`, `PHY-INS-B01`, `PHY-PWR-B01`, `PHY-COM-B01` and `PHY-ACC-B01`.
- **Edit terms.** Each edit creates a scenario revision (`R02`, `R03`, …). The editable terms are racks moved, commissioning lead time, partial acceptance, deposit amount, deposit refusal, proposed settlement date and intraday order. The signed column stays visible beside every edit. Unapproved terms are tagged **hyp.** and the revision chip reads *Hypothetical*.
- **Drag a proposed receipt** (`RCV-DEP-001`, `RCV-ES-Wk`) along the timeline. It snaps to a day, and balances and breach intervals recompute live from the engine. When the deposit shares a date with the supplier payment, the inspector shows **Before / After supplier payment**. The Wait line never moves.
- **Inspect a point** on either cash line. You get opening balance, event amount, closing balance, minimum required and headroom for **both plans**. Each source ID opens the exact clause, schedule row or quote line in the Evidence tab.
- **Clock.** Step forward and back move exactly one ledger event, including events on the same date. Keys: `←` and `→` step, `Space` plays or pauses.
- **Agents.** **Run agents** launches the negotiation on the current revision. Any edit after a run marks the results **stale**, and they are discarded rather than applied. A fresh agreement can be applied as a new hypothetical revision.

## Architecture

```
src/engine/          deterministic, framework-free TypeScript (used by UI, agents and tests)
  money.ts           integer cents, formatting
  dates.ts           simulation calendar (day 0 = Mon 04 Jan 2027, window = days 0–27)
  dealpack.ts        FICTIONAL deal pack with stable evidence IDs; public sources kept separate
  scenario.ts        Terms, signed baseline, case presets, revisions and diffs
  ledger.ts          event builder, per-plan ledger, breach intervals, ranking, rack states, move preview
src/agents/          Mozaik orchestration (Node / Electron main process)
  ripple.ts          per-revision Mozaik run: wake owners, findings, accepted changes, handoffs, remedy proposals
  tools.ts           inspect_changes (engine diff per domain), read_evidence, run_ledger, evaluate_remedies
  prompts.ts         role instructions, strict output schema, field ownership
  replayModel.ts     deterministic InferenceRunner for credential-free replay (paced for viewing)
  staleness.ts       revision-bound freshness checks
src/ui/              React + react-three-fiber renderer
electron/            main process (hosts Mozaik, IPC, screenshot capture) and preload bridge
tests/               acceptance.test.ts (engine), agents.test.ts (Mozaik replay)
```

### Financial engine

- **Event-sourced.** `buildEvents(terms)` emits ledger events. Each has a stable ID, an explicit settlement day and an intraday `seq`: milestone 10, deposit-before 20, supplier payment 30, transit 31, deposit-after 40, invoice 50, receipt 60. Events are sorted by `(day, seq, id)`.
- **Integer cents** throughout. `assertCents` guards every balance.
- **Four separate quantities:**
  - cash settled
  - invoiced but outstanding (AR)
  - incremental early-service charges
  - relocation cost

  Issuing an invoice never changes cash. A deposit goes into a credit pool and is applied to the earliest invoices at settlement, so each receipt is gross minus credit.
- **Minimum cash is a threshold.** The balance is tested after *every* settlement, including intraday ones. A same-day dip that recovers still opens a breach interval flagged `intraday`, and it stays visible on the chart.
- **Ranking:**
  1. Feasibility at every event.
  2. Among feasible plans, end-of-window cash after relocation cost.
  3. Outcomes: `RELOCATE`, `WAIT`, `NO_FEASIBLE_PLAN`, or `QUOTE_REQUIRED` (ranking withheld).
- **Comparison window.** Both plans are measured over the same four-week window. Excluded flows are disclosed in the Evidence tab:
  - Site A energisation on 01 Feb.
  - Base-contract billing after all eight racks are accepted, which starts on the same date with the same amounts in both plans.

### Mozaik feedback loop

Each run calls `defineRuntime()` and `initializeRuntime({ state, inferenceRunnerConfig })` on a fresh runtime. `DealState extends RuntimeState` holds the shared, versioned proposal. The three agents are built with `createAgent({ instruction, tools, handlers })`. A coordinator built with `createHuman` routes handoffs by reacting to `model.answer` events and publishing custom `SemanticEvent`s with `sendEvent`. Every reaction is a `SituationSpecification` plus a `SituationProcessor`; no participant polls.

1. `deal.opened` → all three agents start `runLoop` **concurrently** to gather evidence.
2. `proposal.requested` → **Operations** proposes the earliest physically feasible deployment (supplier quote schedule).
3. `proposal.revised` → **Lab Commercial** checks workload and acceptance (`evaluate_acceptance`). The signed terms give $0 before full acceptance, so Lab proposes partial acceptance under the amendment.
4. `schedule.verify` → **Operations** checks the commissioning crew plan. If the commissioning date changes, the revenue calculation is **invalidated** and `schedule.changed` sends the updated capacity schedule back to Lab (`recheck`).
5. `proposal.revised` → **Treasury** runs `run_ledger`. The objection text always comes from the engine, for example *"$20,000 below minimum immediately after relocation (PAY-REL-001, …)"*.
6. `treasury.objected` → **Lab** counters with an authorised deposit (≤ $20,000, before the supplier payment) or refuses.
7. Treasury reruns the ledger. The engine records the decision: `AGREED_RELOCATE`, `WAIT`, `NO_FEASIBLE_AGREEMENT` or `QUOTE_REQUIRED`.

Every handoff records:
- agent, phase and proposal version
- scenario revision
- evidence IDs
- ledger event IDs, the same ones used in the chart, inspector and replay
- objection raised or answered
- changed fields

Agents can only change fields they own (`prompts.ts → OWNED_FIELDS`). The orchestrator rejects out-of-authority changes and records the rejection: non-movable racks, deposits above authority, and deposits when the Lab refuses. If Treasury's text disagrees with the engine, the engine prevails.

## Reference case: acceptance results

All of these are asserted in `tests/acceptance.test.ts` against `src/engine`, the module the UI imports:

| Case | Result |
| --- | --- |
| Signed terms, 4 racks moved | Cash $100,000 → $30,000. Minimum headroom −$20,000. No early-service receipts. Commissioned racks remain unaccepted. Ranks **Wait**. |
| Amendment, 3 billable weeks, no deposit | $72,000 charges. End cash +$2,000 vs Wait after the $70,000 move. The initial breach still occurs, so it ranks **Wait**. |
| $20,000 deposit before relocation | $100,000 → $120,000 → $50,000. Collections $4,000 + $24,000 + $24,000 = $52,000. Feasible at headroom $0. Ranks **Relocate** (+$2,000). |
| Same deposit after relocation | Closing cash $50,000, but an intraday $20,000 breach (`PAY-REL-001 → RCV-DEP-001`) is kept. Ranks **Wait**. |
| Two-week commissioning | 2 billable weeks give $48,000. Relocate ends $22,000 behind Wait. |
| Missing quote (2 racks) | *Supplier quote required*, `QUOTE_REQUIRED`, ranking withheld until a quote is entered. |
| Rejected deposit | No deposit receipt, the breach remains. The agents reach *No feasible agreement*. |
| Stale agent response | Results for R03 are discarded after an edit creates R04. The exact message is asserted. |

## Assumptions

- Day 0 is Monday 04 Jan 2027. Billable weeks run Monday to Sunday. Invoices are issued at the start of a billable week and settle at its week-end (Sunday). A week is billable only if the racks were commissioned and accepted before it started.
- Physical schedule from the quote: de-install and transport on day 0, installed at Site B on day 1, powered on day 2, commissioned on the day the commissioning lead time ends. Partial acceptance takes effect on the commissioning date, only under the proposed amendment.
- The early-service rate scales per accepted rack. Lots smaller than four racks have no supplier price until a judge enters one, and that price is labelled hypothetical.
- A deposit is unrestricted cash on receipt and a credit against later invoices. Any credit left unapplied at the end of the window is disclosed as a liability.
- The sample site layout is illustrative.

## Sources

- **Fictional deal pack** (`src/engine/dealpack.ts`). Every financial input carries a source ID:
  - `TRY-POL-2027`: treasury policy
  - `SITE-A-SCH`: Site A schedule
  - `SITE-B-CAP`: Site B capacity register
  - `QUO-SUP-0147`: supplier quote
  - `OPS-COMM-07`: commissioning crew plan
  - `MSA-CUST-2026`: signed contract
  - `AMD-LAB-01`: unsigned amendment
  - `LAB-AUTH-03`: Lab authority memo

  These are invented for the hackathon.
- **Public industry references** (`PUBLIC_SOURCES`) are used only for the physical plausibility of the 3D model. They are listed separately in the Evidence tab and feed no number:
  - EIA-310 rack geometry
  - ANSI/TIA-942 aisles and pathways
  - ASHRAE TC 9.9 airflow orientation
  - Uptime Institute topology

## Privacy and telemetry

`@mozaik-ai/core` includes a cloud exporter that sends agent events to Mozaik Cloud **only if** `MOZAIK_API_KEY` is set. Leave it unset to keep everything local. The app silences the exporter's repeated "telemetry disabled" console notice. Live mode sends the deal-pack excerpts returned by tools to the configured model provider.

> **Note (v2):** The "Mozaik feedback loop" section above describes v1's fixed negotiation. v2 replaces it with the per-revision ripple (`src/agents/ripple.ts`, tests in `tests/ripple.test.ts`) described under *How it works*. Treasury's objection and Lab's counter-offer still happen, but Lab's counter now appears as an unsigned proposal you choose to apply.
