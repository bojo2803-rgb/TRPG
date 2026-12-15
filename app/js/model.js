// 世界のデータの形と、それを扱う決まり。
// 世界 = 付箋（notes）・つながり（links）・ボード（boards）・テンプレート（templates）・世界線（tracks）・地図（maps）・架空の暦（calendars）・画像（images）
import { uid, clone } from './util.js';
import { T, isT, fromDays, wallToUtc } from './cal/time.js';
import { scrubChart } from './chart.js';
import { migrateTables, cleanTables } from './tables.js';

export const FORMAT = 'trpg-world', VERSION = 5;

export const DEFAULT_SETTINGS = () => ({
  tz: 'Asia/Tokyo',
  cal: {
    western: { switch: '1582', era: 'historical', yearStart: 'jan1' },
    wareki: { nanboku: 'both', kaigen: 'both', legend: 'note' },
    kyureki: { y2033: 'undecided' },
    hijri: { method: 'uaq', leap: '16', epoch: 'civil', dayStart: 'midnight' },
  },
});

// カード { id, kind, title, body, tags, color, fields, parents（まとめの親）, collapsed（まとめをたたむ）,
//          when（時系列マップ上の位置）, legs（主体の区間）, origin（分身の元）,
//          at（場所：ロケーションの id。人物＝いる所・アイテム＝ある所・集団＝拠点・シナリオ＝舞台・出来事＝起きた所） }
// 種類：付箋（アイデア）と、要素（人物・シナリオ・アイテム・集団・ロケーション。自分のボードを持ち、付箋をそこに貼る）
export const KINDS = {
  note: { label: '付箋', tab: 'notes' },
  person: { label: '人物', tab: 'people' },
  scenario: { label: 'シナリオ', tab: 'scenarios' },
  item: { label: 'アイテム', tab: 'items' },
  group: { label: '集団', tab: 'groups' },
  place: { label: 'ロケーション', tab: 'places' },
};
export const kindOf = n => (n?.kind in KINDS ? n.kind : 'note');
export const isElement = n => kindOf(n) !== 'note';
export const newNote = (p = {}) => ({ id: uid('n'), kind: 'note', title: '', body: '', tags: [], color: null, fields: {}, parents: [], ...p });
// つながり { id, a, b, label, color, style: solid|dashed|dotted, arrow: none|end|both,
//   kind: link|parent（家族の親→子）|spouse（夫婦）|order（前後）|member（a 人物が b 集団に所属。label＝役職）|holds（a が b アイテムを持つ。label＝どうやって）,
//   from・to（member・holds の期間。出来事の日時と同じ形 { tr, t, prec, tz, … }。わからなければ null） }
export const newLink = (a, b, p = {}) => ({ id: uid('l'), a, b, label: '', color: null, style: 'solid', arrow: 'none', kind: 'link', ...p });
// ボード { id, name, kind: cork|family, owner（専用ボードなら持ち主の付箋）, items: { 付箋id: {x, y} }, collapsed: [付箋id] }
export const newBoard = (p = {}) => ({ id: uid('b'), name: '新しいボード', kind: 'cork', owner: null, items: {}, collapsed: [], ...p });

export function newWorld(name = '新しい世界') {
  const w = {
    format: FORMAT, version: VERSION, id: uid('w'), name,
    settings: DEFAULT_SETTINGS(),
    notes: {}, links: {}, boards: {}, templates: {}, maps: {}, calendars: {}, images: {}, tagInfo: {}, tables: {},
    tracks: [{ id: 'main', name: '本線', lane: 0, color: 0, cal: 'west', from: T(-5040344048455), to: T(2488070) }],
  };
  const b = newBoard({ name: 'コルクボード' });
  w.boards[b.id] = b;
  for (const t of builtinTemplates()) w.templates[t.id] = t;
  return w;
}

