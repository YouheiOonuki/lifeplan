// ===========================
// ライフプラン 簡易シミュレーション — 画面の制御
// 計算は calc.js（純粋関数）、既定値は constants.js、手取り・税の計算は seido-keisan の lib（index.html で読む）
// ===========================
(function () {
  'use strict';

  // --- ブラウザへの保存（キーは必ず "lifeplan_" で始める。全ツールが同じオリジンで localStorage を共有しているため） ---
  var KEY_PREFIX = 'lifeplan_';
  var store = {
    get: function (name, fallback) {
      try {
        var v = localStorage.getItem(KEY_PREFIX + name);
        return v === null ? fallback : JSON.parse(v);
      } catch (e) { return fallback; }
    },
    set: function (name, value) {
      try { localStorage.setItem(KEY_PREFIX + name, JSON.stringify(value)); } catch (e) { /* 保存できなくても続ける */ }
    },
  };

  // --- 共有 URL（入力は "#" 以降。サーバーとアクセス解析には届かない） ---
  function toShareHash(state) { return '#s=' + encodeURIComponent(JSON.stringify(state)); }
  function fromShareHash(hash) {
    var m = /^#s=(.+)$/.exec(hash || '');
    if (!m) return null;
    try { return JSON.parse(decodeURIComponent(m[1])); } catch (e) { return null; }
  }

  var Calc = window.Calc;
  var RANGE = window.Constants.RANGE;   // 入力が受ける範囲（constants.js の 1 か所。Q-432）
  var THIS_YEAR = new Date().getFullYear();
  var $ = function (id) { return document.getElementById(id); };
  var deps = {
    TakeHome: window.TakeHome, TakeHomeValues: window.TakeHomeValues, Nenmatsu: window.Nenmatsu, TaxValues: window.TaxValues,
    Juminzei: window.Juminzei, JuminzeiValues: window.JuminzeiValues, Ikukyu: window.Ikukyu, KuriageValues: window.KuriageValues, Sokusan: window.Sokusan,
  };
  var depsOk = Object.keys(deps).every(function (k) { return !!deps[k]; });

  function radio(name) { var e = document.querySelector('input[name="' + name + '"]:checked'); return e ? e.value : ''; }
  function setRadio(name, v) { document.querySelectorAll('input[name="' + name + '"]').forEach(function (e) { e.checked = e.value === v; }); }
  function val(id) { return $(id).value; }

  // 子の生まれた年: 「2020、2023」「2020,2023」「2020 2023」を受け付ける
  function parseKids(text) {
    return String(text || '').split(/[、,，\s]+/).map(function (s) { return s.replace(/[^\d]/g, ''); })
      .filter(function (s) { return /^\d{4}$/.test(s); }).slice(0, RANGE.kids).map(Number);
  }

  // --- 例のままの欄（SCREEN.md 1.1「v3 の頁」）: 必須の欄は、人が触るまで Constants.EXAMPLE の値で答えを出し、保存しない ---
  // キー → [保存する形の中の場所, 印を付ける要素の id]
  var EX = {
    age: [['age'], 'age'], income: [['income'], 'income'],
    house: [['housing', 'type'], 'house-seg'], rent: [['housing', 'rent'], 'rent'],
    loan: [['housing', 'loan'], 'loan'], loanYears: [['housing', 'loanYears'], 'loan-years'],
    spouse: [['spouse', 'has'], 'spouse-seg'], spouseIncome: [['spouse', 'income'], 'spouse-income'],
    kids: [['kidsText'], 'kids'],
  };
  function pick(o, path) { return path.reduce(function (x, k) { return x === undefined || x === null ? undefined : x[k]; }, o); }
  // 必須の額と年が全部空の入力（保存・リンク・ファイル）は、まだ何も入れていない人として扱う
  function blank(st) { return ['age', 'income', 'kids', 'rent', 'loan'].every(function (k) { return String(pick(st, EX[k][0]) || '').trim() === ''; }) && !(st && st.kids && st.kids.length); }
  function untouched(raw) {
    var o = {}, none = !raw || blank(raw);
    Object.keys(EX).forEach(function (k) { if (none || (pick(raw, EX[k][0]) === undefined && !(k === 'kids' && raw.kids))) o[k] = true; });
    return o;
  }
  // 例のままの欄に、例の値を入れた形
  function filled(raw, ex, E) {
    var r = JSON.parse(JSON.stringify(raw || {}));
    r.spouse = r.spouse || {}; r.housing = r.housing || {};
    Object.keys(ex).forEach(function (k) {
      var p = EX[k][0];
      if (p.length > 1) r[p[0]][p[1]] = E[p[0]][p[1]]; else r[p[0]] = E[p[0]];
    });
    if (ex.kids) r.kids = E.kids;
    return r;
  }
  // 端末に保存する形: 例のままの欄を除く
  function draftOf(st, ex) {
    var r = JSON.parse(JSON.stringify(st));
    Object.keys(ex).forEach(function (k) { var p = EX[k][0]; if (p.length > 1) delete r[p[0]][p[1]]; else delete r[p[0]]; });
    if (ex.kids) delete r.kids;
    return r;
  }
  var ex = {};
  function touch(k) { delete ex[k]; }

  var kidOpts = [];       // 子ごとの進路（生まれた年の並びと同じ順）
  var specials = [];      // 特別費 [{year, amount}]（文字列のまま持つ）

  // --- 画面の今の入力（保存・共有・書き出しはこの形） ---
  function current() {
    var births = parseKids(val('kids'));
    return {
      age: val('age'), income: val('income'),
      spouse: { has: radio('spouse') === 'yes', income: val('spouse-income'), age: val('spouse-age') },
      kidsText: val('kids'),
      kids: births.map(function (b, i) { var o = kidOpts[i] || {}; return { birth: b, school: o.school || 'pub', univ: o.univ || 'none', away: !!o.away }; }),
      housing: { type: radio('house') || 'rent', rent: val('rent'), loan: val('loan'), loanYears: val('loan-years'), ownCost: val('own-cost'), renewal: val('renewal') },
      retireAge: val('retire-age'), severance: val('severance'),
      pension: { self: val('p-self'), spouse: val('p-spouse'), start: val('p-start'), joinAge: val('join-age'), netRate: val('p-net') },
      living: val('living'), medical: val('medical'), kubun: val('kubun'),
      kaigo: { amount: val('kaigo'), from: val('kaigo-from') },
      car: val('car'), insurance: val('insurance'),
      specials: specials.slice(),
      savings: val('savings'), rate: val('rate'), inflation: val('inflation'), raise: val('raise'), endAge: val('end-age'),
    };
  }

  // 保存データ・共有リンク・ファイルの中身を画面に戻す（中身はそのまま信じず、文字列として長さを切る）
  function s(v, n) { return v === undefined || v === null ? '' : String(v).slice(0, n || 12); }
  function apply(raw) {
    var r = raw && typeof raw === 'object' ? raw : {};
    var sp = r.spouse || {}, h = r.housing || {}, pe = r.pension || {}, k = r.kaigo || {};
    $('age').value = s(r.age); $('income').value = s(r.income);
    setRadio('spouse', sp.has ? 'yes' : 'no');
    $('spouse-income').value = s(sp.income); $('spouse-age').value = s(sp.age);
    $('kids').value = s(r.kidsText !== undefined ? r.kidsText : (Array.isArray(r.kids) ? r.kids.map(function (c) { return c && c.birth; }).join('、') : ''), 60);
    kidOpts = (Array.isArray(r.kids) ? r.kids : []).slice(0, RANGE.kids).map(function (c) {
      c = c && typeof c === 'object' ? c : {};
      return { school: ['pub', 'hi', 'jr', 'pri'].indexOf(c.school) >= 0 ? c.school : 'pub', univ: ['none', 'kokuritsu', 'bun', 'ri'].indexOf(c.univ) >= 0 ? c.univ : 'none', away: !!c.away };
    });
    setRadio('house', h.type === 'own' ? 'own' : 'rent');
    $('rent').value = s(h.rent); $('loan').value = s(h.loan); $('loan-years').value = s(h.loanYears);
    $('own-cost').value = s(h.ownCost); $('renewal').value = s(h.renewal);
    $('retire-age').value = s(r.retireAge); $('severance').value = s(r.severance);
    $('p-self').value = s(pe.self); $('p-spouse').value = s(pe.spouse); $('p-start').value = s(pe.start);
    $('join-age').value = s(pe.joinAge); $('p-net').value = s(pe.netRate);
    $('living').value = s(r.living); $('medical').value = s(r.medical);
    $('kubun').value = ['ippan', 'ichitei', 'genekinami'].indexOf(r.kubun) >= 0 ? r.kubun : 'ippan';
    $('kaigo').value = s(k.amount); $('kaigo-from').value = s(k.from);
    $('car').value = s(r.car); $('insurance').value = s(r.insurance);
    specials = (Array.isArray(r.specials) ? r.specials : []).slice(0, RANGE.specials).map(function (x) { x = x || {}; return { year: s(x.year, 4), amount: s(x.amount) }; });
    $('savings').value = s(r.savings); $('rate').value = s(r.rate); $('inflation').value = s(r.inflation); $('raise').value = s(r.raise);
    $('end-age').value = [].some.call($('end-age').options, function (o) { return o.value === String(r.endAge); }) ? String(r.endAge) : '100';   // 選べる年齢は index.html の選択肢の 1 か所
    renderKidRows(); renderSpecials(); toggles();
  }

  // --- 子ごとの進路の行 ---
  var SCHOOL_L = { pub: 'すべて公立', hi: '高校だけ私立', jr: '中学から私立', pri: 'すべて私立' };
  var UNIV_L = { none: '大学なし', kokuritsu: '国立大学', bun: '私立大学（文系）', ri: '私立大学（理系）' };
  function opt(map, v) { return Object.keys(map).map(function (k) { return '<option value="' + k + '"' + (k === v ? ' selected' : '') + '>' + map[k] + '</option>'; }).join(''); }
  function renderKidRows() {
    var births = parseKids(val('kids'));
    var box = $('kid-rows');
    box.innerHTML = births.map(function (b, i) {
      var o = kidOpts[i] || (kidOpts[i] = { school: 'pub', univ: 'none', away: false });
      return '<fieldset class="kid"><legend>' + (i + 1) + ' 人目（' + b + ' 年生まれ）</legend>' +
        '<div class="row2"><div class="field"><label for="k-s' + i + '">幼稚園〜高校</label><select id="k-s' + i + '" data-k="' + i + '" data-f="school">' + opt(SCHOOL_L, o.school) + '</select></div>' +
        '<div class="field"><label for="k-u' + i + '">大学</label><select id="k-u' + i + '" data-k="' + i + '" data-f="univ">' + opt(UNIV_L, o.univ) + '</select></div></div>' +
        '<label class="check"><input type="checkbox" id="k-a' + i + '" data-k="' + i + '" data-f="away"' + (o.away ? ' checked' : '') + '> 大学は自宅の外から通う（仕送り）</label></fieldset>';
    }).join('');
    $('kid-none').hidden = births.length > 0;
    kidsUniv(births.length);
  }
  // 生まれた年の欄の隣の選び: 子全員の大学を 1 回で替える（Q-2204）。子ごとに違う間は「子ごと」を出す。子がいない間は押せない
  function kidsUniv(n) {
    var sel = $('kids-univ'), us = kidOpts.slice(0, n).map(function (o) { return o.univ; });
    var mix = us.some(function (u) { return u !== us[0]; });
    sel.disabled = n === 0;
    sel.querySelector('option[value="mix"]').hidden = !mix;
    sel.value = n === 0 ? 'none' : mix ? 'mix' : us[0];
  }
  $('kids-univ').addEventListener('change', function (e) {
    e.stopPropagation();   // 下の form の change で二度計算しない
    var n = parseKids(val('kids')).length, v = this.value;
    if (!UNIV_L[v]) return;
    touch('kids');
    for (var i = 0; i < n; i++) (kidOpts[i] || (kidOpts[i] = { school: 'pub', univ: 'none', away: false })).univ = v;
    fromShare = false;
    renderKidRows();
    schedule();
  });
  $('kid-rows').addEventListener('change', function (e) {
    var t = e.target, i = Number(t.getAttribute('data-k')), f = t.getAttribute('data-f');
    if (!f || !kidOpts[i]) return;
    touch('kids');
    kidOpts[i][f] = f === 'away' ? t.checked : t.value;
    if (f === 'univ') kidsUniv(parseKids(val('kids')).length);
    schedule();
  });

  // --- 特別費の行（年と額。何件でも） ---
  // 共有リンクから来た値を属性に入れるので、引用符を外す（K191 段 3 F6）
  function attr(v) { return String(v == null ? '' : v).replace(/[&"<>]/g, function (c) { return { '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' }[c]; }); }
  function renderSpecials() {
    $('special-rows').innerHTML = specials.map(function (x, i) {
      return '<div class="row2 special"><div class="field"><label for="sp-y' + i + '">年（西暦）</label><input type="number" id="sp-y' + i + '" inputmode="numeric" data-i="' + i + '" data-f="year" value="' + attr(x.year) + '" placeholder="例：' + (THIS_YEAR + 5) + '"></div>' +
        '<div class="field"><label for="sp-a' + i + '">額（万円）</label><input type="number" id="sp-a' + i + '" inputmode="decimal" step="0.1" data-i="' + i + '" data-f="amount" value="' + attr(x.amount) + '" placeholder="例：200"></div>' +
        '<button type="button" class="btn sp-del" data-del="' + i + '" aria-label="' + (i + 1) + ' 件目を削除">削除</button></div>';
    }).join('');
  }
  $('special-add').addEventListener('click', function () {
    specials.push({ year: '', amount: '' });
    renderSpecials();
    var n = specials.length - 1;
    $('sp-y' + n).focus();
  });
  $('special-rows').addEventListener('input', function (e) {
    var t = e.target, i = Number(t.getAttribute('data-i')), f = t.getAttribute('data-f');
    if (!f || !specials[i]) return;
    specials[i][f] = t.value.slice(0, 12);
    schedule();
  });
  $('special-rows').addEventListener('click', function (e) {
    var b = e.target.closest('[data-del]');
    if (!b) return;
    specials.splice(Number(b.getAttribute('data-del')), 1);
    renderSpecials(); schedule();
  });

  function toggles() {
    var sp = radio('spouse') === 'yes', own = radio('house') === 'own';
    $('f-spouse-income').hidden = !sp; $('f-spouse-age').hidden = !sp;
    $('f-rent').hidden = own; $('f-own').hidden = !own;
    $('opt-house').hidden = own;   // 更新料は賃貸だけ
  }

  // --- 表示 ---
  function man(yen) { return (Math.round(yen / 10000) || 0).toLocaleString('ja-JP'); }   // || 0: 0 をわずかに切る額を「-0」と書かない
  function manYen(yen) { return man(yen) + ' 万円'; }
  var V3 = window.ScreenV3;
  var bar = window.YorozuScreen.fixedBar({ bar: 'fixbar', watch: 'result-main', jump: 'result-card', text: 'fixbar-text' });
  var last = null;

  // 折れ線の枠と目盛りは retire-mark.js の frame（退職の年齢の印と同じ目盛りを使う）。mk = 印の位置（無ければ null）
  // 折れ線は 2 本: 今入れた額（実線）と、上限の額（破線）。上限が無い世帯は 1 本（Q-2213）
  function chartRes(res) {
    var sc = [res.scenarios[0]];
    if (res.limit.rows) sc.push({ key: 'limit', rows: res.limit.rows, summary: res.limit.summary });
    return { input: res.input, scenarios: sc };
  }
  function chartSvg(res, f, mk) {
    var sc = res.scenarios, rows0 = sc[0].rows;
    var W = f.W, H = f.H, L = f.L, R = f.R, T = f.T, B = f.B, lo = f.lo, hi = f.hi, a0 = f.a0, a1 = f.a1, X = f.x, Yp = f.y;
    var out = ['<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="貯蓄残高の推移（年齢ごと）" class="chart-svg">'];
    // 目盛り（縦: 4 本、横: 10 歳ごと）
    var step = niceStep((hi - lo) / 4);
    for (var v = Math.ceil(lo / step) * step; v <= hi; v += step) {
      out.push('<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Yp(v).toFixed(1) + '" y2="' + Yp(v).toFixed(1) + '" class="grid"/>');
      out.push('<text x="' + (L - 6) + '" y="' + (Yp(v) + 4).toFixed(1) + '" class="tick" text-anchor="end">' + man(v) + '</text>');
    }
    for (var g = Math.ceil(a0 / 10) * 10; g <= a1; g += 10) {
      out.push('<text x="' + X(g).toFixed(1) + '" y="' + (H - B + 18) + '" class="tick" text-anchor="middle">' + g + '歳</text>');
    }
    out.push('<text x="' + (L - 6) + '" y="' + (T - 12) + '" class="tick" text-anchor="end">万円</text>');
    out.push('<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Yp(0).toFixed(1) + '" y2="' + Yp(0).toFixed(1) + '" class="zero"/>');
    // 線は枠の上下で切る（印を動かしている間は枠を止めるので、線が枠を超えることがある。Q-610）
    out.push('<clipPath id="chart-clip"><rect x="0" y="' + T + '" width="' + W + '" height="' + (H - T - B) + '"/></clipPath><g clip-path="url(#chart-clip)">');
    var cls = ['l-base', 'l-exp'];
    for (var i = sc.length - 1; i >= 0; i--) {
      var pts = sc[i].rows.map(function (r) { return X(r.age).toFixed(1) + ',' + Yp(r.balance).toFixed(1); }).join(' ');
      out.push('<polyline points="' + pts + '" class="' + cls[i] + '"/>');
    }
    // 入力どおりの線で、残高が 0 を切った年を赤で
    rows0.forEach(function (r, j) {
      if (r.balance < 0 && j > 0) {
        var p = rows0[j - 1];
        out.push('<line x1="' + X(p.age).toFixed(1) + '" y1="' + Yp(p.balance).toFixed(1) + '" x2="' + X(r.age).toFixed(1) + '" y2="' + Yp(r.balance).toFixed(1) + '" class="l-neg"/>');
      }
    });
    out.push('</g>');
    var n = sc[0].summary.negAge;
    if (n !== null) out.push('<circle cx="' + X(n).toFixed(1) + '" cy="' + Yp(0).toFixed(1) + '" r="5" class="dot-neg"/>');
    if (mk) out.push('<line x1="' + mk.x.toFixed(1) + '" x2="' + mk.x.toFixed(1) + '" y1="' + T + '" y2="' + (H - B) + '" class="retire-line"/>');
    out.push('</svg>');
    return out.join('');
  }
  function niceStep(x) {
    var p = Math.pow(10, Math.floor(Math.log10(Math.max(x, 1))));
    var m = x / p;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
  }

  // --- 折れ線の上の印: 退職の年齢（Q-429。丸、← → で 1 歳・Shift と ← → で 5 歳）と、年金を受け取り始める年齢（Q-579。ひし形、← → で 1 歳） ---
  // 印を左右に引く・← → で、その欄を 1 歳ずつ変え、結果は今と同じ道（update）で出し直す。
  // 範囲は欄の min・max（属性から取る）と今の年齢。欄が空なら計算が使っている既定の年齢に印を出し、動かした時にはじめて欄に入れる
  var RM = window.RetireMark;
  var GAP = 8;           // 2 つの印の押す所の間（px）。これより寄る年齢では、押す所を上（退職）と下（年金）に離す（Q-579）
  var slow = false;      // 1 回の計算と描き直しが 50 ms を超えたら、引いている間は計算せず、指を離した時だけ計算する
  var hold = null;       // 印（2 つとも）にフォーカスが在る間と引いている間は、この枠と目盛りのまま描く（軸の端を変えない。Q-579・Q-610）
  var marks = {
    retire: {
      btn: $('retire-mark'), input: $('retire-age'), shift: true, tail: 'で退職', view: null,   // view = 直近の { f: 枠と目盛り, r: 動かせる範囲 }（引くときに使う）
      age: function (d) { return d.retireAge; },
      show: function (at, age, f) {
        var btn = this.btn, x = f.x(Math.min(at, f.a1));
        btn.style.left = (x / f.W * 100) + '%';
        btn.dataset.age = at;
        btn.setAttribute('aria-label', '退職の年齢 ' + age + ' 歳');
        ageLabel(this, age, x, f);
      },
    },
    pension: {
      btn: $('pension-mark'), input: $('p-start'), shift: false, tail: 'から年金', view: null,
      name: document.querySelector('label[for="p-start"]').textContent.trim(),   // 印の名前は欄のラベルの字から
      age: function (d) { return d.pension.start; },
      show: function (at, age, f) {
        var btn = this.btn, x = f.x(Math.min(at, f.a1));
        btn.style.left = (x / f.W * 100) + '%';
        btn.dataset.age = at;
        btn.setAttribute('aria-label', this.name + ' ' + age + ' 歳');
        ageLabel(this, age, x, f);
      },
    },
  };
  // 印のそばの年齢の字（Q-591）: 「65歳」。数は印が今 指している年齢（欄の値、空なら計算が使っている年齢）。aria-valuetext も同じ字。
  // 図の左右の端では、字を図の中へ寄せる（左は目盛りの字に掛からない縦の軸まで、右は図の箱の右端まで）
  function scaleOf(f) { return $('chart').querySelector('svg').getBoundingClientRect().width / f.W; }
  function ageLabel(m, age, x, f) {
    var lab = m.btn.querySelector('.retire-mark-label'), s = scaleOf(f), text = RM.ageText(age);
    lab.textContent = text + m.tail;
    m.btn.setAttribute('aria-valuetext', text);
    lab.style.setProperty('--dx', RM.labelShift(x * s, lab.offsetWidth / 2, f.L * s, f.W * s) + 'px');
  }
  // 退職の字は、縦の点線の上の端に（y = 押す所の中心）
  function retireLabel(y, f) {
    var btn = marks.retire.btn;
    btn.dataset.vside = 't';
    btn.style.setProperty('--up', (Math.min(f.H - f.B, Math.max(f.T, y)) - f.T) * scaleOf(f) + 'px');
  }
  // 年金の字は印の上。上に置くと図の箱の上へ出る時だけ、印の下に
  function labelSide(m, y, f) {
    var s = scaleOf(f), tap = m.btn.offsetHeight, lab = m.btn.querySelector('.retire-mark-label');
    m.btn.dataset.vside = Math.min(f.H - f.B, Math.max(f.T, y)) * s - (tap / 2 - 4) - lab.offsetHeight < 0 ? 'b' : 't';
  }
  function topOf(y, f) { return (Math.min(f.H - f.B, Math.max(f.T, y)) / f.H * 100) + '%'; }   // 枠を止めている間に線が枠を出ても、印は枠の中
  function renderChart(full) {
    var res = chartRes(full);
    var box = $('chart'), mR = marks.retire, mP = marks.pension;
    var f = hold || RM.frame(res, box.clientWidth);
    var r = RM.range(mR.input.min, mR.input.max, res.input.age);
    var mk = RM.place(res, f, r);   // 退職の年齢が図の外（今の年齢より前など）なら null。印を描かず、Tab にも止めない
    // 年金の印は、図の右端（何歳まで見るか）より先へは動かさない（動かすと印が消え、フォーカスが外れる）
    var pr = RM.range(mP.input.min, Math.min(Number(mP.input.max), f.a1), res.input.age);
    var pk = RM.place(res, f, pr, res.input.pension.start);
    var tmp = document.createElement('div');
    tmp.innerHTML = chartSvg(res, f, mk);
    var old = box.querySelector('svg');
    if (old) box.replaceChild(tmp.firstChild, old); else box.insertBefore(tmp.firstChild, box.firstChild);
    // 印の字の大きさ ＝ 目盛りの字の大きさ × 画面の倍率（12 px 未満にしない。Q-591）
    box.style.setProperty('--mark-fs', Math.max(12, parseFloat(getComputedStyle(box.querySelector('svg .tick')).fontSize) * scaleOf(f)) + 'px');
    mR.view = mk ? { f: f, r: r } : null;
    mP.view = pk ? { f: f, r: pr } : null;
    mR.btn.hidden = !mk;
    mP.btn.hidden = !pk;
    [mR, mP].forEach(function (m) { delete m.btn.dataset.split; m.btn.querySelector('.retire-mark-label').hidden = false; });
    if (mk) {
      mR.btn.style.top = topOf(mk.y, f);
      mR.show(mk.at, mk.age, f);
      retireLabel(mk.y, f);
    }
    if (pk) {
      mP.btn.style.top = topOf(pk.y, f);
      mP.show(pk.at, pk.age, f);
      labelSide(mP, pk.y, f);
    }
    if (mk && pk) apart(mk, pk, f);
  }
  // 2 つの印の押す所と年齢の字のどれかが GAP px 未満に寄るなら、押す所だけを上（退職）と下（年金）に離す。丸とひし形は線の上のまま（--dy で戻す）。
  // 字は退職を点線の上の端・年金を印の下に。同じ年齢なら字は 1 枚で、ひし形を丸の中に描く（Q-579・Q-591）
  function apart(mk, pk, f) {
    var bR = marks.retire.btn, bP = marks.pension.btn, svg = $('chart').querySelector('svg');
    var s = scaleOf(f), tap = bR.offsetWidth;
    var lR = bR.querySelector('.retire-mark-label'), lP = bP.querySelector('.retire-mark-label');
    function close(p, q) {
      var a = p.getBoundingClientRect(), b = q.getBoundingClientRect();
      return a.left < b.right + GAP && b.left < a.right + GAP && a.top < b.bottom + GAP && b.top < a.bottom + GAP;
    }
    var hit = RM.near(mk, pk, s, tap, GAP) || [bR, lR].some(function (p) { return [bP, lP].some(function (q) { return close(p, q); }); });
    if (!hit) return;
    var st = RM.stack(mk, pk, s, tap, GAP, { top: tap / 2 / s, bottom: svg.getBoundingClientRect().height / s - tap / 2 / s });
    var same = mk.age === pk.age;
    [[bR, st.top, mk.y, 't'], [bP, st.bottom, pk.y, 'b']].forEach(function (r) {
      r[0].style.top = (r[1] / f.H * 100) + '%';
      r[0].style.setProperty('--dy', (Math.min(f.H - f.B, Math.max(f.T, r[2])) - r[1]) * s + 'px');
      r[0].dataset.split = same ? 'same' : 'near';
      r[0].dataset.vside = r[3];
    });
    retireLabel(st.top, f);
    lP.hidden = same;
  }
  function runNow() {
    clearTimeout(timer);
    var t0 = performance.now();
    update();
    slow = performance.now() - t0 > 50;
  }
  // 印の欄を age にする。欄が空のまま既定と同じ年齢なら、欄に入れない（動いていない）
  function setAge(m, age, compute) {
    var el = m.input;
    if (el.value === String(age)) return;
    if (el.value === '' && last && last.input && m.age(last.input) === age) return;
    el.value = age;
    fromShare = false;
    if (compute) runNow();
  }
  function bindMark(m) {
    var btn = m.btn, drag = null;
    btn.addEventListener('keydown', function (e) {
      var d = RM.keyStep(e.key, m.shift && e.shiftKey);
      if (!d || !m.view) return;
      e.preventDefault();
      var cur = Number(this.dataset.age), next = RM.clamp(cur + d, m.view.r);
      if (next !== cur) setAge(m, next, true);   // 範囲の端では動かない（欄にも入れない）
    });
    btn.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || !m.view) return;
      e.preventDefault();
      this.focus();
      this.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, f: m.view.f, r: m.view.r, rect: $('chart').querySelector('svg').getBoundingClientRect(), age: Number(this.dataset.age), moved: false };
    });
    btn.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var px = (e.clientX - drag.rect.left) / drag.rect.width * drag.f.W;
      var a = RM.clamp(RM.ageAtX(px, drag.f), drag.r);
      if (a === drag.age) return;
      drag.age = a; drag.moved = true;
      setAge(m, a, !slow);
      if (slow) m.show(a, a, drag.f);   // 計算は指を離した時。印だけ指の下に付いてくる
    });
    function up(e) {
      if (!drag || e.pointerId !== drag.id) return;
      var moved = drag.moved;
      drag = null;
      if (slow && moved) runNow();
    }
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    // フォーカスが在る間（引いている間を含む。pointerdown で focus する）は枠と目盛りを止め、外れたら今の結果で描き直す（Q-579・Q-610）
    btn.addEventListener('focus', function () { if (m.view) hold = m.view.f; });
    btn.addEventListener('blur', function () {
      hold = null;
      if (last && last.ready) renderChart(last);
    });
  }
  bindMark(marks.retire);
  bindMark(marks.pension);

  // 上限の字: 「月 13.5 万円」
  function manM(v) { return '月 ' + manN(v) + ' 万円'; }
  function manN(v) { return Number(v).toLocaleString('ja-JP', { maximumFractionDigits: 1 }); }
  function signed(v) { var r = Math.round(v * 10) / 10; return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r).toLocaleString('ja-JP', { maximumFractionDigits: 1 }) + ' 万円'; }
  function tight(t) { return t.replace(/ /g, ''); }   // 答えの面の字は、数と単位の間を空けない
  function limText(l) { return l.amount === null ? 'なし' : (l.capped ? manM(l.amount) + ' 以上' : manM(l.amount)); }
  var UNIV_ROW = { none: '大学なし', kokuritsu: '国立大学', bun: '私立大学（文系）', ri: '私立大学（理系）' };

  // 家計調査の表は人数別でなく、単身か 2 人以上かと世帯主の年齢で分かれる（calc.js の livingMonthly と同じ分け方）
  function setai(persons) { return persons <= 1 ? '単身世帯' : '2 人以上の世帯'; }
  // 上限が出ない時に、答えのすぐ下へ出す前提（Q-2334）: 1 年目の生活費と昇給率。値の出どころは「前提」の一覧に
  function renderPremises(d, first) {
    $('pre-living').textContent = $('short-living').textContent = '月' + manN(first.parts.living / 12 / 10000) + '万円';
    $('pre-raise').textContent = d.raise + '%';
  }
  // 前提のリンク: 欄の在る折りたたみを開いて、その欄へ
  $('premises').querySelectorAll('a').forEach(function (a) {
    var field = $(a.getAttribute('href').slice(1));
    a.addEventListener('click', function (e) {
      e.preventDefault();
      field.closest('details').open = true;
      field.focus();
    });
  });

  // 答えの面の条件の 1 行。頭の「例:」は、全部が例なら「例:」、一部が例なら「一部は例:」（D2036）
  // 効きの大きい前提（貯蓄・子の進路）は、配偶者の年収より先に。course は子の進路の欄に見えている字
  // 条件の 1 行に名前の出ない欄のまとまり（ScreenV3.others）: 折りたたみごとに 1 つ。今の貯蓄は条件に、「何歳まで」は見出しに名前が出る
  var MORE = [['rate', 'inflation', 'raise'], ['retireAge', 'severance', 'pension'], ['spouse.age', 'kids'], ['living', 'medical', 'kubun', 'car', 'insurance', 'kaigo'], ['specials']];
  function others(d) {
    var base = Calc.normalizeInput({}, THIS_YEAR), own = d.housing.type === 'own';
    base.kids = d.kids.map(function (k) { return Object.assign({}, k, { school: 'pub', away: false }); });   // 大学は条件に名前が出る
    return V3.others(d, base, [[own ? 'housing.ownCost' : 'housing.renewal']].concat(MORE), function (x) {
      var r = Calc.run(x, deps, THIS_YEAR);
      if (!r.ready) return null;
      var F = face(r.input, r.scenarios[0].summary, r.limit, r.scenarios[0].rows);
      return [F.num, F.unit];
    });
  }
  function condText(d, course) {
    var h = d.housing, own = h.type === 'own', has = d.spouse.has;
    var keys = ['age', 'income', 'house', 'spouse', 'kids'].concat(own ? ['loan', 'loanYears'] : ['rent'], has ? ['spouseIncome'] : []);
    var on = keys.map(function (k) { return !!ex[k]; });
    var head = on.every(Boolean) ? '例:\u00a0' : on.some(Boolean) ? '一部は例:\u00a0' : '';
    return head + [d.age + '歳', '年収' + manN(d.income) + '万円',
      own ? '返済\u00a0月' + (h.loan > 0 ? manN(h.loan) + '万円' : '0円') + 'をあと' + h.loanYears + '年' : '家賃\u00a0月' + (h.rent > 0 ? manN(h.rent) + '万円' : '0円'),
      '貯蓄' + (d.savings ? manN(d.savings) + '万円' : '0円'),
      d.kids.length ? '子' + d.kids.length + '人\u2060（' + course + '）' : '子なし',
      has ? '配偶者の年収' + manN(d.spouse.income || 0) + '万円' : '配偶者なし'].join('・');
  }
  // 今の額のままで、残高がいちばん少ない年
  function lowest(rows) { return rows.reduce(function (a, r) { return r.balance < a.balance ? r : a; }); }
  // 答えの面の字。大きい数字は、100 歳（何歳まで見るか）で貯蓄をちょうど使い切る家賃・返済の月額。
  // 住まいの額が 0 円でもなくなる時は、その年齢。それが今の年齢なら、額が 0 円の時に 1 年目に足りない額
  // now は今の額のままならなくなる年齢か 1 年に足りない額（残る時は内訳の end）、next は支出が 1 割多い時の額、low は貯蓄がいちばん少なくなる年（始まりの年なら出さない）
  function face(d, sm, L, rows) {
    var rent = d.housing.type === 'rent', what = rent ? '家賃' : '返済', lim = L.amount !== null, keep = sm.negAge === null, low = lowest(rows);
    var first = rows[0], short = !lim && L.zero.negAge === d.age;
    var pre = '今の' + what + (L.current > 0 ? manN(L.current) + '万円' : '0円') + 'なら、', end = man(sm.last.balance);
    var zeroShort = short ? man(-(first.net + (rent ? first.parts.housing : first.parts.loan))) : null;   // 家賃は更新料も家賃の月数なので、住まいの額が全部 0 になる
    var x = L.exp10;
    return {
      tag: lim ? '固定資産税と修繕を含まない額' : '固定資産税と修繕は、計算に入れていない。',   // 持ち家でその欄が空の間だけ出す
      lead: !lim ? what + 'が0円でも、' + (short ? '1年目から足りない' : '貯蓄がなくなる年齢')
        : d.endAge + '歳まで貯蓄がもつ' + what + 'の目安、月',
      num: lim ? manN(L.amount) : short ? zeroShort : String(L.zero.negAge),
      unit: lim ? (L.capped ? '万円以上' : '万円') : short ? '万円/年' : '歳',
      now: keep || (!lim && !(L.current > 0)) ? null : short ? [pre, '1年に' + man(-first.net) + '万円', '足りない。'] : [pre, sm.negAge + '歳', 'で貯蓄がなくなる。'],
      next: !lim || x.capped ? null : x.amount === null ? [what + 'が0円', 'でも貯蓄がなくなる。'] : ['月' + manN(x.amount) + '万円', 'まで。'],
      end: keep ? [pre + d.endAge + '歳で', (end === '0' ? '1万円未満' : end + '万円') + '残る'] : null,
      low: keep && low.age !== first.age ? [low.age + '歳', man(low.balance) + '万円'] : null,
      short: short,
      bar: lim ? what + 'の目安 月' + manN(L.amount) + (L.capped ? '万円以上' : '万円') : what + 'が0円でも、' + (short ? '1年に' + zeroShort + '万円足りない' : L.zero.negAge + '歳で貯蓄がなくなる'),
    };
  }
  function missing() {
    var own = radio('house') === 'own';
    return [['age', '年齢'], ['income', '年収'], own ? ['loan', 'ローンの返済'] : ['rent', '家賃']]
      .filter(function (x) { return val(x[0]).trim() === ''; }).map(function (x) { return x[1]; });
  }

  function render(res) {
    var ok = res && res.ready, lim = ok && res.limit.amount !== null;
    $('chart-sec').hidden = $('scen-box').hidden = $('rows').hidden = !ok;
    document.querySelectorAll('.lim-row').forEach(function (e) { e.hidden = !lim; });
    $('premises').hidden = !ok || lim;
    $('premise-short').hidden = true;
    $('kid-lim-box').hidden = !ok || !res.limit.kids.length;
    $('csv').disabled = $('print').disabled = !ok;
    // 持ち家で固定資産税と修繕が空の間は、答えがそれを含まない額であることを数字の下に出す（Q-2204）
    $('result-tag').hidden = !ok || res.input.housing.type !== 'own' || String(val('own-cost')).trim() !== '';
    $('r-say').hidden = ok;
    if (!ok) {
      $('r-cond').textContent = '';
      $('r-lead').textContent = val('end-age') + '歳まで貯蓄がもつ' + (radio('house') === 'own' ? '返済' : '家賃') + 'の目安、月';
      V3.num('result', '—', '');
      $('now').hidden = $('next').hidden = true;
      var miss = missing();
      $('r-say').textContent = depsOk ? (miss.length ? miss.join('と') + 'を入れると出ます。' : '入力した値を確認してください。') : '計算に使うデータを読み込めませんでした。ページを開き直してください。';
      $('years').innerHTML = ''; $('basis').innerHTML = '<li>—</li>';
      bar.set('');
      return;
    }
    var d = res.input, base = res.scenarios[0], sm = base.summary, L = res.limit;
    var what = d.housing.type === 'rent' ? '家賃' : '返済';
    var F = face(d, sm, L, base.rows), course = $('kids-univ');
    $('r-cond').textContent = condText(d, course.value === 'mix' ? '進路は子どもごと' : course.options[course.selectedIndex].text) + others(d);
    $('r-lead').textContent = F.lead;
    $('result-tag').textContent = F.tag;
    V3.num('result', F.num, F.unit);
    $('now').hidden = !F.now;
    ['now-pre', 'now-val', 'now-post'].forEach(function (id, i) { $(id).textContent = F.now ? F.now[i] : ''; });
    $('next').hidden = !F.next;
    ['next-val', 'next-post'].forEach(function (id, i) { $(id).textContent = F.next ? F.next[i] : ''; });
    if (!lim) { $('premises').hidden = F.short; $('premise-short').hidden = !F.short; }
    // 内訳の頭: 残る額と、貯蓄がいちばん少なくなる年
    [['k-end', F.end], ['k-low', F.low && ['貯蓄がいちばん少ない' + F.low[0], F.low[1]]]].forEach(function (r) {
      $(r[0]).hidden = $(r[0] + '-l').hidden = !r[1];
      if (r[1]) { $(r[0] + '-l').textContent = r[1][0]; $(r[0]).textContent = r[1][1]; }
    });
    if (lim) {
      $('k-diff-l').textContent = '今の' + what + 'との差';
      $('k-diff').textContent = L.capped ? '—' : tight(signed(L.amount - L.current));
    } else renderPremises(d, base.rows[0]);
    $('k-60').hidden = $('k-60-l').hidden = !!F.low && F.low[0] === '60歳';   // 上の行と同じ値
    if (L.kids.length) {
      $('h-kid').innerHTML = '<span>子の大学ごとの</span><span>' + what + 'の目安</span>';
      $('kid-lim').innerHTML = '<thead><tr><th scope="col">大学</th><th scope="col">目安</th><th scope="col">今の額との差</th></tr></thead><tbody>' +
        L.kids.map(function (k) {
          var a = k.limit.amount;
          return '<tr><th scope="row">' + UNIV_ROW[k.univ] + '</th><td>' + limText(k.limit) + '</td><td>' + (a === null || k.limit.capped ? '—' : signed(a - L.current)) + '</td></tr>';
        }).join('') + '</tbody>';
    }
    $('k-60').textContent = d.age > 60 ? '—' : tight(manYen(sm.at60));
    $('k-edu').textContent = tight(manYen(sm.eduTotal));
    renderChart(res);
    $('legend').innerHTML = '<span class="lg lg-0">実線：今の' + what + ' ' + manM(L.current) + '</span>' +
      (L.rows ? '<span class="lg lg-1">破線：目安 ' + limText(L) + '</span>' : '') +
      (sm.negAge !== null ? '<span class="lg lg-neg">赤：貯蓄がマイナスの年</span>' : '');
    $('h-scen').textContent = res.scenarios.length > 2 ? '支出や利回りが変わった時' : '支出が増えた時';
    $('scen').innerHTML = '<thead><tr><th scope="col">前提</th><th scope="col">貯蓄が<wbr>なくなる年齢</th><th scope="col">60歳の貯蓄</th><th scope="col">' + d.endAge + '歳の貯蓄</th></tr></thead><tbody>' +
      res.scenarios.map(function (x) {
        var q = x.summary;
        return '<tr><th scope="row">' + x.label.replace(' ', '\u00a0') + '</th><td>' + (q.negAge === null ? 'なし' : q.negAge + ' 歳') + '</td><td>' + (d.age > 60 ? '—' : manYen(q.at60)) + '</td><td' + (q.last.balance < 0 ? ' class="neg"' : '') + '>' + manYen(q.last.balance) + '</td></tr>';
      }).join('') + '</tbody>';
    $('years').innerHTML = '<thead><tr><th scope="col">年</th><th scope="col">年齢</th><th scope="col">収入</th><th scope="col">支出</th><th scope="col">収支</th><th scope="col">年末の残高</th></tr></thead><tbody>' +
      base.rows.map(function (r) {
        return '<tr' + (r.balance < 0 ? ' class="neg"' : '') + '><td>' + r.year + '</td><td>' + r.age + '</td><td>' + man(r.income) + '</td><td>' + man(r.expense) + '</td><td>' + man(r.net) + '</td><td>' + man(r.balance) + '</td></tr>';
      }).join('') + '</tbody><tfoot><tr><td colspan="6">単位：万円（四捨五入）。くわしい内訳は CSV に。</td></tr></tfoot>';
    var th = res.takeHome, pn = res.pension, c = res.ctx;
    var pct1 = function (r) { return (r * 100).toFixed(1) + '%'; };
    // 所得金額調整控除で率の見える字が変わる人だけ、23 歳未満の子がいる年の率を添える
    var choseiRate = function (a, b) { return pct1(b.rate) !== pct1(a.rate) ? '、23 歳未満の子がいる年は ' + pct1(b.rate) : ''; };
    // 昇給を入れた人は、給与の 1 年目と最後の年の率
    var yearsRate = function (y) { return '1 年目（' + y[0].age + ' 歳）' + pct1(y[0].rate) + '、給与の最後の年（' + y[1].age + ' 歳）' + pct1(y[1].rate); };
    var li = [];
    li.push('入力: あなた ' + d.age + ' 歳・年収 ' + d.income + ' 万円' + (d.spouse.has ? '・配偶者あり（年収 ' + (d.spouse.income || 0) + ' 万円）' : '・配偶者なし') +
      '・子 ' + d.kids.length + ' 人・' + (d.housing.type === 'rent' ? '賃貸（家賃 月 ' + d.housing.rent + ' 万円）' : '持ち家（返済 月 ' + d.housing.loan + ' 万円・あと ' + d.housing.loanYears + ' 年）') +
      '・貯蓄 ' + (d.savings || 0) + ' 万円');
    li.push(th.selfYears ? 'あなたの手取り率 ' + yearsRate(th.selfYears) + '（制度の計算機の手取りの計算）' : 'あなたの手取り率 ' + (th.self.rate * 100).toFixed(1) + '%（年収 ' + manYen(th.self.gross) + ' のとき。制度の計算機の手取りの計算）' + choseiRate(th.self, th.selfChosei));
    if (d.spouse.has) li.push(th.spouseYears ? '配偶者の手取り率 ' + yearsRate(th.spouseYears) : '配偶者の手取り率 ' + (th.spouse.rate * 100).toFixed(1) + '%' + choseiRate(th.spouse, th.spouseChosei));
    li.push('あなたの年金 ' + manYen(c.pensionSelf) + '／年（' + d.pension.start + ' 歳から' + (d.pension.self === null ? '。基礎年金は満額、厚生年金は ' + pn.self.months + ' か月で概算' : '') + '）、手取り率 ' + (c.netRateSelf * 100).toFixed(1) + '%');
    if (d.spouse.has) li.push('配偶者の年金 ' + manYen(c.pensionSpouse) + '／年、手取り率 ' + (c.netRateSpouse * 100).toFixed(1) + '%');
    li.push('1 年目の生活費 ' + manYen(base.rows[0].parts.living) + '（' + (d.living === null ? '家計調査の平均から住まい・医療・教育を引いた額、' + setai(base.rows[0].persons) : '入力') + '）');
    li.push('1 年目の医療費 ' + manYen(base.rows[0].parts.medical) + '・住まい ' + manYen(base.rows[0].parts.housing + base.rows[0].parts.loan));
    li.push('利回り ' + d.rate + '%・物価の上昇率 ' + d.inflation + '%・昇給率 ' + d.raise + '%');
    li.push(Calc.checkedItem());
    $('basis').innerHTML = li.map(function (t) { return '<li>' + t + '</li>'; }).join('');
    bar.set(F.bar);
  }

  function summaries(d) {
    var y = window.YorozuScreen.detailsSummary;
    var kids = d.kids.length ? d.kids.map(function (k) { return SCHOOL_L[k.school] + '・' + UNIV_L[k.univ]; }) : ['子なし'];
    kids = kids.length > 1 && kids.every(function (t) { return t === kids[0]; }) ? kids[0] + '（全員）' : kids.join(' / ');
    y({
      'opt-money': '貯蓄 ' + (d.savings === null ? 0 : d.savings) + ' 万円・利回り\u00a0' + d.rate + '%' + (d.inflation ? '・物価\u00a0' + d.inflation + '%' : '') + (d.endAge !== 100 ? '・' + d.endAge + ' 歳まで' : ''),
      'opt-work': d.retireAge + ' 歳で退職' + (d.severance ? '・退職金 ' + d.severance + ' 万円' : '') + '・年金は' + (d.pension.self === null ? '概算' : '入力') + (d.pension.start !== 65 ? '（' + d.pension.start + ' 歳から）' : ''),
      'opt-family': kids,
      'opt-living': (d.living === null ? '家計調査の平均' : '生活費 月 ' + d.living + ' 万円') + (d.car ? '・車' : '') + (d.insurance ? '・保険' : '') + (d.kaigo.amount ? '・介護' : ''),
      'opt-house': d.housing.renewal + ' か月',
      'opt-special': d.specials.length ? d.specials.length + ' 件' : 'なし',
    });
  }

  function update() {
    timer = null;
    var state = current();
    Object.keys(EX).forEach(function (k) { V3.example(EX[k][1], !!ex[k]); });
    V3.example('kids-univ', !!ex.kids);   // 子の進路は、子の例と一緒に動く
    V3.sync();
    var res = depsOk ? Calc.run(state, deps, THIS_YEAR) : { ready: false, input: Calc.normalizeInput(state, THIS_YEAR) };
    last = res;
    render(res);
    summaries(res.input);
    // 共有リンクで開いた直後は、端末に残っている入力を上書きしない。触ったら保存する（K191 段 3 F4。loan-sim と同じ形）。開いただけの人には何も保存しない
    var draft = draftOf(state, ex);
    if (!fromShare && (saved || JSON.stringify(draft) !== opened)) { store.set('draft', draft); saved = true; }
    window.yzUsed?.();
  }
  var timer = null;
  function schedule() { if (timer) clearTimeout(timer); timer = setTimeout(update, 300); }

  var ID = { age: 'age', income: 'income', rent: 'rent', loan: 'loan', 'loan-years': 'loanYears', 'spouse-income': 'spouseIncome', kids: 'kids' };
  $('form').addEventListener('input', function (e) {
    if (ID[e.target.id]) touch(ID[e.target.id]);
    if (e.target.id === 'kids') renderKidRows();
    if (e.detail === 'slide' && !slow) { runNow(); return; }   // つまみは待たずに計算し直す
    if (e.target.closest('#kid-rows, #special-rows')) return;
    schedule();
  });
  $('form').addEventListener('change', function (e) {
    if (e.target.name === 'spouse' || e.target.name === 'house') { touch(e.target.name); toggles(); }
    if (e.target.closest('#kid-rows, #special-rows')) return;
    schedule();
  });

  // --- CSV と印刷 ---
  $('csv').addEventListener('click', function () {
    if (!last || !last.ready) return;
    var blob = new Blob(['﻿' + Calc.toCsv(last.scenarios[0].rows)], { type: 'text/csv' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    var t = new Date();
    a.download = 'lifeplan-' + t.getFullYear() + String(t.getMonth() + 1).padStart(2, '0') + String(t.getDate()).padStart(2, '0') + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  });
  $('print').addEventListener('click', function () { window.print(); });

  // --- 共有リンク・ファイルへの書き出し・読み込み（D31） ---
  var el = { backupMsg: $('backup-msg') };
  $('share').addEventListener('click', function () {
    var url = location.href.split('#')[0] + toShareHash(current());
    if (navigator.clipboard) navigator.clipboard.writeText(url).catch(function () {});
    history.replaceState(null, '', url);
    el.backupMsg.textContent = 'リンクをコピーしました。入力の内容がリンクの「#」より後ろに入ります。';
  });
  var TOOL = 'lifeplan';
  $('backup-export').addEventListener('click', function () {
    var blob = new Blob([JSON.stringify(Calc.buildBackup(TOOL, { draft: current() }), null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = Calc.backupFileName(TOOL);
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    el.backupMsg.textContent = 'ファイルに書き出しました。機種変更のときは、このファイルを新しい端末に移して「ファイルから読み込む」を押してください。';
  });
  $('backup-import').addEventListener('click', function () { $('backup-file').click(); });
  $('backup-file').addEventListener('change', function () {
    var file = this.files && this.files[0];
    this.value = '';
    if (!file) return;
    if (file.size > 1024 * 1024) { el.backupMsg.textContent = 'ファイルが大きすぎます。このツールで書き出したファイルを選んでください。'; return; }
    file.text().then(function (text) {
      var r = Calc.parseBackup(text, TOOL, ['draft']);
      if (!r.ok) { el.backupMsg.textContent = r.error; return; }
      if (!window.confirm('ファイルの内容で、今の入力を置き換えます。よろしいですか？')) return;
      ex = untouched(r.data.draft);
      apply(filled(r.data.draft, ex, window.Constants.EXAMPLE));
      fromShare = false;
      update();
      el.backupMsg.textContent = 'ファイルから読み込みました。';
    }, function () { el.backupMsg.textContent = 'ファイルを読み取れませんでした。'; });
  });

  var shared = fromShareHash(location.hash), fromShare = !!shared;
  document.addEventListener('input', function () { fromShare = false; }, { once: true });
  var draft0 = shared || store.get('draft', null), saved = !!store.get('draft', null);
  ex = untouched(draft0);
  apply(filled(draft0, ex, window.Constants.EXAMPLE));
  var opened = JSON.stringify(draftOf(current(), ex));   // 開いた時点の形。これと同じ間は保存しない
  update();
  document.documentElement.classList.remove('js-loading');
})();
