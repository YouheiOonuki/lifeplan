// 本館の見た目 v3 の頁の作り（Q-2404。yorozu-plans の docs/SCREEN.md 1.1）: 答えの面と必須の並び・例の値を保存しない事・条件の行・次の 1 文
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const html = read('index.html'), main = read('main.js'), E = require('../constants.js').EXAMPLE;
const cut = (a, b) => { const i = main.indexOf(a), j = main.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return main.slice(i, j); };

test('答えの面 → 必須 → くわしくの順。大きい数字は 1 つで、間に見出しや段落を挟まない', () => {
  const at = ['<h1', 'id="result-card"', 'id="req"', 'id="opts"', 'id="kid-lim-box"', 'id="chart-sec"', 'class="v3-end"'].map((s) => html.indexOf(s));
  assert.deepEqual(at, [...at].sort((a, b) => a - b));
  assert.ok(at[0] > 0);
  assert.equal((html.match(/class="v3-num"/g) || []).length, 1);
  const req = html.indexOf('</fieldset>', at[2]);
  assert.doesNotMatch(html.slice(req, at[3]), /<h2|<p/);
});
test('皮の css は style.css の後、screen-v3.js は main.js の前に読む', () => {
  assert.ok(html.indexOf('./skin-v3.css') > html.indexOf('./style.css'));
  assert.ok(html.indexOf('./screen-v3.js') < html.indexOf('./main.js') && html.indexOf('./screen-v3.js') > 0);
});

const m = new Function(cut('  var EX = {', '\n\n') + '\n' + cut('  function pick(', '  var ex = {};') +
  'return { EX: EX, untouched: untouched, filled: filled, draftOf: draftOf };')();
test('何も保存していない人は全部が例。例は計算に入り、保存する形からは除く', () => {
  const ex = m.untouched(null);
  assert.deepEqual(Object.keys(ex).sort(), Object.keys(m.EX).sort());
  const f = m.filled({}, ex, E);
  assert.equal(f.age, E.age); assert.equal(f.housing.rent, E.housing.rent); assert.deepEqual(f.kids, E.kids);
  const d = m.draftOf(f, ex);
  assert.equal(d.age, undefined); assert.equal(d.kids, undefined); assert.equal(d.housing.rent, undefined);
});
test('触った欄だけが保存に残り、次に開いた時も残りは例のまま', () => {
  const ex = m.untouched(null), f = m.filled({}, ex, E);
  f.age = '42'; delete ex.age;
  const d = m.draftOf(f, ex), ex2 = m.untouched(d);
  assert.equal(d.age, '42');
  assert.ok(!ex2.age && ex2.income && ex2.kids);
});
test('全部の欄を持つ保存・リンク・ファイルは、空の欄も含めて本人の値', () => {
  const own = { age: '50', income: '', spouse: { has: false, income: '' }, kidsText: '', kids: [], housing: { type: 'rent', rent: '8', loan: '', loanYears: '', own: '' } };
  assert.deepEqual(m.untouched(own), {});
});

const manN = (v) => Number(v).toLocaleString('ja-JP', { maximumFractionDigits: 1 });
const cond = (ex, d, course) => new Function('ex', 'manN', cut('  function condText(', '  // 今の額のままで') + 'return condText;')(ex, manN)(d, course || '国立大学');
test('条件の行: 全部が例なら「例:」、一部なら「一部は例:」、例が無ければ印なし。貯蓄と子の進路は配偶者の年収より先', () => {
  const d = Object.assign({}, E), all = m.untouched(null);
  assert.equal(cond(all, d), '例:\u00a038歳・年収600万円・家賃\u00a0月12万円・貯蓄0円・子2人\u2060（国立大学）・配偶者の年収300万円');
  assert.match(cond({}, Object.assign({}, d, { housing: { type: 'rent', rent: 0 } })), /家賃\u00a0月0円・/);
  const some = Object.assign({}, all); delete some.age;
  assert.match(cond(some, d), /^一部は例:/);
  assert.match(cond({}, d), /^38歳/);
  assert.match(cond({}, Object.assign({}, d, { savings: 1500 }), '私立理系'), /貯蓄1,?500万円・子2人\u2060（私立理系）/);
  assert.match(cond({}, Object.assign({}, d, { housing: { type: 'own', loan: 9, loanYears: 25 }, spouse: { has: false }, kids: [] })), /返済\u00a0月9万円をあと25年・貯蓄0円・子なし・配偶者なし$/);
});

