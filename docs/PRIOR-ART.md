# Prior-Art Landscape

This document expands the prior-art treatment in the main whitepaper
([../DEFENSIVE-PUBLICATION.md](../DEFENSIVE-PUBLICATION.md), §4–§5 and
Appendix A). It records what is well-trodden, what is candidate-novel, the
per-feature delta, and an explicit honesty attestation about search scope.

---

## 1. Well-trodden (commodity) ground

The architecture is assembled deliberately from established building blocks. We
do **not** claim to have invented any of these individually.

| Block | Representative prior art | What it establishes |
|---|---|---|
| Work-item-as-hub + branch/PR linking | Jira, Azure DevOps Boards | A tracked item is the hub; branches/PRs link to it |
| Omnichannel intake → one record | ServiceNow | Many channels funnel into a single ticket |
| Calendar-derived effort | TimeCamp, Toggl; **US 9,659,260 B2** | Timesheets derived from calendar events |
| Mixed human/agent system of record | Workday Agent System of Record (ASOR) | A record spanning human + agent populations |
| Shared-state multi-agent coordination | **STORM** (state management); **ESAA** (event-sourced agents) | Shared mutable/event-sourced state coordinating agents |
| Row-level write serialization | Postgres `SELECT … FOR UPDATE`, `SKIP LOCKED`, advisory locks | Serializing concurrent writers on a row |
| Stale-holder prevention | Fencing tokens (distributed-locking literature) | A token gates side-effecting actions against stale holders |
| Single-source-of-truth modeling | Relational normalization (3NF) | One fact, one place; references not copies |
| Shared-state managers | **US 9,020,885**, **US 8,375,086** | General shared-state management for concurrent processes |
| Fleets of code-change agents | Google "Rosie"; Ziftci et al., *Migrating Code At Scale With LLMs At Google*, FSE 2025 | Many automated agents changing shared code — the motivating concurrency problem |

---

## 2. Candidate-novel (the asserted delta)

The contribution is a **specific combination**, not any single element. A single
Task record that simultaneously:

1. **Owns a mixed human/AI unit of work** (one schema, partitioned by
   `actor_type`), created by a single idempotent intake that links rather than
   re-copies the originating ask;
2. **Enforces an id-reference-only, no-double-entry invariant** across calendar
   work-sessions, progress/resolution notes, the timesheet rollup, and the
   activity ledger (each entity has exactly one owning table); and
3. **Arbitrates concurrent agent writes at record-write time in lieu of
   git-branch ownership** — a row lock plus a finite-state guard serializes a
   conflicting claim *before* any repository write, and a fencing token gates the
   write — with **mechanically derived** effort (timesheet hours = Σ referenced
   work-session durations, never hand-keyed).

No single prior source combines all three for a workforce explicitly composed of
both humans and autonomous AI agents.

---

## 3. Prior-Art Delta Table

| Prior source | What it has | What it LACKS | What THIS adds |
|---|---|---|---|
| Jira / Azure DevOps work-item-as-hub | Tracked item; branch/PR links; manual effort | Item does not **arbitrate concurrent repo write ownership**; effort hand-entered | Hub **arbitrates writes at record-write time** + **mechanical** effort sum |
| Branch-per-agent orchestration | File isolation per agent | No assignment/lifecycle/effort; **no arbitration** before merge | **DB Task FSM** serializing claims *before* any repo write |
| ServiceNow omnichannel intake | Many channels → one ticket | Human service-desk only; no mixed human/AI **work-execution** + arbitration | One idempotent `createTaskFromAsk` for a **mixed** workforce + `origin_ask_ref` (link, not copy) |
| Calendar→timesheet (US 9,659,260 B2) | Effort from calendar | Not bound to a hub that **owns concurrent agent writes** | `total_hours` summed from sessions referencing the **arbitrated** Task |
| Workday ASOR | Mixed human/agent SoR | Not a **unit-of-work record** arbitrating **repository** writes | The **Task** is the hub *and* the write-arbitration point |
| STORM / ESAA / US 9,020,885 | Shared mutable/event-sourced agent state | Not a **task record replacing a branch** wrapped in a no-double-entry model | **Task-as-hub** + branch-displacing arbitration + no-double-entry as one discipline |

---

## 4. Patentability posture (for transparency)

Independent screening of this technique rated it **weak** for both the US
(≈14/100) and EU/EPO (≈7/100):

- **US:** likely §101-abstract (organizing human activity / record-keeping on
  generic DB/calendar/timesheet components); §103 obvious as a combination of
  commodity elements.
- **EU/EPO:** work coordination, intake, timesheets, notes, and RBAC are
  administrative aims that do not contribute to inventive step; the only candidate
  technical effect (write-time concurrency arbitration on shared state) is
  disclosed by STORM/ESAA/US 9,020,885.

Because the realistic risk is **being blocked** rather than losing a patent race,
the chosen strategy is **defensive publication** — exactly this document.

---

## 5. Honesty attestation

The prior-art search behind this document is **directional, not exhaustive**. It
reflects a good-faith review of the named products, papers, and patents as of
**2026-06-25**. No formal USPTO/EPO full-text or claim-chart search was
conducted. This disclosure asserts **no** individual-element novelty; it is
published to secure freedom to operate by establishing public prior art. Anyone
relying on patentability conclusions should perform their own professional search.
