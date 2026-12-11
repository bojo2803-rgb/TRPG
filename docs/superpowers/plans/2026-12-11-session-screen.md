# セッション画面 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A GM-only, three-column reading screen for one scenario, opened beside CCFOLIA. It lists the scenario's cards, shows one card at a time, and moves between cards by links. It also adds a "名前にリンクを付ける" button that writes `[[ ]]` links into a card's text.

**Architecture:**
- Pure logic goes in a new `app/js/session.js`, testable in node: which cards belong, place ordering, the link writer, the session record, and copy text.
- The screen is a new `app/js/ui/sessionView.js`. It is mounted as a fourth mode ("セッション") of the scenario page in `app/js/ui/kindView.js`.
- Progress and memo live on the scenario note as `live`, written with `ctx.commit` so undo and Drive sync work.

**Tech Stack:** Vanilla JS ES modules, no dependencies; `node --test` for unit tests; Playwright scripts in `tests/e2e/` (run with `node tests/e2e/<name>.mjs` against `python3 -m http.server 8770` in `app/`).

**Spec:** `docs/superpowers/specs/2026-12-11-session-screen-design.md`

## Global Constraints

- All UI text is Japanese. No new dependencies. Build DOM with `h()` from `app/js/util.js`; never inject hand-built HTML strings except through `renderMarkdown` (which escapes first) or `esc()`.
- Every data write goes through `ctx.commit(fn, label)` with a Japanese label (one undo step per user action).
- Colors and sizes use the existing CSS tokens in `app/css/app.css` (`--accent`, etc.). Reading text in the center column: larger than the app default, wide line spacing, line length capped (about 40em).
- Keyboard: every link and button reachable by Tab; nothing is click-only.
- `live` shape on a scenario note: `{ memo: string, met: string[], visited: string[] }`. It must never appear in `scenarioPackage` output.
- CCFOLIA piece clipboard format, exactly: `{"kind":"character","data":{"name":"…","memo":"…"}}`.
- Commit messages end with the two trailer lines:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01DTCPPWPNLqbKnYVBaXQNQv`.

## Review Focus

1. **Card names with regex characters.** Titles like `Exit Music (For A Film)` or `Why’d You Only Call Me When You’re High?` are linked literally. The link writer must not crash or mis-match on them. *Pinned in Task 2.*
2. **A focused card that no longer exists.** Opening `?focus=<deleted id>`, or deleting the open card from the peek panel, shows the scenario overview without errors. *Pinned in Task 5.*
3. **A bare scenario.** A scenario with no members, no 舞台 and no chart opens the session screen with empty sections hidden and no errors. *Pinned in Task 1 (unit) and Task 5 (e2e).*
4. **Editing in the peek panel while the session screen is open.** The center card re-renders with the new text. *Pinned in Task 6.*
5. **Clipboard refused** (denied permission or insecure context). The copy dialog keeps the text selected and says 「コピーできませんでした。選んでコピーしてください」 instead of failing silently. *Pinned in Task 6.*

---

### Task 1: Which cards belong to a session, and place order

**Files:**
- Create: `app/js/session.js`
- Test: `tests/session.test.mjs`

**Interfaces:**
- Consumes: `inScenario(w, sid)`, `scenarioGroups(w, sid)` from `app/js/listing.js`; `placePath(w, id)`, `placeKids(w, id)`, `kindOf(n)` from `app/js/model.js`.
- Produces:
  - `sessionSet(w, sid) -> Set<string>`: the scenario's cards, never including `sid` itself. It is the union of:
    - `inScenario`;
    - `scenarioGroups`;
    - `sc.at` and all its descendant places (recursive `placeKids`);
    - the `at` place of every member.
    - It does not add ancestors of member places.
  - `placeRows(w, ids: string[]) -> {id, depth, prefix}[]`, sorted by full place path (collator from `util.js`):
    - `depth` = how many of the place's ancestors are in `ids`;
    - `prefix` = ancestor titles above the topmost in-`ids` ancestor, joined with ` › `, or `''` when none.

- [ ] **Step 1: Write the failing tests** in `tests/session.test.mjs`. Build the world with `newWorld`/`newNote` from `app/js/model.js`: places 日本 › Y県 › K村 › 駅; scenario S with `at: K村`; person P in S with `at: 駅`; person Q in S with `at` = 東京 under 日本; group G that P is a member of (`newLink(P, G, {kind:'member'})`), G not in S.
  - `sessionSet(w, S)` has K村, 駅, P, Q, 東京, G. It lacks 日本, Y県 and S.
  - Bare scenario (no members, no at, no chart): `sessionSet(w, bare).size === 0`.
  - `placeRows(w, [K村, 駅, 東京])` returns K村 `{depth:0, prefix:'日本 › Y県'}`, 駅 `{depth:1, prefix:''}`, 東京 `{depth:0, prefix:'日本'}`, in path order.
- [ ] **Step 2: Run** `node --test tests/session.test.mjs`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `sessionSet` and `placeRows` in `app/js/session.js`.
- [ ] **Step 4: Run** `node --test tests/session.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `app/js/session.js tests/session.test.mjs`: "Session: which cards belong to a scenario's session".

