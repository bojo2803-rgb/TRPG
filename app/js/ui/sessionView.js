// セッション画面：ココフォリアの横に開いておく GM の手元。左に一覧、真ん中にカードを1枚（読むだけ）、右に手元（メモ・進み具合）。
// 本文の [[ ]] リンクや関係を押すと真ん中が入れ替わり、「← 戻る」「進む →」でたどれる。どのカードを見ているかはアドレスに残す
import { h, byTitle } from '../util.js';
import { KINDS, kindOf, placePath, templatesFor, bornOf, findByTitle } from '../model.js';
import { formatTime } from '../cal/index.js';
import { renderMarkdown } from './markdown.js';
import { ageIn } from './elements.js';
import { drawChart } from './chartView.js';
import { layoutChart, NODE_TYPES } from '../chart.js';
import { panZoom } from './panzoom.js';
import { sessionSet, placeRows, applyLinks } from '../session.js';

const LIST_KINDS = [['person', '人物'], ['group', '集団'], ['place', '場所'], ['item', 'アイテム'], ['note', '付箋']];
// つながりの名前（自分から見て）
const REL = { parent: ['子', '親'], spouse: ['配偶者', '配偶者'], member: ['所属', 'メンバー'], holds: ['持ち物', '持ち主'], order: ['次', '前'], ancestor: ['子孫', '先祖'] };

