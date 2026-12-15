// 卓：データ・古い遊んだ記録の引っ越し・片付け・取り込み
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newWorld, newNote, migrateWorld, deleteNote } from '../app/js/model.js';
import { mergeWorlds } from '../app/js/merge.js';
import { newTable, migrateTables, cleanTables, startSession, playedBy, toggleMark, setState, addNote } from '../app/js/tables.js';

const world = () => {
  const w = newWorld('テスト');
  w.notes.S = newNote({ id: 'S', kind: 'scenario', title: 'シナリオ' });
  w.notes.P = newNote({ id: 'P', kind: 'person', title: '京子', parents: ['S'] });
  return w;
};
const oldScenario = w => Object.assign(w.notes.S, {
  sessions: [{ id: 's1', date: '2026-10-01', who: 'A', memo: 'm' }],
  live: { memo: '夜', met: ['P'], visited: [] },
});

test('migration moves a scenario\'s play records into the これまでの記録 table', () => {
  const w = world(); oldScenario(w);
  migrateTables(w);
  const t = w.tables['t-legacy'];
  assert.equal(t.name, 'これまでの記録');
  assert.deepEqual(t.sessions.map(s => s.id), ['s1', 'live-S']);
  assert.equal(t.sessions[0].memo, '参加者：A\nm');
  assert.equal(t.sessions[0].scenario, 'S');
  assert.deepEqual(t.sessions.map(s => s.n), [1, 2]);
  assert.equal(t.sessions[1].memo, '夜');
  assert.deepEqual(t.progress.S.met, ['P']);
  assert.equal(w.notes.S.sessions, undefined);
  assert.equal(w.notes.S.live, undefined);
});

test('migration is idempotent when old records come back from another device', () => {
  const w = world(); oldScenario(w);
  migrateTables(w);
  oldScenario(w);
  migrateTables(w);
  assert.equal(Object.keys(w.tables).length, 1);
  assert.equal(w.tables['t-legacy'].sessions.length, 2);
  assert.deepEqual(w.tables['t-legacy'].progress.S.met, ['P']);
});

test('a world without old records gets no legacy table', () => {
  const w = world();
  migrateTables(w);
  assert.deepEqual(w.tables, {});
});

test('migrateWorld bumps to version 5 and runs the table migration', () => {
  const w = world(); oldScenario(w); w.version = 4; delete w.tables;
  const m = migrateWorld(JSON.parse(JSON.stringify(w)));
  assert.equal(m.version, 5);
  assert.ok(m.tables['t-legacy']);
  assert.equal(m.notes.S.sessions, undefined);
});

test('newWorld has an empty tables collection', () => {
  assert.deepEqual(newWorld('x').tables, {});
});

test('cleanTables drops references to gone cards and scenarios but keeps sessions', () => {
  const w = world(), t = newTable('金曜の卓');
  t.progress = { S: { met: ['P', 'gone'], visited: [] }, gone2: { met: [], visited: [] } };
  t.notes = { gone: { state: '死亡', adds: [] }, P: { state: '死亡', adds: [] } };
  t.sessions = [{ id: 's1', n: 1, date: '2026-12-01', scenario: 'gone2', memo: '' }];
  w.tables[t.id] = t;
  cleanTables(w);
  assert.deepEqual(Object.keys(t.progress), ['S']);
  assert.deepEqual(t.progress.S.met, ['P']);
  assert.deepEqual(Object.keys(t.notes), ['P']);
  assert.equal(t.sessions.length, 1);
});

test('deleting a card removes its table differences', () => {
  const w = world(), t = newTable('金曜の卓');
  w.tables[t.id] = t;
  toggleMark(t, 'S', 'met', 'P');
  setState(t, 'P', '死亡', 's1');
  deleteNote(w, 'P');
  assert.deepEqual(t.progress.S.met, []);
  assert.equal(t.notes.P, undefined);
});

test('startSession numbers after the highest n and never renumbers', () => {
  const t = newTable('卓');
  assert.equal(startSession(t, 'S', '2026-12-15').n, 1);
  t.sessions = [{ id: 'a', n: 1 }, { id: 'b', n: 3 }];
  const s = startSession(t, 'S', '2026-12-15');
  assert.equal(s.n, 4);
  assert.deepEqual(s, { id: s.id, n: 4, date: '2026-12-15', scenario: 'S', memo: '' });
  assert.equal(t.sessions.at(-1), s);
});

test('setState sets and clears a card\'s state in one table', () => {
  const t = newTable('卓');
  setState(t, 'P', '死亡', 's2');
  assert.deepEqual(t.notes.P, { state: '死亡', stateSession: 's2', adds: [] });
  setState(t, 'P', '', 's3');
  assert.equal(t.notes.P, undefined);
  addNote(t, 'P', '秘密を話した', 's3');
  setState(t, 'P', '', 's3');
  assert.equal(t.notes.P.adds[0].text, '秘密を話した');
  assert.equal(t.notes.P.adds[0].session, 's3');
  assert.equal(t.notes.P.state, undefined);
});

test('toggleMark adds and removes', () => {
  const t = newTable('卓');
  toggleMark(t, 'S', 'visited', 'L');
  assert.deepEqual(t.progress.S, { met: [], visited: ['L'] });
  toggleMark(t, 'S', 'visited', 'L');
  assert.deepEqual(t.progress.S.visited, []);
});

test('playedBy lists only tables with sessions for that scenario', () => {
  const w = world(), a = newTable('乙の卓'), b = newTable('甲の卓');
  w.tables[a.id] = a; w.tables[b.id] = b;
  startSession(a, 'S', '2026-12-01'); startSession(a, 'X', '2026-12-02'); startSession(a, 'S', '2026-12-03');
  const r = playedBy(w, 'S');
  assert.equal(r.length, 1);
  assert.equal(r[0].table, a);
  assert.deepEqual(r[0].sessions.map(s => s.n), [1, 3]);
});

test('merge keeps a table added on the other device', () => {
  const b = world(), l = JSON.parse(JSON.stringify(b)), r = JSON.parse(JSON.stringify(b));
  r.tables.t1 = { ...newTable('卓'), id: 't1' };
  const { world: m } = mergeWorlds(b, l, r);
  assert.equal(m.tables.t1.name, '卓');
});

test('migrating the same old object twice keeps the moved records (import validates, then opens)', () => {
  const w = world(); oldScenario(w); w.version = 4; delete w.tables;
  const d = JSON.parse(JSON.stringify(w));
  migrateWorld(d);
  const m = migrateWorld(d);
  assert.deepEqual(m.tables['t-legacy']?.sessions.map(s => s.id), ['s1', 'live-S']);
});

test('a Drive merge moves old-format records that come back from another device', () => {
  const b = world(), l = JSON.parse(JSON.stringify(b)), r = JSON.parse(JSON.stringify(b));
  oldScenario(r);
  const { world: m } = mergeWorlds(b, l, r);
  assert.deepEqual(m.tables['t-legacy']?.sessions.map(s => s.id), ['s1', 'live-S']);
  assert.equal(m.notes.S.sessions, undefined);
  assert.equal(m.notes.S.live, undefined);
});