// テンプレート { id, name, tags（このタグのカードに入力欄が出る）, kinds（この種類のカードに出る）, fields: [{ key, label, type: text|long|number|date|select|section, options }] }
// CoC 6版：項目名と入力の枠だけ（ルールブックの本文は入れない）
export function builtinTemplates() {
  const f = (label, type = 'text', p = {}) => ({ key: label, label, type, ...p });
  const sec = label => ({ key: '§' + label, label, type: 'section' });
  const nums = names => names.map(n => f(n, 'number'));
  const sel = (label, options) => f(label, 'select', { options });
  const kind = (k, name, fields) => ({ id: 'tpl-' + k, name, tags: [], kinds: [k], fields });
  return [
    kind('person', '人物の基本', [f('よみ'), f('性別'), f('職業'), f('外見', 'long'), f('性格', 'long'), f('口調'), f('経歴', 'long')]),
    kind('scenario', 'シナリオの基本', [sel('状態', ['準備中', '完成', '遊んだ']), f('人数'), f('遊ぶ時間'), f('概要', 'long'), f('導入', 'long'), f('ハンドアウト', 'long'), f('真相', 'long'), f('結末', 'long')]),
    kind('item', 'アイテムの基本', [sel('区分', ['キーアイテム', 'アーティファクト', 'そのほか']), f('見た目', 'long'), f('効果', 'long'), f('由来', 'long'), f('代償', 'long')]),
    kind('group', '集団の基本', [f('種類'), f('目的', 'long'), f('規模'), f('資金'), f('雰囲気', 'long')]),
    kind('place', 'ロケーションの基本', [f('種類'), f('位置'), f('規模'), f('環境', 'long'), f('雰囲気', 'long'), f('歴史', 'long')]),
    {
    id: 'tpl-coc6', name: 'クトゥルフ神話TRPG 6版 キャラクター', tags: ['探索者', 'NPC'], kinds: [],
    fields: [
      sec('基本'), f('職業'), f('性別'), f('出身'), f('所属'), // 年齢はシナリオの時期で変わるので、生年月日の欄から数える
      sec('能力値'), ...nums(['STR', 'CON', 'POW', 'DEX', 'APP', 'SIZ', 'INT', 'EDU']),
      sec('副次的な数値'), ...nums(['SAN', '幸運', 'アイデア', '知識', '耐久力', 'マジック・ポイント']), f('ダメージ・ボーナス'),
      sec('戦闘技能'), ...nums(['回避', 'キック', '組み付き', 'こぶし（パンチ）', '頭突き', '投擲', 'マーシャルアーツ', '拳銃', 'サブマシンガン', 'ショットガン', 'マシンガン', 'ライフル']),
      sec('探索技能'), ...nums(['応急手当', '鍵開け', '隠す', '隠れる', '聞き耳', '忍び歩き', '写真術', '精神分析', '追跡', '登攀', '図書館', '目星']),
      sec('行動技能'), ...nums(['運転', '機械修理', '重機械操作', '乗馬', '水泳', '製作', '操縦', '跳躍', '電気修理', 'ナビゲート', '変装']),
      sec('交渉技能'), ...nums(['言いくるめ', '信用', '説得', '値切り', '母国語']), f('ほかの言語'),
      sec('知識技能'), ...nums(['医学', 'オカルト', '化学', 'クトゥルフ神話', '芸術', '経理', '考古学', 'コンピューター', '心理学', '人類学', '生物学', '地質学', '電子工学', '天文学', '博物学', '物理学', '法律', '薬学', '歴史']),
      sec('そのほか'), f('武器', 'long'), f('所持品', 'long'), f('経歴', 'long'),
    ],
  }];
}

export const notesWithTag = (w, tag) => Object.values(w.notes).filter(n => n.tags.includes(tag));
// 生年月日：入れたもの。なければ時系列の「誕生」（主体の最初の区間の始まり）
export function bornOf(w, n) {
  if (n?.born) return n.born;
  const g = n?.legs?.[0], tr = g && w.tracks.find(t => t.id === g.tr);
  return tr ? { tr: g.tr, t: g.a, prec: 'day', tz: tr.cal === 'fict' ? null : w.settings?.tz, fromMap: true } : null;
}
// シナリオの時期：入れたもの。なければ、シナリオに入れた出来事のいちばん早い日時
export function periodOf(w, sc) {
  if (sc?.period) return sc.period;
  return childrenOf(w, sc.id).filter(k => k.when).sort((a, b) => a.when.t.d - b.when.t.d || a.when.t.s - b.when.t.s)[0]?.when || null;
}
export const templatesFor = (w, note) => Object.values(w.templates).filter(t => t.tags.some(tag => note.tags.includes(tag)) || (t.kinds || []).includes(kindOf(note)));
export const allTags = w => [...new Set(Object.values(w.notes).flatMap(n => n.tags))].sort((a, b) => a.localeCompare(b, 'ja'));
export const childrenOf = (w, id) => Object.values(w.notes).filter(n => n.parents.includes(id));
export const linksOf = (w, id) => Object.values(w.links).filter(l => l.a === id || l.b === id);
export const findByTitle = (w, title) => Object.values(w.notes).find(n => n.title === title);

