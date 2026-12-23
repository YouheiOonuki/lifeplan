'use strict';
// v3 の皮の読み物の頁（yorozu-plans Q-2391、D2013・D2017・D2032）: 頭・main.v3-read・脚の枠、皮の css の順、色の面を使わない（data-field・.v3-out が無い）、矢印つきのリンクが無い
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const PAGES = ['guide.html'];
for (const f of PAGES) {
  test(`v3 の枠（読み物）: ${f}`, () => {
    const html = read(f), rel = f.includes('/') ? '../' : './', main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
    const css = ['style.css', 'skin-v3.css'].map((s) => html.indexOf(`<link rel="stylesheet" href="${rel}${s}">`));
    assert.ok(css[0] > 0 && css[1] > css[0], '皮は style.css の後');
    assert.match(html, /<header class="v3-head">\s*<a class="v3-logo"/);
    assert.match(main, /^<main class="v3-read">\s*<h1>/);
    assert.match(html, /<footer class="v3-foot">/);
    assert.doesNotMatch(html, /app-header|app-main|app-footer|data-field|v3-out/);
    assert.doesNotMatch(main, /<a[^>]*>\s*[▶→]/);
    assert.equal((html.match(/<h1\b/g) || []).length, 1);
    if (!/<html lang="en"/.test(html)) {
      assert.match(html, /<div class="yt-search" role="search" data-base="\/" data-lazy>/);
      assert.ok(html.includes(`<script src="${rel}screen-v3.js"></script>`), '探す窓の script');
    }
  });
}
