// 卓：世界と卓（木）・卓の画面・卓のセッション（セッション画面を卓の状態で開く）
// #/tables（木）・#/tables/<卓id>（卓の画面）・#/tables/<卓id>/session?sub=<セッションid>&focus=<カードid>
import { h, byTitle, debounce, uid } from '../util.js';
import { kindOf, periodOf } from '../model.js';
import { pathTail } from '../listing.js';
import { newTable, startSession, playedBy } from '../tables.js';
import { fmtWhen } from './elements.js';
import { pickNote } from './picker.js';

const today = () => new Date().toLocaleDateString('sv');
const byName = (a, b) => (a.name || '').localeCompare(b.name || '', 'ja');

export function mount(el, ctx, arg) {
  let inner = null, shown = '', typing = false;
  const w = () => ctx.world;
  const T = () => w().tables?.[arg?.open];
  const S = () => T()?.sessions.find(s => s.id === arg.sub);
  const scTitle = id => w().notes[id] ? w().notes[id].title || '名前なし' : '消えたシナリオ';
  const openSession = (t, s) => ctx.go('tables', { open: t, mode: 'session', sub: s });
  // いま出すもの。卓やセッションが消えていれば、ひとつ上へ（アドレスも直す）
  // セッションはシナリオごとに別の画面（元に戻すなどでシナリオが変われば開き直す）
  const what = () => !T() ? 'tree' : arg.mode !== 'session' || !S() ? 'table' : w().notes[S().scenario] ? 'session:' + S().scenario : 'gone';

  function render() {
    inner?.destroy?.(); inner = null;
    shown = what();
    if (shown === 'tree' && arg?.open) { arg = null; ctx.setRoute(null, { replace: true }); }
    if (shown === 'table' && arg.mode) { arg = { open: arg.open }; ctx.setRoute(arg, { replace: true }); }
    if (shown === 'tree') tree();
    else if (shown === 'table') table();
    else session();
  }

  // ===== 卓のセッション：上に「← 卓」と回、下にセッション画面 =====
  const sbar = h('div', { class: 'bar tb-sbar' });
  const renderSbar = () => {
    const t = T(), s = S();
    sbar.replaceChildren(h('button', { type: 'button', class: 'btn small', onclick: () => ctx.go('tables', { open: t.id }) }, `← ${t.name || '名前なし'}`),
      h('span', { class: 'note-text' }, `第${s.n}回 ${s.date || ''}`));
  };
  function session() {
    renderSbar();
    if (shown === 'gone') { el.replaceChildren(sbar, h('p', { class: 'scroll note-text' }, 'このセッションのシナリオは消えました')); return; }
    const box = h('div', { class: 'el-board' });
    el.replaceChildren(sbar, box);
    const me = inner = { pending: true };
    import('./sessionView.js').then(m => { if (inner === me) inner = m.mount(box, ctx, { scenario: S().scenario, focus: arg.focus, table: arg.open, session: arg.sub }); });
  }

  // ===== 世界と卓（木）：左に世界 → シナリオ、右に卓 → セッション =====
  function tree() {
    const W = w(), scs = Object.values(W.notes).filter(n => kindOf(n) === 'scenario').sort(byTitle);
    const hl = sid => { for (const b of el.querySelectorAll('.tb-sc')) b.classList.toggle('tb-hl', b.dataset.sc === sid); };
    const left = h('section', { class: 'tb-axis-col tb-world', 'aria-label': '世界とシナリオ' },
      h('div', { class: 'tb-axis' }, '世界'), h('h2', {}, W.name || '名前なし'),
      h('div', { class: 'tb-stack' }, ...(scs.length ? scs.map(sc => {
        const p = periodOf(W, sc), n = playedBy(W, sc.id).length;
        const sub = [[p && fmtWhen(W, p), pathTail(W, sc.at)].filter(Boolean).join('・'), n ? `${n}個の卓が遊んだ` : 'まだ遊んでいない'].filter(Boolean).join(' ／ ');
        return h('button', { type: 'button', class: 'tb-sc', 'data-sc': sc.id, onclick: () => ctx.openElement(sc.id) }, h('b', {}, sc.title || '名前なし'), h('span', { class: 'tb-sub' }, sub));
      }) : [h('p', { class: 'note-text' }, 'まだシナリオがありません')])));
    const right = h('section', { class: 'tb-axis-col tb-tables', 'aria-label': '卓とセッション' },
      h('div', { class: 'tb-axis' }, '卓'),
      ...Object.values(W.tables || {}).sort(byName).map(t => h('div', { class: 'tb-stack tb-table' },
        h('button', { type: 'button', class: 'tb-tname', onclick: () => ctx.go('tables', { open: t.id }) }, t.name || '名前なし', h('span', { class: 'tb-sub' }, ` 探索者 ${t.players.length}人`)),
        ...[...t.sessions].sort((a, b) => a.n - b.n).map(s => h('button', { type: 'button', class: 'tb-ses', 'data-ses': s.id,
          onclick: () => openSession(t.id, s.id), onmouseenter: () => hl(s.scenario), onmouseleave: () => hl(null), onfocus: () => hl(s.scenario), onblur: () => hl(null) },
        h('b', {}, `第${s.n}回`), ` ${s.date || ''}　${scTitle(s.scenario)}`)))),
      h('button', { type: 'button', class: 'btn small', onclick: newTableDialog }, '＋ 卓を作る'));
    el.replaceChildren(h('div', { class: 'tb-tree scroll' },
      h('p', { class: 'note-text' }, '左が世界（世界 → シナリオ）、右が卓（卓 → セッション）。セッションにマウスを乗せると、遊んだシナリオが目立ちます。'),
      h('div', { class: 'tb-grid' }, left, right)));
  }
  function newTableDialog() {
    const name = h('input', { 'aria-label': '卓の名前', placeholder: '例：金曜の卓' });
    ctx.openDialog({ title: '卓を作る', ok: '作る',
      body: h('div', { class: 'fields' }, h('label', {}, '卓の名前', name), h('p', { class: 'note-text' }, '卓は、同じ世界から分かれた並行世界です。卓で起きたこと（死亡・書き足し・出来事）は、世界やほかの卓には出ません。')),
      onSave: () => { const v = name.value.trim(); if (!v) throw '名前を入れてください'; const t = newTable(v); ctx.commit(W => { W.tables[t.id] = t; }, '卓を作る'); } });
  }

  // ===== 卓の画面：セッション・この卓で変わったこと・探索者 =====
  function table() {
    const W = w(), t = T(), id = t.id;
    const edit = (fn, label) => ctx.commit(W => fn(W.tables[id]), label);
    // 打つ欄：打つたびに保存（自分の保存では描き直さない。打っている欄が消えないように）
    const field = (input, save, label) => {
      const s = debounce(() => { typing = true; try { edit(tt => save(tt, input.value), label); } finally { typing = false; } }, 500);
      input.addEventListener('input', s); input.addEventListener('change', () => s.flush());
      return input;
    };
    const x = (label, fn) => h('button', { type: 'button', class: 'btn small danger', 'aria-label': label, title: label, onclick: fn }, '×');
    const nth = sid => { const s = t.sessions.find(y => y.id === sid); return s ? `第${s.n}回` : ''; };
    const nameBtn = cid => h('button', { type: 'button', class: 'linkish', onclick: () => ctx.openNote(cid) }, W.notes[cid]?.title || '名前なし');
    const ses = (tt, sid) => tt.sessions.find(y => y.id === sid) || {};
    const ask = (title, text, fn) => ctx.openDialog({ title, ok: '消す', body: h('p', {}, text), onSave: fn });

    const start = () => {
      if (!Object.values(w().notes).some(n => kindOf(n) === 'scenario')) { ctx.toast('シナリオがまだありません。シナリオを作ってから始めてください'); return; }
      pickNote(ctx, { title: 'どのシナリオを遊ぶ？', kinds: ['scenario'], allowNew: false, onPick: sid => {
        const s = edit(tt => startSession(tt, sid, today()), 'セッションを始める');
        openSession(id, s.id);
      } });
    };
    const head = h('div', { class: 'bar tb-head' },
      h('button', { type: 'button', class: 'btn small', onclick: () => ctx.go('tables') }, '← 世界と卓'),
      h('span', { class: 'tb-axis' }, '卓'),
      field(h('input', { class: 'tb-name', value: t.name, 'aria-label': '卓の名前' }), (tt, v) => { if (v.trim()) tt.name = v.trim(); }, '卓の名前'),
      h('span', { class: 'sp' }),
      h('button', { type: 'button', class: 'btn primary', onclick: start }, '＋ セッションを始める'),
      h('button', { type: 'button', class: 'btn small danger', onclick: () => ask('卓を消す', `「${t.name}」を消します。セッション・探索者・この卓で変わったことも消えます（元に戻すで戻せます）。`, () => ctx.commit(W => { delete W.tables[id]; }, '卓を消す')) }, '卓を消す'));

    const sessions = h('section', { class: 'tb-sessions', 'aria-label': 'セッション' }, h('h3', {}, 'セッション ', h('span', { class: 'n' }, `${t.sessions.length}回`)),
      ...[...t.sessions].sort((a, b) => b.n - a.n).map(s => h('div', { class: 'tb-srow' },
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'btn small primary', onclick: () => openSession(id, s.id) }, `第${s.n}回を開く`),
          field(h('input', { type: 'date', value: s.date || '', 'aria-label': '日付' }), (tt, v) => { ses(tt, s.id).date = v; }, 'セッションの日付'),
          h('span', { class: 'sp' }),
          x('この回を消す', () => ask('回を消す', `第${s.n}回（${s.date || '日付なし'}・${scTitle(s.scenario)}）を消します。`, () => edit(tt => { tt.sessions = tt.sessions.filter(y => y.id !== s.id); }, 'セッションを消す')))),
        h('button', { type: 'button', class: 'linkish', title: 'シナリオを変える', onclick: () => pickNote(ctx, { title: 'どのシナリオ？', kinds: ['scenario'], allowNew: false, onPick: sid => edit(tt => { ses(tt, s.id).scenario = sid; }, 'セッションのシナリオ') }) }, scTitle(s.scenario)),
        field(h('textarea', { rows: 2, 'aria-label': 'メモ', placeholder: 'メモ（セッション画面のメモと同じ）' }, s.memo || ''), (tt, v) => { ses(tt, s.id).memo = v; }, 'セッションメモ'))),
      t.sessions.length ? null : h('p', { class: 'note-text' }, 'まだセッションがありません。「＋ セッションを始める」で始めます。'));

    const diffs = Object.entries(t.notes).filter(([cid]) => W.notes[cid]);
    const states = diffs.filter(([, d]) => d.state).sort(([a], [b]) => byTitle(W.notes[a], W.notes[b]));
    const adds = diffs.flatMap(([cid, d]) => d.adds.map(a => [cid, a]));
    const none = text => h('p', { class: 'note-text' }, text);
    const dropAdd = (tt, cid, aid) => { const d = tt.notes[cid]; if (!d) return; d.adds = d.adds.filter(y => y.id !== aid); if (!d.state && !d.adds.length) delete tt.notes[cid]; };
    const dropState = (tt, cid) => { const d = tt.notes[cid]; if (!d) return; delete d.state; delete d.stateSession; if (!d.adds.length) delete tt.notes[cid]; };
    const changes = h('section', { class: 'tb-changes', 'aria-label': 'この卓で変わったこと' }, h('h3', {}, 'この卓で変わったこと'),
      h('h4', {}, '状態'),
      ...(states.length ? states.map(([cid, d]) => h('div', { class: 'tb-crow' }, nameBtn(cid),
        field(h('input', { value: d.state, 'aria-label': '状態', size: 8 }), (tt, v) => { if (v.trim() && tt.notes[cid]) tt.notes[cid].state = v.trim(); }, 'この卓での状態'),
        h('span', { class: 'tb-n' }, nth(d.stateSession)), x('この状態を消す', () => edit(tt => dropState(tt, cid), 'この卓の記録を消す')))) : [none('まだありません（セッション画面の「この卓での状態」で付けます）')]),
      h('h4', {}, '書き足したこと'),
      ...(adds.length ? adds.map(([cid, a]) => h('div', { class: 'tb-crow' }, nameBtn(cid),
        field(h('input', { value: a.text, 'aria-label': '書き足したこと', class: 'grow' }), (tt, v) => { const y = tt.notes[cid]?.adds.find(z => z.id === a.id); if (y && v.trim()) y.text = v.trim(); }, 'この卓で書き足す'),
        h('span', { class: 'tb-n' }, nth(a.session)), x('この書き足しを消す', () => edit(tt => dropAdd(tt, cid, a.id), 'この卓の記録を消す')))) : [none('まだありません（セッション画面の「この卓で書き足す」で書きます）')]),
      h('h4', {}, 'この卓だけの出来事'),
      ...(t.events.length ? t.events.map(e => {
        const ev = tt => tt.events.find(y => y.id === e.id) || {};
        return h('div', { class: 'tb-erow' },
          h('div', { class: 'tb-crow' },
            field(h('input', { value: e.when || '', 'aria-label': 'いつ', placeholder: 'いつ', size: 10 }), (tt, v) => { ev(tt).when = v.trim(); }, 'この卓の出来事'),
            field(h('input', { value: e.title || '', 'aria-label': '題', class: 'grow' }), (tt, v) => { if (v.trim()) ev(tt).title = v.trim(); }, 'この卓の出来事'),
            h('span', { class: 'tb-n' }, nth(e.session)), x('この出来事を消す', () => edit(tt => { tt.events = tt.events.filter(y => y.id !== e.id); }, 'この卓の記録を消す'))),
          field(h('textarea', { rows: 2, 'aria-label': '中身', placeholder: '中身' }, e.body || ''), (tt, v) => { ev(tt).body = v; }, 'この卓の出来事'));
      }) : [none('まだありません（セッション画面の「＋ この卓の出来事」で足します）')]),
      h('p', { class: 'note-text' }, '世界の設定は変わりません。ほかの卓にも出ません。'));

    const addPlayer = () => {
      edit(tt => { tt.players.push({ id: uid('p'), name: '', pl: '', note: '' }); }, '探索者を足す');
      el.querySelector('.tb-players .tb-prow:last-of-type input')?.focus();
    };
    const pl = (tt, pid) => tt.players.find(y => y.id === pid) || {};
    const players = h('section', { class: 'tb-players', 'aria-label': '探索者' }, h('h3', {}, '探索者'),
      ...t.players.map(p => h('div', { class: 'tb-prow' },
        field(h('input', { value: p.name, 'aria-label': '探索者の名前', placeholder: '探索者の名前' }), (tt, v) => { pl(tt, p.id).name = v; }, '探索者を直す'),
        field(h('input', { value: p.pl, 'aria-label': 'PL', placeholder: 'PL' }), (tt, v) => { pl(tt, p.id).pl = v; }, '探索者を直す'),
        field(h('input', { value: p.note, 'aria-label': 'ひとこと', placeholder: 'ひとこと（職業など）' }), (tt, v) => { pl(tt, p.id).note = v; }, '探索者を直す'),
        x('この探索者を消す', () => edit(tt => { tt.players = tt.players.filter(y => y.id !== p.id); }, '探索者を消す')))),
      h('button', { type: 'button', class: 'btn small', onclick: addPlayer }, '＋ 探索者を足す'));

    el.replaceChildren(h('div', { class: 'tb-screen' }, head, h('div', { class: 'tb-cols scroll' }, sessions, changes, players)));
  }

  render();
  return {
    update: e => {
      if (what() !== shown) return render();
      if (shown === 'tree') tree();
      else if (shown === 'table') { if (!typing) table(); }
      else { renderSbar(); inner?.update?.(e); }
    },
    destroy: () => { inner?.destroy?.(); inner = null; },
  };
}
