'use strict';

/**
 * demo.js — runnable end-to-end scenario for the Task-as-Hub discipline.
 *
 * Run:  node src/demo.js
 *
 * Mirrors the worked example in DEFENSIVE-PUBLICATION.md (§10): a code-review bot
 * files a finding; two AI personas race to claim it; one wins (the Task — not a
 * branch — arbitrates), logs two work-sessions and progress notes, files a
 * resolution note that auto-completes the Task, and the timesheet rolls up with
 * total_hours summed mechanically from the work-sessions.
 *
 * Copyright 2026 Gus IT LLC (Florida, USA). Licensed under AGPL-3.0-or-later.
 */

const { TaskHub } = require('./task-hub');

function hhmm(h, m) { return new Date(2026, 5, 25, h, m).getTime(); }

async function main() {
  const hub = new TaskHub({ groupCompletionRule: 'all-assignees', rollupCadence: 'on-complete' });

  // Stage 1 — idempotent intake. A code-review finding with a system-of-record row.
  const task = hub.createTaskFromAsk({
    subject: 'Fix the null-deref in the parser',
    body: 'NPE when parsing an empty input on line 88 of parser.js',
    origin_ask_ref: 'review:comment/9471',
    assignees: [{ type: 'persona', id: 'Agent-A' }],
  });
  console.log(`Stage 1: created Task #${task.id} (status=${task.status}, body stored once)`);

  // Idempotency: re-delivering the same ask does NOT create a second Task.
  const dup = hub.createTaskFromAsk({
    subject: 'Fix the null-deref in the parser', origin_ask_ref: 'review:comment/9471',
    assignees: [{ type: 'persona', id: 'Agent-A' }],
  });
  console.log(`         re-delivered ask -> same Task #${dup.id} (idempotent: ${dup.id === task.id})`);

  // Stage 2 — two personas race to claim. Exactly one wins.
  const [a, b] = await Promise.all([
    hub.claimTask(task.id, 'Agent-A'),
    hub.claimTask(task.id, 'Agent-B'),
  ]);
  const winner = a.status === 'GRANTED' ? 'Agent-A' : 'Agent-B';
  const winRes = a.status === 'GRANTED' ? a : b;
  const loseRes = a.status === 'GRANTED' ? b : a;
  console.log(`Stage 2: ${winner} GRANTED (token=${winRes.token}); other CONFLICT held_by=${loseRes.held_by}`);
  console.log(`         loser performs NO repository write -> backs off to next open Task`);

  // Holder gate: only the holder + token may write the repository (fencing).
  console.log(`         mayWriteRepo(holder, token=${winRes.token}) = ${hub.mayWriteRepo(task.id, winner, winRes.token)}`);
  console.log(`         mayWriteRepo(stale token=999)            = ${hub.mayWriteRepo(task.id, winner, 999)}`);

  // Work loop: two work-sessions + progress notes.
  hub.logWorkSession(task.id, { persona_id: winner, start_at: hhmm(9, 10), end_at: hhmm(9, 40) }); // 30m
  hub.logWorkSession(task.id, { persona_id: winner, start_at: hhmm(10, 0), end_at: hhmm(10, 30) }); // 30m
  hub.addProgressNote(task.id, { persona_id: winner, body: 'Reproduced the NPE with empty input.' });
  hub.addProgressNote(task.id, { persona_id: winner, body: 'Added a guard + a unit test.' });

  // Resolution note auto-completes the Task and triggers the rollup.
  hub.addResolutionNote(task.id, { persona_id: winner, assignee_id: winner, body: 'Fixed; tests green.' });
  console.log(`         Task #${task.id} status -> ${hub.tasks.get(task.id).status}`);

  // Stage 3 — mechanical rollup.
  const entry = hub.timeEntries.find((t) => t.task_ref === task.id);
  console.log(`Stage 3: timesheet total_hours = ${entry.total_hours} (= 30m + 30m = 1.0h, DERIVED)`);
  console.log(`         related_event_ids = [${entry.related_event_ids}]  related_note_ids = [${entry.related_note_ids}]`);
  console.log(`         day_activities rows carrying task_ref = ${hub.dayActivities.filter((d) => d.details.task_ref === task.id).length}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
