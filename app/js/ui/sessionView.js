// セッション画面：ココフォリアの横に開いておく GM の手元。左に一覧、真ん中にカードを1枚（読むだけ）。
// 卓のセッションとして開くと（table・session）、右に手元（メモ・進み具合・この卓の出来事）、カードにこの卓での状態と書き足し。
// 卓なし（シナリオの「読む」）は読むだけ。
// 本文の [[ ]] リンクや関係を押すと真ん中が入れ替わり、「← 戻る」「進む →」でたどれる。どのカードを見ているかはアドレスに残す
import { h, byTitle, uid, debounce } from '../util.js';
import { KINDS, kindOf, placePath, templatesFor, bornOf, findByTitle } from '../model.js';
import { formatTime } from '../cal/index.js';
import { renderMarkdown } from './markdown.js';
import { ageIn } from './elements.js';
import { drawChart } from './chartView.js';
import { layoutChart, NODE_TYPES } from '../chart.js';
import { panZoom } from './panzoom.js';
import { sessionSet, placeRows, applyLinks, pieceJson, plainText } from '../session.js';
import { toggleMark, setState, addNote } from '../tables.js';

const LIST_KINDS = [['person', '人物'], ['group', '集団'], ['place', '場所'], ['item', 'アイテム'], ['note', '付箋']];
// つながりの名前（自分から見て）
const REL = { parent: ['子', '親'], spouse: ['配偶者', '配偶者'], member: ['所属', 'メンバー'], holds: ['持ち物', '持ち主'], order: ['次', '前'], ancestor: ['子孫', '先祖'] };

