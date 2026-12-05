/* ナタデココ 販売値付け（マイカ上で動くブックマークレット本体）
 * 買取ごとに、買い取ったカードの販売価格を自動で出して、マイカに反映する。
 *   シングル：町田店の「値付けお助けツール」のやり方（原価とカードラッシュ同状態の価格から①〜④の候補）。
 *             ①から順に、ラッシュ同状態の価格以下になる最初の候補を使う。どれもラッシュより高ければ最後の候補（原価÷0.8＝粗利20%）。
 *   PSA10   ：スニダンの最安出品と直近の取引の高い方。粗利10%に届かなければ引き上げ。取れないときはラッシュの同じ鑑定品で上と同じ計算。
 *   BOX・未開封品は出さない（雄司さんの判断 11/28）。
 *   シングルで販売価格（今か新しい価格）が1万円以上なら、スニダンのPSA10・PSA9の最安出品と取引履歴も参考に出す。
 *   値付けした内容は本部の「販売値付け」タブに記録（どのPCでも値付け済みが分かる）。満額3万円以上は買取から1時間以内に値付け（残り時間を表示、夜に未値付けを役員へ警告）。
 *   値付けのルール（近い方に寄せる）：680円以下は 680・580・400・300・200・100・80・50・30／1万円未満は下2ケタ80／5万円未満は下3ケタ800／5万円以上は千円単位（紙幣だけで払える金額・現金のみ）
 *   今の価格か新しい価格が5万円以上なら、LINE WORKSで役員の承認を取ってから自動でマイカに反映（販売価格の承認と同じ仕組み・同じ履歴）。
 *   5万円未満は「マイカに反映」でその場で反映。
 *   反映したら、マイカにつないだラベルプリンターで値札ラベルを印刷（マイカの在庫一覧の「印刷」と同じ仕組み＝マイカの印刷キューに入れる）。 */
