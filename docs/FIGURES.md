# Figures

All Mermaid figures from the whitepaper, collected with captions. They render on
GitHub. Cross-referenced from
[../DEFENSIVE-PUBLICATION.md](../DEFENSIVE-PUBLICATION.md).

---

## Figure 1 — System architecture

Intake adapters fan into one idempotent entry point that writes a single Task; all
downstream stores reference the Task by id; the arbitration core gates concurrent
agent writes to the shared repository.

```mermaid
flowchart TB
    subgraph Intake["Intake Adapters (any channel)"]
      UI[UI request]
      CHAT[Chat / assistant]
      MAIL[Mailbox]
      ISSUE[Issue tracker]
      REVIEW[Code-review finding]
      DISPATCH[Agent-to-agent dispatch]
    end

    UI --> E
    CHAT --> E
    MAIL --> E
    ISSUE --> E
    REVIEW --> E
    DISPATCH --> E

    E["createTaskFromAsk( ask )<br/>(idempotent — exactly one Task)"]

    subgraph Hub["Task Hub (authoritative owner)"]
      TASK[(tasks)]
      ASSIGN[(task_assignees)]
    end

    E --> TASK
    TASK --- ASSIGN

    subgraph Arb["Arbitration core"]
      LOCK["row lock + FSM<br/>claim-at-write-time"]
    end

    AGENTS["Concurrent actors<br/>(humans + AI personas)"] -->|claim| LOCK
    LOCK -->|serialized| TASK
    LOCK -.->|only the holder may write| REPO[(shared code repository)]

    subgraph Refs["Id-reference-only stores"]
      EVT[(events / work_sessions)]
      NOTE[(notes: progress + resolution)]
      TS[(time_entries: rollup)]
      LEDGER[(day_activities)]
    end

    TASK -->|task_id| EVT
    TASK -->|task_id| NOTE
    TASK -->|task_ref| TS
    TASK -->|details.task_ref| LEDGER
    EVT -->|durations summed| TS

    GATE["Capability gate<br/>requireAuth / requireCapability"] -.-> Hub
    GATE -.-> Refs
```

---

## Figure 2 — Task lifecycle state machine

Legal transitions only; the FSM is the arbitration surface. Illegal transitions
(e.g., `open → complete`) are rejected by the guard.

```mermaid
stateDiagram-v2
    [*] --> open : createTaskFromAsk
    open --> in_progress : pickup (claim accepted)
    open --> cancelled : cancel
    in_progress --> blocked : park (dependency)
    blocked --> in_progress : unblock
    in_progress --> complete : all required resolution notes filed
    in_progress --> cancelled : cancel
    blocked --> cancelled : cancel
    complete --> [*]
    cancelled --> [*]
```

---

## Figure 3 — Write-time arbitration data-flow

Two agents race; the row lock plus FSM serialize the claim; only the holder with a
matching fencing token may write the repository.

```mermaid
flowchart LR
    A1[Agent A: claimTask] --> L{row lock<br/>FOR UPDATE}
    A2[Agent B: claimTask] --> L
    L -->|wins| G[GRANTED<br/>status=in_progress<br/>token=N]
    L -->|queued then sees held| C[CONFLICT<br/>held_by=A]
    G --> W{mayWriteRepo?<br/>holder + token match}
    C -.->|no repo write| X[backoff / pick next open Task]
    W -->|yes| R[(repository write)]
    W -->|stale token| D[denied]
```

---

## Figure 4 — Data model (ER)

The Task is the hub; every other entity references it by id. No body is duplicated.

```mermaid
erDiagram
    TASKS ||--o{ TASK_ASSIGNEES : "has"
    TASKS ||--o{ EVENTS : "task_id"
    TASKS ||--o{ NOTES : "task_id"
    TASKS ||--o| TIME_ENTRIES : "task_ref"
    TASKS ||--o{ DAY_ACTIVITIES : "details.task_ref"
    EVENTS ||--o{ TIME_ENTRIES : "summed into total_hours"

    TASKS {
        int id PK
        text body "stored once"
        varchar actor_type "human|persona"
        varchar status "FSM state"
        varchar claimed_by "arbitration holder"
        bigint claim_token "fencing"
        varchar origin_ask_ref "link, not copy"
    }
    TASK_ASSIGNEES {
        int id PK
        int task_id FK
        varchar assignee_type "persona|human|group"
        varchar assignee_id
    }
    EVENTS {
        int task_id FK
        varchar event_kind "work_session"
        ts start_at
        ts end_at
    }
    NOTES {
        int task_id FK
        varchar note_kind "progress|resolution"
    }
    TIME_ENTRIES {
        int task_ref FK
        json related_event_ids "references"
        json related_note_ids "references"
        numeric total_hours "DERIVED"
    }
    DAY_ACTIVITIES {
        json details "task_ref inside"
    }
```

---

## Figure 5 — Worked-example sequence

Two agents race; the Task arbitrates (one wins, one is told who holds it); the
holder works and reports; the rollup is mechanical.

```mermaid
sequenceDiagram
    participant RB as Code-review bot
    participant API as createTaskFromAsk
    participant T as Task #42 (hub)
    participant A as Agent-A
    participant B as Agent-B
    participant TS as Timesheet rollup

    RB->>API: ask(origin=review:comment/9471)
    API->>T: INSERT one Task (body stored once, status=open)
    par concurrent claim
        A->>T: claimTask(42)
        B->>T: claimTask(42)
    end
    T-->>A: GRANTED(token=1, status=in_progress)
    T-->>B: CONFLICT(held_by=Agent-A)
    B-->>B: back off → next open Task
    A->>T: log work_session 1, 2 (task_id=42)
    A->>T: progress notes (task_id=42)
    A->>T: resolution note → completion rule met
    T-->>T: status=complete
    A->>TS: rollupTimesheet(42)
    TS-->>TS: total_hours = sum(ws1, ws2) = 1.00 (DERIVED)
```
