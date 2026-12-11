// セッション画面：名前にリンクを付ける（編集画面）、3列の画面（一覧・カード・リンク・戻る進む・チャート）、右の欄（印・メモ・記録・コピー）
import { launch, openApp, ok, done, BASE } from './lib.mjs';
const b = await launch();
const { p, errors, ctx } = await openApp(b);
await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
const wait = ms => p.waitForTimeout(ms);

// ===== 1. 編集画面の「名前にリンクを付ける」 =====
const memo = await p.evaluate(() => {
  __app.newNote({ kind: 'person', title: '京子' }, { open: false });
  return __app.newNote({ kind: 'note', title: 'メモ', body: '京子に会う' }, { open: false });
});
await p.evaluate(id => __app.openNote(id), memo); await wait(500);
await p.click('#panel button:has-text("名前にリンクを付ける")'); await wait(400);
ok(await p.locator('#panel .md a.nlink:has-text("京子")').count() === 1, 'the name becomes a link');
ok((await p.evaluate(id => __app.world.notes[id].body, memo)) === '[[京子]]に会う', 'the link is written into the text');
await p.click('#undo'); await wait(400);
ok((await p.evaluate(id => __app.world.notes[id].body, memo)) === '京子に会う', 'undo takes it back');

// ===== 2. セッション画面：一覧・カード・リンク・戻る進む =====
const ids = await p.evaluate(() => {
  const N = p => __app.newNote(p, { open: false });
  const k = N({ kind: 'place', title: 'K村' }), st = N({ kind: 'place', title: '駅', parents: [k] });
  const S = N({ kind: 'scenario', title: 'S本', at: k });
  const kyoko = N({ kind: 'person', title: '京子', parents: [S], body: '岩倉さんの店' });
  const iwa = N({ kind: 'person', title: '岩倉さん', parents: [S] });
  const bare = N({ kind: 'scenario', title: '空のシナリオ' });
  return { k, st, S, kyoko, iwa, bare };
});
const open = async (sid, q = '') => { await p.goto(`${BASE}#/scenarios/${sid}/session${q}`); await p.waitForFunction(() => window.__app && document.querySelector('.ss-card')); await wait(400); };
const title = () => p.locator('.ss-card h2').textContent();
await open(ids.S);
const list = await p.locator('.ss-list').textContent();
ok(list.includes('人物2') && list.includes('場所2'), 'list counts people and places: ' + list.slice(0, 80));
await p.click(`[data-ss="${ids.kyoko}"]`); await wait(300);
ok(await title() === '京子', 'a list entry opens its card');
await p.click('.ss-card button:has-text("名前にリンクを付ける")'); await wait(400);
await p.click('.ss-card a.nlink:has-text("岩倉さん")'); await wait(300);
ok(await title() === '岩倉さん', 'a link opens its card in the middle');
await p.click('.ss-back'); await wait(200);
ok(await title() === '京子', 'back returns');
await p.click('.ss-fwd'); await wait(200);
ok(await title() === '岩倉さん', 'forward goes again');
await p.reload(); await p.waitForFunction(() => document.querySelector('.ss-card h2')); await wait(400);
ok(await title() === '岩倉さん', 'reload keeps the card');
await open(ids.S, '?focus=nope');
ok(await title() === 'S本', 'an unknown card falls back to the scenario');
await open(ids.bare);
ok(await p.locator('.ss-list [data-ss]').count() === 1 && await title() === '空のシナリオ', 'a bare scenario opens with only its overview');

// ===== 3. 右の欄と操作：印・メモ・記録・駒・編集・コピーの失敗 =====
const sc = () => p.evaluate(id => __app.world.notes[id], ids.S);
await open(ids.S, `?focus=${ids.kyoko}`);
await p.click('.ss-card button:has-text("会った")'); await wait(300);
ok((await p.locator('.ss-side').textContent()).includes('会った人 1/2'), 'met count on the right');
ok(await p.locator(`[data-ss="${ids.kyoko}"] .ss-dot`).count() === 1, 'the list marks who was met');
await p.fill('.ss-memo', 'メモ1'); await wait(900);
await p.reload(); await p.waitForFunction(() => document.querySelector('.ss-memo')); await wait(400);
ok(await p.inputValue('.ss-memo') === 'メモ1', 'the memo is kept');
await p.click('.ss-side button:has-text("終えて記録へ")'); await wait(200); await p.click('#dlgOk'); await wait(400);
const rec = (await sc()).sessions;
ok(rec?.length === 1 && rec[0].memo.startsWith('メモ1') && rec[0].memo.includes('会った人：京子'), 'the night goes into the play record: ' + JSON.stringify(rec));
ok(await p.inputValue('.ss-memo') === '' && (await p.locator('.ss-side').textContent()).includes('会った人 1/2'), 'memo cleared, marks kept');
await p.click('.ss-card button:has-text("駒をコピー")'); await wait(200); await p.click('#dlgOk'); await wait(300);
ok(await p.evaluate(() => navigator.clipboard.readText()) === '{"kind":"character","data":{"name":"京子","memo":""}}', 'the CCFOLIA piece is on the clipboard');
await p.click('.ss-card button:has-text("編集")'); await wait(500);
await p.click('#panel button:has-text("編集")'); await wait(200);
await p.fill('#panel textarea.ne-body', '新しい本文'); await wait(900);
ok((await p.locator('.ss-card').textContent()).includes('新しい本文'), 'an edit in the side panel shows in the card at once');
await p.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('no')); });
await p.click('.ss-card button:has-text("文をコピー")'); await wait(200); await p.click('#dlgOk'); await wait(300);
ok((await p.locator('#dlgErr').textContent()).includes('コピーできませんでした。選んでコピーしてください'), 'a refused copy says so');
await p.click('#dlgCancel');

