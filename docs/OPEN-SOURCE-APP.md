# Planned Open-Source Reference App: `task-hub`

This defensive publication is intended to seed **one small open-source reference
application** that demonstrates the Task-as-hub discipline end to end. This
document describes the planned app, its minimal architecture, how it maps to the
invention, and a **generic** Kubernetes/AKS deployment sketch (no internal cluster
identifiers).

---

## 1. What it does

`task-hub` is a self-contained service that:

1. Accepts an **ask** on any of several intake adapters and creates **exactly one**
   Task (idempotent on the originating reference).
2. Lets human and AI-agent actors **claim** a Task; concurrent claims are
   **arbitrated at write time** by the Task record (row lock + finite-state guard +
   fencing token), so the Task — not a git branch — owns the work.
3. Records **work-sessions** (calendar events) and **progress/resolution notes**
   that reference the Task by id (no double entry).
4. On completion, produces a **timesheet rollup** whose `total_hours` is summed
   mechanically from the referenced work-sessions.
5. Exposes a **read-only human/AI accountability view** behind capability checks.

It is a reference for the *technique*, not a product.

---

## 2. Minimal architecture

```mermaid
flowchart LR
    subgraph Adapters
      WH[Webhook adapter]
      MB[Mailbox poll]
      DP[Dispatch endpoint]
    end
    WH --> API
    MB --> API
    DP --> API
    API["task-hub service<br/>(stateless, HTTP)"] --> DB[(PostgreSQL<br/>FOR UPDATE / SKIP LOCKED)]
    API --> VIEW["Read-only human/AI views"]
    JOB["rollup job<br/>(on-complete / scheduled)"] --> DB
```

- **Service:** a stateless HTTP service. All coordination state lives in PostgreSQL;
  horizontal replicas are safe because arbitration is row-locked in the DB.
- **Database:** PostgreSQL, using `SELECT … FOR UPDATE` (and `SKIP LOCKED` for the
  dispatcher) to implement write-time arbitration; fencing tokens in a column.
- **Rollup job:** a worker (cron or on-complete trigger) that builds the timesheet
  entry by summing referenced work-session durations.
- **Auth:** `requireAuth` on every data route; `requireCapability` on every
  mutation; the AI view filters to agent-authored rows only.

---

## 3. How it maps to the invention

| Invention element | App component |
|---|---|
| Single idempotent intake (R1) | Adapters → one `POST /tasks` keyed on `origin_ask_ref` |
| Task hub owning a mixed unit of work (R2) | `tasks` table + `actor_type` |
| Id-reference-only / no double entry (R3) | `events.task_id`, `notes.task_id`, `time_entries.task_ref` FKs |
| Finite-state lifecycle (R4) | `status` column + transition guard |
| Write-time arbitration in lieu of branch (R5) | `POST /tasks/{id}/claim` → `FOR UPDATE` + FSM + fencing token |
| Mechanical effort rollup (R6) | rollup job summing `related_event_ids` |
| Activity ledger (R7) | `day_activities` rows carrying `task_ref` |
| Capability gates / AI view (R8) | middleware + view filters |
| Configurability (R9) | env-driven flags |
| Additive migration (R10) | nullable/defaulted columns |

---

## 4. Deployment sketch (generic Kubernetes / AKS)

> The following is **generic and illustrative**. It contains no internal cluster
> names, namespaces, registries, hostnames, or credentials. Replace every
> `REPLACE_ME` placeholder with your own values.

### 4.1 Container image

```bash
# Build and push to YOUR registry (no registry name is published here)
docker build -t REPLACE_ME_REGISTRY/task-hub:1.0.0 .
docker push REPLACE_ME_REGISTRY/task-hub:1.0.0
```

### 4.2 Kubernetes manifests (illustrative)

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: task-hub
spec:
  replicas: 3            # safe: arbitration is row-locked in PostgreSQL
  selector:
    matchLabels: { app: task-hub }
  template:
    metadata:
      labels: { app: task-hub }
    spec:
      containers:
        - name: task-hub
          image: REPLACE_ME_REGISTRY/task-hub:1.0.0
          ports: [{ containerPort: 8080 }]
          env:
            - name: DATABASE_URL
              valueFrom:
                secretKeyRef: { name: task-hub-db, key: url }   # provide your own
            - name: WORK_DISCIPLINE_ENABLED
              value: "true"
            - name: WORK_DISCIPLINE_DEFAULT_VIEW
              value: "human"
            - name: WORK_DISCIPLINE_GROUP_COMPLETION_RULE
              value: "all-assignees"
            - name: WORK_DISCIPLINE_TIMESHEET_ROLLUP_CADENCE
              value: "on-complete"
          readinessProbe:
            httpGet: { path: /health, port: 8080 }
---
apiVersion: v1
kind: Service
metadata:
  name: task-hub
spec:
  selector: { app: task-hub }
  ports: [{ port: 80, targetPort: 8080 }]
```

### 4.3 Helm-style values (illustrative)

```yaml
# values.yaml — supply your own image and database
image:
  repository: REPLACE_ME_REGISTRY/task-hub
  tag: "1.0.0"
replicaCount: 3
config:
  workDisciplineEnabled: true
  defaultView: human
  groupCompletionRule: all-assignees
  rollupCadence: on-complete
database:
  existingSecret: task-hub-db   # you create this; never commit secrets
```

```bash
helm install task-hub ./chart -f values.yaml
```

### 4.4 Notes

- **AKS** specifics (node pools, ingress) are intentionally omitted; any conformant
  Kubernetes works. The only hard requirement is a PostgreSQL with row-level
  locking for the arbitration core.
- **No secrets** are committed; the database URL is supplied via a Secret you
  create.
- Horizontal scaling is safe because every write-ownership decision is serialized
  in the database, not in service memory.

---

## 5. Roadmap

1. Reference schema + additive migrations.
2. Arbitration core (`FOR UPDATE [SKIP LOCKED]` + fencing tokens).
3. Intake adapters (webhook, mailbox poll, dispatch).
4. Rollup job (`on-complete` and `scheduled`).
5. Read-only human/AI accountability views.
6. Helm chart + generic `kubectl` deployment sketch.

The illustrative core mechanism is already reduced to practice in
[../src/](../src/); the open-source app is its productionization with a real
PostgreSQL substrate.
