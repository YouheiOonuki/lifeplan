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
test('次の 1 文の年は、残高がいちばん少ない年（同じ額なら早い年）', () => {
  const low = new Function(cut('  function lowest(', '  function missing(') + 'return lowest;')();
  assert.equal(low([{ age: 38, balance: 9 }, { age: 39, balance: 3 }, { age: 40, balance: 3 }]).age, 39);
});