### Task 2: The link writer

**Files:**
- Modify: `app/js/session.js`
- Test: `tests/session.test.mjs`

**Interfaces:**
- Consumes: `templatesFor(w, n)` from `app/js/model.js` (field defs with `type === 'long'`); `sessionSet` (Task 1) is NOT used here.
- Produces:
  - `linkNames(text: string, w, selfId: string) -> { text: string, count: number }`
  - `linkCard(w, id) -> { body: string, fields: object, count: number }`: applies `linkNames` to `n.body` and to every `n.fields[key]` whose template field is `long`. It does not mutate `w`.

Rules for `linkNames` (from the spec):
- Candidates: every note except `selfId` whose title is at least 2 characters long. Each also gets an alias: the title with a trailing `(…)` or `（…）` removed, if the alias is at least 2 characters long and differs from the title.
- Longest name first. Match literally (no regex built from titles).
- Protected spans are copied untouched: `[[…]]`, `![…](…)`, `[…](…)`, and `https?://\S+`.
- Paragraph = text between blank lines (`\n\n+`). A target note is linked at most once per paragraph. A later match of an already-linked target is still consumed (skipped as plain text), so a shorter name never links inside it.
- Output: `[[title]]` when the matched text equals the title; otherwise `[[title|matched]]`.
- Two notes with the same title: prefer one that shares a scenario with `selfId` (`n.parents` overlap). Otherwise take the first in `Object.values(w.notes)` order.

- [ ] **Step 1: Write the failing tests:**
  - `linkNames('京子はK村駅前にいる。K村は静か。', w, self)`, with notes 京子, K村, K村駅前 → `'[[京子]]は[[K村駅前]]にいる。[[K村]]は静か。'`, count 3.
  - Once per paragraph: `'京子と京子\n\n京子'` → `'[[京子]]と京子\n\n[[京子]]'`.
  - Untouched spans: `'[[京子]]と[京子](https://x.y/京子)'` → unchanged, count 0.
  - Alias: note `小倉晴明(はるあき)`, text `'小倉晴明が来た'` → `'[[小倉晴明(はるあき)|小倉晴明]]が来た'`.
  - Self and short names: self titled 京子 and a note titled `A` → `'京子とA'` unchanged.
  - Regex characters (Review Focus 1): notes `Exit Music (For A Film)` and `Why’d You Only Call Me When You’re High?` → `'Exit Music (For A Film)を遊んだ'` becomes `'[[Exit Music (For A Film)]]を遊んだ'`. The `?` title links when present in the text.
  - `linkCard` on a person whose `fields['経歴']` (long) mentions 京子 and whose `fields['口調']` (short) mentions 京子 → only 経歴 changes.
