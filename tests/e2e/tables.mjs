// 卓：上の「卓」ボタン → 世界と卓（木）、卓を作る、卓の画面（セッション・変わったこと・探索者）、セッションを始める、
// シナリオのページの「このシナリオを遊んだ卓」、ふだんの画面に卓が出ないこと、消えたシナリオ、卓を消す
import { launch, openApp, ok, done, BASE } from './lib.mjs';
const b = await launch();
const { p, errors } = await openApp(b);
const wait = ms => p.waitForTimeout(ms);
const hash = () => p.evaluate(() => location.hash);
const W = () => p.evaluate(() => __app.world);
const today = await p.evaluate(() => new Date().toLocaleDateString('sv'));

// ===== 1. 卓ボタン → 木。卓を作る。シナリオがまだないとき =====
await p.click('#tablesBtn'); await wait(400);
ok(await p.locator('.tb-tree').isVisible() && await hash() === '#/tables', 'the 卓 button opens the tree');
await p.click('.tb-tree button:has-text("＋ 卓を作る")'); await wait(200);
await p.fill('#dlgBody input', '金曜の卓'); await p.click('#dlgOk'); await wait(300);
const t = Object.values((await W()).tables)[0];
ok(t?.name === '金曜の卓', 'a table is created');
await p.click('.tb-tree button:has-text("金曜の卓")'); await wait(400);
ok(await hash() === `#/tables/${t.id}` && await p.locator('.tb-screen').count() === 1, 'the table name opens the table screen');
await p.click('.tb-screen button:has-text("＋ セッションを始める")'); await wait(300);
ok((await p.locator('#toast').textContent()).includes('シナリオがまだありません'), 'with no scenarios it says so');

