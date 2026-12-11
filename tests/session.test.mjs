// セッション画面：シナリオに入るカード、場所の並び、リンクを書き込む、遊んだ記録とコピー
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newWorld, newNote, newLink } from '../app/js/model.js';
import { sessionSet, placeRows } from '../app/js/session.js';

function world() {
  const w = newWorld('テスト');
  const add = (id, p = {}) => { w.notes[id] = newNote({ id, title: id, ...p }); };
  add('日本', { kind: 'place' }); add('Y県', { kind: 'place', parents: ['日本'] });
  add('K村', { kind: 'place', parents: ['Y県'] }); add('駅', { kind: 'place', parents: ['K村'] });
  add('東京', { kind: 'place', parents: ['日本'] });
  add('S', { kind: 'scenario', at: 'K村' });
  add('P', { kind: 'person', parents: ['S'], at: '駅' });
  add('Q', { kind: 'person', parents: ['S'], at: '東京' });
  add('G', { kind: 'group' });
  w.links.m = newLink('P', 'G', { id: 'm', kind: 'member' });
  add('bare', { kind: 'scenario' });
  return w;
}

test('sessionSet: members, their groups, the stage and its places, members’ places — not ancestors, not the scenario', () => {
  const s = sessionSet(world(), 'S');
  for (const id of ['K村', '駅', 'P', 'Q', '東京', 'G']) assert.ok(s.has(id), id);
  for (const id of ['日本', 'Y県', 'S']) assert.ok(!s.has(id), id);
});

test('sessionSet: a bare scenario has nothing', () => {
  assert.equal(sessionSet(world(), 'bare').size, 0);
});

test('placeRows: path order, depth inside the set, prefix for ancestors outside it', () => {
  const rows = placeRows(world(), ['駅', '東京', 'K村']);
  assert.deepEqual(rows, [
    { id: 'K村', depth: 0, prefix: '日本 › Y県' },
    { id: '駅', depth: 1, prefix: '' },
    { id: '東京', depth: 0, prefix: '日本' },
  ]);
});
