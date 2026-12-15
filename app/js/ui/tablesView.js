// 卓：世界と卓（木）・卓の画面・卓のセッション（セッション画面を卓の状態で開く）
// #/tables（木）・#/tables/<卓id>（卓の画面）・#/tables/<卓id>/session?sub=<セッションid>&focus=<カードid>
import { h } from '../util.js';

export function mount(el, ctx, arg) {
  let inner = null, shown = '';
  const T = () => ctx.world.tables?.[arg?.open];
  const S = () => T()?.sessions.find(s => s.id === arg.sub);
  // いま出すもの：卓のセッション（シナリオが消えていれば知らせる）・木
  const what = () => arg?.mode === 'session' && S() ? (ctx.world.notes[S().scenario] ? 'session' : 'gone') : 'tree';
  function render() {
    inner?.destroy?.(); inner = null;
    shown = what();
    if (shown === 'session') {
      const box = h('div', { class: 'el-board' });
      el.replaceChildren(box);
      inner = { pending: true };
      import('./sessionView.js').then(m => {
        if (!inner?.pending) return;
        inner = m.mount(box, ctx, { scenario: S().scenario, focus: arg.focus, table: arg.open, session: arg.sub });
      });
    } else if (shown === 'gone') el.replaceChildren(h('p', { class: 'scroll note-text' }, 'このセッションのシナリオは消えました'));
    else el.replaceChildren(h('div', { class: 'tb-tree scroll' }));
  }
  render();
  return {
    update: e => { if (what() !== shown) render(); else inner?.update?.(e); },
    destroy: () => { inner?.destroy?.(); inner = null; },
  };
}
