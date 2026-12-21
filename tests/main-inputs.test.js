// 主の入力の並び（Q-2204）: 持ち家の固定資産税と修繕は返済・残りの年数と同じ箱に、子の進路（全員）は生まれた年の欄の隣に
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const mainJs = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
const block = (id) => {
  const i = html.indexOf('id="' + id + '"');
  assert.ok(i >= 0, id + ' が index.html に無い');
  return html.slice(i, html.indexOf('</fieldset>', i) >= 0 ? html.indexOf('</fieldset>', i) : html.length);
};

test('固定資産税と修繕の欄は、必須の箱の中の持ち家の並び（#f-own）に 1 つだけ。既定の額は持たない', () => {
  assert.equal((html.match(/id="own-cost"/g) || []).length, 1);
  const own = html.slice(html.indexOf('id="f-own"'), html.indexOf('</fieldset>', html.indexOf('id="f-own"')));
  assert.match(own, /id="loan"[\s\S]*id="loan-years"[\s\S]*id="own-cost"/);
  const tag = /<input[^>]*id="own-cost"[^>]*>/.exec(html)[0];
  assert.doesNotMatch(tag, /\svalue=|placeholder=/);
  const req = html.slice(html.indexOf('<fieldset class="card req">'), html.indexOf('</fieldset>', html.indexOf('<fieldset class="card req">')));
  assert.ok(req.includes('id="own-cost"'));
});

test('持ち家で固定資産税と修繕が空の間、答えの数字の下に「含まない額」を出す', () => {
  assert.match(html, /id="result"[^>]*>—<\/p>\s*<p class="result-tag" id="result-tag" hidden>固定資産税と修繕を含まない額<\/p>/);
  assert.match(mainJs, /\$\('result-tag'\)\.hidden = !ok \|\| res\.input\.housing\.type !== 'own' \|\| String\(val\('own-cost'\)\)\.trim\(\) !== ''/);
});

test('子の進路（全員）の選びは生まれた年の欄の隣。選べる値は子ごとの大学の選び（UNIV_L）と同じ', () => {
  assert.match(block('kids-hint'), /<div class="kids-row">\s*<input[^>]*id="kids"[\s\S]*<select id="kids-univ"/);
  const sel = /<select id="kids-univ"[\s\S]*?<\/select>/.exec(html)[0];
  const vals = [...sel.matchAll(/value="(\w+)"/g)].map((m) => m[1]).filter((v) => v !== 'mix');
  const univ = /var UNIV_L = \{([^}]*)\}/.exec(mainJs)[1];
  assert.deepEqual(vals, [...univ.matchAll(/(\w+):/g)].map((m) => m[1]));
});

test('頭の文は、何を入れると何が出るかの 1 文だけ。保存と送信の事は「入力の保存・書き出し」に在る（Q-2231）', () => {
  const sub = /<p class="subtitle">([^<]*)<\/p>/.exec(html)[1];
  assert.equal(sub, '年齢・年収・家族・住まいを入れると、100 歳まで貯蓄が 0 を切らない家賃・返済の月額の上限が出ます。');
  const box = html.slice(html.indexOf('id="file-box"'), html.indexOf('</details>', html.indexOf('id="file-box"')));
  assert.match(box, /外部には送信されません/);
});

test('上端のバーは見出しの下に場所を取る（開いた時点で h1 に重ならない）', () => {
  const fs = require('node:fs'), path = require('node:path'), root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8'), css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
  assert.match(html, /<\/header>\s*<div class="fixed-bar fixbar-inflow is-off" id="fixbar" role="status">/);
  assert.match(css, /\.fixed-bar\.fixbar-inflow \{ position: sticky; \}/);
  assert.match(css, /\.fixed-bar\.fixbar-inflow\.is-off \{ visibility: hidden; \}/);
});