// 付箋を消す：その付箋を指しているものをすべて片付ける（つながり・ボード・地図のピン・まとめの親・分身の元・専用ボード）
export function deleteNote(w, id) {
  const n = w.notes[id];
  if (!n) return;
  delete w.notes[id];
  for (const l of Object.values(w.links)) if (l.a === id || l.b === id) delete w.links[l.id];
  for (const b of Object.values(w.boards)) {
    delete b.items[id];
    b.collapsed = b.collapsed.filter(x => x !== id);
    if (b.owner === id) delete w.boards[b.id];
  }
  for (const m of Object.values(w.maps)) {
    if (m.owner === id) { delete w.maps[m.id]; continue; } // ロケーションの地図（画像は残る）
    m.pins = m.pins.filter(p => p.note !== id);
    dropLines(m);
  }
  for (const o of Object.values(w.notes)) {
    o.parents = o.parents.filter(p => p !== id);
    if (o.origin === id) delete o.origin;
    if (o.at === id) delete o.at;
    if (o.chart) scrubChart(o.chart, x => x !== id);
  }
  cleanTables(w);
}

// ロケーションの入れ子：上のロケーション（最初のもの）をたどる。輪になっていても止まる
export const placeParent = (w, id) => w.notes[id]?.parents.find(p => kindOf(w.notes[p]) === 'place') || null;
export function placePath(w, id) {
  const out = [], seen = new Set();
  for (let x = id; x && w.notes[x] && !seen.has(x); x = placeParent(w, x)) { seen.add(x); out.unshift(x); }
  return out;
}
export const placeKids = (w, id) => Object.values(w.notes).filter(n => kindOf(n) === 'place' && n.parents.includes(id));
// そこ（中のロケーションも含む）を場所にしているカードの数。道すじ（最初の上のロケーション）でたどる
export function hereCounts(w) {
  const c = {};
  for (const n of Object.values(w.notes)) if (n.at && w.notes[n.at]) for (const p of placePath(w, n.at)) c[p] = (c[p] || 0) + 1;
  return c;
}
export const isWithin = (w, at, id) => !!at && placePath(w, at).includes(id);
// ロケーションを移す：上のロケーションを to だけにする（null なら一番上）。中のロケーションや、そこにあるものは一緒に動く。
// 自分の中へは移せない（その理由を返す。移せたら null）
export function movePlace(w, id, to) {
  if (to && placePath(w, to).includes(id)) return '自分の中へは移せません';
  const n = w.notes[id];
  n.parents = [...(to ? [to] : []), ...n.parents.filter(p => kindOf(w.notes[p]) !== 'place')];
  return null;
}
export const mapOf = (w, placeId) => Object.values(w.maps).find(m => m.owner === placeId) || null;

// 地図の線：なくなったピンを結んでいた線を消す
export function dropLines(m) {
  const ids = new Set(m.pins.map(p => p.id));
  m.lines = (m.lines || []).filter(l => ids.has(l.a) && ids.has(l.b));
}

// 主体（時系列マップ上の道筋を持つ付箋）と、時系列マップ上の出来事
export const subjectsOf = w => Object.values(w.notes).filter(n => n.legs);
export const timedNotes = w => Object.values(w.notes).filter(n => n.when);

// 読み込んだデータを今の形に直す。試作品（時系列マップ 第5〜7版）の書き出しも、世界として開ける
export function migrateWorld(d) {
  if (!d || typeof d !== 'object') throw new Error('世界のデータではありません');
  if (d.format === FORMAT) return fill(d);
  if (Array.isArray(d.tracks) && Array.isArray(d.subjects) && Array.isArray(d.events)) return fromPrototype(d);
  throw new Error('世界のデータではありません');
}
function fill(d) {
  d.tables ||= {}; // 卓へ移した記録を d にも残す（読み込みは d を確かめてから、もう一度 d から開く。ノートは d と共有なので、移した後の形になる）
  const w = { ...newWorld(d.name), ...d };
  w.settings = { ...DEFAULT_SETTINGS(), ...d.settings, cal: { ...DEFAULT_SETTINGS().cal, ...d.settings?.cal } };
  for (const k of ['notes', 'links', 'boards', 'templates', 'maps', 'calendars', 'images', 'tagInfo', 'tables']) w[k] ||= {};
  for (const n of Object.values(w.notes)) { n.tags ||= []; n.parents ||= []; n.fields ||= {}; n.body ??= ''; n.title ??= ''; }
  for (const b of Object.values(w.boards)) { b.items ||= {}; b.collapsed ||= []; }
  for (const m of Object.values(w.maps)) { m.pins ||= []; for (const p of m.pins) p.id ||= uid('p'); m.lines ||= []; }
  if (!w.tracks?.some(t => t.id === 'main')) throw new Error('本線がありません');
  // 版を上げる。1 → 2：カードに種類を付ける。2 → 3：ロケーション。どちらも、種類ごとのテンプレートでまだないものを足す
  const v = d.version || 1;
  if (v < 2) for (const n of Object.values(w.notes)) n.kind = guessKind(n);
  if (v < 3) for (const t of builtinTemplates()) if (!w.templates[t.id]) w.templates[t.id] = t;
  // 3 → 4：年齢の欄をやめる（年齢はシナリオの時期と生年月日から数える）。入れてあった値は消さない
  if (v < 4) for (const id of ['tpl-person', 'tpl-coc6']) if (w.templates[id]) w.templates[id].fields = w.templates[id].fields.filter(f => f.key !== '年齢' && !(id === 'tpl-coc6' && f.key === '生年月日'));
  // 4 → 5：シナリオの遊んだ記録を卓に移す（版にかかわらず毎回：古いデータが戻ってきても移す）
  migrateTables(w);
  w.version = VERSION;
  for (const n of Object.values(w.notes)) n.kind = kindOf(n);
  for (const t of Object.values(w.templates)) t.kinds ||= [];
  return w;
}