// ===== 4. チャート：点の中身と、そこから場所へ =====
await p.evaluate(({ S, k, kyoko }) => __app.commit(w => { w.notes[S].chart = { nodes: { c1: { id: 'c1', title: '導入', type: 'event', place: k, cast: [kyoko], items: [], refs: [], body: '始まり' } }, edges: {} }; }, 'チャート'), ids);
await open(ids.S, '?focus=chart');
const node = await p.locator('.ss-node').textContent();
ok(node.includes('導入') && node.includes('始まり') && !node.includes('null'), 'the chart point shows its contents, nothing stray: ' + node);
await p.click('.ss-node button:has-text("K村")'); await wait(300);
ok(await title() === 'K村', 'the point’s place opens its card');

// ===== 5. 点検で見つかったもの =====
// チャートの拡大は、保存（メモなど）のたびに戻らない
await open(ids.S, '?focus=chart');
const box = await p.locator('.ss-stage').boundingBox();
await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await p.mouse.wheel(0, -400); await wait(300);
const zoomed = await p.locator('.ss-stage .share-chart-layer').getAttribute('style');
await p.fill('.ss-memo', 'チャートを見ながら'); await wait(900);
ok(await p.locator('.ss-stage .share-chart-layer').getAttribute('style') === zoomed, 'the chart keeps its zoom when something is saved');
// 打ってすぐ別のボタンを押しても、メモは消えない
await open(ids.S, `?focus=${ids.kyoko}`);
await p.fill('.ss-memo', 'すぐ押す'); await p.click('.ss-card button:has-text("会った")'); await wait(900);
ok(await p.inputValue('.ss-memo') === 'すぐ押す' && (await sc()).live.memo === 'すぐ押す', 'typed memo survives an immediate click');
// 名前で絞る欄は、打ち続けられる
await p.click('.ss-search'); await p.keyboard.type('岩倉'); await wait(200);
ok(await p.inputValue('.ss-search') === '岩倉' && await p.evaluate(() => document.activeElement?.classList.contains('ss-search')), 'the search box keeps its text and focus');
ok(await p.locator(`.ss-list [data-ss="${ids.iwa}"]`).count() === 1 && await p.locator(`.ss-list [data-ss="${ids.kyoko}"]`).count() === 0, 'the list is filtered by the name');
// 本文の中の絵も出る
await p.evaluate(async id => {
  const c = Object.assign(document.createElement('canvas'), { width: 4, height: 4 });
  await __app.persist.putImage('imgt1', await new Promise(r => c.toBlob(r)));
  __app.commit(w => { w.notes[id].body = '絵：![絵](img:imgt1)'; }, '絵');
}, ids.kyoko); await wait(800);
ok(await p.evaluate(() => (document.querySelector('.ss-card img[data-img="imgt1"]')?.src || '').startsWith('blob:')), 'a picture in the text loads');
// 同じ名前のカードが2枚：このシナリオのほうへ飛ぶ
const dup = await p.evaluate(({ S }) => {
  const N = p => __app.newNote(p, { open: false });
  const A = N({ kind: 'scenario', title: '別のシナリオ' });
  N({ kind: 'person', title: '店主', parents: [A] });
  const mine = N({ kind: 'person', title: '店主', parents: [S] });
  const memo = N({ kind: 'note', title: '店の話', parents: [S], body: '[[店主]]に聞く' });
  return { mine, memo };
}, ids);
await open(ids.S, `?focus=${dup.memo}`);
await p.click('.ss-card a.nlink:has-text("店主")'); await wait(300);
ok((await p.evaluate(() => location.hash)).includes(`focus=${dup.mine}`), 'a shared name opens this scenario’s card');
// 駒のコピーができなかったときは、駒の中身を選べる形で出す
await p.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('no')); });
await open(ids.S, `?focus=${ids.kyoko}`);
await p.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('no')); });
await p.click('.ss-card button:has-text("駒をコピー")'); await wait(200); await p.click('#dlgOk'); await wait(300);
ok(await p.evaluate(() => document.activeElement?.value?.includes('"kind":"character"')), 'the piece data is shown selected when copying fails');
await p.click('#dlgCancel');

ok(!errors.length, 'no page errors: ' + errors.join(' / '));
done();
await b.close();
