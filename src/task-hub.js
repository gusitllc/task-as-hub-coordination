'use strict';

/**
 * task-hub.js — clean-room illustrative reference for the Task-as-Hub discipline.
 *
 * This file is a SELF-CONTAINED, DEPENDENCY-FREE demonstration of the novel
 * mechanism described in the defensive publication:
 *
 *   - A single mutable Task record is the authoritative OWNER of a unit of work
 *     for a mixed human/AI-agent workforce.
 *   - Concurrent actors arbitrate WRITE OWNERSHIP at task-record write time
 *     through the Task's finite-state lifecycle (open -> in_progress ->
 *     blocked/complete/cancelled), IN LIEU of a git branch — so a conflicting
 *     concurrent claim is serialized by the record BEFORE any repository write.
 *   - A fencing token gates the side-effecting repository write against a stale
 *     holder.
 *   - Work-sessions, notes, the timesheet rollup, and the activity ledger
 *     reference the Task by id (id-reference-only, no double entry).
 *   - The timesheet total is MECHANICALLY summed from referenced work-session
 *     durations — never hand-keyed.
 *
 * It is ILLUSTRATIVE, not production code. The in-memory store with a per-row
 * async mutex stands in for a relational database using
 * `SELECT ... FOR UPDATE [SKIP LOCKED]`. No vendor, infra, or proprietary detail
 * is present.
 *
 * Copyright 2026 Gus IT LLC (Florida, USA). Licensed under AGPL-3.0-or-later.
 */

// --- Finite-state machine: legal transitions only --------------------------

const LEGAL_TRANSITIONS = {
  open: ['in_progress', 'cancelled'],
  in_progress: ['blocked', 'complete', 'cancelled'],
  blocked: ['in_progress', 'cancelled'],
  complete: [],
  cancelled: [],
};

function isLegalTransition(from, to) {
  return (LEGAL_TRANSITIONS[from] || []).includes(to);
}

// --- A tiny per-key async mutex (stands in for a DB row lock) ---------------
// Emulates `SELECT ... FOR UPDATE`: concurrent claims on the same Task id queue
// here, so exactly one proceeds at a time.

class RowLock {
  constructor() {
    this._chains = new Map(); // key -> Promise tail
  }

  async withLock(key, fn) {
    const prev = this._chains.get(key) || Promise.resolve();
    let release;
    const next = new Promise((res) => { release = res; });
    this._chains.set(key, prev.then(() => next));
    await prev; // wait our turn
    try {
      return await fn();
    } finally {
      release();
      if (this._chains.get(key) === next) this._chains.delete(key);
    }
  }
}

// --- The Task hub ----------------------------------------------------------

class TaskHub {
  /**
   * @param {object} [opts]
   * @param {'all-assignees'|'any-assignee'} [opts.groupCompletionRule]
   * @param {'on-complete'|'scheduled'} [opts.rollupCadence]
   * @param {string[]} [opts.autoTaskChannels]
   */
  constructor(opts = {}) {
    this.cfg = {
      groupCompletionRule: opts.groupCompletionRule || 'all-assignees',
      rollupCadence: opts.rollupCadence || 'on-complete',
      autoTaskChannels: opts.autoTaskChannels || ['ui', 'chat', 'mailbox', 'issue', 'review', 'dispatch'],
    };
    // Each entity has exactly one owning store (no double entry).
    this.tasks = new Map();        // id -> task (the HUB; body stored once)
    this.assignees = [];           // { task_id, assignee_type, assignee_id, ... }
    this.events = [];              // work-sessions: { task_id, event_kind, start_at, end_at, ... }
    this.notes = [];               // { task_id, note_kind, actor_type, persona_id, body }
    this.timeEntries = [];         // { task_ref, related_event_ids, related_note_ids, total_hours }
    this.dayActivities = [];       // { details: { task_ref, ... } }
    this._byOrigin = new Map();    // origin_ask_ref -> task id (idempotency)
    this._seq = 0;
    this._tokenSeq = 0;
    this._lock = new RowLock();
  }