const PERSON_TAGS = ['探索者', 'NPC', '人物'];
const guessKind = n => n.legs || n.tags.some(t => PERSON_TAGS.includes(t)) ? 'person' : n.tags.includes('シナリオ') ? 'scenario' : 'note';

// 試作品のデータ：日時は「日の小数」（その土地の時計）。本体では世界時の {d,s} にする（架空の暦はそのまま）
function fromPrototype(p) {
  const w = newWorld('試作品から読み込んだ世界');
  const tz = w.settings.tz, west = new Set(p.tracks.filter(t => t.cal !== 'fict').map(t => t.id));
  const conv = (tr, x) => west.has(tr) ? wallToUtc(tz, fromDays(x)) : fromDays(x);
  const pt = q => q && [q[0], conv(q[0], q[1]), ...(q[2] ? [q[2]] : [])];
  const cals = {};
  w.tracks = p.tracks.map(t => {
    const o = { id: t.id, name: t.name, lane: t.lane, color: t.color, cal: t.cal === 'fict' ? 'fict' : 'west', from: conv(t.id, t.from), to: conv(t.id, t.to) };
    if (t.fork) o.fork = pt(t.fork);
    if (t.merge) o.merge = pt(t.merge);
    if (t.loop) o.loop = t.loop;
    if (t.cal === 'fict') {
      const key = JSON.stringify([t.calName, t.months || null]);
      if (!cals[key]) {
        const c = { id: uid('c'), name: t.calName || '架空の暦', months: (t.months?.length === 12 ? t.months.map(m => `${m}の月`) : Array.from({ length: 12 }, (_, i) => `${i + 1}月`)).map(name => ({ name, days: 30 })), weekdays: [], firstYear: 1, leap: { every: 0, month: 11, days: 1 } };
        cals[key] = c; w.calendars[c.id] = c;
      }
      o.calId = cals[key].id;
    }
    return o;
  });
  const gid = {};
  for (const [g, v] of Object.entries(p.groups || {})) {
    const n = newNote({ kind: 'scenario', title: v.title, tags: ['シナリオ'], collapsed: !v.open });
    w.notes[n.id] = gid[g] = n;
  }
  for (const e of p.events) {
    const prec = west.has(e.tr) && (e.t % 1 === 0) ? 'day' : 'minute';
    const n = newNote({ title: e.title, tags: [...(e.tags || [])], when: { tr: e.tr, t: conv(e.tr, e.t), prec, tz: west.has(e.tr) ? tz : null } });
    if (e.branch) n.when.branch = true;
    if (e.k) n.when.k = e.k;
    if (e.per) n.when.per = clone(e.per);
    if (e.group && gid[e.group]) n.parents = [gid[e.group].id];
    w.notes[n.id] = n;
  }
  const sid = {};
  for (const s of p.subjects) { const n = newNote({ kind: 'person', title: s.name }); sid[s.id] = n; w.notes[n.id] = n; }
  for (const s of p.subjects) {
    const n = sid[s.id];
    n.legs = s.legs.map(g => {
      const o = { tr: g.tr, a: conv(g.tr, g.a), b: conv(g.tr, g.b) };
      if (g.ka) o.ka = g.ka;
      if (g.kb) o.kb = g.kb;
      if (g.jump) o.jump = clone(g.jump);
      return o;
    });
    if (s.origin && sid[s.origin]) n.origin = sid[s.origin].id;
  }
  return w;
}

export const isTime = isT;
