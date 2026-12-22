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
const cond = (ex, d) => new Function('ex', 'manN', cut('  function condText(', '  // 今の額のままで') + 'return condText;')(ex, manN)(d);
test('条件の行: 全部が例なら「例:」、一部なら「一部は例:」、例が無ければ印なし', () => {
  const d = Object.assign({}, E), all = m.untouched(null);
  assert.equal(cond(all, d), '例:\u00a038歳・年収600万円・家賃\u00a0月12万円・配偶者の年収300万円・子2人');
  const some = Object.assign({}, all); delete some.age;
  assert.match(cond(some, d), /^一部は例:/);
  assert.match(cond({}, d), /^38歳/);
  assert.match(cond({}, Object.assign({}, d, { housing: { type: 'own', loan: 9, loanYears: 25 }, spouse: { has: false }, kids: [] })), /返済\u00a0月9万円をあと25年・配偶者なし・子なし$/);
});

const man = (yen) => (Math.round(yen / 10000) || 0).toLocaleString('ja-JP');
const face = new Function('man', 'manN', cut('  function lowest(', '  function missing(') + 'return face;')(man, manN);
const W = 10000;
// 残高の列（万円）を 38 歳からの行に
const F = (o) => {
  const rows = o.bal.map((b, i) => ({ age: 38 + i, balance: b * W }));
  const f = face({ endAge: 100, housing: { type: o.own ? 'own' : 'rent' } }, { negAge: o.neg || null, last: rows[rows.length - 1] },
    { amount: o.lim === undefined ? 13.5 : o.lim, capped: !!o.capped, current: o.cur, zero: { negAge: o.zero } }, rows);
  return [f.lead + '|' + f.num + f.unit, f.now && f.now.join(''), f.low, f.bar, f.tag];
};
test('面の字: 賃貸で、今の家賃が上限まで', () => {
  assert.deepEqual(F({ cur: 12, bal: [210, 900, 1235] }).slice(0, 4), ['100歳まで尽きない家賃は、月|13.5万円まで', '今の家賃12万円なら、100歳で1,235万円残る。', null, '尽きない家賃 月13.5万円まで']);
});
test('面の字: 今の家賃が上限を超える時は、尽きる年齢', () => {
  assert.deepEqual(F({ cur: 14, neg: 95, bal: [210, 900, -10] }).slice(0, 3), ['100歳まで尽きない家賃は、月|13.5万円まで', '今の家賃14万円なら、95歳で貯蓄が尽きる。', null]);
});
test('面の字: 持ち家は「返済」。残る時と尽きる時', () => {
  assert.deepEqual(F({ own: 1, lim: 10.2, cur: 9, bal: [100, 500] }).slice(0, 4), ['100歳まで尽きない返済は、月|10.2万円まで', '今の返済9万円なら、100歳で500万円残る。', null, '尽きない返済 月10.2万円まで']);
  assert.equal(F({ own: 1, lim: 8, cur: 9, neg: 81, bal: [100, -5] })[1], '今の返済9万円なら、81歳で貯蓄が尽きる。');
});
test('面の字: 0 円でも尽きて上限が出せない時は、0 円の時の年齢。今も 0 円なら次の文は出さない', () => {
  assert.deepEqual(F({ lim: null, zero: 53, cur: 11, neg: 41, bal: [10, -5] }).slice(0, 4), ['家賃が0円でも、貯蓄が尽きる年齢|53歳', '今の家賃11万円なら、41歳で貯蓄が尽きる。', null, '家賃が0円でも、53歳で尽きる']);
  assert.equal(F({ own: 1, lim: null, zero: 39, cur: 9, neg: 38, bal: [-5] })[0], '返済が0円でも、貯蓄が尽きる年齢|39歳');
  assert.equal(F({ lim: null, zero: 53, cur: 0, neg: 53, bal: [10, -5] })[1], null);
});
test('面の字: 探す範囲の端まで尽きない時は「以上」、今の額が 0 円、残りが 1 万円に満たない時', () => {
  assert.equal(F({ capped: 1, lim: 100, cur: 12, bal: [1, 2] })[0], '100歳まで尽きない家賃は、月|100万円以上');
  assert.equal(F({ cur: 0, bal: [1, 2] })[1], '今の家賃0円なら、100歳で2万円残る。');
  assert.equal(F({ cur: 13.5, bal: [5, 0.3] })[1], '今の家賃13.5万円なら、100歳で1万円未満が残る。');
});
test('いちばん少なくなる年は、始まりの年と、尽きる時には出さない。同じ額なら早い年', () => {
  assert.equal(F({ cur: 12, bal: [300, 120, 120, 800] })[2], '39歳の120万円。');
  assert.equal(F({ cur: 12, bal: [100, 120, 800] })[2], null);
  assert.equal(F({ cur: 14, neg: 40, bal: [300, 120, -1] })[2], null);
});
test('固定資産税と修繕の欄が空の持ち家の断り: 大きい数字が額なら「含まない額」、年齢なら「計算に入れていない」', () => {
  assert.equal(F({ own: 1, lim: 10.2, cur: 9, bal: [100, 500] })[4], '固定資産税と修繕を含まない額');
  assert.equal(F({ own: 1, lim: null, zero: 39, cur: 9, neg: 38, bal: [-5] })[4], '固定資産税と修繕は、計算に入れていない。');
});
