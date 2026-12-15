// 卓：世界を分けるとシナリオ、卓を分けるとセッション。卓はそれぞれ並行世界で、世界との違い（状態・書き足し・出来事）を持つ
// 卓 { id, name, players:[{id,name,pl,note}], sessions:[{id,n,date,scenario,memo}], progress:{シナリオid:{met:[],visited:[]}},
//      notes:{カードid:{state,stateSession,adds:[{id,text,session}]}}, events:[{id,when,title,body,session}] }
import { uid } from './util.js';

export const newTable = name => ({ id: uid('t'), name, players: [], sessions: [], progress: {}, notes: {}, events: [] });
const today = () => new Date().toLocaleDateString('sv');
const nextN = t => Math.max(0, ...t.sessions.map(s => s.n || 0)) + 1;

// 前の版の「シナリオの遊んだ記録（sessions）・進み具合（live）」を、卓「これまでの記録」に移す。
// 何度動いても同じ（ドライブから古いデータが戻ってきても二重にならない）
export function migrateTables(w) {
  w.tables ||= {};
  for (const sc of Object.values(w.notes)) {
    if (!sc.sessions && !sc.live) continue;
    const t = w.tables['t-legacy'] ||= { ...newTable('これまでの記録'), id: 't-legacy' };
    const have = new Set(t.sessions.map(s => s.id));
    const add = (id, date, memo) => { if (!have.has(id)) { t.sessions.push({ id, n: nextN(t), date, scenario: sc.id, memo }); have.add(id); } };
    for (const r of [...(sc.sessions || [])].sort((a, b) => String(a.date).localeCompare(String(b.date))))
      add(r.id, r.date || '', r.who ? `参加者：${r.who}\n${r.memo || ''}` : r.memo || '');
    if (sc.live) {
      const p = progressOf(t, sc.id);
      for (const k of ['met', 'visited']) for (const id of sc.live[k] || []) if (!p[k].includes(id)) p[k].push(id);
      if (sc.live.memo?.trim()) add(`live-${sc.id}`, today(), sc.live.memo);
    }
    delete sc.sessions; delete sc.live;
  }
}

// 消えたカードを指しているものを片付ける。シナリオが消えても、セッションは残す（「消えたシナリオ」と出す）
export function cleanTables(w) {
  const has = id => !!w.notes[id];
  for (const t of Object.values(w.tables || {})) {
    for (const [sid, p] of Object.entries(t.progress)) {
      if (!has(sid)) { delete t.progress[sid]; continue; }
      p.met = p.met.filter(has); p.visited = p.visited.filter(has);
    }
    for (const id of Object.keys(t.notes)) if (!has(id)) delete t.notes[id];
  }
}

export const progressOf = (t, sid) => t.progress[sid] ||= { met: [], visited: [] };
export function toggleMark(t, sid, key, id) {
  const p = progressOf(t, sid), i = p[key].indexOf(id);
  if (i < 0) p[key].push(id); else p[key].splice(i, 1);
}

export function startSession(t, scenario, date) {
  const s = { id: uid('s'), n: nextN(t), date, scenario, memo: '' };
  t.sessions.push(s);
  return s;
}

const noteOf = (t, id) => t.notes[id] ||= { adds: [] };
export function setState(t, id, state, session) {
  const n = noteOf(t, id);
  if (state) Object.assign(n, { state, stateSession: session });
  else { delete n.state; delete n.stateSession; }
  if (!n.state && !n.adds.length) delete t.notes[id];
}
export const addNote = (t, id, text, session) => noteOf(t, id).adds.push({ id: uid('a'), text, session });

// このシナリオを遊んだ卓（卓は名前の順、セッションは回の順）
export const playedBy = (w, sid) => Object.values(w.tables || {})
  .map(table => ({ table, sessions: table.sessions.filter(s => s.scenario === sid).sort((a, b) => a.n - b.n) }))
  .filter(x => x.sessions.length)
  .sort((a, b) => a.table.name.localeCompare(b.table.name, 'ja'));
