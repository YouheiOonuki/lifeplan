// 使い方の頁を #… 付きで開くと、先の要素を包む閉じた <details> だけが開くか（yorozu-plans QUEUE Q-1988）。
// どのエンジンでも開くように、guide.html の script が開く。ここは guide.html を要素の木に読み、その script を走らせて確かめる。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'guide.html'), 'utf8');
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const lineAt = (i) => html.slice(0, i).split('\n').length;

// 開き・閉じの札だけで木を組む（script の中身と注釈は飛ばす）
function parse() {
  const root = { tagName: 'ROOT', parentElement: null, children: [] };
  const byId = new Map();
  let cur = root;
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)([^>]*)>/g;
  let m;
  while ((m = re.exec(html))) {
    if (!m[2]) continue;
    const name = m[2].toLowerCase();
    if (m[1]) {
      while (cur !== root && cur.tagName !== name.toUpperCase()) cur = cur.parentElement;
      if (cur !== root) cur = cur.parentElement;
      continue;
    }
    const el = { tagName: name.toUpperCase(), parentElement: cur === root ? null : cur, line: lineAt(m.index), open: /\sopen(\s|=|$)/.test(m[3]), children: [], scrolled: 0 };
    el.scrollIntoView = () => { el.scrolled++; };
    const id = /\sid="([^"]+)"/.exec(m[3]);
    if (id) byId.set(id[1], el);
    cur.children.push(el);
    if (name === 'script') { const end = html.indexOf('</script>', re.lastIndex); re.lastIndex = end + 9; continue; }
    if (!VOID.has(name) && !m[3].endsWith('/')) cur = el;
  }
  const all = [];
  (function walk(n) { n.children.forEach((c) => { all.push(c); walk(c); }); })(root);
  return { byId, all };
}

function load(hash) {
  const dom = parse();
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 1, 'guide.html の属性の無い <script> は 1 つ');
  const handlers = [];
  const ctx = {
    location: { hash },
    document: { getElementById: (id) => dom.byId.get(id) || null },
    addEventListener: (type, fn) => { if (type === 'hashchange') handlers.push(fn); },
  };
  vm.runInNewContext(scripts[0][1], ctx);
  return { ...dom, ctx, fire: () => handlers.forEach((fn) => fn()) };
}

test('#sources で開くと 104 行の <details> にだけ open が付き、87 行には付かない。hash が無い時は何も開かない', () => {
  const details = (dom, line) => dom.all.find((e) => e.tagName === 'DETAILS' && e.line === line);

  const a = load('#sources');
  assert.ok(details(a, 104), '104 行に <details> が無い');
  assert.ok(details(a, 87), '87 行に <details> が無い');
  assert.equal(details(a, 104).open, true, '104 行の <details> が開いていない');
  assert.equal(details(a, 87).open, false, '87 行の <details> が開いた');
  assert.equal(a.byId.get('sources').scrolled, 1, '#sources まで巻いていない');
  assert.deepEqual(a.all.filter((e) => e.tagName === 'DETAILS' && e.open).map((e) => e.line), [104]);

  const b = load('');
  assert.equal(b.all.some((e) => e.tagName === 'DETAILS' && e.open), false, 'hash が無いのに開いた');
  b.ctx.location.hash = '#sources';
  b.fire();
  assert.deepEqual(b.all.filter((e) => e.tagName === 'DETAILS' && e.open).map((e) => e.line), [104], 'hashchange で開かない');
});