- [ ] **Step 2: Run** `node --test tests/session.test.mjs`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** `linkNames` and `linkCard`. Scan each unprotected segment left to right. At each position, try the candidates starting with that character, longest first (index candidates by first character). On a match, emit a link or the plain text and advance past it. Otherwise emit one character.
- [ ] **Step 4: Run** `node --test tests/session.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit**: "Session: write [[ ]] links for card names into a card's text".

### Task 3: Session record, copy helpers, and keeping `live` out of shared packages

**Files:**
- Modify: `app/js/session.js`, `app/js/share.js:28-29` (delete `live` beside `share`)
- Test: `tests/session.test.mjs`, `tests/share.test.mjs`

**Interfaces:**
- Produces:
  - `sessionRecord(w, sid, date: string, id: string) -> {id, date, who: '', memo: string}`. `memo` is `live.memo` trimmed. When there are marks, append `\n\n会った人：A、B` and `\n訪れた場所：X、Y`. Titles come in `met` / `visited` order; missing notes are skipped; a line is omitted when its list is empty.
  - `pieceJson(name: string, memo: string) -> string`: exactly `JSON.stringify({kind:'character', data:{name, memo}})`.
  - `plainText(md: string) -> string`:
    - `[[a|b]]` → b, and `[[a]]` → a;
    - `![…](…)` is removed, and `[t](u)` → t;
    - `**` `*` `~~` markers are removed;
    - a leading `#`/`##`/`###` plus its space is removed;
    - all other text is kept as is.

- [ ] **Step 1: Write the failing tests:**
  - `sessionRecord` with `live = {memo:' メモ ', met:[P], visited:[K]}` → `memo === 'メモ\n\n会った人：P\n訪れた場所：K'`, `who === ''`.
  - With empty memo and no marks → `memo === ''`.
  - `pieceJson('岩倉', '')` === `'{"kind":"character","data":{"name":"岩倉","memo":""}}'`.
  - `plainText('# 見出し\n**太字**と[[京子|あの人]]、![絵](img:a)[外](https://x.y)')` === `'見出し\n太字とあの人、外'`.
  - In `tests/share.test.mjs`: a scenario note with `live` set → `scenarioPackage(w, sid).notes[sid].live === undefined`.
- [ ] **Step 2: Run** `node --test tests/session.test.mjs tests/share.test.mjs`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** the three helpers. Add `delete n.live;` in `scenarioPackage` next to `delete n.share;`.
- [ ] **Step 4: Run** `npm run -s check`. Expected: all pass.
- [ ] **Step 5: Commit**: "Session: play record, CCFOLIA piece and plain-text copy; keep progress out of shared packages".

### Task 4: 「名前にリンクを付ける」 in the card editor

**Files:**
- Modify: `app/js/ui/noteEditor.js` (`bodySec`, the view-mode button row at about line 210)
- Test: `tests/e2e/session.mjs` (new; first part)

**Interfaces:**
- Consumes: `linkCard(w, id)` (Task 2).
- Produces: a button labelled `名前にリンクを付ける` in the body's view mode, beside `編集`. On click it calls `linkCard` and, if `count > 0`, runs `ctx.commit(w => { n.body = r.body; Object.assign(n.fields, r.fields); }, '名前にリンクを付ける')`. It then calls `ctx.toast` with `` `${count}か所にリンクを付けました（元に戻すで戻せます）` ``. When `count === 0` it calls `toast('リンクを付ける名前はありませんでした')`.

- [ ] **Step 1: Write the failing e2e** `tests/e2e/session.mjs` with `launch`/`openApp` from `./lib.mjs`:
  - Create notes 京子 (person) and メモ (note, body `京子に会う`). Open メモ.
  - Press 名前にリンクを付ける. Assert the body now renders an `a.nlink` with text 京子.
  - Press undo (`#undo`). Assert the link is gone.
- [ ] **Step 2: Run** the e2e (server on 8770). Expected: FAIL (button not found).
- [ ] **Step 3: Implement** the button.
- [ ] **Step 4: Run** the e2e. Expected: `all passed`.
- [ ] **Step 5: Commit**: "Card editor: a button that links the names in the text".

### Task 5: The session screen: layout, list, card, navigation, chart

**Files:**
- Create: `app/js/ui/sessionView.js`
- Modify:
  - `app/js/ui/kindView.js:23` (add `['session', 'セッション']` to `OPEN_MODES.scenario`) and `show()` (load `./sessionView.js` for mode `session`, passing `{ scenario: id, focus: arg?.focus }`);
  - `app/js/main.js:89` (`setRoute(arg, { replace = false } = {})` → `pushRoute(replace)`);
  - `app/css/app.css` (new `.ss-` rules).