export function mount(el, ctx, arg) {
  const sid = arg.scenario, tid = arg.table, sesId = arg.session;
  const list = h('aside', { class: 'ss-list', 'aria-label': 'このシナリオのカード' });
  const card = h('main', { class: 'ss-card', 'aria-live': 'polite' });
  const side = h('aside', { class: 'ss-side', 'aria-label': '手元' });
  const toggle = (box, label) => h('button', { type: 'button', class: 'btn small', 'aria-expanded': 'false', onclick: e => { const on = box.classList.toggle('open'); e.currentTarget.setAttribute('aria-expanded', String(on)); } }, label);
  const bar = h('div', { class: 'ss-drawers' }, toggle(list, '一覧'), h('span', { class: 'sp' }), toggle(side, '手元'));
  el.append(tid ? bar : h('div', { class: 'ss-drawers' }, toggle(list, '一覧')), h('div', { class: 'ss-wrap' + (tid ? '' : ' no-side') }, list, card, tid ? side : null));
  const w = () => ctx.world, sc = () => w().notes[sid];
  // この卓（卓なしなら null）：進み具合・カードの違い・セッション
  const tb = () => tid ? w().tables[tid] : null, ses = () => tb()?.sessions.find(s => s.id === sesId);
  const prog = () => tb()?.progress[sid] || { met: [], visited: [] };
  const diff = id => tb()?.notes[id];
  const nth = id => { const s = tb()?.sessions.find(x => x.id === id); return s ? `第${s.n}回` : ''; };
  const valid = id => id === 'chart' ? !!Object.keys(sc()?.chart?.nodes || {}).length : !!w().notes[id];
  let cur = valid(arg.focus) ? arg.focus : sid, trail = [], ahead = [], query = '', pz = null, node = null;

  function go(id) {
    if (!valid(id) || id === cur) return;
    trail.push(cur); ahead = []; cur = id; changed();
  }
  const back = () => { if (!trail.length) return; ahead.push(cur); cur = trail.pop(); changed(); };
  const fwd = () => { if (!ahead.length) return; trail.push(cur); cur = ahead.pop(); changed(); };
  function changed() {
    const focus = cur !== sid && { focus: cur };
    ctx.setRoute(tid ? { open: tid, mode: 'session', sub: sesId, ...focus } : { open: sid, mode: 'session', ...focus }, { replace: true });
    list.classList.remove('open');
    renderList(); renderCard();
  }

  // ===== 左：一覧 =====
  const search = h('input', { type: 'search', class: 'ss-search', placeholder: '名前で絞る', 'aria-label': '名前で絞る', oninput: () => { query = search.value.trim(); renderList(); } });
  const sections = h('div', {});
  list.append(search, sections); // 絞る欄は置いたまま（打っている途中で消さない）
  function renderList() {
    const W = w(), all = [...sessionSet(W, sid)].map(id => W.notes[id]).filter(Boolean);
    const met = new Set([...prog().met, ...prog().visited]);
    const hit = n => !query || (n.title || '').includes(query);
    const entry = (id, label, extra = {}) => h('button', { type: 'button', class: 'ss-entry', 'data-ss': id, 'aria-current': String(cur === id), style: extra.depth ? { paddingLeft: 8 + extra.depth * 14 + 'px' } : null, onclick: () => go(id) },
      extra.prefix ? h('span', { class: 'ss-prefix' }, extra.prefix + ' › ') : null, label,
      diff(id)?.state ? h('span', { class: 'ss-st' }, diff(id).state) : null, met.has(id) ? h('span', { class: 'ss-dot', 'aria-label': '印あり' }, '●') : null);
    const secs = [h('div', { class: 'ss-sec' }, entry(sid, '概要'), valid('chart') ? entry('chart', 'チャート') : null)];
    for (const [k, label] of LIST_KINDS) {
      const ns = all.filter(n => kindOf(n) === k && hit(n));
      if (!ns.length) continue;
      const rows = k === 'place' ? placeRows(W, ns.map(n => n.id)).map(r => entry(r.id, W.notes[r.id].title || '名前なし', r)) : ns.sort(byTitle).map(n => entry(n.id, n.title || '名前なし'));
      secs.push(h('div', { class: 'ss-sec' }, h('h3', { class: 'ss-h' }, label, h('span', { class: 'n' }, String(ns.length))), ...rows));
    }
    sections.replaceChildren(...secs);
  }

  // ===== 真ん中：カード（読むだけ） =====
  let mine = []; // このシナリオのカード（同じ名前が2枚あれば、こちらへ飛ぶ）
  const when = v => v ? formatTime(v.t, { track: w().tracks.find(t => t.id === v.tr), tz: v.tz, prec: v.prec, approx: v.approx, until: v.until }, w()) : '';
  const md = src => {
    const div = h('div', { class: 'md', html: renderMarkdown(src, { resolveLink: t => mine.find(n => n.title === t) || findByTitle(w(), t) }) });
    div.addEventListener('click', e => { const a = e.target.closest('a.nlink'); if (!a) return; e.preventDefault(); if (a.dataset.note) go(a.dataset.note); });
    return div;
  };
  const nameBtn = id => h('button', { type: 'button', class: 'linkish', onclick: () => go(id) }, w().notes[id]?.title || '名前なし');
  const crumbs = ids => h('span', { class: 'ss-crumbs' }, ...ids.flatMap((id, i) => [i ? h('span', { 'aria-hidden': 'true' }, ' › ') : null, nameBtn(id)]).filter(Boolean));
  const row = (label, ...vals) => vals.length ? h('div', { class: 'ss-row' }, h('span', { class: 'lbl' }, label), h('span', {}, ...vals)) : null;
  const nav = () => h('div', { class: 'ss-nav' },
    h('button', { type: 'button', class: 'btn small ss-back', disabled: !trail.length, onclick: back }, '← 戻る'),
    h('button', { type: 'button', class: 'btn small ss-fwd', disabled: !ahead.length, onclick: fwd }, '進む →'));

  function fields(n) {
    const out = [];
    for (const t of templatesFor(w(), n)) for (const fd of t.fields) {
      const v = n.fields?.[fd.key];
      if (fd.type === 'section' || v === undefined || v === '') continue;
      out.push(fd.type === 'long' ? h('div', { class: 'ss-field' }, h('h4', {}, fd.label), md(String(v))) : row(fd.label, String(v)));
    }
    return out;
  }
  function relations(n) {
    const W = w(), out = [];
    for (const l of Object.values(W.links)) {
      if (l.a !== n.id && l.b !== n.id) continue;
      const other = l.a === n.id ? l.b : l.a;
      if (!W.notes[other]) continue;
      const name = REL[l.kind]?.[l.a === n.id ? 0 : 1] || l.label || 'つながり';
      out.push(h('li', {}, h('span', { class: 'lbl' }, name), ' ', nameBtn(other)));
    }
    if (kindOf(n) === 'place') for (const x of Object.values(W.notes).filter(x => x.at === n.id).sort(byTitle)) out.push(h('li', {}, h('span', { class: 'lbl' }, 'ここにいる・ある'), ' ', nameBtn(x.id)));
    return out.length ? h('section', { class: 'ss-rel' }, h('h4', {}, '関係'), h('ul', {}, ...out)) : null;
  }
  function renderCard() {
    const keep = cur === 'chart' && pz ? { ...pz.view } : null; // 保存のたびに描き直しても、チャートの拡大や位置は戻さない
    pz?.destroy?.(); pz = null;
    if (!valid(cur)) cur = sid;
    mine = [...sessionSet(w(), sid)].map(id => w().notes[id]);
    if (cur === 'chart') return renderChart(keep);
    const W = w(), n = W.notes[cur], k = kindOf(n);
    const path = k === 'place' ? placePath(W, n.id).slice(0, -1) : n.at && W.notes[n.at] ? placePath(W, n.at) : [];
    const age = k === 'person' ? ageIn(W, n, sc()) : '';
    card.replaceChildren(nav(), h('article', { class: 'ss-article' },
      h('div', { class: 'ss-title' }, h('span', { class: `kind-badge k-${k}` }, KINDS[k].label), h('h2', {}, n.title || '（名前なし）'),
        diff(n.id)?.state ? h('span', { class: 'ss-state', title: `この卓で（${nth(diff(n.id).stateSession) || '回は不明'}）` }, diff(n.id).state) : null),
      n.pic ? h('img', { class: 'ss-pic', alt: '', 'data-img': n.pic }) : null,
      k === 'person' && bornOf(W, n) ? row('生年月日', when(bornOf(W, n)) + (age ? `（${age}）` : '')) : null,
      path.length ? row(k === 'place' ? '上の場所' : '場所', crumbs(path)) : null,
      ...fields(n), n.body ? md(n.body) : null, relations(n), tableAdds(n)),
      h('div', { class: 'ss-actions' }, ...actions(n)));
    loadImages();
  }
  function tableAdds(n) {
    const adds = diff(n.id)?.adds || [];
    return adds.length ? h('section', { class: 'ss-rel ss-table' }, h('h4', {}, 'この卓で'), h('ul', {}, ...adds.map(a => h('li', {}, nth(a.session) ? h('span', { class: 'lbl' }, nth(a.session)) : null, ' ', a.text)))) : null;
  }
  async function loadImages() {
    for (const img of card.querySelectorAll('img[data-img]')) { const u = await ctx.imageUrl(img.dataset.img).catch(() => null); if (u) img.src = u; }
  }
  // ===== 下の操作：印・この卓での状態と書き足し・駒・文のコピー・リンク・編集 =====
  function actions(n) {
    const k = kindOf(n), btn = (label, fn, extra = {}) => h('button', { type: 'button', class: 'btn small', onclick: fn, ...extra }, label);
    const markBtn = (key, label) => btn(label, () => ctx.commit(W => toggleMark(W.tables[tid], sid, key, n.id), `${label}印`), { 'aria-pressed': String(prog()[key].includes(n.id)) });
    return [
      tid && (k === 'person' || k === 'group') ? markBtn('met', '会った') : null,
      tid && k === 'place' ? markBtn('visited', '訪れた') : null,
      tid ? btn('この卓での状態', () => stateDialog(n)) : null,
      tid ? btn('この卓で書き足す', () => addDialog(n)) : null,
      k === 'person' ? btn('駒をコピー', () => pieceDialog(n)) : null,
      btn('文をコピー', () => textDialog(n)),
      btn('名前にリンクを付ける', () => applyLinks(ctx, n.id)),
      btn('編集', () => ctx.openNote(n.id)),
    ].filter(Boolean);
  }
  // クリップボードへ。できなければ文を選んで知らせる（ダイアログは開いたまま）
  async function copy(text, area, body) {
    try { await navigator.clipboard.writeText(text); } catch {
      if (!area || area.value !== text) { body.querySelector('.ss-copy-fallback')?.remove(); area = h('textarea', { class: 'ss-copy-fallback', rows: 3, readonly: true, 'aria-label': 'コピーする中身' }, text); body.append(area); }
      area.focus(); area.select();
      throw 'コピーできませんでした。選んでコピーしてください';
    }
  }
  function stateDialog(n) {
    const input = h('input', { value: diff(n.id)?.state || '', list: 'ss-states', 'aria-label': 'この卓での状態' });
    ctx.openDialog({ title: `この卓での状態：${n.title || '名前なし'}`, ok: '決める',
      body: h('div', { class: 'fields' }, h('label', {}, 'ひとことで（空にすると消えます）', input), h('datalist', { id: 'ss-states' }, ...['死亡', '行方不明', '逮捕'].map(v => h('option', { value: v }))),
        h('p', { class: 'note-text' }, 'この卓の中だけのことです。世界のカードは変わりません。')),
      onSave: () => ctx.commit(W => setState(W.tables[tid], n.id, input.value.trim(), sesId), 'この卓での状態') });
  }
  function addDialog(n) {
    const text = h('textarea', { rows: 4, 'aria-label': 'この卓で書き足すこと' });
    ctx.openDialog({ title: `この卓で書き足す：${n.title || '名前なし'}`, ok: '書き足す',
      body: h('div', { class: 'fields' }, text, h('p', { class: 'note-text' }, 'この卓の中だけのことです。世界のカードは変わりません。')),
      onSave: () => { if (!text.value.trim()) throw '書くことを入れてください'; ctx.commit(W => addNote(W.tables[tid], n.id, text.value.trim(), sesId), 'この卓で書き足す'); } });
  }
  function pieceDialog(n) {
    const name = h('input', { value: n.title || '', 'aria-label': '駒の名前' }), memo = h('textarea', { rows: 4, 'aria-label': '駒のメモ' });
    const body = ctx.openDialog({ title: 'ココフォリアの駒をコピー', ok: 'コピー',
      body: h('div', { class: 'fields' }, h('label', {}, '駒の名前', name), h('label', {}, '駒のメモ', memo), h('p', { class: 'note-text' }, 'ココフォリアでは駒のメモをプレイヤーも見られます。')),
      onSave: async () => { await copy(pieceJson(name.value.trim(), memo.value), null, body); ctx.toast('ココフォリアの盤面に貼り付けてください'); } });
  }
  function textDialog(n) {
    const sel = getSelection(), picked = sel && !sel.isCollapsed && card.contains(sel.anchorNode) ? sel.toString() : '';
    const area = h('textarea', { rows: 10, 'aria-label': 'コピーする文' }, plainText(picked || n.body || ''));
    const body = ctx.openDialog({ title: '文をコピー', ok: 'コピー', wide: true,
      body: h('div', { class: 'fields' }, area, h('p', { class: 'note-text' }, 'チャットはプレイヤーにも見えます。秘密の所は消してから貼ってください。')),
      onSave: async () => { await copy(area.value, area, body); ctx.toast('コピーしました'); } });
  }

  // チャート：読むだけの図。点を押すと下に中身（場所・登場・アイテム・このあと）
  function renderChart(keep) {
    const W = w(), C = sc().chart, pos = layoutChart(C), order = Object.values(C.nodes).sort((a, b) => pos[a.id].y - pos[b.id].y || pos[a.id].x - pos[b.id].x);
    if (!C.nodes[node]) node = order[0].id;
    const stage = h('div', { class: 'rd-stage ss-stage', 'aria-label': 'ストーリーチャート' }), layer = h('div', { class: 'share-chart-layer' });
    stage.append(layer);
    const detail = h('div', { class: 'ss-node' });
    card.replaceChildren(nav(), h('div', { class: 'ss-title' }, h('h2', {}, 'チャート')), stage, detail);
    const title = id => W.notes[id]?.title || '';
    const draw = () => { const v = drawChart(layer, C, { readOnly: true, selected: node, cardTitle: title, placeLabel: title }); return v.drawEdges(); };
    pz = panZoom(stage, layer, { onClick: t => { if (t.dataset.node) { node = t.dataset.node; draw(); showNode(); } } });
    const size = draw();
    if (keep) { Object.assign(pz.view, keep); pz.apply(); } else pz.fit(-24, -24, size.w + 48, size.h + 24, 1, 0.6);
    function showNode() {
      const nd = C.nodes[node], t = NODE_TYPES[nd.type] || NODE_TYPES.memo, ids = xs => (xs || []).filter(id => W.notes[id]).map(nameBtn);
      const next = Object.values(C.edges).filter(e => e.from === nd.id && C.nodes[e.to]);
      detail.replaceChildren(...[h('h3', {}, nd.title || '（題名なし）', ' ', h('span', { class: `rd-type t-${nd.type}` }, t.label)),
        nd.time ? row('いつ', nd.time) : null,
        nd.place && W.notes[nd.place] ? row('場所', nameBtn(nd.place)) : null,
        row('登場', ...ids(nd.cast)), row('アイテム', ...ids(nd.items)),
        nd.body ? md(nd.body) : null,
        next.length ? row('このあと', ...next.map(e => h('button', { type: 'button', class: 'btn small', onclick: () => { node = e.to; draw(); showNode(); } }, (e.label ? e.label + '：' : '') + (C.nodes[e.to].title || '題名なし')))) : null].filter(Boolean)); // replaceChildren は null を字にする
    }
    showNode();
  }

  // ===== 右：手元（この卓のセッションだけ：メモ・進み具合・この卓の出来事） =====
  const memo = h('textarea', { class: 'ss-memo', rows: 10, 'aria-label': 'セッションメモ', placeholder: 'このセッションのメモ（卓の画面にも出ます）' });
  let dirty = false; // 打ったがまだ保存していない（そのあいだは描き直しでメモを書き換えない）
  const saveMemo = debounce(() => { dirty = false; if (!ses()) return; ctx.commit(W => { const s = W.tables[tid]?.sessions.find(x => x.id === sesId); if (s) s.memo = memo.value; }, 'セッションメモ'); }, 600);
  memo.addEventListener('input', () => { dirty = true; saveMemo(); });
  const counts = h('div', { class: 'ss-counts' });
  function eventDialog() {
    const title = h('input', { 'aria-label': '題' }), when = h('input', { 'aria-label': 'いつ', placeholder: '例：2日目の夜' }), body = h('textarea', { rows: 5, 'aria-label': '中身' });
    ctx.openDialog({ title: 'この卓の出来事', ok: '足す',
      body: h('div', { class: 'fields' }, h('label', {}, '題', title), h('label', {}, 'いつ', when), h('label', {}, '中身', body), h('p', { class: 'note-text' }, 'この卓の中だけで起きたことです。世界の出来事にはなりません。')),
      onSave: () => {
        if (!title.value.trim()) throw '題を入れてください';
        ctx.commit(W => { W.tables[tid].events.push({ id: uid('e'), when: when.value.trim(), title: title.value.trim(), body: body.value, session: sesId }); }, 'この卓の出来事');
      } });
  }
  side.append(h('h3', { class: 'ss-h' }, 'セッションメモ'), memo, h('h3', { class: 'ss-h' }, '進み具合'), counts,
    h('button', { type: 'button', class: 'btn small', onclick: eventDialog }, '＋ この卓の出来事'));
  function renderSide() {
    if (!tid) return;
    const W = w(), set = [...sessionSet(W, sid)], P = prog();
    const of = k => set.filter(id => kindOf(W.notes[id]) === k);
    const n = (marks, all) => marks.filter(id => all.includes(id)).length;
    counts.replaceChildren(h('div', {}, `会った人 ${n(P.met, of('person'))}/${of('person').length}`), h('div', {}, `訪れた場所 ${n(P.visited, of('place'))}/${of('place').length}`));
    if (!dirty && document.activeElement !== memo) memo.value = ses()?.memo || ''; // 打っている途中・保存前は書き換えない
  }

  renderList(); renderCard(); renderSide();
  return {
    update: () => { if (!sc() || (tid && !ses())) return; renderList(); renderCard(); renderSide(); },
    destroy: () => { pz?.destroy?.(); },
  };
}