const man = (yen) => (Math.round(yen / 10000) || 0).toLocaleString('ja-JP');
const face = new Function('man', 'manN', cut('  function lowest(', '  function missing(') + 'return face;')(man, manN);
const W = 10000;
// 残高の列（万円）を 38 歳からの行に。1 年目の収支は net（万円）、住まいの額は年 cur × 12
const F = (o) => {
  const rows = o.bal.map((b, i) => ({ age: 38 + i, balance: b * W, net: (o.net || 0) * W, parts: { housing: o.own ? 24 * W : o.cur * 12 * W, loan: o.own ? o.cur * 12 * W : 0 } }));
  const f = face({ age: 38, endAge: 100, housing: { type: o.own ? 'own' : 'rent' } }, { negAge: o.neg || null, last: rows[rows.length - 1] },
    { amount: o.lim === undefined ? 13.5 : o.lim, capped: !!o.capped, current: o.cur, zero: { negAge: o.zero }, exp10: o.x || { amount: 10.7, capped: false } }, rows);
  return { big: f.lead + '|' + f.num + f.unit, now: f.now && f.now.join(''), next: f.next && f.next.join(''), end: f.end && f.end.join(' '), low: f.low && f.low.join(' '), bar: f.bar, tag: f.tag, short: f.short };
};
test('面の字: 今の額で残る時は、残る額は内訳に', () => {
  const r = F({ cur: 12, bal: [210, 900, 1235] });
  assert.deepEqual([r.big, r.now, r.next, r.end, r.bar], ['100歳まで貯蓄がもつ家賃の目安、月|13.5万円', null, '月10.7万円まで。', '今の家賃12万円なら、100歳で 1,235万円残る', '家賃の目安 月13.5万円']);
});
test('面の字: 今の額でなくなる時は、なくなる年齢を面に', () => {
  const r = F({ cur: 14, neg: 95, bal: [210, 900, -10] });
  assert.deepEqual([r.big, r.now, r.next, r.end], ['100歳まで貯蓄がもつ家賃の目安、月|13.5万円', '今の家賃14万円なら、95歳で貯蓄がなくなる。', '月10.7万円まで。', null]);
});
test('面の字: 持ち家は「返済」', () => {
  const r = F({ own: 1, lim: 10.2, cur: 9, bal: [100, 500] });
  assert.deepEqual([r.big, r.now, r.end, r.bar], ['100歳まで貯蓄がもつ返済の目安、月|10.2万円', null, '今の返済9万円なら、100歳で 500万円残る', '返済の目安 月10.2万円']);
  assert.equal(F({ own: 1, lim: 8, cur: 9, neg: 81, bal: [100, -5] }).now, '今の返済9万円なら、81歳で貯蓄がなくなる。');
});
test('面の字: 0 円でも後でなくなる時は、0 円の時の年齢。今も 0 円なら次の文は出さない', () => {
  const r = F({ lim: null, zero: 53, cur: 11, neg: 41, bal: [10, -5] });
  assert.deepEqual([r.big, r.now, r.next, r.bar, r.short], ['家賃が0円でも、貯蓄がなくなる年齢|53歳', '今の家賃11万円なら、41歳で貯蓄がなくなる。', null, '家賃が0円でも、53歳で貯蓄がなくなる', false]);
  assert.equal(F({ own: 1, lim: null, zero: 39, cur: 9, neg: 38, bal: [-5] }).big, '返済が0円でも、貯蓄がなくなる年齢|39歳');
  assert.equal(F({ lim: null, zero: 53, cur: 0, neg: 53, bal: [10, -5] }).now, null);
});
test('面の字: 0 円でも今の年になくなる時は、住まいの額を除いた 1 年目の不足', () => {
  const r = F({ lim: null, zero: 38, cur: 12, neg: 38, net: -244, bal: [-244] });
  assert.deepEqual([r.big, r.now, r.next, r.bar, r.short], ['家賃が0円でも、1年目から足りない|100万円/年', '今の家賃12万円なら、1年に244万円足りない。', null, '家賃が0円でも、1年に100万円足りない', true]);
  assert.equal(F({ own: 1, lim: null, zero: 38, cur: 9, neg: 38, net: -150, bal: [-150] }).big, '返済が0円でも、1年目から足りない|42万円/年');   // 固定資産税と修繕は残る
  assert.equal(F({ lim: null, zero: 38, cur: 0, neg: 38, net: -100, bal: [-100] }).now, null);
});
test('面の字: 支出が 1 割多い時に、0 円でもなくなる・探す範囲の端まで残る', () => {
  assert.equal(F({ cur: 12, bal: [1, 2], x: { amount: null } }).next, '家賃が0円でも貯蓄がなくなる。');
  assert.equal(F({ cur: 12, bal: [1, 2], x: { amount: 1000, capped: true } }).next, null);
});
test('面の字: 探す範囲の端まで残る時は「以上」、今の額が 0 円、残りが 1 万円に満たない時', () => {
  assert.equal(F({ capped: 1, lim: 1000, cur: 12, bal: [1, 2] }).big, '100歳まで貯蓄がもつ家賃の目安、月|1,000万円以上');
  assert.equal(F({ cur: 0, bal: [1, 2] }).end, '今の家賃0円なら、100歳で 2万円残る');
  assert.equal(F({ cur: 13.5, bal: [5, 0.3] }).end, '今の家賃13.5万円なら、100歳で 1万円未満残る');
});
test('いちばん少なくなる年は、始まりの年と、なくなる時には出さない。同じ額なら早い年', () => {
  assert.equal(F({ cur: 12, bal: [300, 120, 120, 800] }).low, '39歳 120万円');
  assert.equal(F({ cur: 12, bal: [100, 120, 800] }).low, null);
  assert.equal(F({ cur: 14, neg: 40, bal: [300, 120, -1] }).low, null);
});
test('固定資産税と修繕の欄が空の持ち家の断り: 上限なら「含まない額」、ほかは「計算に入れていない」', () => {
  assert.equal(F({ own: 1, lim: 10.2, cur: 9, bal: [100, 500] }).tag, '固定資産税と修繕を含まない額');
  assert.equal(F({ own: 1, lim: null, zero: 39, cur: 9, neg: 38, bal: [-5] }).tag, '固定資産税と修繕は、計算に入れていない。');
});

