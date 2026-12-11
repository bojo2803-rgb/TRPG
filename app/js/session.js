// セッション画面の中身（画面に依らない部分）：シナリオに入るカード、場所の並び
import { kindOf, placePath, placeKids, templatesFor } from './model.js';
import { inScenario, scenarioGroups } from './listing.js';
import { collator } from './util.js';

// このシナリオのセッションで使うカード：メンバー、その所属の集団、舞台とその中の場所すべて、メンバーのいる場所（上の階層は入れない）
export function sessionSet(w, sid) {
  const sc = w.notes[sid], out = new Set([...inScenario(w, sid), ...scenarioGroups(w, sid)]);
  const seen = new Set(), down = id => { if (seen.has(id)) return; seen.add(id); out.add(id); for (const k of placeKids(w, id)) down(k.id); };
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

// ===== 名前にリンクを付ける：本文に [[ ]] を書き込む（あとで GM が直す） =====
// 触らない所：[[…]]・![…](…)・[…](…)・URL
const KEEP = /\[\[[^\]]*\]\]|!?\[[^\]]*\]\([^)]*\)|https?:\/\/\S+/g;
const bare = t => t.replace(/\s*[(（][^()（）]*[)）]$/, ''); // 「小倉晴明(はるあき)」→「小倉晴明」

// 探す名前：自分と2文字未満を除く。括弧を外した形も。長い順、最初の字ごとに引けるように
function nameIndex(w, selfId) {
  const all = [];
  for (const n of Object.values(w.notes)) {
    const t = n.title || '';
    if (n.id === selfId || t.length < 2 || t === w.notes[selfId]?.title || /[[\]|]/.test(t)) continue; // [ ] | の入った名前は書くとリンクが壊れる
    all.push({ text: t, title: t });
    const b = bare(t);
    if (b !== t && b.length >= 2) all.push({ text: b, title: t });
  }
  all.sort((a, b) => b.text.length - a.text.length || (a.text !== a.title) - (b.text !== b.title)); // 同じ長さなら、名前そのままを先に
  const idx = new Map();
  for (const x of all) { const c = x.text[0]; if (!idx.has(c)) idx.set(c, []); idx.get(c).push(x); }
  return idx;
}

export function linkNames(text, w, selfId) {
  const idx = nameIndex(w, selfId);
  let count = 0;
  const para = p => {
    const done = new Set([...p.matchAll(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g)].map(m => m[1].trim())); // もうリンクのある名前は、この段落ではもう付けない
    const plain = s => {
      let out = '', i = 0;
      while (i < s.length) {
        const hit = (idx.get(s[i]) || []).find(x => s.startsWith(x.text, i));
        if (!hit) { out += s[i++]; continue; }
        if (done.has(hit.title)) out += hit.text;
        else { done.add(hit.title); count++; out += hit.text === hit.title ? `[[${hit.title}]]` : `[[${hit.title}|${hit.text}]]`; }
        i += hit.text.length;
      }
      return out;
    };
    let out = '', last = 0;
    for (const m of p.matchAll(KEEP)) { out += plain(p.slice(last, m.index)) + m[0]; last = m.index + m[0].length; }
    return out + plain(p.slice(last));
  };
  const parts = text.split(/(\n\s*\n)/); // 空行（区切り）も残す
  return { text: parts.map((p, i) => i % 2 ? p : para(p)).join(''), count };
}

// カードの本文と長い欄に書き込んだ姿（世界は変えない）
export function linkCard(w, id) {
  const n = w.notes[id], fields = { ...(n.fields || {}) };
  const r = linkNames(n.body || '', w, id);
  let count = r.count;
  const long = new Set(templatesFor(w, n).flatMap(t => t.fields).filter(f => f.type === 'long').map(f => f.key));
  for (const k of Object.keys(fields)) if (long.has(k) && typeof fields[k] === 'string') { const x = linkNames(fields[k], w, id); fields[k] = x.text; count += x.count; }
  return { body: r.text, fields, count };
}

// ===== 遊んだ記録とコピー =====
// その夜の記録：メモと、その時点の印（会った人・訪れた場所）
export function sessionRecord(w, sid, date, id) {
  const live = w.notes[sid]?.live || {}, names = ids => (ids || []).map(x => w.notes[x]?.title).filter(Boolean).join('、');
  const met = names(live.met), visited = names(live.visited);
  const marks = [met && `会った人：${met}`, visited && `訪れた場所：${visited}`].filter(Boolean).join('\n');
  const memo = (live.memo || '').trim();
  return { id, date, who: '', memo: [memo, marks].filter(Boolean).join('\n\n') };
}

// ココフォリアの駒（クリップボード機能の character 形式）
export const pieceJson = (name, memo) => JSON.stringify({ kind: 'character', data: { name, memo } });

// チャットに貼る文：リンクは字に、画像は消す、飾りの記号を外す
export const plainText = md => String(md || '')
  .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
  .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2').replace(/\[\[([^\]]+)\]\]/g, '$1')
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/\*\*|~~|\*/g, '')
  .replace(/^#{1,3}\s+/gm, '');

// 「名前にリンクを付ける」ボタン：書き込んで知らせる（元に戻す1回で戻る）
export function applyLinks(ctx, id) {
  const r = linkCard(ctx.world, id);
  if (!r.count) return ctx.toast('リンクを付ける名前はありませんでした');
  ctx.commit(w => { const n = w.notes[id]; n.body = r.body; n.fields = { ...(n.fields || {}), ...r.fields }; }, '名前にリンクを付ける');
  ctx.toast(`${r.count}か所にリンクを付けました（元に戻すで戻せます）`);
}
