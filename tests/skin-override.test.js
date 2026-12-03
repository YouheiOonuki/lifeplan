// 共通の皮のページは h1 の大きさと太さを皮に任せる（yorozu-plans D637・D695・Q-906。Q-819 と同じ手順）。
// 皮の後ろ（yorozu-common:end の後。皮を持たないファイルは全体）に、h1 の font-size・font-weight の上書きを戻さない。
// 土台のページ（data-skin="base"）だけに当たる規則は数えない
// 正本は youheioonuki.github.io の tools/common/skin-override.test.js。このファイルは repo の値を持たない（yorozu-plans D1316・Q-1556）。
// repo の値は、同じフォルダの skin-override.values.json だけが持つ:
//   files  … 確かめる css（repo の最上位から）
//   alsoH1 … h1 と同じに数える選択子（例: 使い方のページの .guide-title）。無ければ []
//   before … 前はどこで h1 を上書きしていたか（直した時の記録。試験には使わない）
// 次の 2 つは、要る repo だけが書く（無ければ今までと同じ動き。yorozu-plans D1344・Q-1624）:
//   alsoForbid … その repo だけで皮の後ろに禁じる字（正規表現の字。例: 角丸 0 は JSON で "border-radius:\\s*0[;\\s}]"）
//   needEnd    … true なら、files のどれにも yorozu-common:end の印が在る事も確かめる
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const V = JSON.parse(fs.readFileSync(path.join(__dirname, 'skin-override.values.json'), 'utf8'));
// 値のファイルの形は読んだ時に確かめる（試験の数を repo の css の数のままにするため、試験には数えない。形が違えばこのファイルごと落ちる）
const MAY = ['alsoForbid', 'needEnd'];
assert.deepEqual(Object.keys(V).filter((k) => !MAY.includes(k)).sort(), ['alsoH1', 'before', 'files'], 'skin-override.values.json の名前');
for (const k of ['files', 'alsoH1', ...('alsoForbid' in V ? ['alsoForbid'] : [])]) assert.ok(Array.isArray(V[k]) && V[k].every((x) => typeof x === 'string' && x), k);
assert.ok(V.files.length > 0, 'files が空');
assert.ok(typeof V.before === 'string' && V.before, 'before');
if ('needEnd' in V) assert.equal(typeof V.needEnd, 'boolean', 'needEnd');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const H1 = new RegExp(['\\bh1\\b', ...V.alsoH1.map(esc)].join('|'));
const FORBID = (V.alsoForbid || []).map((s) => new RegExp(s));

for (const f of V.files) {
  test(`${f}: 皮の後ろに h1 の大きさ・太さの上書きが無い${FORBID.length ? '・repo で禁じる字も無い' : ''}`, () => {
    const css = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const at = css.indexOf('/* yorozu-common:end */');
    if (V.needEnd) assert.ok(at >= 0, `${f} に yorozu-common:end の印が無い`);
    const own = at < 0 ? css : css.slice(at);
    const hits = [...own.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(m => H1.test(m[1]) && /font-(size|weight)\s*:/.test(m[2]) && !/html\[data-skin="base"\]/.test(m[1]))
      .map(m => m[1].trim());
    assert.deepEqual(hits, []);
    for (const re of FORBID) assert.doesNotMatch(own, re);
  });
}
