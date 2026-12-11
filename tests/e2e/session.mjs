// セッション画面：名前にリンクを付ける（編集画面）、3列の画面（一覧・カード・リンク・戻る進む・チャート）、右の欄（印・メモ・記録・コピー）
import { launch, openApp, ok, done, BASE } from './lib.mjs';
const b = await launch();
const { p, errors } = await openApp(b);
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

ok(!errors.length, 'no page errors: ' + errors.join(' / '));
done();
await b.close();