test('条件の行の「・ほか N 項目」: 折りたたみの欄で面の答えが変わる時、まとまりの数を足す（D2119）', () => {
  const V3 = require('../screen-v3.js'), Calc = require('../calc.js');
  const run = (raw) => {
    const d = Calc.normalizeInput(Object.assign({}, E, raw), 2026);
    // 計算の代わり: 利回り・特別費・配偶者の年齢・固定資産税で変わり、介護を始める年齢では変わらない
    const fake = { normalizeInput: Calc.normalizeInput, run: (x) => ({ ready: true, input: x, scenarios: [{ summary: {}, rows: [] }], limit: 10 + x.rate + x.specials.length + (x.spouse.age ? 1 : 0) + (x.housing.ownCost || 0) + (x.kids.some((k) => k.away) ? 2 : 0) }) };
    return new Function('V3', 'Calc', 'THIS_YEAR', 'deps', 'face', cut('  var MORE = [', '  function condText(') + 'return others;')(V3, fake, 2026, {}, (a, b, L) => ({ num: String(L), unit: '万円' }))(d);
  };
  assert.equal(run({}), '');
  assert.equal(run({ savings: 500, endAge: 90 }), '', '貯蓄は条件に、何歳までは見出しに名前が出る');
  assert.equal(run({ kids: [{ birth: 2020, univ: 'ri' }] }), '', '大学は条件に名前が出る');
  assert.equal(run({ kaigo: { from: 80 } }), '');
  assert.equal(run({ rate: 2 }), '・ほか\u00a01\u00a0項目');
  assert.equal(run({ rate: 2, specials: [{ year: 2030, amount: 100 }], kids: [{ birth: 2020, away: true }] }), '・ほか\u00a03\u00a0項目');
  assert.equal(run({ housing: { type: 'own', loan: 9, loanYears: 25, ownCost: 20 } }), '・ほか\u00a01\u00a0項目');
  assert.match(main, /course\.options\[course\.selectedIndex\]\.text\) \+ others\(d\);/);
});
