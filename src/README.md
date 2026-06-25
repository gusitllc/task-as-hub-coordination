# Reference Implementation (`src/`)

This directory contains an **original, clean-room, dependency-free** Node.js
reference that reduces the novel mechanism of the defensive publication to
practice. It is **illustrative, not production code** — it deliberately contains
no vendor, infrastructure, or proprietary detail. An in-memory store with a
per-row async mutex stands in for a relational database using
`SELECT … FOR UPDATE [SKIP LOCKED]`.

## What it shows

The Task-as-Hub coordination discipline:

- **One Task record owns a unit of work** for a mixed human/AI-agent workforce.
- **Write-time concurrency arbitration in lieu of a git branch:** concurrent
  actors race to `claimTask`; exactly one wins and the loser is told who holds it
  — **no repository write happens for the loser**.
- **Fencing token** gates the side-effecting repository write against a stale
  holder (`mayWriteRepo`).
- **Id-reference-only / no double entry:** work-sessions, notes, the timesheet
  rollup, and the activity ledger reference the Task by id; the request body is
  stored exactly once.
- **Mechanical effort rollup:** the timesheet `total_hours` is summed from
  referenced work-session durations — never hand-keyed.

## Files

| File | Purpose |
|---|---|
| `task-hub.js` | The hub: FSM, write-time `claimTask` arbitration, fencing tokens, id-reference stores, mechanical `rollupTimesheet`. |
| `demo.js` | Runnable end-to-end scenario (mirrors §10 of the whitepaper). |
| `self-check.js` | Assertions verifying R1, R3, R4, R5, R6. |

## How to run

Requires Node.js 16+ (no dependencies, no install step):

```bash
node src/demo.js          # end-to-end scenario, prints each stage
node src/self-check.js     # invariant assertions; exit 0 = all pass
```

Expected `demo.js` highlights: exactly one Task per ask (idempotent), one agent
GRANTED and one CONFLICT on the concurrent claim, the holder logging
work-sessions and notes, auto-completion on the resolution note, and a timesheet
`total_hours = 1.0` derived from the two 30-minute sessions (30m + 30m).

## Mapping to the whitepaper

See [../DEFENSIVE-PUBLICATION.md](../DEFENSIVE-PUBLICATION.md) §9 (Enablement) and
Appendix C (Reference-Implementation Index). The requirements R1–R10 are defined
in §3 of the whitepaper.

---

*Copyright 2026 Gus IT LLC (Florida, USA). Licensed under AGPL-3.0-or-later.*