export function mount(el, ctx, arg) {
  const sid = arg.scenario;
  const list = h('aside', { class: 'ss-list', 'aria-label': 'このシナリオのカード' });
  const card = h('main', { class: 'ss-card', 'aria-live': 'polite' });
  const side = h('aside', { class: 'ss-side', 'aria-label': '手元' });
  const toggle = (box, label) => h('button', { type: 'button', class: 'btn small', 'aria-expanded': 'false', onclick: e => { const on = box.classList.toggle('open'); e.currentTarget.setAttribute('aria-expanded', String(on)); } }, label);
  const bar = h('div', { class: 'ss-drawers' }, toggle(list, '一覧'), h('span', { class: 'sp' }), toggle(side, '手元'));
  el.append(bar, h('div', { class: 'ss-wrap' }, list, card, side));
  const w = () => ctx.world, sc = () => w().notes[sid];
  const valid = id => id === 'chart' ? !!Object.keys(sc()?.chart?.nodes || {}).length : !!w().notes[id];
  let cur = valid(arg.focus) ? arg.focus : sid, trail = [], ahead = [], query = '', pz = null, node = null;

  function go(id) {
    if (!valid(id) || id === cur) return;
    trail.push(cur); ahead = []; cur = id; changed();
  }
  const back = () => { if (!trail.length) return; ahead.push(cur); cur = trail.pop(); changed(); };
  const fwd = () => { if (!ahead.length) return; trail.push(cur); cur = ahead.pop(); changed(); };
  function changed() {
    ctx.setRoute({ open: sid, mode: 'session', ...(cur !== sid && { focus: cur }) }, { replace: true });
    list.classList.remove('open');
    renderList(); renderCard();
  }

  // ===== 左：一覧 =====
  const search = h('input', { type: 'search', class: 'ss-search', placeholder: '名前で絞る', 'aria-label': '名前で絞る', oninput: () => { query = search.value.trim(); renderList(); } });
  function renderList() {
    const W = w(), all = [...sessionSet(W, sid)].map(id => W.notes[id]).filter(Boolean);
    const met = new Set([...(sc().live?.met || []), ...(sc().live?.visited || [])]);
    const hit = n => !query || (n.title || '').includes(query);
    const entry = (id, label, extra = {}) => h('button', { type: 'button', class: 'ss-entry', 'data-ss': id, 'aria-current': String(cur === id), style: extra.depth ? { paddingLeft: 8 + extra.depth * 14 + 'px' } : null, onclick: () => go(id) },
      extra.prefix ? h('span', { class: 'ss-prefix' }, extra.prefix + ' › ') : null, label, met.has(id) ? h('span', { class: 'ss-dot', 'aria-label': '印あり' }, '●') : null);
    const secs = [h('div', { class: 'ss-sec' }, entry(sid, '概要'), valid('chart') ? entry('chart', 'チャート') : null)];
    for (const [k, label] of LIST_KINDS) {
      const ns = all.filter(n => kindOf(n) === k && hit(n));
      if (!ns.length) continue;
      const rows = k === 'place' ? placeRows(W, ns.map(n => n.id)).map(r => entry(r.id, W.notes[r.id].title || '名前なし', r)) : ns.sort(byTitle).map(n => entry(n.id, n.title || '名前なし'));
      secs.push(h('div', { class: 'ss-sec' }, h('h3', { class: 'ss-h' }, label, h('span', { class: 'n' }, String(ns.length))), ...rows));
    }
    list.replaceChildren(search, ...secs);
  }

  // ===== 真ん中：カード（読むだけ） =====
  const when = v => v ? formatTime(v.t, { track: w().tracks.find(t => t.id === v.tr), tz: v.tz, prec: v.prec, approx: v.approx, until: v.until }, w()) : '';
  const md = src => {
    const div = h('div', { class: 'md', html: renderMarkdown(src, { resolveLink: t => findByTitle(w(), t) }) });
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
    pz?.destroy?.(); pz = null;
    if (!valid(cur)) cur = sid;
    if (cur === 'chart') return renderChart();
    const W = w(), n = W.notes[cur], k = kindOf(n);
    const path = k === 'place' ? placePath(W, n.id).slice(0, -1) : n.at && W.notes[n.at] ? placePath(W, n.at) : [];
    const age = k === 'person' ? ageIn(W, n, sc()) : '';
    card.replaceChildren(nav(), h('article', { class: 'ss-article' },
      h('div', { class: 'ss-title' }, h('span', { class: `kind-badge k-${k}` }, KINDS[k].label), h('h2', {}, n.title || '（名前なし）')),
      n.pic ? h('img', { class: 'ss-pic', alt: '', 'data-img': n.pic }) : null,
      k === 'person' && bornOf(W, n) ? row('生年月日', when(bornOf(W, n)) + (age ? `（${age}）` : '')) : null,
      path.length ? row(k === 'place' ? '上の場所' : '場所', crumbs(path)) : null,
      ...fields(n), n.body ? md(n.body) : null, relations(n)),
      h('div', { class: 'ss-actions' }, ...actions(n)));
    loadImages();
  }
  async function loadImages() {
    for (const img of card.querySelectorAll('img[data-img]:not([src])')) { const u = await ctx.imageUrl(img.dataset.img).catch(() => null); if (u) img.src = u; }
  }
  // 下の操作（会った・駒・文のコピー・編集は次の段で足す）
  const actions = n => [h('button', { type: 'button', class: 'btn small', onclick: () => applyLinks(ctx, n.id) }, '名前にリンクを付ける')];

  // チャート：読むだけの図。点を押すと下に中身（場所・登場・アイテム・このあと）
  function renderChart() {
    const W = w(), C = sc().chart, pos = layoutChart(C), order = Object.values(C.nodes).sort((a, b) => pos[a.id].y - pos[b.id].y || pos[a.id].x - pos[b.id].x);
    if (!C.nodes[node]) node = order[0].id;
    const stage = h('div', { class: 'rd-stage ss-stage', 'aria-label': 'ストーリーチャート' }), layer = h('div', { class: 'share-chart-layer' });
    stage.append(layer);
    const detail = h('div', { class: 'ss-node' });
    card.replaceChildren(nav(), h('div', { class: 'ss-title' }, h('h2', {}, 'チャート')), stage, detail);
    const title = id => W.notes[id]?.title || '';
    const draw = () => { const v = drawChart(layer, C, { readOnly: true, selected: node, cardTitle: title, placeLabel: title }); return v.drawEdges(); };
    pz = panZoom(stage, layer, { onClick: t => { if (t.dataset.node) { node = t.dataset.node; draw(); showNode(); } } });
    const size = draw(); pz.fit(-24, -24, size.w + 48, size.h + 24, 1, 0.6);
    function showNode() {
      const nd = C.nodes[node], t = NODE_TYPES[nd.type] || NODE_TYPES.memo, ids = xs => (xs || []).filter(id => W.notes[id]).map(nameBtn);
      const next = Object.values(C.edges).filter(e => e.from === nd.id && C.nodes[e.to]);
      detail.replaceChildren(h('h3', {}, nd.title || '（題名なし）', ' ', h('span', { class: `rd-type t-${nd.type}` }, t.label)),
        nd.time ? row('いつ', nd.time) : null,
        nd.place && W.notes[nd.place] ? row('場所', nameBtn(nd.place)) : null,
        row('登場', ...ids(nd.cast)), row('アイテム', ...ids(nd.items)),
        nd.body ? md(nd.body) : null,
        next.length ? row('このあと', ...next.map(e => h('button', { type: 'button', class: 'btn small', onclick: () => { node = e.to; draw(); showNode(); } }, (e.label ? e.label + '：' : '') + (C.nodes[e.to].title || '題名なし')))) : null);
    }
    showNode();
  }

  // ===== 右：手元（次の段で中身を足す） =====
  function renderSide() { side.replaceChildren(h('h3', { class: 'ss-h' }, '手元')); }

  renderList(); renderCard(); renderSide();
  return {
    update: () => { if (!sc()) return; renderList(); renderCard(); renderSide(); },
    destroy: () => { pz?.destroy?.(); },
  };
}
