// セッション画面：名前にリンクを付ける（編集画面）、3列の画面（一覧・カード・リンク・戻る進む・チャート）、右の欄（印・メモ・記録・コピー）
import { launch, openApp, ok, done } from './lib.mjs';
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

ok(!errors.length, 'no page errors: ' + errors.join(' / '));
done();
await b.close();
