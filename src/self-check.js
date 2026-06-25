'use strict';

/**
 * self-check.js — assertions verifying the load-bearing invariants.
 *
 * Run:  node src/self-check.js   (exit 0 = all checks pass)
 *
 * Verifies:
 *   R1 — exactly one Task per ask (idempotent intake)
 *   R3 — no double entry (request body stored in exactly one place)
 *   R4 — illegal FSM transitions are rejected
 *   R5 — a concurrent claim is serialized (no double holder)
 *   R6 — total_hours equals the summed work-session durations
 *
 * Copyright 2026 Gus IT LLC (Florida, USA). Licensed under AGPL-3.0-or-later.
 */

const assert = require('node:assert');
const { TaskHub, isLegalTransition } = require('./task-hub');

let passed = 0;
function check(name, fn) {
  return Promise.resolve().then(fn).then(() => {
    console.log(`  PASS  ${name}`);
    passed++;
  });
}

async function run() {
  // R1 — exactly one Task per ask.
  await check('R1 idempotent intake: one Task per ask', () => {
    const hub = new TaskHub();
    const t1 = hub.createTaskFromAsk({ subject: 's', origin_ask_ref: 'mail:1', assignees: [{ type: 'persona', id: 'P' }] });
    const t2 = hub.createTaskFromAsk({ subject: 's', origin_ask_ref: 'mail:1', assignees: [{ type: 'persona', id: 'P' }] });
    assert.strictEqual(t1.id, t2.id, 're-delivery must return the same Task');
    assert.strictEqual(hub.tasks.size, 1, 'exactly one Task row');
  });

  // R3 — no double entry: the body lives only on the Task.
  await check('R3 no double entry: body stored exactly once', () => {
    const hub = new TaskHub();
    const t = hub.createTaskFromAsk({ subject: 's', body: 'THE-BODY', assignees: [{ type: 'persona', id: 'P' }] });
    hub.claimTask(t.id, 'P');
    hub.logWorkSession(t.id, { persona_id: 'P', start_at: 0, end_at: 60000 });
    hub.addProgressNote(t.id, { persona_id: 'P', body: 'note text' });
    // The request body must not appear in events/notes/timeEntries.
    const leaked = [...hub.events, ...hub.notes, ...hub.timeEntries]
      .some((r) => JSON.stringify(r).includes('THE-BODY'));
    assert.strictEqual(leaked, false, 'request body must be stored only on the Task');
  });

  // R4 — illegal transitions rejected.
  await check('R4 FSM rejects illegal transitions', () => {
    assert.strictEqual(isLegalTransition('open', 'complete'), false);
    assert.strictEqual(isLegalTransition('complete', 'in_progress'), false);
    assert.strictEqual(isLegalTransition('open', 'in_progress'), true);
    const hub = new TaskHub();
    const t = hub.createTaskFromAsk({ subject: 's', assignees: [{ type: 'persona', id: 'P' }] });
    assert.throws(() => hub.park(t.id), /illegal transition/); // can't block an open Task
  });

  // R5 — concurrent claim serialized: never two holders.
  await check('R5 concurrent claim serialized (no double holder)', async () => {
    const hub = new TaskHub();
    const t = hub.createTaskFromAsk({ subject: 's', assignees: [{ type: 'persona', id: 'A' }] });
    const [r1, r2] = await Promise.all([hub.claimTask(t.id, 'A'), hub.claimTask(t.id, 'B')]);
    const granted = [r1, r2].filter((r) => r.status === 'GRANTED');
    const conflict = [r1, r2].filter((r) => r.status === 'CONFLICT');
    assert.strictEqual(granted.length, 1, 'exactly one GRANTED');
    assert.strictEqual(conflict.length, 1, 'exactly one CONFLICT');
    assert.ok(conflict[0].held_by, 'loser is told who holds it');
    // Fencing: a stale token cannot write.
    assert.strictEqual(hub.mayWriteRepo(t.id, 'A', 999), false);
  });

  // R6 — total_hours = sum of work-session durations.
  await check('R6 total_hours = summed work-session durations', async () => {
    const hub = new TaskHub({ rollupCadence: 'on-complete' });
    const t = hub.createTaskFromAsk({ subject: 's', assignees: [{ type: 'persona', id: 'P' }] });
    await hub.claimTask(t.id, 'P');
    hub.logWorkSession(t.id, { persona_id: 'P', start_at: 0, end_at: 30 * 60000 }); // 0.5h
    hub.logWorkSession(t.id, { persona_id: 'P', start_at: 60 * 60000, end_at: 90 * 60000 }); // 0.5h
    hub.addResolutionNote(t.id, { persona_id: 'P', assignee_id: 'P', body: 'done' });
    const entry = hub.timeEntries.find((e) => e.task_ref === t.id);
    assert.strictEqual(entry.total_hours, 1, 'total_hours must equal summed durations');
    assert.deepStrictEqual(entry.related_event_ids.length, 2, 'references the two sessions');
  });

  console.log(`\nAll ${passed} checks passed.`);
}

run().catch((e) => { console.error('\nFAIL:', e.message); process.exit(1); });