  _nextId() { return ++this._seq; }
  _nextToken() { return ++this._tokenSeq; }

  // --- Stage 1: idempotent intake (R1, R2) ---------------------------------

  /**
   * Create EXACTLY ONE Task from an ask, regardless of channel.
   * Idempotent on origin_ask_ref: a re-delivered ask returns the existing Task.
   * The request body is stored ONCE here; origin_ask_ref links, it does not copy.
   */
  createTaskFromAsk(ask) {
    if (!ask || !ask.subject) throw new Error('ask requires a subject');
    const origin = ask.origin_ask_ref || null;
    if (origin && this._byOrigin.has(origin)) {
      return this.tasks.get(this._byOrigin.get(origin)); // idempotent
    }
    const assignees = ask.assignees || [];
    const anyPersona = assignees.some((a) => a.type === 'persona');
    const id = this._nextId();
    const task = {
      id,
      subject: String(ask.subject).slice(0, 200),
      body: ask.body || '',                 // stored ONCE
      actor_type: anyPersona ? 'persona' : 'human',
      assignee_kind: this._shape(assignees),
      status: 'open',
      claimed_by: null,
      claim_token: null,
      origin_ask_ref: origin,
      project_ref: (ask.assoc && ask.assoc.project) || null,
      process_ref: (ask.assoc && ask.assoc.process) || null,
      priority: ask.priority || 'medium',
      due_date: ask.due_date || null,
      created_at: Date.now(),
    };
    this.tasks.set(id, task);
    if (origin) this._byOrigin.set(origin, id);
    for (const a of assignees) {
      this.assignees.push({
        task_id: id, assignee_type: a.type, assignee_id: a.id,
        picked_up_at: null, resolved_at: null,
      });
    }
    return task;
  }

  _shape(assignees) {
    if (assignees.length <= 1) return 'single';
    const types = new Set(assignees.map((a) => a.type));
    return types.size > 1 ? 'mixed' : 'group';
  }

  // --- Stage 2: write-time concurrency arbitration (R4, R5) ----------------

  /**
   * Acquire write ownership of a Task at record-write time.
   * Concurrent claimants serialize on the row lock; exactly one wins, the loser
   * is told who holds it. NO repository write happens for the loser.
   * @returns {{status:'GRANTED', token:number} | {status:'CONFLICT', held_by:string}}
   */
  async claimTask(taskId, claimant) {
    return this._lock.withLock(taskId, () => {
      const task = this.tasks.get(taskId);
      if (!task) throw new Error('no such task: ' + taskId);

      // FSM guard: only an open Task (or one already held by this claimant) is claimable.
      if (task.status !== 'open' && task.claimed_by !== claimant) {
        return { status: 'CONFLICT', held_by: task.claimed_by };
      }
      if (!isLegalTransition(task.status, 'in_progress') && task.status !== 'in_progress') {
        return { status: 'CONFLICT', held_by: task.claimed_by };
      }

      const token = this._nextToken();
      task.status = 'in_progress';
      task.claimed_by = claimant;
      task.claim_token = token;
      task.claimed_at = Date.now();
      this._markPickedUp(taskId, claimant);
      return { status: 'GRANTED', token };
    });
  }

  /** A repository write is permitted ONLY by the current holder with a live token (fencing). */
  mayWriteRepo(taskId, claimant, token) {
    const task = this.tasks.get(taskId);
    if (!task) return false;
    return task.claimed_by === claimant && task.claim_token === token;
  }

  _markPickedUp(taskId, claimant) {
    const row = this.assignees.find(
      (a) => a.task_id === taskId && a.assignee_id === claimant && !a.picked_up_at);
    if (row) row.picked_up_at = Date.now();
  }

  park(taskId) { return this._transition(taskId, 'blocked'); }
  unblock(taskId) { return this._transition(taskId, 'in_progress'); }
  cancel(taskId) { return this._transition(taskId, 'cancelled'); }