// ===== 2. セッションを始める：シナリオを選ぶ → 回・今日 → セッション画面 =====
const ids = await p.evaluate(() => {
  const N = q => __app.newNote(q, { open: false });
  const S = N({ kind: 'scenario', title: 'S本' });
  return { S, kyoko: N({ kind: 'person', title: '京子', parents: [S] }) };
});
await p.click('.tb-screen button:has-text("＋ セッションを始める")'); await wait(300);
await p.fill('#dlgBody input[type="search"]', 'S本'); await p.locator('#dlgBody input[type="search"]').press('Enter'); await wait(600);
ok(/^#\/tables\/[^/]+\/session\?sub=/.test(await hash()) && await p.locator('.ss-card h2').textContent() === 'S本', 'starting a session opens its session screen: ' + await hash());
const s1 = (await W()).tables[t.id].sessions[0];
ok(s1?.n === 1 && s1.scenario === ids.S && s1.date === today, 'the session is numbered and dated today: ' + JSON.stringify(s1));

// ===== 3. 状態を付けて、卓の画面へ戻る =====
await p.click(`[data-ss="${ids.kyoko}"]`); await wait(300);
await p.click('.ss-card button:has-text("この卓での状態")'); await wait(200);
await p.fill('#dlgBody input', '死亡'); await p.click('#dlgOk'); await wait(300);
await p.click('.tb-sbar button:has-text("金曜の卓")'); await wait(400);
ok(await hash() === `#/tables/${t.id}`, 'the session header leads back to the table');
const changes = () => p.locator('.tb-changes').textContent();
ok((await changes()).includes('京子') && (await changes()).includes('第1回') && await p.locator('.tb-changes input[aria-label="状態"]').inputValue() === '死亡', 'the table screen lists the state with its session: ' + await changes());
ok((await p.locator('.tb-sessions').textContent()).includes('S本'), 'the session is listed with its scenario');
// 世界で名前を変えると、卓の画面にも
await p.evaluate(id => __app.commit(w => { w.notes[id].title = '京子（改）'; }, '名前'), ids.kyoko); await wait(300);
ok((await changes()).includes('京子（改）'), 'a rename in the world shows in the table screen');
// 探索者
await p.click('.tb-screen button:has-text("＋ 探索者を足す")'); await wait(200);
await p.fill('.tb-players input[aria-label="探索者の名前"]', '神崎 透'); await wait(900);
ok((await W()).tables[t.id].players[0]?.name === '神崎 透', 'a player is added and named');

// ===== 4. 木：セッションと、それを遊んだシナリオ =====
await p.click('#tablesBtn'); await wait(400);
ok((await p.locator('.tb-tree').textContent()).includes('第1回') && (await p.locator(`.tb-sc[data-sc="${ids.S}"]`).textContent()).includes('1個の卓が遊んだ'), 'the tree shows the session and who played the scenario');
await p.hover(`.tb-ses[data-ses="${s1.id}"]`); await wait(100);
ok(await p.locator(`.tb-sc[data-sc="${ids.S}"].tb-hl`).count() === 1, 'hovering a session highlights its scenario');
await p.click(`.tb-ses[data-ses="${s1.id}"]`); await wait(500);
ok((await hash()).includes(`sub=${s1.id}`) && await p.locator('.ss-card').count() === 1, 'a session in the tree opens its session screen');

// ===== 5. シナリオのページ：このシナリオを遊んだ卓 =====
await p.evaluate(id => __app.openElement(id), ids.S); await wait(500);
const played = p.locator('.ne [data-sec="played"]');
ok((await played.textContent()).includes('金曜の卓') && (await played.textContent()).includes('第1回'), 'the scenario page lists the tables that played it');
await played.locator('button:has-text("第1回")').click(); await wait(500);
ok((await hash()).includes(`sub=${s1.id}`), 'and opens that session screen');

// ===== 6. ふだんの画面は世界のまま =====
await p.evaluate(() => __app.go('people')); await wait(400);
ok(!(await p.locator('#view').textContent()).includes('死亡'), 'the people list shows the world only');

// 開いているセッションのシナリオが変わったら（元に戻すなど）、そのシナリオで開き直す
const B = await p.evaluate(() => __app.newNote({ kind: 'scenario', title: 'B本' }, { open: false }));
await p.goto(`${BASE}#/tables/${t.id}/session?sub=${s1.id}`); await p.waitForFunction(() => document.querySelector('.ss-card h2')); await wait(300);
await p.evaluate(({ t, s, B }) => __app.commit(w => { w.tables[t].sessions.find(x => x.id === s).scenario = B; }, 'シナリオ'), { t: t.id, s: s1.id, B }); await wait(500);
ok(await p.locator('.ss-card h2').textContent() === 'B本', 'the session screen follows a change of its scenario');
await p.click('#undo'); await wait(500);
ok(await p.locator('.ss-card h2').textContent() === 'S本', 'and follows it back on undo');

// ===== 7. シナリオを消すと：回は残り「消えたシナリオ」 =====
await p.evaluate(id => __app.deleteNote(id), ids.S); await wait(300);
await p.click('#tablesBtn'); await wait(400);
ok((await p.locator(`.tb-ses[data-ses="${s1.id}"]`).textContent()).includes('消えたシナリオ'), 'a session whose scenario was deleted stays, labelled');
await p.click(`.tb-ses[data-ses="${s1.id}"]`); await wait(400);
ok((await p.locator('#view').textContent()).includes('このセッションのシナリオは消えました'), 'opening it says so');

// ===== 8. 回を消す・卓を消す（どちらも確かめてから） =====
await p.goto(`${BASE}#/tables/${t.id}`); await p.waitForFunction(() => document.querySelector('.tb-screen')); await wait(300);
await p.click('.tb-sessions button[aria-label="この回を消す"]'); await wait(200); await p.click('#dlgOk'); await wait(300);
ok((await W()).tables[t.id].sessions.length === 0, 'a session can be deleted');
await p.click('.tb-screen button:has-text("卓を消す")'); await wait(200); await p.click('#dlgOk'); await wait(400);
ok(!(await W()).tables[t.id] && await hash() === '#/tables', 'a table can be deleted, back to the tree');

ok(!errors.length, 'no page errors: ' + errors.join(' / '));
done();
await b.close();
