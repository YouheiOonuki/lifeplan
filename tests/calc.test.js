// 計算のテスト: node --test tests/*.test.js
// ROADMAP 7.22 の検算 4 件（a〜d）と、既定値ファイル・使い方ページの出典の表の突き合わせ、書かない語の検査
// seido-keisan（手取り・税の計算）は、環境変数 SEIDO_KEISAN_DIR か、となりのフォルダ seido-keisan から読む。
// となりの場所は git の共通の .git の親から取る（worktree でも主の作業コピーの隣を見る。yorozu-plans D707）。
// git が無い所（git archive で取り出した木）や隣が無い所では、理由を 1 行出して飛ばす
// CI（.github/workflows/test.yml）では seido-keisan を取ってきて SEIDO_KEISAN_DIR を渡す。CI で見つからなければ失敗にする
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Calc = require('../calc.js');
const C = require('../constants.js');

const ROOT = path.join(__dirname, '..');
function siblingDir(repo) {
  let common;
  try {
    common = require('node:child_process').execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch { return { why: `${repo} を探せない（git の作業コピーの外）` }; }
  return { dir: path.join(path.dirname(path.dirname(common)), repo) };
}
const hasSeido = (d) => fs.existsSync(path.join(d, 'lib', 'take-home.js'));
const sib = siblingDir('seido-keisan');
const SEIDO = [process.env.SEIDO_KEISAN_DIR, sib.dir].filter(Boolean).find(hasSeido);
if (!SEIDO && process.env.CI) throw new Error('seido-keisan が見つからない（SEIDO_KEISAN_DIR）');
const seidoWhy = sib.why || `seido-keisan が隣に無い（${sib.dir}）`;
function deps() {
  const L = (f) => require(path.join(SEIDO, 'lib', f));
  return {
    TakeHome: L('take-home.js'), TakeHomeValues: L('take-home-values.js'), Nenmatsu: L('nenmatsu.js'), TaxValues: L('tax2026.js'),
    Juminzei: L('juminzei.js'), JuminzeiValues: L('juminzei-values.js'), Ikukyu: L('ikukyu.js'), KuriageValues: L('kuriage-values.js'), Sokusan: L('sokusan.js'),
  };
}
const needSeido = { skip: SEIDO ? false : seidoWhy };
if (!SEIDO) console.log(`# 飛ばす: ${seidoWhy}`);

const Y = 2026;
// 収入も支出も 0 にした入力（年金・生活費・医療費は 0 を手で入れる。住まいは家賃 0）
function zeroInput(extra) {
  return Object.assign({
    age: 30, income: 0, housing: { type: 'rent', rent: 0, renewal: 0 },
    pension: { self: 0 }, living: 0, medical: 0,
  }, extra);
}
const ZERO_CTX = { year: Y, takeHomeSelf: Array(80).fill(0), takeHomeSpouse: Array(80).fill(0), pensionSelf: 0, pensionSpouse: 0, netRateSelf: 1, netRateSpouse: 1 };

test('検算 (a) 収入 0・支出 0・資産 1,000万・利回り 0 → 100 歳まで 1,000万のまま', () => {
  const d = Calc.normalizeInput(zeroInput({ savings: 1000 }), Y);
  const rows = Calc.simulate(d, ZERO_CTX);
  assert.equal(rows.length, 71);                      // 30 歳〜100 歳
  assert.equal(rows[rows.length - 1].age, 100);
  for (const x of rows) assert.equal(x.balance, 10000000, `${x.age} 歳`);
});

test('検算 (b) 利回り 2%・支出 0・収入 0・資産 100万 → 10 年後 1,218,994 円（1.02^10）', () => {
  const d = Calc.normalizeInput(zeroInput({ savings: 100, rate: 2 }), Y);
  const rows = Calc.simulate(d, ZERO_CTX);
  assert.equal(Math.round(rows[9].balance), 1218994);  // 10 年目の年末
  assert.equal(Math.round(1000000 * Math.pow(1.02, 10)), 1218994);
});

test('検算 (c) 子 1 人・全公立と全私立: 教育費の合計 ＝ 値ファイルの段階別の年額 × 年数の合計（1 円単位）', () => {
  const G = C.gakushuhi.value;
  const base = (kid) => Calc.normalizeInput(zeroInput({ kids: [Object.assign({ birth: Y }, kid)] }), Y);
  const sum = (kid) => Calc.summarize(Calc.simulate(base(kid), ZERO_CTX)).eduTotal;
  // 幼稚園 3 年・小学校 6 年・中学校 3 年・高校 3 年
  const pub = G.kinder.pub * 3 + G.elem.pub * 6 + G.junior.pub * 3 + G.high.pub * 3;
  const pri = G.kinder.pri * 3 + G.elem.pri * 6 + G.junior.pri * 3 + G.high.pri * 3;
  assert.equal(sum({ school: 'pub', univ: 'none' }), pub);
  assert.equal(sum({ school: 'pri', univ: 'none' }), pri);
  // 大学 4 年: 国立は 入学料 ＋ 授業料 × 4、私立は 入学料 ＋（授業料 ＋ 施設設備費）× 4、自宅外は 仕送り × 4 を足す
  const N = C.univNational.value, R = C.univPrivate.value.ri, B = C.univPrivate.value.bun;
  assert.equal(sum({ school: 'pub', univ: 'kokuritsu' }), pub + N.entrance + N.tuition * 4);
  assert.equal(sum({ school: 'pri', univ: 'ri', away: true }), pri + R.entrance + (R.tuition + R.facility) * 4 + C.shiokuri.value * 4);
  assert.equal(sum({ school: 'pub', univ: 'bun' }), pub + B.entrance + (B.tuition + B.facility) * 4);
  // 途中の段階だけ私立
  assert.equal(sum({ school: 'jr', univ: 'none' }), G.kinder.pub * 3 + G.elem.pub * 6 + G.junior.pri * 3 + G.high.pri * 3);
  assert.equal(sum({ school: 'hi', univ: 'none' }), G.kinder.pub * 3 + G.elem.pub * 6 + G.junior.pub * 3 + G.high.pri * 3);
});

test('検算 (d) 年収 500万・独身・賃貸 8万の最小入力で結果が出て、手取り率が seido-keisan の計算と ±0.5 ポイント', needSeido, () => {
  const D = deps();
  const r = Calc.run({ age: 30, income: 500, housing: { type: 'rent', rent: 8 } }, D, Y);
  assert.equal(r.ready, true);
  assert.ok(r.scenarios[0].rows.length > 0);
  const t = D.TakeHome.calc({ period: 'year', amount: 5000000, juminNow: 'same' });
  const direct = t.year.net / t.gross;
  assert.ok(Math.abs(r.ctx.takeHomeSelf[0] - direct) <= 0.005, `${r.ctx.takeHomeSelf[0]} と ${direct}`);
  // 1 年目の勤労の収入 ＝ 年収 × 手取り率
  assert.equal(r.scenarios[0].rows[0].work, Math.round(5000000 * r.ctx.takeHomeSelf[0]));
});

// 所得金額調整控除（D1936）: 給与 850 万円超で、12 月 31 日に 23 歳未満の子がいる年だけ
const worksOf = (raw, D) => { const r = Calc.run(raw, D, Y); return { r, w: r.scenarios[0].rows.map((x) => x.work) }; };
const RICH = (extra) => Object.assign({ age: 40, income: 1000, housing: { type: 'rent', rent: 8 } }, extra);

test('所得金額調整控除: 年収 1,000 万円・子 1 人は、子が 22 歳の年まで手取りが 45,700 円多く、23 歳の年から元の率', needSeido, () => {
  const D = deps();
  const { r, w } = worksOf(RICH({ kids: [{ birth: Y - 20 }] }), D);
  assert.equal(r.takeHome.selfChosei.net - r.takeHome.self.net, 45700);
  assert.equal(w[0] - w[3], 45700);      // 子 20 歳の年と 23 歳の年
  assert.equal(w[2], w[0]);              // 22 歳の年はまだ入る
  assert.equal(w[3], Math.round(10000000 * r.takeHome.self.rate));
});

test('所得金額調整控除: 子が生まれる年から入り、2 人なら下の子が 22 歳の年まで続く', needSeido, () => {
  const D = deps();
  const { r, w } = worksOf(RICH({ age: 25, kids: [{ birth: Y + 2 }, { birth: Y + 5 }] }), D);
  const base = Math.round(10000000 * r.takeHome.self.rate), up = Math.round(10000000 * r.takeHome.selfChosei.rate);
  assert.ok(up > base);
  w.forEach((v, t) => { if (25 + t < 65) assert.equal(v, t >= 2 && t <= 27 ? up : base, `${t} 年後`); });
});

test('所得金額調整控除: 配偶者の給与が 850 万円を超えれば配偶者にも入る。850 万円ちょうど・子なし・23 歳以上の子だけでは変わらない', needSeido, () => {
  const D = deps();
  const th = (raw) => Calc.run(RICH(raw), D, Y).takeHome;
  const sp = th({ income: 500, spouse: { has: true, income: 900 }, kids: [{ birth: Y - 5 }] });
  assert.equal(sp.selfChosei.rate, sp.self.rate);
  assert.ok(sp.spouseChosei.rate > sp.spouse.rate);
  const both = th({ spouse: { has: true, income: 900 }, kids: [{ birth: Y - 5 }] });
  assert.ok(both.selfChosei.rate > both.self.rate && both.spouseChosei.rate > both.spouse.rate);
  const line = th({ income: 850, kids: [{ birth: Y - 5 }] });
  assert.equal(line.selfChosei.rate, line.self.rate);
  const none = th({});
  assert.equal(none.selfChosei.rate, none.self.rate);
  const grown = worksOf(RICH({ kids: [{ birth: Y - 23 }] }), D);
  assert.equal(grown.w[0], Math.round(10000000 * grown.r.takeHome.self.rate));
});

// 手取り率を年ごとの年収で決める（D1950）
test('昇給: 年ごとの手取り率は、その年の年収で seido-keisan を直に呼んだ率と同じ。850 万円を超えた年から控除が入る', needSeido, () => {
  const D = deps();
  const raw = RICH({ income: 800, raise: 2, kids: [{ birth: Y - 2 }] });
  const { r, w } = worksOf(raw, D);
  const direct = (t, opt) => {
    const amount = Math.round(8000000 * Math.pow(1.02, t));
    const c = D.TakeHome.calc({ period: 'year', amount, over40: true, kids: { u16: 1 }, juminNow: 'same', choseiFamily: true }, opt);
    return { amount, rate: c.year.net / amount };
  };
  for (let t = 0; t < 25; t++) {
    const x = direct(t, t <= 20 ? { chosei: 'auto' } : undefined);   // 子が 22 歳の年（20 年後）まで
    assert.equal(r.ctx.takeHomeSelf[t], x.rate, `${t} 年後`);
    assert.equal(w[t], Math.round(8000000 * Math.pow(1.02, t) * x.rate));
  }
  const differs = [...Array(25).keys()].filter((t) => r.ctx.takeHomeSelf[t] !== direct(t).rate);
  assert.ok(direct(3).amount < 8500000 && direct(4).amount > 8500000);
  assert.deepEqual(differs, [...Array(17).keys()].map((i) => i + 4));   // 4 年後〜20 年後
});

test('昇給: 率は物価の上昇率では変わらず、昇給 0% なら毎年同じ。配偶者も自分の年収で決まる', needSeido, () => {
  const D = deps();
  const run = (x) => Calc.run(RICH(Object.assign({ income: 600, spouse: { has: true, income: 300, age: 38 } }, x)), D, Y);
  const flat = run({ inflation: 3 });
  assert.equal(new Set(flat.ctx.takeHomeSelf).size, 1);
  assert.equal(flat.ctx.takeHomeSelf.length, 25);
  assert.equal(flat.ctx.takeHomeSpouse.length, 27);
  assert.deepEqual(run({ raise: 2, inflation: 3 }).ctx.takeHomeSelf, run({ raise: 2 }).ctx.takeHomeSelf);
  const up = run({ raise: 2 });
  assert.ok(up.ctx.takeHomeSelf[24] < up.ctx.takeHomeSelf[0] && up.ctx.takeHomeSpouse[24] < up.ctx.takeHomeSpouse[0]);
});

test('前提の欄の手取り率: 昇給を入れた人は 1 年目と給与の最後の年、昇給 0% の人は今の 1 つ（D1953）', needSeido, () => {
  const D = deps();
  const run = (x) => Calc.run(RICH(Object.assign({ income: 800, spouse: { has: true, income: 300, age: 38 } }, x)), D, Y);
  const flat = run({}).takeHome;
  assert.equal(flat.selfYears, null);
  assert.equal(flat.spouseYears, null);
  const r = run({ raise: 2 }), rate = r.ctx.takeHomeSelf;
  assert.deepEqual(r.takeHome.selfYears, [{ age: 40, rate: rate[0] }, { age: 64, rate: rate[24] }]);
  assert.deepEqual(r.takeHome.spouseYears.map((y) => y.age), [38, 64]);
  assert.equal(run({ raise: 2, retireAge: 41 }).takeHome.selfYears, null);          // 働く年が 1 年だけ
  assert.equal(run({ raise: 2, spouse: { has: true, income: 0 } }).takeHome.spouseYears, null);
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  assert.match(main, /th\.selfYears \? 'あなたの手取り率 ' \+ yearsRate/);
  assert.match(main, /th\.spouseYears \? '配偶者の手取り率 ' \+ yearsRate/);
});

test('必須の 4 項目がそろうまで結果を出さない', () => {
  assert.equal(Calc.run({}, {}, Y).ready, false);
  assert.equal(Calc.run({ age: 30, income: 500 }, {}, Y).ready, false);                       // 家賃が空
  assert.equal(Calc.run({ age: 30, income: 500, housing: { type: 'own' } }, {}, Y).ready, false); // ローンの月額が空
});

test('基本の生活費 ＝ 家計調査の 消費支出 − 住居 − 保健医療 − 教育（1 人は単身世帯、2 人以上は二人以上の世帯の表）', () => {
  assert.equal(Calc.livingMonthly(1, 30), 177542 - 35060 - 6735 - 161);
  assert.equal(Calc.livingMonthly(1, 45), 198488 - 28041 - 8084 - 0);
  assert.equal(Calc.livingMonthly(2, 34), 285285 - 31971 - 13729 - 5170);
  assert.equal(Calc.livingMonthly(4, 52), 379853 - 16305 - 15411 - 38685);
  assert.equal(Calc.livingMonthly(2, 90), 236684 - 17046 - 20190 - 204);
});

test('医療費 ＝ 年齢階級別の一人当たり国民医療費 × 自己負担の割合', () => {
  assert.equal(Calc.medicalYear(3, 'ippan'), Math.round(191800 * 0.2));
  assert.equal(Calc.medicalYear(10, 'ippan'), Math.round(191800 * 0.3));
  assert.equal(Calc.medicalYear(30, 'ippan'), Math.round(152600 * 0.3));
  assert.equal(Calc.medicalYear(50, 'ippan'), Math.round(313300 * 0.3));
  assert.equal(Calc.medicalYear(67, 'ippan'), Math.round(809800 * 0.3));
  assert.equal(Calc.medicalYear(72, 'ippan'), Math.round(880400 * 0.2));
  assert.equal(Calc.medicalYear(72, 'genekinami'), Math.round(880400 * 0.3));
  assert.equal(Calc.medicalYear(80, 'ippan'), Math.round(968000 * 0.1));
  assert.equal(Calc.medicalYear(80, 'ichitei'), Math.round(968000 * 0.2));
});

test('年金の概算: 基礎は満額、厚生は 標準報酬月額 × 5.481/1000 × 平成15年4月以降の月数', needSeido, () => {
  const D = deps();
  const e = Calc.pensionEstimate({ income: 5000000, birthYear: 1996, joinAge: 22, retireAge: 65 }, D);
  assert.equal(e.kiso, 847300);
  assert.equal(e.std, 410000);                           // 月 416,666 円 → 標準報酬月額 41 万円
  assert.equal(e.months, (2061 - 2018) * 12);
  assert.equal(e.kosei, Math.round(410000 * 5.481 / 1000 * 516));
  // 平成15年3月以前は数えない（1970 年生まれ・22 歳で加入 → 2003 年 4 月から）
  const old = Calc.pensionEstimate({ income: 5000000, birthYear: 1970, joinAge: 22, retireAge: 65 }, D);
  assert.equal(old.months, Math.round((2035 - 2003.25) * 12));
  assert.equal(Calc.pensionEstimate({ income: 0, birthYear: 1996, joinAge: 22, retireAge: 65 }, D).kosei, 0);
});

test('繰上げ・繰下げの率は seido-keisan の値（0.4%・0.7%／月）', needSeido, () => {
  const D = deps();
  assert.equal(Calc.startFactor(65, D), 1);
  assert.ok(Math.abs(Calc.startFactor(60, D) - 0.76) < 1e-12);
  assert.ok(Math.abs(Calc.startFactor(70, D) - 1.42) < 1e-12);
  assert.ok(Math.abs(Calc.startFactor(75, D) - 1.84) < 1e-12);
});

test('公的年金等に係る雑所得（65歳以上）: 国税庁 No.1600 の例 350万円 → 235万円', () => {
  assert.equal(Calc.nenkinShotoku(3500000), 2350000);
  assert.equal(Calc.nenkinShotoku(1100000), 0);
  assert.equal(Calc.nenkinShotoku(2000000), 900000);
  assert.equal(Calc.nenkinShotoku(5000000), 5000000 * 0.85 - 685000);
});

test('年金の手取り: 年金 200万円 → 所得税 0・住民税 49,500 円（(90万 − 43万) × 10% − 調整控除 2,500 ＋ 均等割等 5,000）', needSeido, () => {
  const n = Calc.pensionNet(2000000, deps());
  assert.equal(n.incomeTax, 0);
  assert.equal(n.resident, 49500);
  assert.equal(n.net, 1950500);
  // 250万円 → 雑所得 140万円、所得税 (140万 − 基礎控除 104万) × 5% × 102.1% = 18,378 → 18,300
  const m = Calc.pensionNet(2500000, deps());
  assert.equal(m.incomeTax, 18300);
  // 雑所得 45万円以下は住民税なし
  assert.equal(Calc.pensionNet(1500000, deps()).resident, 0);
});

test('年金の手取り: 高い年金でも、速算表の 40%・45% の段で計算する。段の境で税額が飛ばない', needSeido, () => {
  const D = deps();
  // 2,400万円 → 雑所得 2,204.5万円、基礎控除 62万円、課税 2,142.5万円 × 40% − 279.6万円 = 577.4万円、× 102.1% = 5,895,254 → 5,895,200
  assert.deepEqual([Calc.pensionNet(24000000, D).zatsu, Calc.pensionNet(24000000, D).incomeTax], [22045000, 5895200]);
  // 1億円 → 雑所得 9,804.5万円、基礎控除 0、× 45% − 479.6万円 = 39,324,250、× 102.1% = 40,150,059 → 40,150,000
  assert.equal(Calc.pensionNet(100000000, D).incomeTax, 40150000);
  // 1,000 円ごとに、税の増え方は「課税所得の増え × 45% × 102.1%」までに収まる（基礎控除が減る所得 2,350〜2,500万円の外）
  for (const [from, to] of [[20000000, 21000000], [41500000, 42500000]]) {
    let prev = Calc.pensionNet(from, D).incomeTax;
    for (let p = from + 1000; p <= to; p += 1000) {
      const t = Calc.pensionNet(p, D).incomeTax;
      assert.ok(t >= prev && t - prev <= 600, p + ' 円: ' + prev + ' → ' + t);
      prev = t;
    }
  }
});

test('入力の上限と下限の組で、計算が例外にならず、出る額はどれも数', needSeido, () => {
  const D = deps(), R = C.RANGE;
  const ends = (k) => [R[k][0], R[k][1]];
  let n = 0;
  for (const self of [2000, 2070, 2400, 10000]) for (const start of ends('pensionStart')) for (const spouse of [0, 10000]) {
    const r = Calc.run({ age: 40, income: 600, spouse: { has: true, income: 300, age: 40 }, housing: { type: 'rent', rent: 10 }, pension: { self, spouse, start } }, D, Y);
    assert.ok(r.ready && r.scenarios.every((s) => s.rows.every((x) => Object.values(x).every((v) => typeof v !== 'number' || Number.isFinite(v)))), [self, start, spouse].join('/'));
    n++;
  }
  for (const age of ends('age')) for (const income of [0, 100000]) for (const raise of ends('raise')) for (const inflation of ends('inflation')) for (const retireAge of ends('retireAge')) for (const joinAge of ends('joinAge')) for (const rate of ends('rate')) {
    const r = Calc.run({ age, income, raise, inflation, retireAge, rate, spouse: { has: true, income, age }, housing: { type: 'rent', rent: 10 }, pension: { joinAge } }, D, Y);
    assert.ok(r.ready && r.scenarios.every((s) => s.rows.every((x) => Object.values(x).every((v) => typeof v !== 'number' || Number.isFinite(v)))), [age, income, raise, inflation, retireAge, joinAge, rate].join('/'));
    n++;
  }
  assert.equal(n, 16 + 128);
});

test('筋書き: 支出 +10% と、利回りが 0 でなければ 利回り 0 を並べる', needSeido, () => {
  const D = deps();
  const a = Calc.run({ age: 40, income: 600, housing: { type: 'rent', rent: 10 } }, D, Y);
  assert.deepEqual(a.scenarios.map((s) => s.key), ['base', 'exp10']);
  const b = Calc.run({ age: 40, income: 600, housing: { type: 'rent', rent: 10 }, rate: 1 }, D, Y);
  assert.deepEqual(b.scenarios.map((s) => s.key), ['base', 'exp10', 'rate0']);
  const r0 = b.scenarios[0].rows[0], r1 = b.scenarios[1].rows[0];
  assert.ok(Math.abs(r1.expense - r0.expense * 1.1) <= 6, `${r1.expense} と ${r0.expense} × 1.1`);
  assert.equal(r1.income, r0.income);
});

test('住まい: 賃貸は 2 年に 1 回 更新料（既定 1 か月）、持ち家はローンを残り年数だけ（物価を掛けない）', () => {
  const d = Calc.normalizeInput({ age: 30, income: 0, housing: { type: 'rent', rent: 8 }, pension: { self: 0 }, living: 0, medical: 0, inflation: 0 }, Y);
  const rows = Calc.simulate(d, ZERO_CTX);
  assert.equal(rows[0].parts.housing, 960000);
  assert.equal(rows[1].parts.housing, 1040000);
  const o = Calc.normalizeInput({ age: 30, income: 0, housing: { type: 'own', loan: 10, loanYears: 2, ownCost: 15 }, pension: { self: 0 }, living: 0, medical: 0, inflation: 2 }, Y);
  const ro = Calc.simulate(o, ZERO_CTX);
  assert.deepEqual([ro[0].parts.loan, ro[1].parts.loan, ro[2].parts.loan], [1200000, 1200000, 0]);
  assert.equal(ro[1].parts.housing, Math.round(150000 * 1.02));
});

test('結果の 3 つの数字: 0 を切る年齢・60 歳時点の残高・教育費の合計', () => {
  const d = Calc.normalizeInput(zeroInput({ age: 50, savings: 100, specials: [{ year: Y + 15, amount: 300 }] }), Y);
  const s = Calc.summarize(Calc.simulate(d, ZERO_CTX));
  assert.equal(s.at60, 1000000);
  assert.equal(s.negAge, 65);
  assert.equal(s.eduTotal, 0);
});

test('CSV: 見出し 1 行 ＋ 年ごとの行', () => {
  const rows = Calc.simulate(Calc.normalizeInput(zeroInput({ age: 58, savings: 1000, endAge: 60 }), Y), ZERO_CTX);
  const lines = Calc.toCsv(rows).trim().split('\r\n');
  assert.equal(lines.length, 4);
  assert.match(lines[0], /^年,本人の年齢,収入/);
  assert.match(lines[1], /^2026,58,0,/);
});

test('入力の正規化: 共有リンク・ファイルの中身はそのまま信じない', () => {
  const d = Calc.normalizeInput({ age: '200', income: '-5', kids: [{ birth: 'x' }, { birth: Y - 2, school: 'zzz' }], rate: 99, endAge: 300 }, Y);
  assert.equal(d.age, null);
  assert.equal(d.income, null);
  assert.equal(d.kids.length, 1);
  assert.equal(d.kids[0].school, 'pub');
  assert.equal(d.rate, 20);
  assert.equal(d.endAge, 100);
  assert.equal(Calc.normalizeInput({ income: '1,234.56万円' }, Y).income, 1234.6);
});

// ---------- 既定値ファイルと使い方ページ ----------
const guide = fs.readFileSync(path.join(ROOT, 'guide.html'), 'utf8');
const index = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

test('constants: すべての値に source・url・checked がある', () => {
  for (const [key, c] of Object.entries(C)) {
    assert.ok(c.source && c.url && c.checked, `${key} に source / url / checked が無い`);
    assert.match(c.checked, /^\d{4}-\d{2}-\d{2}$/, `${key} の checked は YYYY-MM-DD`);
    assert.ok(c.value !== undefined, `${key} に value が無い`);
  }
});

test('使い方ページの出典の表が constants と一致する（各行の資料名・URL・確認日）', () => {
  const unesc = (s) => s.replace(/&amp;/g, '&');
  const table = unesc((guide.match(/<table id="sources"[\s\S]*?<\/table>/) || [''])[0]);
  assert.ok(table, 'guide.html に <table id="sources"> が無い');
  for (const [key, c] of Object.entries(C)) {
    const row = (table.match(new RegExp(`<tr data-key="${key}">[\\s\\S]*?</tr>`)) || [''])[0];
    assert.ok(row, `出典の表に ${key} の行が無い`);
    assert.ok(row.includes(c.source), `${key}: 資料名が違う`);
    assert.ok(row.includes(`href="${c.url}"`), `${key}: URL が違う`);
    assert.ok(row.includes(c.checked), `${key}: 確認日が違う`);
  }
  const rows = table.match(/<tr data-key=/g) || [];
  assert.equal(rows.length, Object.keys(C).length, '出典の表に constants に無い行がある');
});

test('結果の前提の欄の確認日 ＝ constants の出典のいちばん古い checked（Q-1984。印刷にも出す）', () => {
  const oldest = Object.values(C).reduce((m, c) => (c.checked < m ? c.checked : m), '9999-12-31');
  const item = Calc.checkedItem();
  const m = item.match(/^確認日 <time datetime="(\d{4}-\d{2}-\d{2})">(\d{4}-\d{2}-\d{2})<\/time>・<a href="\.\/guide\.html#([\w-]+)">出典<\/a>$/);
  assert.ok(m, `欄の字の形が違う: ${item}`);
  assert.equal(m[1], oldest, 'datetime がいちばん古い checked と違う');
  assert.equal(m[2], oldest, '表示の日付がいちばん古い checked と違う');
  assert.match(guide, new RegExp(`<table id="${m[3]}"`), 'リンク先が使い方の頁の出典の表でない');
  const mainJs = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  assert.match(mainJs, /li\.push\(Calc\.checkedItem\(\)\);\s*\$\('basis'\)\.innerHTML = li\.map/, '前提の欄の終わりに出していない');
  const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
  assert.match(css.slice(css.lastIndexOf('@media print {')), /main details::details-content\s*\{[^}]*display:\s*block/, '印刷で前提の欄の中が出ない');
  assert.doesNotMatch(index, /id="basis"[^>]*no-print|class="[^"]*no-print[^"]*"[^>]*id="basis"/, '前提の欄に no-print が付いている');
});

test('使い方ページの出典の表の数字が constants と一致する（data-yen の値）', () => {
  const nums = [...guide.matchAll(/data-yen="([a-zA-Z0-9.]+)">([\d,.]+)/g)];
  assert.ok(nums.length >= 20, '数字の行が少ない: ' + nums.length);
  for (const [, k, shown] of nums) {
    const v = k.split('.').reduce((o, p) => (o == null ? undefined : o[p]), C);
    assert.ok(typeof v === 'number', `data-yen="${k}" が constants に無い`);
    assert.equal(Number(shown.replace(/,/g, '')), v, k);
  }
});

test('書かない語: 商品名・「おすすめ」・断定（ROADMAP 7.22。REVIEW R3）', () => {
  const NG = /おすすめ|オススメ|投資信託|インデックスファンド|NISA|iDeCo|イデコ|つみたて|学資保険|老後\s*2,?000\s*万|2000万円問題|不足しています|足りません/;
  for (const f of ['index.html', 'guide.html', 'main.js', 'calc.js', 'constants.js']) {
    const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
    const m = s.match(NG);
    assert.equal(m, null, `${f} に「${m && m[0]}」`);
  }
});

test('画面: 広告は meta だけ（script なし）、使い方ページは script あり。定型文と消すボタン', () => {
  assert.match(index, /<meta name="google-adsense-account"/);
  assert.doesNotMatch(index, /adsbygoogle\.js/);
  assert.match(guide, /adsbygoogle\.js/);
  assert.match(index, /この計算は目安です。実際の額は年金事務所・勤め先・学校が決めます。/);
  assert.match(guide, /この計算は目安です。実際の額は年金事務所・勤め先・学校が決めます。/);
  assert.match(index, /data-reset-storage="lifeplan_"/);
  assert.match(index, /reset-storage\.js/);
});

// ---------- 住まいに出せる月の額の上限（Q-2213。企画書 73 の 5.1） ----------
// 原点の世帯: 38 歳・年収 600 万・配偶者 300 万・子 2020 年と 2023 年生まれ・賃貸 月 12 万
const GENTEN = (extra) => Object.assign({ age: 38, income: 600, spouse: { has: true, income: 300 }, kids: [{ birth: 2020 }, { birth: 2023 }], housing: { type: 'rent', rent: 12 } }, extra);
const negAt = (raw, ctx, amount) => {
  const d = Calc.normalizeInput(raw, Y);
  return Calc.summarize(Calc.simulate(Calc.withHousing(d, amount), ctx), d).negAge;
};

test('上限: その額で 100 歳の年末まで 0 を切らず、0.1 万円・1 万円上げると切る（賃貸・持ち家・子の進路ごと）', needSeido, () => {
  const cases = [GENTEN(), GENTEN({ housing: { type: 'own', loan: 11, loanYears: 35 } }), GENTEN({ housing: { type: 'rent', rent: 25 } }), GENTEN({ savings: 500, rate: 1 })];
  for (const raw of cases) {
    const r = Calc.run(raw, deps(), Y);
    const L = r.limit;
    assert.ok(L.amount > 0 && !L.capped, JSON.stringify(raw.housing));
    assert.equal(negAt(raw, r.ctx, L.amount), null);
    assert.notEqual(negAt(raw, r.ctx, Math.round((L.amount + 0.1) * 10) / 10), null);
    assert.notEqual(negAt(raw, r.ctx, L.amount + 1), null);
    // 上限の線は、上限の額で計算した残高
    assert.equal(L.summary.negAge, null);
    assert.equal(L.rows.length, r.scenarios[0].rows.length);
    // 子の進路ごと: 画面の大学の選び 4 つを在るだけ（D1864）。大学なし ≥ 国立 ≥ 私立（文系）。それぞれ同じ性質
    assert.deepEqual(L.kids.map((k) => k.univ), ['none', 'kokuritsu', 'bun', 'ri']);
    for (const k of L.kids) {
      const raw2 = Object.assign({}, raw, { kids: raw.kids.map((c) => Object.assign({}, c, { univ: k.univ })) });
      assert.equal(negAt(raw2, r.ctx, k.limit.amount), null);
      assert.notEqual(negAt(raw2, r.ctx, Math.round((k.limit.amount + 0.1) * 10) / 10), null);
    }
    assert.ok(L.kids[0].limit.amount >= L.kids[1].limit.amount && L.kids[1].limit.amount >= L.kids[2].limit.amount);
    // 支出 +10% の前提での上限: 住まいのほかの支出が 1 割多い前提で 0 を切らず、0.1 万円上げると切る。入力どおりの上限より低い（D1872）
    const E = L.exp10;
    const d = Calc.normalizeInput(raw, Y);
    const neg10 = (a) => Calc.summarize(Calc.simulate(Calc.withHousing(d, a), r.ctx, { expenseMul: 1.1, housingMul: 1 }), d).negAge;
    assert.equal(neg10(E.amount), null);
    assert.notEqual(neg10(Math.round((E.amount + 0.1) * 10) / 10), null);
    assert.ok(E.amount < L.amount);
  }
});

test('上限: 原点の世帯は 月 13.5 万円（今の 12 万円との差 1.5 万円）', needSeido, () => {
  const L = Calc.run(GENTEN(), deps(), Y).limit;
  assert.equal(L.current, 12);
  assert.equal(L.amount, 13.5);
});

test('上限: 住まいの額が 0 でも 0 を切る世帯は上限を出さず、何歳で切るかを返す', needSeido, () => {
  const L = Calc.run({ age: 60, income: 0, housing: { type: 'rent', rent: 5 } }, deps(), Y).limit;
  assert.equal(L.amount, null);
  assert.equal(L.rows, null);
  assert.equal(typeof L.zero.negAge, 'number');
});

test('上限: 探す上（1,000 万円）でも 0 を切らなければ capped', () => {
  const d = Calc.normalizeInput(zeroInput({ savings: 1000, housing: { type: 'own', loan: 5, loanYears: 0 } }), Y);
  const L = Calc.housingLimit(d, ZERO_CTX);
  assert.equal(L.capped, true);
  assert.equal(L.amount, Calc.HOUSING_MAX);
});

test('物価の上昇率は支出と給料・年金に掛け、持ち家の返済には掛けない（D1864）', () => {
  const ctx = Object.assign({}, ZERO_CTX, { takeHomeSelf: Array(80).fill(1), pensionSelf: 1000000 });
  const d = Calc.normalizeInput(zeroInput({ income: 100, inflation: 2, retireAge: 40, pension: { self: 100, start: 60 }, housing: { type: 'own', loan: 10, loanYears: 50 } }), Y);
  const rows = Calc.simulate(d, ctx);
  const f = (t) => Math.pow(1.02, t);
  assert.equal(rows[5].work, Math.round(1000000 * f(5)));          // 35 歳: 給料に物価
  assert.equal(rows[35].pension, Math.round(1000000 * f(35)));     // 65 歳: 年金に物価
  assert.equal(rows[5].parts.loan, 1200000);                         // 返済は契約の額のまま
});

test('退職金にも物価の上昇率を掛ける（D1872）', () => {
  const d = Calc.normalizeInput(zeroInput({ inflation: 2, retireAge: 60, severance: 1000 }), Y);
  const rows = Calc.simulate(d, ZERO_CTX);
  const x = rows.find((r) => r.age === 60);
  assert.equal(x.severance, Math.round(10000000 * Math.pow(1.02, x.age - d.age)));
});

test('支出 +10% の上限では、住まいの額（家賃・更新料・返済）に 1.1 を掛けない（D1872）', () => {
  const rent = Calc.normalizeInput(zeroInput({ housing: { type: 'rent', rent: 10, renewal: 1 }, living: 20 }), Y);
  const a = Calc.simulate(rent, ZERO_CTX, { expenseMul: 1.1, housingMul: 1 });
  assert.equal(a[0].parts.housing, 1200000);
  assert.equal(a[1].parts.housing, 1300000);
  assert.equal(a[0].parts.living, Math.round(2400000 * 1.1));
  const own = Calc.normalizeInput(zeroInput({ housing: { type: 'own', loan: 10, loanYears: 30, ownCost: 20 } }), Y);
  const b = Calc.simulate(own, ZERO_CTX, { expenseMul: 1.1, housingMul: 1 });
  assert.equal(b[0].parts.loan, 1200000);
  assert.equal(b[0].parts.housing, Math.round(200000 * 1.1));   // 固定資産税と修繕はほかの支出と同じ
  // 支出 +10% の筋書き（住まいも含めた 1 割増し）は今のまま
  assert.equal(Calc.simulate(own, ZERO_CTX, { expenseMul: 1.1 })[0].parts.loan, 1320000);
});

test('例の世帯（EXAMPLE）は原点の世帯で、必須の欄の placeholder と同じ値。持ち家に切り替えた時の返済の例も持つ', () => {
  const E = C.EXAMPLE;
  assert.deepEqual(GENTEN({ kidsText: '2020、2023', housing: { type: 'rent', rent: 12, loan: 9, loanYears: 25 } }), E);
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const ph = (id) => (html.match(new RegExp('id="' + id + '"[^>]*placeholder="例：([^"]*)"')) || [])[1];
  assert.equal(ph('age'), String(E.age));
  assert.equal(ph('income'), String(E.income));
  assert.equal(ph('spouse-income'), String(E.spouse.income));
  assert.equal(ph('kids'), E.kidsText);
  assert.equal(ph('rent'), String(E.housing.rent));
});

// --- 上限が出ない時の前提（Q-2334）: 1 年目の生活費と昇給率の値、それを変える欄へのリンク。main.js の renderPremises を取り出して走らせる ---
const pageHtml = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
const cut = (name) => {
  const i = mainSrc.indexOf('  function ' + name + '(');
  assert.ok(i >= 0, name + ' が main.js に無い');
  const one = mainSrc.slice(i, mainSrc.indexOf('\n', i));
  return one.endsWith('}') ? one : mainSrc.slice(i, mainSrc.indexOf('\n  }\n', i) + 4);
};
function premises(over) {
  const res = Calc.run(Object.assign({
    age: '35', income: '550', spouse: { has: true, income: '' }, savings: '400',
    kids: [2022, 2025].map((birth) => ({ birth, school: 'pub', univ: 'bun' })), housing: { type: 'rent', rent: '11' },
  }, over), deps(), Y), els = {};
  const $ = (id) => els[id] || (els[id] = { textContent: '' });
  new Function('$', 'd', 'first', cut('manN') + cut('renderPremises') + 'renderPremises(d, first);')($, res.input, res.scenarios[0].rows[0]);
  return { res, text: Object.fromEntries(Object.entries(els).map(([k, v]) => [k, v.textContent])) };
}

test('片働き・子 2 人・家賃 0 円でも 0 を切る世帯: 生活費は2 人以上の世帯の平均、昇給は見ていない', needSeido, () => {
  const { res, text } = premises({});
  assert.equal(res.limit.amount, null);
  assert.equal(res.limit.zero.negAge, 53);
  assert.deepEqual(text, { 'pre-living': '月26.4万円', 'short-living': '月26.4万円', 'pre-raise': '0%' });
});

test('生活費と昇給率を入れた人には、入れた値を出す', needSeido, () => {
  const { text } = premises({ living: '22', raise: '1' });
  assert.deepEqual(text, { 'pre-living': '月22万円', 'short-living': '月22万円', 'pre-raise': '1%' });
});

test('答えの面の中に在り、上限が出る時は隠れる。リンクの先の欄は折りたたみの中に在る', () => {
  const face = pageHtml.slice(pageHtml.indexOf('id="result-card"'), pageHtml.indexOf('id="req"'));
  assert.match(face, /<p [^>]*id="premises"[^>]* hidden>/);
  assert.match(mainSrc, /\$\('premises'\)\.hidden = !ok \|\| lim;/);
  const box = pageHtml.slice(pageHtml.indexOf('id="premises"'), pageHtml.indexOf('</p>', pageHtml.indexOf('id="premises"')));
  const to = [...box.matchAll(/href="#([\w-]+)"/g)].map((m) => m[1]);
  assert.deepEqual(to, ['living', 'raise']);
  for (const [id, opt] of [['living', 'opt-living'], ['raise', 'opt-money']]) {
    const d = pageHtml.slice(pageHtml.indexOf('id="' + opt + '"'), pageHtml.indexOf('</details>', pageHtml.indexOf('id="' + opt + '"')));
    assert.ok(d.includes('id="' + id + '"'), id);
    assert.match(d, /<summary>[\s\S]*?<span class="opt-state">/);
  }
});