  _transition(taskId, to) {
    const task = this.tasks.get(taskId);
    if (!task) throw new Error('no such task: ' + taskId);
    if (!isLegalTransition(task.status, to)) {
      throw new Error(`illegal transition ${task.status} -> ${to}`);
    }
    task.status = to;
    return task;
  }

  // --- Stage 2: id-reference-only work-sessions and notes (R3) -------------

  /** Log a work-session (calendar event) that references the Task by id. */
  logWorkSession(taskId, { persona_id = null, start_at, end_at }) {
    this._requireTask(taskId);
    if (!(end_at > start_at)) throw new Error('end_at must be after start_at');
    const ev = {
      id: this._nextId(), task_id: taskId, event_kind: 'work_session',
      actor_type: persona_id ? 'persona' : 'human', persona_id, start_at, end_at,
    };
    this.events.push(ev);
    return ev;
  }

  /** Write a progress note referencing the Task by id. */
  addProgressNote(taskId, { persona_id = null, body = '' }) {
    return this._addNote(taskId, 'progress', persona_id, body);
  }

  /**
   * Write the resolution note. Filing it signals the FSM: when the configured
   * group-completion rule over assignees' resolution notes is met, the Task
   * transitions to complete.
   */
  addResolutionNote(taskId, { persona_id = null, assignee_id = null, body = '' }) {
    const note = this._addNote(taskId, 'resolution', persona_id, body);
    const who = assignee_id || persona_id;
    const row = this.assignees.find((a) => a.task_id === taskId && a.assignee_id === who);
    if (row && !row.resolved_at) row.resolved_at = Date.now();
    this._maybeComplete(taskId);
    return note;
  }

  _addNote(taskId, kind, persona_id, body) {
    this._requireTask(taskId);
    const note = {
      id: this._nextId(), task_id: taskId, note_kind: kind,
      actor_type: persona_id ? 'persona' : 'human', persona_id, body,
    };
    this.notes.push(note);
    return note;
  }

  _maybeComplete(taskId) {
    const task = this.tasks.get(taskId);
    if (!task || task.status !== 'in_progress') return;
    const assignees = this.assignees.filter((a) => a.task_id === taskId);
    const resolved = assignees.filter((a) => a.resolved_at);
    const rule = this.cfg.groupCompletionRule;
    const done = rule === 'any-assignee'
      ? resolved.length >= 1
      : assignees.length > 0 && resolved.length === assignees.length;
    if (done) {
      task.status = 'complete';
      if (this.cfg.rollupCadence === 'on-complete') this.rollupTimesheet(taskId);
    }
  }

  // --- Stage 3: mechanical effort rollup (R6) + ledger (R7) ----------------

  /**
   * Build ONE timesheet entry for a complete Task. total_hours is the SUM of
   * referenced work-session durations — never hand-keyed. Idempotent on task_ref.
   */
  rollupTimesheet(taskId) {
    this._requireTask(taskId);
    const existing = this.timeEntries.find((t) => t.task_ref === taskId);
    const sessions = this.events.filter(
      (e) => e.task_id === taskId && e.event_kind === 'work_session');
    const noteIds = this.notes.filter((n) => n.task_id === taskId).map((n) => n.id);
    const ms = sessions.reduce((s, e) => s + (e.end_at - e.start_at), 0);
    const total_hours = +(ms / 3600000).toFixed(4); // MECHANICAL
    const entry = {
      task_ref: taskId,
      related_event_ids: sessions.map((e) => e.id),  // references, not copies
      related_note_ids: noteIds,                      // references, not copies
      total_hours,
    };
    if (existing) Object.assign(existing, entry); // idempotent recompute
    else this.timeEntries.push(entry);
    this._logActivity(taskId, 'timesheet_rollup');
    return existing || entry;
  }

  _logActivity(taskId, kind) {
    this.dayActivities.push({ details: { task_ref: taskId, kind, at: Date.now() } });
  }

  _requireTask(taskId) {
    if (!this.tasks.has(taskId)) throw new Error('no such task: ' + taskId);
  }
}

module.exports = { TaskHub, LEGAL_TRANSITIONS, isLegalTransition };