- Test: `tests/e2e/session.mjs` (second part)

**Interfaces:**
- Consumes: `sessionSet`, `placeRows` (Task 1); `linkCard` (Task 2); `renderMarkdown`, `templatesFor`, `bornOf`, `placePath`, `kindOf`, `KINDS`; `ageIn` from `app/js/ui/elements.js`; `drawChart` from `app/js/ui/chartView.js`, `layoutChart`, `NODE_TYPES` from `app/js/chart.js`, `panZoom` from `app/js/ui/panzoom.js`.
- Produces: `mount(el, ctx, { scenario, focus }) -> { update(e), destroy() }`.
  - Focus value `'chart'` shows the chart. Any card id shows that card. A missing or unknown value shows the scenario card.
  - Every focus change calls `ctx.setRoute({ open: sid, mode: 'session', focus }, { replace: true })`. So reload keeps the card, and the browser back button leaves the screen. Moving between cards uses the screen's own ← →, not the browser.
  - Element hooks used by the e2e: `.ss-list` (left), `.ss-card` (center), `.ss-side` (right), `.ss-back`, `.ss-fwd`, `.ss-search`, `[data-ss="<id>"]` on each list entry.

Layout and behavior (spec sections 画面の形・チャート・狭い画面):
- **Left `.ss-list`:**
  - search input `.ss-search` (filters entries by title);
  - entries: 概要 (scenario), チャート (only if the chart has nodes), then 人物, 集団, 場所, アイテム, 付箋. Section heads show counts and empty sections are hidden;
  - places use `placeRows`, with indent by `depth` and `prefix` in small text;
  - an entry whose id is in `live.met` or `live.visited` gets a dot.
- **Center `.ss-card` (read only):**
  - top: `.ss-back` / `.ss-fwd` buttons, disabled at the ends of an in-module trail;
  - then title, kind badge, 生年月日 with `ageIn` for people, and the place path as buttons;
  - template fields that have values (long ones through `renderMarkdown`);
  - the body through `renderMarkdown`. Clicks on `a.nlink[data-note]` open that card in the center; `a.nlink[data-new]` does nothing here;
  - relations from `w.links` touching the card, labelled by kind, as buttons. Places also show 「ここにいる人・ある物」 (`n.at === id`);
  - picture `n.pic`.
- **Bottom action row:** `名前にリンクを付ける` (same handler as Task 4). The 会った/訪れた, 駒をコピー, 文をコピー and 編集 buttons are added in Task 6.
- **Chart (focus `'chart'`):**
  - read-only `drawChart(layer, chart, { readOnly: true, selected, cardTitle, placeLabel })` inside `panZoom`;
  - clicking a node shows, under the chart, its title, type, 時間, the place and cast and items as buttons that open cards, its body, and next nodes as buttons.
- **At most 900px wide:** `.ss-list` and `.ss-side` become drawers, opened by two buttons in a bar above the card. The center stays primary.

- [ ] **Step 1: Write the failing e2e** (append to `tests/e2e/session.mjs`):
  - Build scenario S with person 京子 (body `岩倉さんの店`), person 岩倉さん, place K村 as `S.at`, and child place 駅. Open `#/scenarios/<S>/session`.
  - `.ss-list` shows 人物 2 and 場所 2. Clicking `[data-ss=<京子>]` shows 京子 in `.ss-card`.
  - Press 名前にリンクを付ける, then click the 岩倉さん link. `.ss-card` shows 岩倉さん. `.ss-back` returns to 京子 and `.ss-fwd` goes forward again.
  - Reload: the same card is shown.
  - Open `#/scenarios/<S>/session?focus=nope`: the scenario overview is shown, with no page errors (Review Focus 2).
  - A new bare scenario's session screen opens with no page errors and only 概要 listed (Review Focus 3).
