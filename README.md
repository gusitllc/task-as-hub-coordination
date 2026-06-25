# Task-as-Hub Coordination for a Mixed Human/AI-Agent Workforce

> A single database-backed **Task** record owns a unit of work and arbitrates
> concurrent human/AI-agent writes through its state machine — replacing the
> git branch as the coordination primitive — while a strict id-reference-only
> invariant keeps the calendar, notes, timesheet, and activity ledger free of
> duplicated data.

![status](https://img.shields.io/badge/status-published-brightgreen)
![type](https://img.shields.io/badge/type-defensive--publication-blue)
![prior-art](https://img.shields.io/badge/prior--art-established-informational)
![license](https://img.shields.io/badge/license-AGPL--3.0-green)
![date](https://img.shields.io/badge/published-2026--06--25-lightgrey)

---

## 📌 Defensive Publication / Prior-Art Notice

**This repository is a Technical Defensive Publication.** It is published
intentionally and publicly to establish **dated, citable prior art**.

| | |
|---|---|
| **Publisher / copyright holder** | Gus IT LLC (Florida, USA) |
| **Author** | Gustavo Assuncao, PhD |
| **Publication date** | 2026-06-25 |
| **Version** | 1.0 |
| **Document type** | Technical Defensive Publication (public prior art) |
| **Classification** | Public |
| **License** | AGPL-3.0-or-later (copyleft; commercial license available) |
| **Deposit channel** | To be assigned (IP.com / Zenodo / arXiv) — establishes a public, dated, citable prior-art record. |

There is intentionally **no patent claim** asserted here. The disclosure is
designed to be enabling and complete so that the techniques it describes are
placed in the public domain of knowledge and remain **freely practiceable by
anyone**.

---

## Abstract

When a software organization runs both human employees and a fleet of
autonomous AI agents that pick up and execute work concurrently, two recurring
failures appear. First, teams reach for the **version-control branch** as the
unit of work ownership — but a branch is a weak coordination primitive: it does
not model assignment, lifecycle, blockage, or effort, and concurrent agents
operating on a shared repository collide because branch identity says nothing
about who *holds* a unit of work. Second, the same work data — the request, the
hours spent, the progress narrative, the outcome, the billable effort — gets
**re-entered** across a ticketing tool, a calendar, a notes app, and a
timesheet, producing drift and an unauditable record.

This publication describes a coordination architecture that resolves both. A
single mutable **Task** row in a relational database is the *authoritative
owner* of a unit of work for a mixed human-and-AI workforce. Every intake
channel (UI, chat, mailbox, issue tracker, code-review, agent-to-agent
dispatch) resolves to one idempotent call that creates **exactly one** Task,
carrying an `origin_ask_ref` back to the channel's own system-of-record rather
than copying it. Work sessions (calendar events), progress notes, the
resolution note, the timesheet rollup, and the activity ledger each reference
the Task **by foreign key** — an **id-reference-only, no-double-entry**
invariant. Effort totals are *mechanically aggregated* from the durations of
referenced work-session events, never hand-keyed. Critically, concurrent agents
acquire and arbitrate write ownership at **task-record write time** through the
Task's finite-state lifecycle (`open → in_progress → blocked/complete`), so the
**Task — not the branch — owns the work**, and conflicting concurrent claims
are serialized by the record's state machine before any repository write
occurs. The result: every unit of work has one auditable owner, an AI persona's
workday is as legible as a human employee's, and branch-ownership conflicts
among concurrent agents are eliminated structurally.

---

## Why this is published

We publish this as a **defensive measure**. The technique — a Task-as-hub work
discipline spanning a mixed human/AI workforce, with the Task record (not a git
branch) arbitrating concurrent agent writes — is visible in any deployed product
that uses it, so it cannot be a durable trade secret. The realistic risk is not
that we lose a patent race; it is that **someone else patents the technique and
then blocks us (and everyone) from practicing it**. By publishing a complete,
enabling, timestamped disclosure now, we place the technique in the public prior
art so that it remains free for all to use and cannot later be monopolized. This
is the same logic that motivates classic defensive publication: trade a
speculative, low-value patent for guaranteed freedom to operate.

---

## Table of Contents

| Document | What it contains |
|---|---|
| **[DEFENSIVE-PUBLICATION.md](DEFENSIVE-PUBLICATION.md)** | The full whitepaper: architecture, mechanics, data model, claims, prior-art delta, worked example, evaluation methodology. |
| [docs/PRIOR-ART.md](docs/PRIOR-ART.md) | Prior-art landscape, the delta table, and an honesty attestation. |
| [docs/FIGURES.md](docs/FIGURES.md) | All Mermaid figures with captions (Figure 1..N). |
| [docs/OPEN-SOURCE-APP.md](docs/OPEN-SOURCE-APP.md) | The planned open-source reference app and an AKS/Kubernetes deployment sketch. |
| [src/](src/) | Original, clean-room illustrative reference implementation. |
| [LICENSE](LICENSE) / [NOTICE](NOTICE) | AGPL-3.0-or-later license and attribution + defensive-publication statement. |
| [CITATION.cff](CITATION.cff) | Machine-readable citation metadata. |

---

## Planned open-source app

This publication is intended to seed a small **open-source reference
application** that demonstrates the Task-as-hub discipline end to end — intake
adapters, the Task state machine with write-time arbitration, the
id-reference-only data model, and the mechanical timesheet rollup. See
[docs/OPEN-SOURCE-APP.md](docs/OPEN-SOURCE-APP.md) for the scope, minimal
architecture, and a generic Kubernetes deployment sketch.

---

## License & Citation

Licensed under the **GNU Affero General Public License v3.0** — see [LICENSE](LICENSE). AGPL-3.0-or-later
includes an express patent grant, which is appropriate for an open prior-art
release.

To cite, see [CITATION.cff](CITATION.cff), or use:

> Assuncao, G. (2026). *Task-as-Hub Coordination for a Mixed Human/AI-Agent
> Workforce* (Version 1.0) [Technical Defensive Publication]. Gus IT LLC.

---

*Copyright 2026 Gus IT LLC (Florida, USA). Published 2026-06-25.*
