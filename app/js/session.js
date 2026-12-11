// セッション画面の中身（画面に依らない部分）：シナリオに入るカード、場所の並び
import { kindOf, placePath, placeKids } from './model.js';
import { inScenario, scenarioGroups } from './listing.js';
import { collator } from './util.js';

// このシナリオのセッションで使うカード：メンバー、その所属の集団、舞台とその中の場所すべて、メンバーのいる場所（上の階層は入れない）
export function sessionSet(w, sid) {
  const sc = w.notes[sid], out = new Set([...inScenario(w, sid), ...scenarioGroups(w, sid)]);
  const down = id => { if (out.has(id) && id !== sc.at) return; out.add(id); for (const k of placeKids(w, id)) down(k.id); };
  if (sc?.at && w.notes[sc.at]) down(sc.at);
  for (const id of [...out]) { const at = w.notes[id]?.at; if (at && w.notes[at]) out.add(at); }
  out.delete(sid);
  return out;
}

// 場所の並び：道すじの順。depth＝上のうち一覧に入っている数。prefix＝上が1つも一覧にないときだけ、上の階層の名前（あれば上の行が道すじを見せる）
export function placeRows(w, ids) {
  const set = new Set(ids), title = id => w.notes[id]?.title || '名前なし';
  return ids.map(id => {
    const up = placePath(w, id).slice(0, -1), top = up.findIndex(p => set.has(p));
    return { id, depth: up.filter(p => set.has(p)).length, prefix: top < 0 ? up.map(title).join(' › ') : '', key: [...up, id].map(title).join(' › ') };
  }).sort((a, b) => collator.compare(a.key, b.key)).map(({ key, ...r }) => r);
}