(function () {
  'use strict';
  if (location.hostname !== 'pos.mycalinks.com') { alert('マイカ（pos.mycalinks.com）を開いてから押してください'); return; }
  try { if (window.__ndkNezukeStop) window.__ndkNezukeStop(); } catch (e) { } // 前に開いたツールの承認チェックを止める（二重に反映・印刷しないように）
  var old = document.getElementById('ndk-nezuke-host'); if (old) old.remove();

  var VERSION = '2026-12-05 版R';
  var GAS = 'https://script.google.com/macros/s/AKfycbwXHuu-X3L0qzJhvaszEIm-1xdeNIqJACQ0uM7mz5Q0hvwfdF9IuQiTKr3qmscNVmnhcQ/exec';
  var FB_URL = 'https://script.google.com/macros/s/AKfycbwl-ZCZ1LyefvSzEGkBEpTFTuFyvW0p-AYye6jBWaLP9t7-bC9_Owfeh4jKScNkFys6Fw/exec';
  var RUSH = 'https://natadecoco-rush.natadecoco-05d.workers.dev/?key=3cea41f2ef3ea5d87917a267&q=';
  var SHORT = { 322: '柏', 323: '津田沼', 324: '松戸', 325: '横浜', 326: '中野', 327: '町田', 328: '千葉中央', 409: 'お台場' };
  var LINE = 50000;        // 今の価格か新しい価格がこれ以上なら役員の承認
  var PSA_MIN = 0.1;       // PSA10の最低粗利
  var DAYS = 3;            // 買取一覧に出す日数（今日を含む）
  var FULL = 30000, LIMIT = 60; // 満額3万円以上は買取から60分以内に値付け・品出し
  var LOW_MARGIN = 0.2;    // 粗利がこれ未満ならオレンジの注意（止めない）

  var S = { sid: null, stores: [], txs: [], tx: null, lines: [], staff: '', list: [], pollT: null, searchT: null, busy: false, tab: 'buy' };
  try { S.staff = localStorage.getItem('ndk_hanbai_staff') || localStorage.getItem('ndk_kaitori_staff') || localStorage.getItem('ndk_loss_staff') || ''; } catch (e) { }

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function yen(n) { return Math.round(Number(n) || 0).toLocaleString() + '円'; }
  function N(s) { return String(s == null ? '' : s).normalize('NFKC').toUpperCase().replace(/[\s・･]/g, ''); }
  function hm(s) { if (!s) return ''; var d = new Date(s); if (isNaN(d)) return String(s); var x = new Date(d.getTime() + 9 * 3600e3); return (x.getUTCMonth() + 1) + '/' + x.getUTCDate() + ' ' + String(x.getUTCHours()).padStart(2, '0') + ':' + String(x.getUTCMinutes()).padStart(2, '0'); }
  async function api(path, opt) {
    var r = await fetch(path, Object.assign({ credentials: 'include' }, opt || {}));
    var t = await r.text(); var j = null; try { j = JSON.parse(t); } catch (e) { }
    if (!r.ok) throw new Error((j && (j.error || j.message)) || ('通信エラー ' + r.status));
    return j;
  }
  async function gas(params) {
    var q = Object.keys(params).map(function (k) { return k + '=' + encodeURIComponent(params[k]); }).join('&');
    var j = await fetch(GAS + '?' + q).then(function (r) { return r.json(); });
    if (!j.ok) throw new Error(j.error || '本部のシステムにつながりませんでした');
    return j;
  }
  function store(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || 'null'); localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } }

  /* ---------- 値付けのルール ---------- */
  var SMALL = [30, 50, 80, 100, 200, 300, 400, 580, 680];
  var VALID = (function () { var a = SMALL.slice(); for (var v = 780; v < 10000; v += 100) a.push(v); for (var w = 10800; w < 50000; w += 1000) a.push(w); return a; })();
  function cands(x) { var a = VALID.slice(); var f = Math.floor(x / 1000) * 1000; [f - 1000, f, f + 1000, f + 2000].forEach(function (v) { if (v >= 50000) a.push(v); }); a.push(50000); return a; }
  function snap(x) { // 値付けのルールに合う金額のうち、いちばん近いもの（同じ近さなら安い方）
    x = Number(x) || 0; if (x <= 0) return 0;
    var best = 0, bd = Infinity; cands(x).forEach(function (v) { var d = Math.abs(v - x); if (d < bd || (d === bd && v < best)) { best = v; bd = d; } });
    return best;
  }
  function nextUp(v) { var a = cands(v).filter(function (w) { return w > v; }); return a.length ? Math.min.apply(null, a) : v + 1000; }
  function okPrice(v) { return v > 0 && cands(v).indexOf(v) >= 0; }
  function marginOf(price, cost) { return price > 0 && cost > 0 ? (price - cost) / price : null; }
  function pct(x) { return x == null ? '—' : Math.round(x * 1000) / 10 + '%'; }
  function mid(a, b) { return (a - b) / 2 + b; }

  // 町田店の値付けお助けツールと同じ候補
  function machida(cost, rush, low) { // low=true：状態B以下
    var c7 = cost / 0.7, c8 = cost / 0.8, list = low
      ? [{ k: '①', v: cost * 2, why: '原価×2' }, { k: '②', v: mid(rush, c7), why: 'ラッシュと原価÷0.7の中間' }, { k: '③', v: mid(rush, c8), why: 'ラッシュと原価÷0.8の中間' }, { k: '④', v: c8, why: '原価÷0.8（粗利20%）' }]
      : [{ k: '①', v: mid(rush, c7), why: 'ラッシュと原価÷0.7の中間' }, { k: '②', v: mid(rush, c8), why: 'ラッシュと原価÷0.8の中間' }, { k: '③', v: c8, why: '原価÷0.8（粗利20%）' }];
    var use = null; for (var i = 0; i < list.length; i++) if (list[i].v <= rush) { use = list[i]; break; }
    if (!use) use = list[list.length - 1];
    list.forEach(function (c) { c.p = snap(c.v); c.use = c === use; });
    return { list: list, use: use, price: use.p };
  }

  /* ---------- 商品の見分け ---------- */
  function nowPrice(p) { return Number(p.actual_sell_price != null ? p.actual_sell_price : (p.specific_sell_price || p.sell_price)) || 0; }
  function kindOf(p) {
    var dn = String(p.displayNameWithMeta || p.display_name || ''), sp = String(p.specialty__display_name || '');
    var m = (sp + ' ' + (dn.match(/《([^》]*)》/) || [])[1]).match(/PSA\s*(\d+)/i);
    if (m) return { kind: 'PSA', grade: m[1] };
    var cat = String(p.item_category_display_name || '').replace(/（.*$/, '');
    if (cat === 'ボックス') return { kind: /BOX|ボックス/i.test(dn) ? 'BOX' : '未開封' };
    if (cat === 'カード' || !cat) return { kind: 'シングル' };
    return { kind: cat };
  }
  function condOf(p, kind) { // マイカの状態 → A / A- / B / C / D
    var s = String(p.condition_option_display_name || '').normalize('NFKC');
    if (kind === 'BOX') { var b = String(p.displayNameWithMeta || p.display_name || '').normalize('NFKC').match(/《BOX状態\s*([A-D]-?)》/); return b ? b[1] : 'A'; }
    var m = s.match(/状態\s*([A-D]-?)/); return m ? m[1] : '';
  }
  function model(n) { var m = String(n || '').normalize('NFKC').match(/([A-Za-z][A-Za-z0-9\-\+]*)\s+(\d{1,3})\/(\d{1,3}|[A-Za-z\-]+)/); return m ? { set: m[1], no: m[2], tot: m[3] } : null; }
  // 2026-12-05 VS・e・neo などの「（091/141 ☆）」のように弾の記号がない番号。旧裏と間違えて「ラッシュにありません」になっていた（横浜の受付6）
  function bareNo(n) { var m = String(n || '').normalize('NFKC').replace(/《[^》]*》/g, '').match(/[（(][^）)]*?(\d{1,3})\/(\d{2,3})(?!\d)/); return m ? { set: '', no: m[1], tot: m[2], bare: true } : null; }
  function cardName(n) { return String(n || '').normalize('NFKC').replace(/《[^》]*》/g, '').replace(/[（(].*$/, '').trim(); }

  /* ---------- カードラッシュ（中継から一覧を読む） ---------- */
  var rushCache = {}, rushBusy = 0, rushWait = [];
  function rushSlot() { if (rushBusy < 2) { rushBusy++; return Promise.resolve(); } return new Promise(function (r) { rushWait.push(r); }); }
  function rushFree() { var n = rushWait.shift(); if (n) n(); else rushBusy--; }
  // 2026-12-01 ラッシュの商品名は「&amp;」のような書き方のまま届く。そのままだと「ピカチュウ&ゼクロムGX」などの&入りの名前が一致せず、
  // 全部の状態で「ラッシュにありません」になっていた（横浜・寺田さんの意見）。読む前に元の文字に戻す
  function unent(s) { return String(s == null ? '' : s).replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(Number(n)); }); }
  async function rushList(q) {
    if (rushCache[q]) return rushCache[q];
    var p = (async function () {
      // 2026-12-05 カードの多い買取（40種類以上）で一度に読みに行くと中継が混んで「読めませんでした」になることがあった → 同時に2件まで・4回まで取り直す
      for (var a = 0; a < 4; a++) {
        await rushSlot();
        try { var j = await fetch(RUSH + encodeURIComponent(q)).then(function (r) { return r.json(); }); if (j && j.ok) return (j.items || []).map(function (x) { x.nm = unent(x.nm); x.set = unent(x.set); return x; }); } catch (e) { } finally { rushFree(); }
        await new Promise(function (r) { setTimeout(r, 1500 * (a + 1)); });
      }
      throw new Error('カードラッシュを読めませんでした');
    })();
    rushCache[q] = p; p.catch(function () { delete rushCache[q]; });
    return p;
  }
  function rState(nm) { var m = nm.match(/^〔状態([^〕]+)〕/); return m ? m[1].normalize('NFKC') : (/^〔/.test(nm) ? null : 'A'); }
  function rItem(x, use, note) { return { price: x.price, so: x.so, st: x.st, url: 'https://www.cardrush-pokemon.jp/product/' + x.id, nm: x.nm, use: use, note: note || '' }; }
  function mirOf(t) { var m = String(t || '').normalize('NFKC').match(/([ァ-ヶー]*)ミラー/); return m ? m[1] + 'ミラー' : ''; }
  async function rushSingle(name, cond, psaGrade, hint) {
    var md = model(name) || bareNo(name), cname = cardName(name);
    if (!cname) return { why: '名前がわかりません' };
    if (!md) return psaGrade ? { why: '型番がない（旧裏）PSAは自動で探せません' } : rushOld(name, cond, hint); // 2026-12-04 旧裏も探す
    // ラッシュには「LV.34」が付かない名前もある（R団のサンダー LV.34 → R団のサンダー(25th)）→ 見つからなければLVを外して探し直す
    var names = [cname], noLv = cname.replace(/\s*LV\.?\s*\d+\s*$/i, '').trim(); if (noLv && noLv !== cname) names.push(noLv);
    var myMir = mirOf((String(name).normalize('NFKC').match(/[（(]([^（）()]*)[）)]\s*$/) || [])[1] || ''); // マイカの（ ）の中：マスターボールミラーなど
    var items = [];
    for (var v = 0; v < names.length && !items.length; v++) {
      var nm0 = names[v];
      items = (await rushList(nm0 + ' ' + md.no)).filter(function (x) {
        var body = x.nm.replace(/^〔[^〕]*〕/, ''), nm = body.replace(/[【{].*$/, '');
        if (N(nm).indexOf(N(nm0)) !== 0) return false;
        // 2026-12-04 ミラーの種類（マスターボール／モンスターボール／ふつう）が同じものだけ。ブーバーのマスボ1,380円に通常の120円を出していた
        var rm = mirOf((nm.match(/\(([^)]*)\)/g) || []).join(' '));
        if (myMir === 'ミラー' ? !rm : rm !== myMir) return false; // マイカの「ミラー」だけのときは、ラッシュのミラー（モンスターボールミラー等）ならOK
        // 番号は分母まで一致。4枚セットの「025/028~028/028」は先頭の番号で見る
        var num = N(((body.match(/\{([^}]*)\}/) || [])[1] || '').split('~')[0]); if (num !== N(md.no + '/' + md.tot)) return false;
        var xs = N(x.set), ms = N(md.set);
        if (xs && !/その他|PROMO|鑑定|状態難/i.test(x.set) && xs.indexOf(ms) !== 0 && ms.indexOf(xs) !== 0) return false;
        return true;
      });
    }
    if (md.bare && !items.length && !psaGrade) return rushOld(name, cond, hint); // 弾の記号がない番号で見つからなければ、型番なし（旧裏）として探す
    if (myMir === 'ミラー') { // ミラーの種類が何通りもあるときは「ミラー」そのものを優先、それでも決まらなければ出さない
      var kinds = {}; items.forEach(function (x) { kinds[mirOf((x.nm.replace(/^〔[^〕]*〕/, '').replace(/[【{].*$/, '').match(/\(([^)]*)\)/g) || []).join(' '))] = 1; });
      var ks = Object.keys(kinds);
      if (ks.length > 1) { if (kinds['ミラー']) items = items.filter(function (x) { return mirOf((x.nm.replace(/^〔[^〕]*〕/, '').replace(/[【{].*$/, '').match(/\(([^)]*)\)/g) || []).join(' ')) === 'ミラー'; }); else return { why: 'ラッシュにミラーが' + ks.length + '種類（' + ks.join('・') + '）あり、どれか決められません' }; }
    }
    if (psaGrade) {
      var g = items.filter(function (x) { return new RegExp('^〔PSA' + psaGrade + '鑑定済〕').test(x.nm); })[0];
      return g ? rItem(g, 'PSA' + psaGrade) : { why: 'ラッシュにPSA' + psaGrade + 'がありません' };
    }
    var by = {}; items.forEach(function (x) { var st = rState(x.nm); if (st && !by[st]) by[st] = x; });
    if (by[cond]) return Object.assign(rItem(by[cond], cond), { aPrice: (by.A || by['A-'] || {}).price || 0 });
    return { why: 'ラッシュに状態' + cond + 'がありません', other: Object.keys(by).map(function (k) { return k + ' ' + yen(by[k].price); }).join('／') };
  }
  // 旧裏（型番なし）：買取チェック（GAS kRushPrice）と同じ探し方。「名前 旧裏」で探し、LV・★●◆・PROMO・光沢で1枚に絞る。
  // 名前が1種類に決まらないとき（ファイヤー LV.35 と LV.37 など）は出さない
  async function rushOld(name, cond, hint) {
    var s = String(name || '').normalize('NFKC'), cname = cardName(name);
    var lv = (cname.match(/LV\.?\s*(\d+)/i) || [])[1] || '', base0 = cname.replace(/\s*LV\.?\s*\d+.*$/i, '').trim() || cname;
    var tags = (s.match(/[（(]([^）)]*)[）)]/g) || []).map(function (t) { return t.slice(1, -1).trim(); });
    var rar = (tags.map(function (t) { return (t.match(/(?:^|\s)([★●◆☆])/) || [])[1]; }).filter(Boolean)[0]) || '', /* 2026-12-05 「（032/092 ●）」のように番号といっしょの記号も読む（コイル●に★の価格を出していた） */ promo = tags.some(function (t) { return /PROMO/i.test(t); }), gloss = tags.filter(function (t) { return /光沢/.test(t); })[0] || '';
    var dpbp = (s.match(/DPBP#\s*(\d+)/i) || [])[1] || ''; // DPのプロモ（DPBP#530）
    var filt = function (x) {
      if (/鑑定|PSA|ARS|BGS|CGC|状態難/i.test(x.nm)) return false;
      var body = x.nm.replace(/^〔[^〕]*〕/, ''), nm = body.replace(/[【{].*$/, '');
      if (dpbp) { if (N((body.match(/\{([^}]*)\}/) || [])[1] || '') !== N('DPBP#' + dpbp)) return false; }
      else if (/\{/.test(body) && !/旧裏|\{-\}/.test(body)) return false; // ラッシュでも型番のないものだけ
      if (/未開封|セット|プレイマット/.test(body)) return false;
      var k = N(nm), b = N(base0), rest = k.slice(b.length);
      if (k.indexOf(b) !== 0 || (rest && !/^(LV|\()/.test(rest))) return false; // 「ミュウ」で「ミュウツー」を拾わない
      // 2026-12-05 「ニョロモ(ベストフォトコンテスト)」498万円のような特別なカードを拾わない：（ ）の中身がマイカの名前に無いものは外す（マークあり・なし、初版は別）
      var par = (nm.match(/\(([^)]*)\)/g) || []).map(function (t) { return t.slice(1, -1); }).filter(function (t) { return !/マーク|初版|^LV/.test(t); });
      if (par.some(function (t) { return N(s).indexOf(N(t)) < 0 && (!promo || /コンテスト|トロフィー|優勝|入賞|準優勝|大会|プライズ/.test(t)); })) return false; // PROMOはキャンペーン名が（ ）に入るので、コンテスト景品などだけ外す
      if (lv && (k.match(/LV\.?(\d+)/) || [])[1] !== lv) return false;
      if (rar && (body.match(/【([^】]*)】/) || [])[1] !== rar) return false; // ★●◆☆はレア記号が同じものだけ
      if (gloss && /光沢/.test(nm) && nm.indexOf(gloss) < 0) return false;
      return true;
    };
    // 旧裏は「名前 旧裏」で探す。DP・映画プロモなど型番のない後の時代のカードは「旧裏」を付けずに探し直す
    var items = dpbp ? [] : (await rushList(base0 + ' 旧裏')).filter(filt);
    if (!items.length) items = (await rushList(dpbp ? cname + ' DPBP#' + dpbp : cname)).filter(filt);
    var base = function (x) { return N(x.nm.replace(/^〔[^〕]*〕/, '').replace(/[【{].*$/, '')); };
    var names = function () { var o = {}; items.forEach(function (x) { o[base(x)] = 1; }); return Object.keys(o); };
    var extra = N(s.replace(/《[^》]*》/g, '').replace(/^[^（(]*/, '').replace(/[（(][^）)]*[）)]/g, '')); // 「ピチュー（★）エラー版」の「エラー版」
    if (extra && names().length > 1) { var ex = items.filter(function (x) { return base(x).indexOf(extra) >= 0; }); if (ex.length) items = ex; }
    if (promo && names().length > 1) { var pr = items.filter(function (x) { return /【P】|キャンペーン|プロモ|\((?!マーク)[^)]+\)/.test(x.nm.replace(/^〔[^〕]*〕/, '')); }); if (pr.length) items = pr; }
    var exact = items.filter(function (x) { return base(x) === N(cname); });
    if (exact.length) items = exact;
    if (!items.length) return { why: 'ラッシュに見つかりません（型番のないカード）' };
    if (names().length > 1) { // マイカの旧裏はLVが名前に無く、ラッシュに同じ名前が何種類もある（リザードン LV.76 と LV.78 など）
      // → マイカの相場（なければ買取表÷0.7）にいちばん近いものを仮に選び、ほかの候補も出してスタッフが選び直せるようにする
      var groups = {}; items.forEach(function (x) { var k = base(x); (groups[k] = groups[k] || []).push(x); });
      var cands = Object.keys(groups).map(function (k) {
        var g = groups[k], st = {}; g.forEach(function (x) { var t = rState(x.nm); if (t && !st[t]) st[t] = x; });
        var ref = st.A || st['A-'] || g[0], show = (g[0].nm.replace(/^〔[^〕]*〕/, '').replace(/\{[^}]*\}/, '')).trim();
        return { label: show, st: st, ref: ref.price };
      });
      var target = hint || 0, pick = cands[0];
      if (target) cands.forEach(function (c) { if (c.ref && Math.abs(Math.log(c.ref / target)) < Math.abs(Math.log((pick.ref || 1) / target))) pick = c; });
      var list = cands.map(function (c) { return { label: c.label, hit: c.st[cond] ? Object.assign(rItem(c.st[cond], cond), { aPrice: (c.st.A || c.st['A-'] || {}).price || 0 }) : null, other: Object.keys(c.st).map(function (k) { return k + ' ' + yen(c.st[k].price); }).join('／') }; });
      var chosen = list[cands.indexOf(pick)];
      if (chosen.hit) { chosen.hit.cands = list; chosen.hit.guess = true; chosen.hit.label = chosen.label; return chosen.hit; }
      return { why: 'ラッシュに同じ名前の旧裏が' + cands.length + '種類あり、近い「' + chosen.label + '」に状態' + cond + 'がありません', cands: list };
    }
    var by = {}; items.forEach(function (x) { var st = rState(x.nm); if (st && !by[st]) by[st] = x; });
    if (by[cond]) return Object.assign(rItem(by[cond], cond), { aPrice: (by.A || by['A-'] || {}).price || 0 });
    return { why: 'ラッシュに状態' + cond + 'がありません', other: Object.keys(by).map(function (k) { return k + ' ' + yen(by[k].price); }).join('／') };
  }
  async function rushBox(name, cond) {
    var s = String(name || '').normalize('NFKC').replace(/《[^》]*》/g, '');
    var code = (s.match(/[（(]([A-Za-z0-9\-]+)[）)]/) || [])[1] || '', base = s.replace(/[（(].*$/, '').replace(/\s*(BOX|ボックス).*$/i, '').trim();
    if (!base) return { why: '名前がわかりません' };
    var items = (await rushList(base + ' BOX')).filter(function (x) {
      if (!/【未開封BOX】/.test(x.nm) || /サプライ|カードなし/.test(x.nm)) return false;
      var body = N(x.nm.replace(/^〔[^〕]*〕/, ''));
      if (body.indexOf(N(base)) < 0) return false;
      if (code) return body.indexOf('(' + N(code) + ')') >= 0;
      return true;
    });
    var by = {}, kinds = {};
    items.forEach(function (x) { var st = rState(x.nm); if (!st) return; kinds[N(x.nm.replace(/^〔[^〕]*〕/, ''))] = 1; if (!by[st]) by[st] = x; });
    if (Object.keys(kinds).length > 1) return { why: 'ラッシュに似たBOXが' + Object.keys(kinds).length + '種類あり、決められません' };
    if (by[cond]) return Object.assign(rItem(by[cond], cond), { aPrice: (by.A || by['A-'] || {}).price || 0 });
    return { why: 'ラッシュに' + (cond === 'A' ? '未開封BOX' : '状態' + cond + 'のBOX') + 'がありません' };
  }

  /* ---------- スニダン（PSA10）：まとめて本部のシステムに聞く ---------- */
  var snkQ = [], snkT = null;
  function snkr(name) { // name に《PSA10》が入っていること
    return new Promise(function (res) { snkQ.push({ n: name, res: res }); clearTimeout(snkT); snkT = setTimeout(flushSnk, 300); });
  }
  async function flushSnk() {
    while (snkQ.length) {
      var b = snkQ.splice(0, 10);
      try { var j = await gas({ action: 'ksnkr', n: JSON.stringify(b.map(function (x) { return x.n; })) }); b.forEach(function (x, i) { x.res((j.r || [])[i] || { why: '見つかりません' }); }); }
      catch (e) { b.forEach(function (x) { x.res({ why: e.message }); }); }
    }
  }
  function snkText(k) { return k && (k.min || k.price) ? '最安出品 ' + (k.min ? yen(k.min) : 'なし') + '／直近の取引 ' + (k.price ? yen(k.price) + (k.date ? '（' + k.date + '）' : '') : 'なし') : ((k && k.why) || '見つかりません'); }
  function snkHtml(label, k) { // スニダン：最安出品＋取引履歴（直近5件）
    if (!k) return '';
    var hist = (k.recent || []).slice(0, 5).map(function (x) { return esc(x.date) + ' ' + yen(x.price); }).join('　');
    return '<div class="ref"><b>' + esc(label) + '</b>：' + (k.min || k.price ? '最安出品 <b>' + (k.min ? yen(k.min) : 'なし') + '</b>' + (hist ? '　取引履歴 ' + hist : '　取引なし') : esc(k.why || '見つかりません')) +
      (k.url ? '　<a href="' + esc(k.url) + '" target="_blank">スニダン</a>' : '') + '</div>';
  }

  /* ---------- 価格を決める ---------- */
  async function price(c) {
    c.loading = true; c.err = ''; c.plan = null; c.ref = null; c.snk = null;
    try {
      if (!c.cost) { c.err = '原価がわからないので、価格を手で入れてください'; return; }
      if (c.kind === 'シングル') {
        if (!c.cond) { c.err = 'マイカの状態がわからないので、価格を手で入れてください'; return; }
        var hint = c.market || (c.buyTable ? c.buyTable / 0.7 : 0);
        c.ref = c.pickRef || await rushSingle(c.name, c.cond, null, hint);
        // 2026-12-05 別のカード（コンテスト景品など）を拾っていないかの確認：ラッシュの同じカードの「状態A（なければA-）」の価格と、マイカの相場（状態A）が8倍以上ちがうときは使わない。
        // 旧裏は状態で値段が大きく変わる（ルギア LV.45★ A 598,000円／C 21,800円）ので、B・C・Dの価格ではなく同じカードのAの価格で比べる。Aが無ければ比べない
        var aRef = c.ref.aPrice || (/^A/.test(c.cond) ? c.ref.price : 0);
        if (!c.pickRef && c.ref.price && hint > 0 && aRef && (aRef > hint * 8 || aRef * 8 < hint)) c.ref = { why: 'ラッシュの状態Aの価格（' + yen(aRef) + '「' + String(c.ref.nm || '').replace(/^〔[^〕]*〕/, '').replace(/\{.*$/, '') + '」）がマイカの相場（' + yen(Math.round(hint)) + '）と大きく違い、別のカードの可能性があるため使いません', cands: c.ref.cands };
        if (!c.ref.price) { c.refFail = c.ref; c.err = c.ref.why + (c.ref.other ? '（ほかの状態：' + c.ref.other + '）' : '') + '。価格を手で入れてください'; c.ref = null; return; }
        c.refFail = null;
        c.plan = machida(c.cost, c.ref.price, /^[BCD]/.test(c.cond)); c.how = '町田方式' + c.plan.use.k;
      } else if (c.kind === 'PSA') {
        if (c.grade === '10') {
          c.snk = await snkr(c.name);
          var low = Number(c.snk && c.snk.min) || 0, last = Number(c.snk && c.snk.price) || 0, mk = Math.max(low, last);
          if (mk) {
            var fl = Math.ceil(c.cost / (1 - PSA_MIN)), p = snap(mk); while (p < fl) p = nextUp(p);
            c.plan = { price: p, list: [{ k: 'スニダン', v: mk, p: snap(mk), use: true, why: '最安出品 ' + (low ? yen(low) : 'なし') + '／直近の取引 ' + (last ? yen(last) : 'なし') + 'の高い方' }], raised: p > snap(mk) };
            c.how = c.plan.raised ? 'スニダン（粗利10%に引き上げ）' : 'スニダン'; return;
          }
        }
        if (c.grade === '9' && !c.snk) c.snk = await snkr(c.name);
        c.ref = await rushSingle(c.name, '', c.grade);
        if (!c.ref.price) { c.err = (c.grade === '10' ? 'スニダン：' + ((c.snk && c.snk.why) || '価格なし') + '／' : '') + c.ref.why + '。価格を手で入れてください'; return; }
        c.plan = machida(c.cost, c.ref.price, false); c.how = 'ラッシュPSA' + c.grade + '・町田方式' + c.plan.use.k;
      } else if (c.kind === 'BOX') {
        c.ref = await rushBox(c.name, c.cond || 'A');
        if (!c.ref.price) { c.err = c.ref.why + '。価格を手で入れてください'; return; }
        c.plan = machida(c.cost, c.ref.price, false); c.how = 'ラッシュBOX・町田方式' + c.plan.use.k;
      } else { c.err = c.kind + 'は自動で値付けしません。価格を手で入れてください'; }
    } catch (e) { c.err = '取得できませんでした（' + e.message + '）。価格を手で入れてください'; }
    finally {
      c.loading = false;
      if (c.plan && !c.manual) c.price = c.plan.price;
    }
    if (c.kind === 'シングル' && Math.max(c.price || 0, c.now) >= 10000 && model(c.name)) { // 販売1万円以上のシングル：PSA10の相場も参考に出す
      c.psaLoading = true; if (S.lines.indexOf(c) >= 0) drawLine(c);
      var both = await Promise.all([snkr('《PSA10》' + c.name), snkr('《PSA9》' + c.name)]); c.psa = both[0]; c.psa9 = both[1]; c.psaLoading = false;
    }
  }
  /* ---------- ラベル印刷（マイカの印刷キューを使う） ---------- */
  function labelPrinter() { // マイカの画面の中にある「ラベルプリンター」の仕組み（在庫一覧の印刷ボタンと同じもの）を探す
    var nodes = [document.querySelector('main') || document.body.firstElementChild].concat([].slice.call(document.querySelectorAll('body div'), 0, 80));
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i]; if (!n) continue; var k = Object.keys(n).find(function (x) { return x.indexOf('__reactFiber$') === 0; }); if (!k) continue;
      for (var f = n[k]; f; f = f.return) { var v = f.memoizedProps && f.memoizedProps.value; if (v && typeof v.pushQueue === 'function') return v; }
    }
    return null;
  }
  function printLabels(pid, count, stock) {
    var lp = labelPrinter(); if (!lp) throw new Error('マイカのラベルプリンターが見つかりません（マイカの在庫一覧の画面で開いてください）');
    for (var i = 0; i < count; i++) lp.pushQueue({ template: 'product', data: pid, meta: { isFirstStock: i === 0 && stock === count, isManual: true } });
  }
  function wantLabel() { var v = store('ndk_nezuke_label'); return v == null ? true : !!v; }
  function lineNeed(c) { return !!(!c.state && !c.loading && c.price > 0 && (c.price !== c.now || c.forceAp) && needApproval(c)); } // 承認が必要な行（薄い黄色）
  // 5万円以上は必ず承認。ルールでは要らなくても「承認を取る」にチェックすれば承認を取れる（2026-12-02 雄司さん）
  function needApproval(c) { return !!c.forceAp || Math.max(c.price || 0, c.now) >= LINE; }

  /* ---------- 画面 ---------- */
  var host = document.createElement('div'); host.id = 'ndk-nezuke-host';
  host.setAttribute('style', 'position:fixed;inset:0;z-index:2147483000');
  document.body.appendChild(host);
  var R = host.attachShadow({ mode: 'open' });
  R.innerHTML = '<style>' +
    ':host{all:initial}*{box-sizing:border-box}' +
    '.bg{position:fixed;inset:0;background:rgba(20,20,25,.45);display:flex;justify-content:center;padding:14px;font-family:"Hiragino Sans","Noto Sans JP","Yu Gothic UI",Meiryo,sans-serif;color:#1d1d22;font-size:14px;line-height:1.55}' +
    '.win{background:#f6f5f2;border-radius:14px;width:100%;max-width:1280px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 10px 40px rgba(0,0,0,.35)}' +
    '.hd{background:#1d1d22;color:#fff;padding:10px 16px;display:flex;align-items:center;gap:12px;flex-wrap:wrap}' +
    '.hd h1{font-size:17px;margin:0;font-weight:800}.hd h1 b{color:#e8c23a}.hd .v{font-size:11px;color:#e8c23a}.hd .sp{flex:1}' +
    '.hd select,.hd input{font:inherit;font-size:13px;padding:4px 8px;border-radius:7px;border:0}' +
    '.hd label{font-size:12px;display:inline-flex;gap:6px;align-items:center}' +
    '.hd button{all:unset;cursor:pointer;color:#fff;font-weight:700;padding:5px 10px;border-radius:8px;background:rgba(255,255,255,.14)}.hd button.fbb{background:#2563eb}' +
    '.body{flex:1;overflow:auto;padding:14px 16px;display:grid;grid-template-columns:minmax(0,5fr) minmax(0,8fr);gap:16px;align-items:start}' +
    '@media (max-width:900px){.body{grid-template-columns:1fr}}' +
    '.col{min-width:0}h2{font-size:15px;margin:2px 0 8px}h2 small{font-weight:400;color:#888}' +
    '.box{background:#fff;border:1.5px solid #e5e2da;border-radius:12px;padding:12px 14px;margin-bottom:12px}' +
    '.tabs{display:flex;gap:6px;margin-bottom:8px}.tabs button{all:unset;cursor:pointer;font-weight:800;font-size:13px;padding:6px 12px;border-radius:999px;background:#eeece6}.tabs button.on{background:#1d1d22;color:#fff}' +
    '#left{max-height:68vh;overflow:auto}' +
    'input.q,textarea.f,input.f{display:block;width:100%;padding:8px 10px;border:1.5px solid #d6d2c8;border-radius:8px;font:inherit;background:#fff}' +
    'input.f.big{font-size:20px;font-weight:800;text-align:right;width:150px;display:inline-block}' +
    '.tx{display:block;width:100%;text-align:left;border:1.5px solid #e5e2da;background:#fff;border-radius:10px;padding:8px 10px;margin-bottom:6px;cursor:pointer;font:inherit}.tx:hover{border-color:#1d1d22}.tx.on{border-color:#c8102e;background:#fff7f8}' +
    '.tx .a{font-weight:800}.tx .b{font-size:12px;color:#666}' +
    '.it{display:flex;gap:10px;align-items:center;padding:7px 0;border-top:1px solid #eceae4}.it:first-child{border-top:0}' +
    '.it img,.it .noimg{width:44px;height:62px;object-fit:contain;border-radius:4px;background:#f2f0ea;flex:none}' +
    '.it button.b{flex:none}.it .g{flex:1;min-width:0}.it .n{font-weight:700;font-size:13px;word-break:break-all}.it .m{color:#777;font-size:12px}' +
    '.pill{display:inline-block;font-size:11px;font-weight:800;padding:0 7px;border-radius:999px;background:#1d1d22;color:#fff;margin-right:4px}.pill.psa{background:#2952a3}.pill.box{background:#7a5b00}.pill.mikai{background:#15803d}.pill.cash{background:#c8102e}' +
    'button.b{all:unset;cursor:pointer;font-weight:800;font-size:14px;padding:10px 18px;border-radius:10px;background:#1d1d22;color:#fff;text-align:center}' +
    'button.b.r{background:#c8102e}button.b.g{background:#fff;color:#1d1d22;border:1.5px solid #d6d2c8}button.b.s{font-size:12px;padding:5px 10px;border-radius:8px}' +
    'button.b[disabled]{opacity:.45;cursor:default}' +
    '.line{border-top:1px solid #d6d2c8;padding:10px 0}.line:first-child{border-top:0;padding-top:0}' +
    '.cd{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0}.cd button{all:unset;cursor:pointer;font-size:13px;border:1.5px solid #d6d2c8;border-radius:8px;padding:4px 10px;color:#555;background:#fff}.cd button:hover{border-color:#1d1d22}.cd button.use{border-color:#c8102e;color:#c8102e;font-weight:800;background:#fff7f8}' +
    '.line.need{background:#fff8d6;border-radius:10px;padding:10px 10px;margin:4px -10px;border-top-color:transparent}.ref{font-size:12px;color:#2952a3;margin-top:4px}.nl{flex:none;font-size:12px;font-weight:700;display:inline-flex;gap:4px;align-items:center;cursor:pointer;white-space:nowrap}' +
    '.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:6px}.row .lab{font-weight:800;font-size:13px}' +
    '.msg{padding:18px;text-align:center;color:#777}.err{color:#c8102e;font-weight:700}' +
    '.st{padding:8px 12px;border-radius:10px;font-weight:800;margin:6px 0;font-size:13px}.st.wait{background:#fff4c2;color:#5c4300}.st.ok{background:#e3f4e6;color:#15803d}.st.ng{background:#fff0f2;color:#c8102e}.st.info{background:#eef3ff;color:#1e3a8a}' +
    '.hint{font-size:12px;color:#7a5b00;background:#fdf6dc;border-radius:8px;padding:6px 10px;margin-top:6px}' +
    '.rq{border-top:1px solid #eceae4;padding:9px 0}.rq:first-child{border-top:0}.rq .t{color:#555;font-size:12px;white-space:pre-wrap;margin-top:3px}' +
    '.tag{font-size:11.5px;font-weight:800;padding:1px 8px;border-radius:999px}.tag.wait{background:#fff4c2;color:#7a5b00}.tag.ok{background:#e3f4e6;color:#15803d}.tag.ng{background:#fff0f2;color:#c8102e}' +
    '.rule{font-size:12px;color:#555;line-height:1.7}' +
    'a{color:#2563eb}' +
    '.chip{display:block;max-width:330px;text-align:left;border:0;border-radius:12px;padding:10px 14px;background:#fff7d1;border:2px solid #e0b400;box-shadow:0 6px 20px rgba(0,0,0,.25);font:700 14px "Hiragino Sans","Noto Sans JP","Yu Gothic UI",Meiryo,sans-serif;color:#1d1d22;cursor:pointer}.chip small{display:block;font-weight:400;font-size:12px;margin-top:3px;color:#555}.chip.ok{background:#e7f8ec;border-color:#2e9e56}' +
    '</style>' +
    '<button id="chip" style="display:none"></button>' +
    '<div class="bg"><div class="win">' +
    '<div class="hd"><h1><b>販売値付け</b></h1><span class="v">' + VERSION + '</span>' +
    '<label>店舗 <select id="store"></select></label>' +
    '<label>担当 <input id="staff" placeholder="名前（必須）" style="width:120px"></label>' +
    '<span class="sp"></span><button id="reload">更新</button><button id="fb" class="fbb">意見を送る</button><button id="close">閉じる ×</button></div>' +
    '<div class="body" id="body">' +
    '<div class="col"><div class="box"><div class="tabs"><button id="tbuy" class="on">買取から選ぶ</button><button id="tstock">入荷から選ぶ</button><button id="tsearch">在庫から探す</button></div>' +
    '<div id="left"><div class="msg">読み込み中…</div></div></div>' +
    '<div class="box"><h2>承認の依頼（この店・14日分）</h2><div id="list"><div class="msg">読み込み中…</div></div></div>' +
    '<div class="box rule"><b>値付けのルール</b><br>・680円以下：680・580・400・300・200・100・80・50・30<br>・1万円未満：下2ケタは「80」<br>・5万円未満：下3ケタは「800」<br>・5万円以上：紙幣だけで払える金額（現金のみ）<br>・5万円以上は役員の承認が取れたら自動でマイカに反映</div></div>' +
    '<div class="col"><div class="box"><h2 id="rtitle">販売価格 <small>左で買取を選んでください</small></h2><div id="lines"></div><div id="sum"></div>' +
    '<div style="margin-top:12px;display:flex;gap:10px;flex-wrap:wrap"><button class="b r" id="go" disabled>マイカに反映・承認を依頼</button><button class="b g" id="clear">全部やめる</button><label style="display:inline-flex;gap:6px;align-items:center;font-weight:700;font-size:13px"><input type="checkbox" id="label"> 反映したらラベルを印刷する</label></div><div id="result"></div></div></div>' +
    '</div></div></div>';
  var $ = function (s) { return R.querySelector(s); };
  /* ---------- 小さくする（承認待ちの間もマイカのほかの作業ができるように） ---------- */
  var HOST_FULL = 'position:fixed;inset:0;z-index:2147483000', HOST_MINI = 'position:fixed;right:16px;bottom:60px;z-index:2147483000';
  function pendCount() { var pend = store('ndk_nezuke_pend') || {}, n = 0; for (var id in pend) if (pend[id].sid === S.sid) n += pend[id].items.length; return n; }
  function closeAll() { S.dead = true; clearInterval(S.pollT); host.remove(); if (window.__ndkNezukeStop === stopMe) window.__ndkNezukeStop = null; }
  function stopMe() { S.dead = true; clearInterval(S.pollT); }
  window.__ndkNezukeStop = stopMe;
  function minimize() { S.mini = true; host.setAttribute('style', HOST_MINI); R.querySelector('.bg').style.display = 'none'; $('#chip').style.display = 'block'; updateChip(); }
  function restore() { S.mini = false; host.setAttribute('style', HOST_FULL); R.querySelector('.bg').style.display = ''; $('#chip').style.display = 'none'; }
  function updateChip() {
    if (!S.mini) return;
    var n = pendCount(), c = $('#chip');
    if (n) { c.className = 'chip'; c.innerHTML = '⏳ 販売値付け：承認待ち ' + n + '枚<small>承認されたら自動でマイカに反映・ラベル印刷します（このページを開いたままにしてください）。押すと開きます</small>'; return; }
    c.className = 'chip ok'; c.innerHTML = '✅ 販売値付け：承認されたカードを反映しました<small>押すと開きます（しばらくすると消えます）</small>';
    clearTimeout(S.chipT); S.chipT = setTimeout(function () { if (S.mini && !pendCount()) closeAll(); }, 60000);
  }
  $('#chip').onclick = restore;
  $('#close').onclick = function () { if (pendCount()) minimize(); else closeAll(); }; // 承認待ちがあるときは閉じずに右下へ小さくする
  $('#staff').value = S.staff;
  $('#staff').onchange = function () { S.staff = this.value.trim(); try { localStorage.setItem('ndk_hanbai_staff', S.staff); } catch (e) { } };
  $('#reload').onclick = function () { S.tab === 'buy' ? loadTxs() : S.tab === 'stock' ? loadStocks() : search(($('#q') || {}).value || ''); loadList(); };
  $('#fb').onclick = function () { window.open(FB_URL + '?tool=' + encodeURIComponent('販売値付け') + '&store=' + encodeURIComponent(SHORT[S.sid] || ''), '_blank'); };
  $('#go').onclick = submit;
  $('#label').checked = wantLabel();
  $('#label').onchange = function () { store('ndk_nezuke_label', this.checked); drawSum(); };
  $('#clear').onclick = function () { S.lines = []; S.tx = null; drawLines(); drawTxs(); $('#result').innerHTML = ''; };
  $('#tbuy').onclick = function () { setTab('buy'); };
  $('#tsearch').onclick = function () { setTab('search'); };
  $('#tstock').onclick = function () { setTab('stock'); };
  function setTab(t) {
    S.tab = t; $('#tbuy').className = t === 'buy' ? 'on' : ''; $('#tsearch').className = t === 'search' ? 'on' : ''; $('#tstock').className = t === 'stock' ? 'on' : '';
    if (t === 'buy') drawTxs();
    else if (t === 'stock') { if (S.stocks && S.stocksSid === S.sid) drawStocks(); else loadStocks(); }
    else {
      $('#left').innerHTML = '<input class="q" id="q" placeholder="商品名で検索（例：リーリエの決心、BOX名）"><div id="res"><div class="msg">商品名を2文字以上入れてください（この店の在庫から探します）</div></div>';
      $('#q').oninput = function () { clearTimeout(S.searchT); var v = this.value.trim(); S.searchT = setTimeout(function () { search(v); }, 400); };
      $('#q').focus();
    }
  }

  /* ---------- 初期化 ---------- */
  (async function init() {
    try {
      var all = await api('/api/store/all');
      S.stores = (all.stores || []).filter(function (s) { return SHORT[s.id]; });
      var hdr = document.body.innerText.match(/店舗：\s*([^\n​]+)/); var hname = hdr ? hdr[1].trim() : '';
      var cur = S.stores.find(function (s) { return hname && hname.indexOf(s.display_name) >= 0; }) ||
        S.stores.find(function (s) { return hname.indexOf(SHORT[s.id]) >= 0; }) || S.stores[0];
      $('#store').innerHTML = S.stores.map(function (s) { return '<option value="' + s.id + '"' + (s.id === cur.id ? ' selected' : '') + '>' + esc(SHORT[s.id]) + '</option>'; }).join('');
      $('#store').onchange = function () { S.sid = Number(this.value); S.lines = []; S.tx = null; S.stocks = null; drawLines(); setTab(S.tab); loadTxs(); loadList(); };
      S.sid = cur.id;
      drawLines(); loadTxs(); loadList();
    } catch (e) { $('#body').innerHTML = '<div class="msg err">読み込みに失敗しました：' + esc(e.message) + '<br>マイカにログインした状態で、もう一度ボタンを押してください。</div>'; }
  })();

  /* ---------- 買取の一覧（完了した買取・直近3日） ---------- */
  function doneKey() { return 'ndk_nezuke_done_' + S.sid; }
  async function loadDone() { // 本部の記録から、この店で値付けした買取（どのPCで値付けしても分かる）
    try { var j = await gas({ action: 'nzdone', store: SHORT[S.sid] }); S.done = j.txs || {}; } catch (e) { S.done = S.done || {}; }
  }
  function isDone(id) { var d = store(doneKey()) || {}; return !!(d[id] || (S.done || {})[id]); }
  async function urgency() { // 今日のまだ値付けしていない買取：満額3万円以上のカードがあるか（1万円以上で買ったカードだけマイカで調べる）
    var t0 = Date.now() - 864e5, cache = S.fullCache = S.fullCache || {};
    for (var i = 0; i < S.txs.length; i++) {
      var t = S.txs[i]; if (isDone(t.id) || new Date(t.finished_at).getTime() < t0 || t.urgent != null) continue;
      var big = (t.transaction_carts || []).filter(function (c) { return (c.unit_price || 0) >= 10000 && c.product_category_name !== 'ボックス'; }), u = false;
      for (var k = 0; k < big.length && !u; k++) {
        var pid = big[k].product_id;
        if (cache[pid] == null) { try { var j = await api('/api/store/' + S.sid + '/product?id=' + pid); cache[pid] = Number((((j && j.products) || [])[0] || {}).sell_price) || 0; } catch (e) { cache[pid] = 0; } }
        if (cache[pid] >= FULL) u = true;
      }
      t.urgent = u;
    }
    drawTxs();
  }
  async function loadTxs() {
    if (S.tab === 'buy') $('#left').innerHTML = '<div class="msg">マイカの買取を読み込んでいます…</div>';
    try {
      var since = Date.now() - DAYS * 864e5, all = [];
      for (var sk = 0; sk < 600; sk += 100) {
        var j = await api('/api/store/' + S.sid + '/transaction?status=completed&transaction_kind=buy&take=100&skip=' + sk + '&orderBy=-finished_at');
        var got = (j.transactions || []); all = all.concat(got);
        if (got.length < 100 || new Date(got[got.length - 1].finished_at).getTime() < since) break;
      }
      S.txs = all.filter(function (t) { return !t.is_return && new Date(t.finished_at).getTime() >= since && (t.transaction_carts || []).length; });
      await loadDone();
      if (S.tab === 'buy') drawTxs();
      urgency();
    } catch (e) { if (S.tab === 'buy') $('#left').innerHTML = '<div class="msg err">買取を読み込めませんでした：' + esc(e.message) + '</div>'; }
  }
  function drawTxs() {
    if (S.tab !== 'buy') return;
    if (!S.txs.length) { $('#left').innerHTML = '<div class="msg">直近' + DAYS + '日の完了した買取はありません</div>'; return; }
    S.sel = S.sel || {};
    $('#left').innerHTML = '<div class="m" style="font-size:12px;color:#777;margin-bottom:6px">完了した買取（直近' + DAYS + '日）。押すとその買取のカードを全部値付けします。左の□にチェックを入れると、いくつかの買取をまとめて値付けできます。</div>' +
      '<div id="multibar" style="display:none;position:sticky;top:0;z-index:2;background:#fff7f8;border:1.5px solid #c8102e;border-radius:10px;padding:6px 10px;margin-bottom:8px;align-items:center;gap:8px"><b id="multin"></b><span style="flex:1"></span><button class="b s g" id="multiclr">選択をやめる</button><button class="b s r" id="multigo">まとめて値付け</button></div>' + S.txs.map(function (t) {
      var cs = t.transaction_carts || [], n = cs.reduce(function (a, c) { return a + (c.item_count || 0); }, 0);
      var top = cs.slice().sort(function (a, b) { return (b.unit_price || 0) - (a.unit_price || 0); })[0] || {};
      return '<div style="display:flex;gap:6px;align-items:stretch"><label style="display:flex;align-items:center;padding:0 2px;cursor:pointer"><input type="checkbox" data-mt="' + t.id + '"' + (S.sel[t.id] ? ' checked' : '') + ' style="width:20px;height:20px"></label><button class="tx' + (S.tx && S.tx.id === t.id ? ' on' : '') + '" data-tx="' + t.id + '"><div class="a">' + hm(t.finished_at) + '　受付' + esc(t.reception_number || '') + '　' + yen(t.total_price) + (isDone(t.id) ? '　<span class="tag ok">値付け済み</span>' : urgentTag(t)) + '</div>' +
        '<div class="b">' + cs.length + '種類・' + n + '点　' + esc(String(top.product__displayNameWithMeta || top.product_name || '').slice(0, 40)) + (cs.length > 1 ? ' ほか' : '') + '</div></button></div>';
    }).join('');
    R.querySelectorAll('[data-tx]').forEach(function (b) { b.onclick = function () { openTx(Number(b.dataset.tx)); }; });
    R.querySelectorAll('[data-mt]').forEach(function (b) { b.onchange = function () { if (b.checked) S.sel[b.dataset.mt] = 1; else delete S.sel[b.dataset.mt]; multiBar(); }; });
    $('#multiclr').onclick = function () { S.sel = {}; drawTxs(); };
    $('#multigo').onclick = openMulti;
    multiBar();
  }
  function multiBar() {
    var n = Object.keys(S.sel || {}).length, bar = $('#multibar'); if (!bar) return;
    bar.style.display = n ? 'flex' : 'none'; $('#multin').textContent = n + '件の買取を選択中';
  }
  function openMulti() { // 2026-12-04 いくつかの買取をまとめて値付け（同じカードは枚数を足し、原価は買取価格の平均）
    var ts = S.txs.filter(function (t) { return S.sel[t.id]; }); if (!ts.length) return;
    if (ts.length === 1) { S.sel = {}; openTx(ts[0].id); return; }
    var carts = []; ts.forEach(function (t) { (t.transaction_carts || []).forEach(function (c) { carts.push(Object.assign({}, c, { __tx: { tx: t.id, rec: t.reception_number, at: t.finished_at } })); }); });
    var at = ts.map(function (t) { return t.finished_at; }).sort()[0];
    openTx({ id: 'M' + ts.map(function (t) { return t.id; }).join('-'), multi: ts, reception_number: ts.map(function (t) { return t.reception_number; }).join('・'),
      finished_at: at, total_price: ts.reduce(function (a, t) { return a + (Number(t.total_price) || 0); }, 0), transaction_carts: carts });
  }
  function urgentTag(t) {
    if (!t.urgent) return '';
    var el = Math.floor((Date.now() - new Date(t.finished_at).getTime()) / 60e3);
    return el > LIMIT ? '　<span class="tag ng">⏰ 満額3万円以上・' + el + '分経過</span>' : '　<span class="tag wait">⏰ 満額3万円以上・残り' + (LIMIT - el) + '分</span>';
  }
  /* ---------- 入荷から選ぶ（RECOREからマイカに移した在庫など：マイカの発注管理の「納品済み」） ---------- */
  async function loadStocks() {
    if (S.tab === 'stock') $('#left').innerHTML = '<div class="msg">マイカの入荷（納品済み）を読み込んでいます…</div>';
    try {
      var j = await api('/api/store/' + S.sid + '/stocking?take=60&skip=0'), since = Date.now() - 14 * 864e5;
      S.stocks = ((j && j.data) || []).filter(function (x) { return x.status === 'FINISHED' && new Date(x.updated_at).getTime() >= since; }).map(function (x) {
        return { id: 'S' + x.id, stockId: x.id, isStock: true, reception_number: '入荷#' + x.id, finished_at: x.updated_at, total_price: Number(x.total_wholesale_price) || 0,
          supplier: x.supplier_name || '', main: x.main_product_display_name_with_meta || '', count: Number(x.product_count) || 0, items: Number(x.total_item_count) || 0 };
      });
      S.stocksSid = S.sid;
      await loadDone(); drawStocks();
    } catch (e) { if (S.tab === 'stock') $('#left').innerHTML = '<div class="msg err">入荷を読み込めませんでした：' + esc(e.message) + '</div>'; }
  }
  function drawStocks() {
    if (S.tab !== 'stock') return;
    if (!S.stocks || !S.stocks.length) { $('#left').innerHTML = '<div class="msg">直近14日の納品済みの入荷はありません</div>'; return; }
    $('#left').innerHTML = '<div class="m" style="font-size:12px;color:#777;margin-bottom:6px">マイカの発注管理で納品済みの入荷（直近14日）。RECOREから移した在庫は仕入先「初期在庫」です。押すとその入荷のカードを全部値付けします。原価は入荷の仕入値です。</div>' + S.stocks.map(function (t) {
      return '<button class="tx' + (S.tx && S.tx.id === t.id ? ' on' : '') + '" data-st="' + esc(t.id) + '"><div class="a">' + hm(t.finished_at) + '　入荷#' + esc(t.stockId) + '　' + yen(t.total_price) + (isDone(t.id) ? '　<span class="tag ok">値付け済み</span>' : '') + '</div>' +
        '<div class="b">仕入先 ' + esc(t.supplier) + '　' + t.count + '種類・' + t.items + '点　' + esc(String(t.main).slice(0, 34)) + (t.count > 1 ? ' ほか' : '') + '</div></button>';
    }).join('');
    R.querySelectorAll('[data-st]').forEach(function (b) { b.onclick = function () { openStock(b.dataset.st); }; });
  }
  async function openStock(id) {
    var t = (S.stocks || []).find(function (x) { return x.id === id; }); if (!t) return;
    if (!t.transaction_carts) {
      $('#lines').innerHTML = '<div class="msg">入荷の中身を読み込んでいます…</div>';
      try {
        var d = await api('/api/store/' + S.sid + '/stocking/' + t.stockId), sp = (d && d.data && d.data.stocking_products) || [];
        t.transaction_carts = sp.map(function (p) { return { product_id: p.product_id, unit_price: Number(p.unit_price) || 0, item_count: Number(p.actual_item_count || p.planned_item_count) || 0, product__displayNameWithMeta: p.product__displayNameWithMeta || p.product_display_name || p.product_name || '' }; });
      } catch (e) { $('#lines').innerHTML = '<div class="msg err">入荷の中身を読み込めませんでした：' + esc(e.message) + '</div>'; return; }
    }
    openTx(t);
  }
  async function openTx(id) {
    var t = typeof id === 'object' ? id : S.txs.find(function (x) { return x.id === id; }); if (!t) return;
    S.tx = t; S.lines = []; S.skipped = 0; $('#result').innerHTML = ''; drawTxs(); drawStocks();
    $('#rtitle').innerHTML = '販売価格 <small>' + (t.multi ? 'まとめて ' + t.multi.length + '件（受付' + esc(t.reception_number) + '・買取 ' + yen(t.total_price) + '）' : t.isStock ? '入荷#' + esc(t.stockId) + '（' + hm(t.finished_at) + '・仕入先 ' + esc(t.supplier) + '・' + yen(t.total_price) + '）' : '受付' + esc(t.reception_number || '') + '（' + hm(t.finished_at) + '・買取 ' + yen(t.total_price) + '）') + '</small>';
    $('#lines').innerHTML = '<div class="msg">カードを読み込んでいます…</div>';
    // 【@100】のようなまとめ買い（ポケモン/トレーナーズ）は振替して売るので、値付けの対象にしない
    var bulk = function (c) { return /【@|ポケモン\/トレーナーズ/.test(String(c.product__displayNameWithMeta || c.product_name || '')) || c.product_category_name === 'ボックス'; }; // BOX・未開封品も出さない
    var carts = (t.transaction_carts || []).filter(function (c) { return c.product_id && !bulk(c); }), seen = {};
    S.skipped = (t.transaction_carts || []).filter(bulk).length;
    for (var k = 0; k < carts.length; k += 10) {
      if (S.tx !== t) return;
      await Promise.all(carts.slice(k, k + 10).map(async function (c) {
        if (seen[c.product_id]) return; seen[c.product_id] = 1;
        try { var j = await api('/api/store/' + S.sid + '/product?id=' + c.product_id); var p = ((j && j.products) || [])[0]; if (p && /BOX|未開封/.test(kindOf(p).kind)) { S.skipped++; return; } if (p) {
            var same = (t.transaction_carts || []).filter(function (x) { return x.product_id === c.product_id; }), qty = same.reduce(function (a, x) { return a + (x.item_count || 0); }, 0);
            var unit = qty ? Math.round(same.reduce(function (a, x) { return a + (Number(x.unit_price) || 0) * (x.item_count || 0); }, 0) / qty) : c.unit_price; // まとめたときは買取価格の平均
            var ln = add(p, unit || c.unit_price, true, qty);
            if (ln && t.multi) { var seenTx = {}; ln.txs = same.map(function (x) { return x.__tx; }).filter(function (x) { if (!x || seenTx[x.tx]) return false; seenTx[x.tx] = 1; return true; }); ln.at = ln.txs.map(function (x) { return x.at; }).sort()[0]; }
          } } catch (e) { }
      }));
    }
    if (S.tx !== t) return;
    S.lines.sort(function (a, b) { return b.cost - a.cost; });
    drawLines(); S.lines.forEach(run);
    if (S.skipped) $('#result').innerHTML = '<div class="hint">【@○○】のまとめ買いとBOX・未開封品（' + S.skipped + '件）は、ここでは値付けしません</div>';
    if (!S.lines.length) $('#lines').innerHTML = '<div class="msg">この' + (t.isStock ? '入荷' : '買取') + 'には値付けするカードがありません</div>';
  }

  /* ---------- 在庫から探す ---------- */
  async function search(v) {
    if (S.tab !== 'search' || !$('#res')) return;
    if (!v || v.length < 2) { $('#res').innerHTML = '<div class="msg">商品名を2文字以上入れてください（この店の在庫から探します）</div>'; return; }
    $('#res').innerHTML = '<div class="msg">検索中…</div>';
    try {
      var j = await api('/api/store/' + S.sid + '/product?is_active=true&stock_number_gte=1&take=40&skip=0&display_name=' + encodeURIComponent(v));
      var rs = ((j && j.products) || []).filter(function (p) { var k = kindOf(p).kind; return k !== 'BOX' && k !== '未開封'; });
      if (!rs.length) { $('#res').innerHTML = '<div class="msg">在庫のある商品が見つかりませんでした</div>'; return; }
      $('#res').innerHTML = rs.map(function (p, i) {
        var k = kindOf(p);
        return '<div class="it">' + (p.image_url ? '<img src="' + esc(p.image_url) + '" loading="lazy">' : '<span class="noimg"></span>') +
          '<div class="g"><div class="n">' + esc(p.displayNameWithMeta || p.display_name) + '</div><div class="m">' + pill(k) +
          (p.condition_option_display_name ? esc(p.condition_option_display_name) + '　' : '') + '在庫 ' + (p.stock_number || 0) + '　販売 ' + yen(nowPrice(p)) + '　原価 ' + yen(p.average_wholesale_price) + '</div></div>' +
          '<button class="b s" data-pick="' + i + '">追加</button></div>';
      }).join('');
      R.querySelectorAll('[data-pick]').forEach(function (b) { b.onclick = function () { var c = add(rs[Number(b.dataset.pick)], null); if (c) { drawLines(); run(c); } }; });
    } catch (e) { $('#res').innerHTML = '<div class="msg err">検索できませんでした：' + esc(e.message) + '</div>'; }
  }
  function pill(k) { return '<span class="pill' + (k.kind === 'PSA' ? ' psa' : k.kind === 'BOX' ? ' box' : k.kind === '未開封' ? ' mikai' : '') + '">' + esc(k.kind + (k.grade || '')) + '</span>'; }

  /* ---------- 値付けの行 ---------- */
  function add(p, buyUnit, quiet, qty) {
    if (S.lines.some(function (x) { return x.id === p.id; })) return null;
    var k = kindOf(p), cost = Number(buyUnit) || Number(p.average_wholesale_price) || 0;
    var c = { market: Number(p.item_market_price) || 0, buyTable: Number(p.item_buy_price) || 0, tx: S.tx && buyUnit ? S.tx.id : '', rec: S.tx && buyUnit ? S.tx.reception_number : '', at: S.tx && buyUnit ? S.tx.finished_at : '', id: p.id, name: p.displayNameWithMeta || p.display_name, condLabel: p.condition_option_display_name || '', kind: k.kind, grade: k.grade || '', cond: condOf(p, k.kind),
      cost: Math.round(cost), costFrom: buyUnit ? (S.tx && S.tx.isStock ? '入荷の仕入値' : '今回の買取価格') : '平均原価', now: nowPrice(p), full: Number(p.sell_price) || 0, stock: p.stock_number || 0, qty: (p.stock_number || 0) > 0 ? Math.max(1, Math.min(Number(qty) || 1, p.stock_number)) : 0, img: p.image_url || '', price: 0, manual: false, loading: true, state: '' };
    S.lines.push(c); if (!quiet) $('#result').innerHTML = '';
    return c;
  }
  async function run(c) { await price(c); if (S.lines.indexOf(c) >= 0) drawLine(c); }
  function lineHtml(c) {
    var h = '<div class="line' + (lineNeed(c) ? ' need' : '') + '" data-line="' + c.id + '"><div class="it">' + (c.img ? '<img src="' + esc(c.img) + '">' : '<span class="noimg"></span>') +
      '<div class="g"><div class="n">' + esc(c.name) + '</div><div class="m">' + pill(c) + (c.condLabel ? esc(c.condLabel) + '　' : '') + '在庫 ' + c.stock + '　今 ' + yen(c.now) + '　原価 ' + (c.cost ? yen(c.cost) + '<small>（' + c.costFrom + '）</small>' : '不明') + '</div></div>' +
      '<div style="display:flex;flex-direction:column;gap:4px;flex:none">' +
      (Math.max(c.price || 0, c.now) >= LINE ? '<span class="nl" style="color:#7a5b00">承認が必要（5万円以上）</span>' : '<label class="nl"><input type="checkbox" data-ap="' + c.id + '"' + (c.forceAp ? ' checked' : '') + '> 承認を取る</label>') +
      '<label class="nl"><input type="checkbox" data-nl="' + c.id + '"' + (c.nolabel ? ' checked' : '') + '> ラベルを印刷しない</label></div></div>';
    if (c.state === 'done') return h + '<div class="st ok">' + (c.same ? '価格はそのまま（' + yen(c.price) + '）' : 'マイカに ' + yen(c.price) + ' で反映しました') + (c.printed ? '・ラベル ' + c.printed + '枚を印刷に回しました' : '') + '</div>' + (c.perr ? '<div class="st ng">' + esc(c.perr) + '</div>' : '') + '</div>';
    if (c.state === 'wait') return h + '<div class="st wait">' + yen(c.price) + ' で役員の承認待ち（' + esc(c.req || '') + '）。承認されたら自動でマイカに反映します</div></div>';
    if (c.loading) return h + '<div class="st info">価格を調べています…</div></div>';
    if (c.plan) {
      h += '<div class="cd">' + c.plan.list.map(function (x, i) { return '<button type="button" class="' + (x.p === c.price ? 'use' : '') + '" data-chip="' + i + '" title="' + esc(x.why) + '">' + x.k + ' ' + yen(x.p) + '</button>'; }).join('') + '</div>';
      h += '<div class="m" style="font-size:12px;color:#555">' + (c.ref && c.ref.price ? '<span style="display:inline-block;background:' + ({ A: '#4ade80', 'A-': '#facc15', B: '#f87171', C: '#60a5fa', D: '#c084fc' }[c.ref.use] || '#d4d4d8') + ';color:#111;font-weight:700;font-size:14px;padding:2px 8px;border-radius:6px;margin-right:4px">ラッシュ' + (c.kind === 'PSA' ? '' : '状態') + esc(c.ref.use) + '：' + yen(c.ref.price) + '</span>' + (c.ref.so ? '（売切）' : '') + '　<a href="' + esc(c.ref.url) + '" target="_blank">ラッシュで見る</a>　' : '') +
        '使った候補：' + esc(c.plan.list.filter(function (x) { return x.use; })[0].why) + '</div>';
      if (c.ref && c.ref.price && c.price) {
        var gap = Math.floor((1 - c.price / c.ref.price) * 10 + 1e-9) * 10;
        if (gap >= 30) h += '<div class="st wait" style="margin-top:6px;font-weight:700">⚠ ラッシュ価格と' + gap + '%以上の差があります。</div>';
      }
    }
    if (c.kind === 'PSA' && c.snk) h += snkHtml('スニダン PSA' + c.grade, c.snk);
    if (c.psaLoading) h += '<div class="ref">スニダン PSA10・PSA9：調べています…</div>';
    else if (c.psa) h += snkHtml('参考 スニダン PSA10', c.psa) + snkHtml('参考 スニダン PSA9', c.psa9);
    if (c.full >= FULL && S.tx && !S.tx.isStock && !c.state) { var el = Math.floor((Date.now() - new Date(c.at || S.tx.finished_at).getTime()) / 60e3); h += '<div class="' + (el > LIMIT ? 'st ng' : 'hint') + '">⏰ 満額' + yen(c.full) + '：買取から' + el + '分' + (el > LIMIT ? '（1時間を過ぎています）' : '（残り' + (LIMIT - el) + '分）') + '</div>'; }
    var cl = (c.ref && c.ref.cands) || (c.refFail && c.refFail.cands);
    if (cl) h += '<div class="hint">ラッシュに同じ名前の旧裏が' + cl.length + '種類あります。' + (c.ref && c.ref.guess ? 'マイカの相場に近い「' + esc(c.ref.label) + '」で計算しました。' : '') + '違うときは押して選び直してください：<br>' +
      cl.map(function (x, i) { return '<button type="button" class="b s g" style="margin:3px 4px 0 0' + (c.ref && x.hit && c.ref.url === x.hit.url ? ';border-color:#c8102e;color:#c8102e' : '') + '" data-cand="' + i + '">' + (c.ref && x.hit && c.ref.url === x.hit.url ? '✓ ' : '') + esc(x.label) + (x.hit ? '：' + yen(x.hit.price) + (x.hit.so ? '（売切）' : '') : '：状態' + esc(c.cond) + 'なし（' + esc(x.other) + '）') + '</button>'; }).join('') + '</div>';
    if (c.err) h += '<div class="hint">' + esc(c.err) + (c.cost ? '（参考：原価÷0.8＝' + yen(snap(c.cost / 0.8)) + '／原価÷0.7＝' + yen(snap(c.cost / 0.7)) + '）' : '') + '</div>';
    return h + '<div class="row"><span class="lab">販売価格</span><input class="f big" data-price="' + c.id + '" type="text" inputmode="numeric" autocomplete="off" value="' + (c.price || '') + '" placeholder="金額">' +
      (c.manual ? '<span class="tag wait">手で変更</span>' + (c.plan ? '<button class="b s g" data-reset="' + c.id + '">自動に戻す</button>' : '') : '') +
      (c.stock > 0 ? '' : '<span class="tag ng" style="margin-left:auto">在庫0のためラベルなし</span>') + '<span class="lab"' + (c.stock > 0 ? ' style="margin-left:auto"' : '') + '>ラベル</span><input class="f" data-qty="' + c.id + '" type="text" inputmode="numeric" value="' + c.qty + '" style="width:56px;text-align:right;display:inline-block">枚</div><div data-calc="' + c.id + '"></div></div>';
  }
  function bindLine(c) {
    var el = R.querySelector('[data-line="' + c.id + '"]'); if (!el) return;
    var nl = el.querySelector('[data-nl]'); if (nl) nl.onchange = function () { c.nolabel = nl.checked; drawSum(); };
    var fa = el.querySelector('[data-ap]'); if (fa) fa.onchange = function () { c.forceAp = fa.checked; drawLine(c); };
    el.querySelectorAll('[data-cand]').forEach(function (b) { b.onclick = function () { // 旧裏：候補を選び直す
      var cl = (c.ref && c.ref.cands) || (c.refFail && c.refFail.cands), x = cl[Number(b.dataset.cand)];
      if (!x.hit) { b.textContent = 'このカードはラッシュに状態' + c.cond + 'がありません（' + x.other + '）'; return; }
      x.hit.cands = cl; x.hit.guess = false; x.hit.label = x.label; c.pickRef = x.hit; c.manual = false; run(c);
    }; });
    el.querySelectorAll('[data-chip]').forEach(function (b) { b.onclick = function () { var x = c.plan.list[Number(b.dataset.chip)]; c.price = x.p; c.manual = !x.use; drawLine(c); }; });
    var qi = el.querySelector('[data-qty]'); if (qi) qi.oninput = function () { c.qty = Math.max(0, Math.floor(Number(String(qi.value).normalize('NFKC').replace(/[^0-9]/g, ''))) || 0); };
    var rs = el.querySelector('[data-reset]'); if (rs) rs.onclick = function () { c.manual = false; c.price = c.plan.price; drawLine(c); };
    var inp = el.querySelector('[data-price]');
    if (inp) {
      inp.oninput = function () { c.price = Math.floor(Number(String(inp.value).normalize('NFKC').replace(/[,，円\s]/g, ''))) || 0; c.manual = !c.plan || c.price !== c.plan.price; drawCalc(c); drawSum(); };
      inp.onblur = function () { drawLine(c); }; // 手で入れた金額でも、ラッシュとの差の注意を出し直す
      drawCalc(c);
    }
  }
  function drawLine(c) { var el = R.querySelector('[data-line="' + c.id + '"]'); if (!el) return; el.outerHTML = lineHtml(c); bindLine(c); drawSum(); }
  function drawLines() {
    if (!S.lines.length) { $('#lines').innerHTML = '<div class="msg">左で買取を選ぶか、在庫から探して「追加」してください</div>'; drawSum(); return; }
    $('#lines').innerHTML = S.lines.map(lineHtml).join('');
    S.lines.forEach(bindLine); drawSum();
  }
  function drawCalc(c) {
    var el = R.querySelector('[data-calc="' + c.id + '"]'); if (!el) return;
    if (!c.price) { el.innerHTML = ''; return; }
    var ln = R.querySelector('[data-line="' + c.id + '"]'); if (ln) ln.classList.toggle('need', !!lineNeed(c)); // 2026-12-04 true/falseで渡す（undefinedだと黄色が反転して、承認不要のカードが黄色になっていた）
    var m = marginOf(c.price, c.cost), h = '<div class="m" style="font-size:13px;margin-top:4px">粗利 <b>' + (c.cost ? yen(c.price - c.cost) + '（' + pct(m) + '）' : '原価が不明です') + '</b>' +
      (c.price >= LINE ? '　<span class="pill cash">現金のみ</span>' : '') + (lineNeed(c) ? '　<span class="tag wait">' + (c.forceAp && Math.max(c.price || 0, c.now) < LINE ? '承認を取ります（任意）' : '役員の承認が必要') + '</span>' : '') + (c.price === c.now ? '　<span class="tag ok">今の価格と同じ</span>' : '') + '</div>';
    if (!okPrice(c.price)) h += '<div class="st ng">値付けのルールに合わない金額です（近い金額：' + yen(snap(c.price)) + '）</div>';
    if (m != null && m < 0) h += '<div class="st ng">原価割れです</div>';
    else if (m != null && m < LOW_MARGIN) h += '<div class="st" style="background:#ffedd5;color:#9a3412">粗利が20%未満です（' + pct(m) + '）。この価格でよいか確認してください</div>';
    el.innerHTML = h;
  }
  function targets() { return S.lines.filter(function (c) { return !c.state && !c.loading && c.price > 0 && (c.price !== c.now || c.forceAp); }); }
  // 価格が今と同じカード：マイカは書きかえず、承認もいらない。ラベルだけ印刷する（買い取ったカードには値札が要るため）
  function sameOnes() { return S.lines.filter(function (c) { return !c.state && !c.loading && c.price > 0 && c.price === c.now && !c.forceAp && c.qty > 0 && c.stock > 0 && !c.nolabel && $('#label').checked; }); }
  function drawSum() {
    var t = targets(), ap = t.filter(needApproval), now = t.filter(function (c) { return !needApproval(c); });
    var bad = t.filter(function (c) { return !okPrice(c.price) || (c.cost && c.price < c.cost); }), busy = S.lines.some(function (c) { return c.loading; });
    var same = sameOnes();
    $('#sum').innerHTML = S.lines.length ? '<div style="margin-top:10px;font-weight:800">すぐ反映 ' + now.length + '件・承認の依頼 ' + ap.length + '件' + (same.length ? '・価格そのまま（ラベルだけ） ' + same.length + '件' : '') +
      (busy ? '<span style="color:#777">（調べ中）</span>' : '') + (bad.length ? '<span class="err">（ルールに合わない金額・原価割れ：' + bad.length + '件）</span>' : '') + '</div>' : '';
    $('#go').disabled = (!t.length && !same.length) || !!bad.length || busy || S.busy;
  }

  /* ---------- 承認依頼の画像（LINE WORKSに文章といっしょに送る） ---------- */
  function hbLoadImg(u) {
    if (!u) return Promise.resolve(null);
    return fetch(GAS + '?action=img&u=' + encodeURIComponent(u)).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.ok) return null;
      return new Promise(function (res) { var im = new Image(); im.onload = function () { res(im); }; im.onerror = function () { res(null); }; im.src = 'data:' + j.mime + ';base64,' + j.b64; });
    }).catch(function () { return null; });
  }
  async function hbImages(lines, head) { // カード画像つきの承認表（12枚ずつ1枚の画像）
    var imgs = await Promise.all(lines.map(function (c) { return Promise.race([hbLoadImg(c.img), new Promise(function (r) { setTimeout(function () { r(null); }, 15000); })]); }));
    var PER = 12, out = [];
    for (var p = 0; p * PER < lines.length; p++) out.push(hbDraw(lines.slice(p * PER, p * PER + PER), imgs.slice(p * PER, p * PER + PER), head, p + 1, Math.ceil(lines.length / PER)));
    return out;
  }
  function hbDraw(list, imgs, head, pg, np) {
    var COLS = Math.min(4, Math.max(2, list.length)), CW = 240, CH = 470, GAP = 12, PAD = 24, W = PAD * 2 + COLS * CW + (COLS - 1) * GAP;
    var rows = Math.ceil(list.length / COLS), HEAD = 110, H = HEAD + PAD + rows * (CH + GAP) + 12;
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H; var c = cv.getContext('2d');
    var F = '"Hiragino Sans","Noto Sans JP","Yu Gothic","Meiryo",sans-serif';
    function fit(s, w) { s = String(s || ''); if (c.measureText(s).width <= w) return s; while (s.length > 1 && c.measureText(s + '…').width > w) s = s.slice(0, -1); return s + '…'; }
    function wrap2(s, w) { s = String(s || ''); if (c.measureText(s).width <= w) return [s]; var k = s.length; while (k > 1 && c.measureText(s.slice(0, k)).width > w) k--; return [s.slice(0, k), fit(s.slice(k), w)]; }
    c.fillStyle = '#f6f5f2'; c.fillRect(0, 0, W, H); c.fillStyle = '#1f1d1a'; c.fillRect(0, 0, W, HEAD - 8); c.textBaseline = 'top';
    c.fillStyle = '#e8c23a'; c.font = 'bold 30px ' + F; c.fillText(fit(head.title + (np > 1 ? '　（' + pg + '/' + np + '枚目）' : ''), W - PAD * 2), PAD, 14);
    c.fillStyle = '#fff'; c.font = 'bold 18px ' + F; c.fillText(fit(head.sub, W - PAD * 2), PAD, 60);
    list.forEach(function (m, i) {
      var x = PAD + (i % COLS) * (CW + GAP), y = HEAD + PAD - 8 + Math.floor(i / COLS) * (CH + GAP);
      c.fillStyle = '#fff'; c.fillRect(x, y, CW, CH); c.strokeStyle = '#e1ddd3'; c.lineWidth = 2; c.strokeRect(x, y, CW, CH);
      var im = imgs[i], ih = 230;
      if (im) { var r = Math.min((CW - 16) / im.width, ih / im.height), dw = im.width * r, dh = im.height * r; c.drawImage(im, x + (CW - dw) / 2, y + 10 + (ih - dh) / 2, dw, dh); }
      else { c.fillStyle = '#eee'; c.fillRect(x + 8, y + 10, CW - 16, ih); c.fillStyle = '#999'; c.font = '14px ' + F; c.fillText('画像なし', x + CW / 2 - 28, y + 120); }
      var ty = y + 250, kind = (m.kind || '') + (m.grade || '');
      c.font = 'bold 15px ' + F; c.fillStyle = /PSA/.test(kind) ? '#2952a3' : '#666'; c.fillText(fit((kind ? kind + '　' : '') + (m.cond || m.condLabel || ''), CW - 16), x + 8, ty);
      c.fillStyle = '#1f1d1a'; c.font = 'bold 15px ' + F; wrap2(String(m.name || '').replace(/《[^》]*》/g, ''), CW - 16).forEach(function (l, k) { c.fillText(l, x + 8, ty + 20 + k * 19); });
      c.font = '15px ' + F; c.fillStyle = '#666'; c.fillText(fit('今 ' + yen(m.now), CW - 16), x + 8, ty + 64);
      c.font = 'bold 26px ' + F; c.fillStyle = '#c8102e'; c.fillText(fit('→ ' + yen(m.price), CW - 16), x + 8, ty + 84);
      var mg = m.price > 0 && m.cost > 0 ? (m.price - m.cost) / m.price : null;
      c.font = 'bold 15px ' + F; c.fillStyle = mg != null && mg < 0.1 ? '#c8102e' : '#1f1d1a';
      c.fillText(fit(m.cost ? '原価 ' + yen(m.cost) + '　粗利 ' + Math.round(mg * 1000) / 10 + '%' : '原価 不明', CW - 16), x + 8, ty + 120);
      c.font = '12.5px ' + F; c.fillStyle = '#15803d'; var ry = ty + 144;
      (m.refs || []).slice(0, 3).forEach(function (t) { c.fillText(fit(t, CW - 16), x + 8, ry); ry += 19; });
    });
    return cv.toDataURL('image/jpeg', 0.8).split(',')[1];
  }

  /* ---------- マイカに反映・承認を依頼 ---------- */
  async function putPrice(pid, price) {
    await api('/api/store/' + S.sid + '/product/' + pid, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ specific_sell_price: price }) });
    var j = await api('/api/store/' + S.sid + '/product?id=' + pid), p = ((j && j.products) || [])[0];
    if (!p || Number(p.specific_sell_price) !== Number(price)) throw new Error('マイカの価格が変わっていません');
  }
  function label(c) {
    if (!$('#label').checked || !c.qty || c.nolabel || c.stock <= 0) return;
    try { printLabels(c.id, c.qty, c.stock); c.printed = c.qty; } catch (e) { c.perr = 'ラベルを印刷できませんでした：' + e.message; }
  }
  function logLine(c, result, req) {
    return { pid: c.id, name: c.name, kind: c.kind + (c.grade || ''), cond: c.condLabel, cost: c.cost, full: c.full, now: c.now, price: c.price,
      how: c.manual ? '手入力' : (c.how || ''), manual: !!c.manual, ref: c.ref && c.ref.price ? 'ラッシュ' + c.ref.use : '', refPrice: c.ref && c.ref.price ? c.ref.price : '',
      result: result, req: req || '', labels: c.printed || 0, tx: c.tx || '', rec: c.rec || '', at: c.at || '', _txs: c.txs || null };
  }
  function postLog(lines, staff) { // 本部の「販売値付け」タブに記録（失敗しても値付けは止めない）
    if (!lines.length) return;
    // まとめて値付けしたカードは、買取ごとに1行ずつ記録する（どの買取を値付けしたか・1時間ルールが分かるように）
    lines = [].concat.apply([], lines.map(function (l) { var tx = l._txs; delete l._txs; return tx ? tx.map(function (x, i) { return Object.assign({}, l, { tx: x.tx, rec: x.rec, at: x.at, labels: i ? 0 : l.labels }); }) : [l]; }));
    fetch(GAS, { method: 'POST', body: JSON.stringify({ action: 'nezuke', store: SHORT[S.sid], staff: staff || S.staff, lines: lines }) }).then(function (r) { return r.json(); })
      .then(function (j) { if (j && j.ok) lines.forEach(function (l) { if (l.tx) { S.done = S.done || {}; S.done[l.tx] = new Date().toISOString(); } }); }).catch(function () { });
  }
  function markTx() { if (!S.tx) return; var d = store(doneKey()) || {}; d[S.tx.id] = Date.now(); (S.tx.multi || []).forEach(function (t) { d[t.id] = Date.now(); }); if (S.tx.multi) { S.sel = {}; } Object.keys(d).forEach(function (k) { if (Date.now() - d[k] > 14 * 864e5) delete d[k]; }); store(doneKey(), d); }
  async function submit() {
    if (S.busy) return;
    var out = $('#result'), staff = $('#staff').value.trim(), t = targets();
    if (!staff) { out.innerHTML = '<div class="st ng">上の「担当」に名前を入れてください</div>'; return; }
    var same = sameOnes();
    if (!t.length && !same.length) return;
    S.staff = staff; try { localStorage.setItem('ndk_hanbai_staff', staff); } catch (e) { }
    S.busy = true; drawSum(); out.innerHTML = '<div class="st wait">送信中…</div>';
    var msgs = [], ap = t.filter(needApproval), now = t.filter(function (c) { return !needApproval(c); });
    var ok = 0, ng = [];
    for (var i = 0; i < now.length; i++) {
      try { await putPrice(now[i].id, now[i].price); now[i].state = 'done'; ok++; label(now[i]); drawLine(now[i]); } catch (e) { ng.push(now[i].name + '：' + e.message); }
    }
    same.forEach(function (c) { c.same = true; c.state = 'done'; label(c); drawLine(c); });
    if (ok) msgs.push('<div class="st ok">' + ok + '件をマイカに反映しました</div>');
    if (same.length) msgs.push('<div class="st ok">価格が今と同じ ' + same.length + '件は、マイカはそのままでラベルだけ印刷に回しました</div>');
    if (ng.length) msgs.push('<div class="st ng">反映できなかったもの：<br>' + ng.map(esc).join('<br>') + '</div>');
    if (ap.length) {
      try {
        var body = { action: 'hanbai', store: SHORT[S.sid], requester: staff, comment: '販売値付けツール' + (S.tx ? '（買取 受付' + (S.tx.reception_number || '') + '）' : '') + '・承認されると自動でマイカに反映', lines: ap.map(function (c) {
          return { pid: c.id, name: c.name, cond: c.condLabel, kind: c.kind + c.grade, cost: c.cost, now: c.now, price: c.price,
            source: (c.manual ? '手入力' : '自動（' + (c.how || '') + '）') + (c.ref && c.ref.price ? '／ラッシュ' + c.ref.use + ' ' + yen(c.ref.price) : ''),
            low: c.snk ? c.snk.min || '' : '', last: c.snk ? c.snk.price || '' : '', url: (c.snk && c.snk.url) || (c.ref && c.ref.url) || '' };
        }) };
        try { // カード画像つきの承認表（画像が作れなくても文章だけで依頼する）
          out.innerHTML = '<div class="st wait">承認依頼の画像を作っています…</div>';
          body.images = await hbImages(ap.map(function (c) {
            var refs = [];
            if (c.ref && c.ref.price) refs.push('ラッシュ' + c.ref.use + ' ' + yen(c.ref.price));
            if (c.kind === 'PSA' && c.snk && (c.snk.min || c.snk.price)) refs.push('スニダン 最安' + (c.snk.min ? yen(c.snk.min) : 'なし') + '／取引' + (c.snk.price ? yen(c.snk.price) : 'なし'));
            if (c.psa && (c.psa.min || c.psa.price)) refs.push('PSA10 最安' + (c.psa.min ? yen(c.psa.min) : 'なし') + '／取引' + (c.psa.price ? yen(c.psa.price) : 'なし'));
            if (c.psa9 && (c.psa9.min || c.psa9.price)) refs.push('PSA9 最安' + (c.psa9.min ? yen(c.psa9.min) : 'なし') + '／取引' + (c.psa9.price ? yen(c.psa9.price) : 'なし'));
            return { img: c.img, name: c.name, kind: c.kind, grade: c.grade, cond: c.condLabel, now: c.now, price: c.price, cost: c.cost, refs: refs };
          }), { title: SHORT[S.sid] + '店　販売価格の承認依頼', sub: '依頼者 ' + staff + '　' + ap.length + '枚' + (S.tx ? '　買取 受付' + (S.tx.reception_number || '') : '') });
        } catch (e) { body.images = []; }
        var j = await fetch(GAS, { method: 'POST', body: JSON.stringify(body) }).then(function (r) { return r.json(); });
        if (!j.ok) throw new Error(j.error || '送信できませんでした');
        var pend = store('ndk_nezuke_pend') || {};
        pend[j.id] = { sid: S.sid, at: Date.now(), items: ap.map(function (c) { return { log: logLine(c, '承認後に反映', ''), pid: c.id, price: c.price, name: c.name, qty: $('#label').checked && !c.nolabel && c.stock > 0 ? c.qty : 0, stock: c.stock }; }) };
        store('ndk_nezuke_pend', pend);
        ap.forEach(function (c) { c.state = 'wait'; c.req = j.id; drawLine(c); });
        msgs.push('<div class="st wait">LINE WORKSの店舗グループに ' + ap.length + '件の承認を依頼しました（' + esc(j.id) + '）。承認されたら自動でマイカに反映し、ラベルも印刷します。<br><b>「閉じる ×」を押すと右下に小さく残り、マイカのほかの作業をしながら承認を待てます。</b>マイカの価格は手で変えないでください。<br>※ページを再読み込みしたり、タブを閉じたりすると止まります（次にツールを開いたときに反映します）。</div>');
      } catch (e) { msgs.push('<div class="st ng">承認の依頼を送れませんでした：' + esc(e.message) + '</div>'); }
    }
    var logs = [];
    now.forEach(function (c) { if (c.state === 'done') logs.push(logLine(c, 'マイカに反映')); });
    same.forEach(function (c) { logs.push(logLine(c, '価格そのまま（ラベルだけ）')); });
    ap.forEach(function (c) { if (c.state === 'wait') logs.push(logLine(c, '承認依頼', c.req)); });
    postLog(logs, staff);
    if (!ng.length) markTx();
    out.innerHTML = msgs.join(''); S.busy = false; drawSum(); drawTxs(); loadList();
  }

  /* ---------- 承認の依頼（承認されたら自動で反映） ---------- */
  async function loadList() {
    clearInterval(S.pollT);
    if (S.dead) return;
    try {
      var j = await gas({ action: 'hlist', store: SHORT[S.sid] });
      S.list = j.list || [];
      await applyApproved();
      drawList();
      var pend = store('ndk_nezuke_pend') || {};
      if (S.list.some(function (x) { return x.status === '承認待ち'; }) || Object.keys(pend).length) S.pollT = setInterval(loadList, 15000);
      updateChip();
    } catch (e) { $('#list').innerHTML = '<div class="msg err">読み込めませんでした：' + esc(e.message) + '</div>'; if (pendCount()) S.pollT = setInterval(loadList, 30000); } // 通信が一時的に失敗しても承認チェックを止めない
  }
  async function applyApproved() {
    var pend = store('ndk_nezuke_pend') || {}, changed = false;
    for (var id in pend) {
      var p = pend[id]; if (p.sid !== S.sid) continue;
      var x = S.list.find(function (r) { return r.id === id; });
      if (!x) { if (Date.now() - p.at > 14 * 864e5) { delete pend[id]; changed = true; } continue; }
      if (x.status === '差し戻し' || x.status === '取り消し') { delete pend[id]; changed = true; markLines(id, 'back'); continue; }
      if (x.status !== '承認') continue;
      var left = [];
      var perr = '', logs = [];
      for (var i = 0; i < p.items.length; i++) {
        var it = p.items[i];
        try { await putPrice(it.pid, it.price); } catch (e) { left.push(it); continue; }
        if (it.log) { it.log.req = id; logs.push(it.log); }
        if (it.qty) { try { printLabels(it.pid, it.qty, it.stock); if (it.log) it.log.labels = it.qty; S.lines.forEach(function (c) { if (c.id === it.pid) c.printed = it.qty; }); } catch (e) { perr = e.message; } }
      }
      postLog(logs, '（承認後の自動反映）');
      if (left.length) p.items = left; else delete pend[id];
      changed = true; markLines(id, left.length ? '' : 'done');
      $('#result').innerHTML = left.length ? '<div class="st ng">承認された ' + esc(id) + ' のうち ' + left.length + '件をマイカに反映できませんでした。15秒後にもう一度試します</div>' : '<div class="st ok">承認された ' + esc(id) + ' をマイカに反映しました' + (perr ? '（ラベルは印刷できませんでした：' + esc(perr) + '）' : '') + '</div>';
    }
    if (changed) store('ndk_nezuke_pend', pend);
  }
  function markLines(id, st) { S.lines.forEach(function (c) { if (c.req === id) { c.state = st === 'back' ? '' : st; if (st === 'back') { c.manual = true; c.err = '差し戻されました。LINE WORKSで直す点を確認してください'; } drawLine(c); } }); }
  function drawList() {
    var pend = store('ndk_nezuke_pend') || {};
    if (!S.list.length) { $('#list').innerHTML = '<div class="msg">この店の依頼はまだありません</div>'; return; }
    $('#list').innerHTML = S.list.slice(0, 15).map(function (x) {
      var cls = x.status === '承認' ? 'ok' : x.status === '差し戻し' ? 'ng' : 'wait';
      var lab = x.status === '承認' ? '✅ 承認' + (x.by ? '（' + x.by + '）' : '') : x.status === '差し戻し' ? '↩️ 差し戻し' + (x.by ? '（' + x.by + '）' : '') : '⏳ 承認待ち';
      var auto = pend[x.id] ? (x.status === '承認' ? '　<span class="tag ng">マイカ反映待ち</span>' : '　<span class="tag ok">承認後に自動反映</span>') : '';
      return '<div class="rq"><div><b>' + esc(x.id) + '</b> <span class="tag ' + cls + '">' + esc(lab) + '</span>' + auto + '</div>' +
        '<div class="t">' + esc(hm(x.at) + '　' + x.requester + '　' + x.items.length + '件\n' + x.items.map(function (t) { return t.name + '　' + yen(t.price) + '（今 ' + yen(t.now) + '）'; }).join('\n')) + '</div></div>';
    }).join('');
  }

  window.__ndkNezuke = { S: S, snap: snap, machida: machida, rushSingle: rushSingle, rushBox: rushBox, price: price };
})();
