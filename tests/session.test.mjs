// セッション画面：シナリオに入るカード、場所の並び、リンクを書き込む、遊んだ記録とコピー
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newWorld, newNote, newLink } from '../app/js/model.js';
import { sessionSet, placeRows, linkNames, linkCard, sessionRecord, pieceJson, plainText } from '../app/js/session.js';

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

// ===== リンクを書き込む =====
function names(...titles) {
  const w = newWorld('テスト');
  for (const t of titles) w.notes[t] = newNote({ id: t, title: t, kind: 'person' });
  w.notes.self = newNote({ id: 'self', title: 'このメモ' });
  return w;
}

test('linkNames: longest name first, every name in the paragraph', () => {
  const r = linkNames('京子はK村駅前にいる。K村は静か。', names('京子', 'K村', 'K村駅前'), 'self');
  assert.equal(r.text, '[[京子]]は[[K村駅前]]にいる。[[K村]]は静か。');
  assert.equal(r.count, 3);
});

test('linkNames: once per paragraph', () => {
  assert.equal(linkNames('京子と京子\n\n京子', names('京子'), 'self').text, '[[京子]]と京子\n\n[[京子]]');
});

test('linkNames: existing links, outside links and images are left alone', () => {
  const src = '[[京子]]と[京子](https://x.y/京子)と![京子](img:a)';
  const r = linkNames(src, names('京子'), 'self');
  assert.equal(r.text, src);
  assert.equal(r.count, 0);
});

test('linkNames: a title with a trailing (…) also matches without it', () => {
  assert.equal(linkNames('小倉晴明が来た', names('小倉晴明(はるあき)'), 'self').text, '[[小倉晴明(はるあき)|小倉晴明]]が来た');
});

test('linkNames: not the card itself, not names shorter than 2', () => {
  const w = names('A'); w.notes.self.title = '京子';
  assert.equal(linkNames('京子とA', w, 'self').text, '京子とA');
});

test('linkNames: titles with ( ) ? and quotes are matched literally', () => {
  const w = names('Exit Music (For A Film)', 'Why’d You Only Call Me When You’re High?');
  assert.equal(linkNames('Exit Music (For A Film)を遊んだ', w, 'self').text, '[[Exit Music (For A Film)]]を遊んだ');
  assert.equal(linkNames('次はWhy’d You Only Call Me When You’re High?だ', w, 'self').text, '次は[[Why’d You Only Call Me When You’re High?]]だ');
});

test('linkNames: a name inside a longer name links to the longer one only', () => {
  assert.equal(linkNames('店主の妻と店主', names('店主', '店主の妻'), 'self').text, '[[店主の妻]]と[[店主]]');
});

test('linkCard: body and long fields only, the world is not changed', () => {
  const w = names('京子');
  w.notes.p = newNote({ id: 'p', title: '岩倉さん', kind: 'person', body: '京子の友達', fields: { 経歴: '京子と育つ', 口調: '京子っぽい' } });
  const r = linkCard(w, 'p');
  assert.equal(r.body, '[[京子]]の友達');
  assert.equal(r.fields['経歴'], '[[京子]]と育つ');
  assert.equal(r.fields['口調'], '京子っぽい');
  assert.equal(r.count, 2);
  assert.equal(w.notes.p.body, '京子の友達');
});

// ===== 遊んだ記録とコピー =====
test('sessionRecord: memo trimmed, then who was met and where they went', () => {
  const w = world();
  w.notes.S.live = { memo: ' メモ ', met: ['P', 'gone'], visited: ['K村'] };
  assert.deepEqual(sessionRecord(w, 'S', '2026-12-11', 's1'), { id: 's1', date: '2026-12-11', who: '', memo: 'メモ\n\n会った人：P\n訪れた場所：K村' });
});

test('sessionRecord: nothing written, nothing marked → empty memo', () => {
  const w = world();
  w.notes.S.live = { memo: '', met: [], visited: [] };
  assert.equal(sessionRecord(w, 'S', '2026-12-11', 's1').memo, '');
});

test('pieceJson: the CCFOLIA character clipboard shape', () => {
  assert.equal(pieceJson('岩倉', ''), '{"kind":"character","data":{"name":"岩倉","memo":""}}');
});

test('plainText: links to their words, no images, no marks', () => {
  assert.equal(plainText('# 見出し\n**太字**と[[京子|あの人]]、![絵](img:a)[外](https://x.y)'), '見出し\n太字とあの人、外');
});

// ===== 点検で見つかったもの =====
test('linkNames: a name already linked in the paragraph is not linked again (pressing twice changes nothing)', () => {
  const w = names('京子');
  assert.equal(linkNames('[[京子]]と京子', w, 'self').text, '[[京子]]と京子');
  const once = linkNames('京子と京子', w, 'self').text;
  assert.equal(linkNames(once, w, 'self').text, once);
});

test('linkNames: titles with [ ] | are skipped so the text is never broken', () => {
  const w = names('A]B', 'C|D');
  assert.equal(linkNames('A]BとC|D', w, 'self').text, 'A]BとC|D');
});

test('linkNames: an exact title beats a shortened one of the same length', () => {
  assert.equal(linkNames('メイドさんが来た', names('メイドさん(吸血鬼)', 'メイドさん'), 'self').text, '[[メイドさん]]が来た');
});

test('sessionSet: places inside the stage are found even when a member place is reached first', () => {
  const w = world();
  w.notes['ホーム'] = newNote({ id: 'ホーム', title: 'ホーム', kind: 'place', parents: ['駅'] });
  w.notes.S.chart = { nodes: { c1: { id: 'c1', title: '導入', type: 'event', place: '駅', cast: [], items: [], refs: [] } }, edges: {} };
  assert.ok(sessionSet(w, 'S').has('ホーム'));
});