- [ ] **Step 2: Run** the e2e. Expected: FAIL.
- [ ] **Step 3: Implement** `sessionView.js`, the mode wiring, the `setRoute` option and the CSS.
- [ ] **Step 4: Run** the e2e and `npm run -s check`. Expected: `all passed`; unit tests pass.
- [ ] **Step 5: Commit**: "Session screen: list, card, links, back and forward, chart".

### Task 6: Right column and card actions: marks, memo, record, copy, edit

**Files:**
- Modify: `app/js/ui/sessionView.js`, `app/css/app.css`
- Test: `tests/e2e/session.mjs` (third part)

**Interfaces:**
- Consumes: `sessionRecord`, `pieceJson`, `plainText` (Task 3); `uid` from `app/js/util.js`; `ctx.openDialog`, `ctx.toast`, `ctx.openNote`.
- Produces (spec sections 右の欄・進み具合とメモ・ココフォリアの駒・文をコピー・編集):
  - **Right `.ss-side`:** a memo textarea `.ss-memo`, saved with a 600 ms debounce via `ctx.commit(..., 'セッションメモ')` into `live.memo`, then 進み具合 and three buttons.
    - 進み具合: `会った人 x/y` (y = persons in `sessionSet`) and `訪れた場所 x/y` (y = places in `sessionSet`).
    - `終えて記録へ`: confirm, then append `sessionRecord(w, sid, today, uid('s'))` to `sc.sessions`. Set `live.memo = ''` and keep `met`/`visited`. Label: `'セッションを記録'`.
    - `進み具合を消す`: confirm, then empty `met` and `visited`. Label: `'進み具合を消す'`.
  - **Card actions:**
    - `会った` (person, group) or `訪れた` (place): toggles the id in `live.met` / `live.visited`. Labels `'会った印'` / `'訪れた印'`; the pressed state is shown with `aria-pressed`.
    - `駒をコピー` (person only): a dialog with a name input (the title) and a memo textarea (empty), plus the note 「ココフォリアでは駒のメモをプレイヤーも見られます」. Its button コピー calls `navigator.clipboard.writeText(pieceJson(name, memo))`, then toasts 「ココフォリアの盤面に貼り付けてください」.
    - `文をコピー`: a dialog with a textarea prefilled with `plainText(selection inside .ss-card if any, else n.body)`, plus the note 「チャットはプレイヤーにも見えます。秘密の所は消してから貼ってください」. Its button コピー writes the textarea value.
    - On clipboard rejection, both dialogs stay open, select the text and show 「コピーできませんでした。選んでコピーしてください」 (Review Focus 5).
    - `編集`: `ctx.openNote(id)`. `update(e)` re-renders list, card and counts, but not the memo textarea while it has focus, so typing is not lost.

- [ ] **Step 1: Write the failing e2e** (append; give the context `permissions: ['clipboard-read', 'clipboard-write']`):
  - Press 会った on 京子: the right column shows `会った人 1/2` and the list entry has a dot.
  - Type `メモ1` in `.ss-memo`, wait 800 ms and reload: the text is kept.
  - 終えて記録へ, then confirm: `sc.sessions.length === 1`, its memo starts with `メモ1` and contains `会った人：京子`. `.ss-memo` is empty, and `会った人 1/2` is still shown.
  - 駒をコピー on 京子 → コピー: `navigator.clipboard.readText()` equals `'{"kind":"character","data":{"name":"京子","memo":""}}'`.
  - Open 編集 and change 京子's body in the peek panel to `新しい本文`: `.ss-card` shows `新しい本文` (Review Focus 4).
  - Override `navigator.clipboard.writeText` to reject, then 文をコピー → コピー: the dialog shows 「コピーできませんでした。選んでコピーしてください」 (Review Focus 5).
- [ ] **Step 2: Run** the e2e. Expected: FAIL.
- [ ] **Step 3: Implement** the right column and the actions.
- [ ] **Step 4: Run** `node tests/e2e/session.mjs` and `npm run -s check`, plus the existing `smoke`, `chart`, `share` and `elements` e2e scripts. Expected: all pass.
- [ ] **Step 5: Commit**: "Session screen: marks, memo, play record, CCFOLIA piece and text copy, quick edit".
