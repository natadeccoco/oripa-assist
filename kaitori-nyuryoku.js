/* ナタデココ 買取入力（試作）— マイカ上で動くブックマークレット本体
 * マイカの代わりに、このツールで買取の商品を入力して、マイカの買取受付に書き込む（査定完了にする）。
 *   カードを探すと：自社の買取表の価格＋他社（カードラッシュ）の同じ状態の販売価格。PSA10はスニダン。
 *   状態（A・A-・B・C・D）を選ぶと、決めた減額％で買取額を自動計算（A 100%／A- 90〜60%／B 50〜20%／C 20〜5%／D 5%以下は手入力）。
 *   販売価格の案は「販売値付け」と同じ出し方（町田式①〜④・PSA10はスニダン・値付けの丸め）。
 *   マイカへの書き込みは、マイカの「査定確定」と同じ（asDraft＋buy__is_assessed）。会計は今までどおりマイカで行う。
 *   試作のため、マイカに書き込めるのは通販店だけ（ほかの店は見るだけ）。承認依頼（買取＋販売価格をまとめて）は次の版。 */
(function () {
  'use strict';
  if (location.hostname !== 'pos.mycalinks.com') { alert('マイカ（pos.mycalinks.com）を開いてから押してください'); return; }
  var old = document.getElementById('ndk-nyuryoku-host'); if (old) old.remove();

  var VERSION = '2026-12-05 試作D';
  var GAS = 'https://script.google.com/macros/s/AKfycbwXHuu-X3L0qzJhvaszEIm-1xdeNIqJACQ0uM7mz5Q0hvwfdF9IuQiTKr3qmscNVmnhcQ/exec';
  var FB_URL = 'https://script.google.com/macros/s/AKfycbwl-ZCZ1LyefvSzEGkBEpTFTuFyvW0p-AYye6jBWaLP9t7-bC9_Owfeh4jKScNkFys6Fw/exec';
  var RUSH = 'https://natadecoco-rush.natadecoco-05d.workers.dev/?key=3cea41f2ef3ea5d87917a267&q=';
  var SHORT = { 322: '柏', 323: '津田沼', 324: '松戸', 325: '横浜', 326: '中野', 327: '町田', 328: '千葉中央', 390: '通販', 409: 'お台場' };
  var WRITE_OK = { 390: 1 };  // 試作：マイカに書き込める店（通販店だけ）
  var SALE_LINE = 50000;      // 販売価格がこれ以上なら役員の承認（販売値付けと同じ）
  var PSA_MIN = 0.1;          // PSA10の最低粗利（販売値付けと同じ）
  // 減額ルール（買取表の価格に対して）。雄司さん決定 12/5
  var PCTS = { 'A': [100], 'A-': [90, 80, 70, 60], 'B': [50, 40, 30, 20], 'C': [20, 15, 10, 5], 'D': [] };
  var CONDS = ['A', 'A-', 'B', 'C', 'D'];
  var DEDS = [0, 10, 20, 30]; // 傷・センタリングの減額（状態の％から足し算で引く。例：A 100% − センタリング10% ＝ 90%）。雄司さん決定 12/5

  var S = { sid: null, stores: [], prices: null, idx: null, config: null, recs: [], tx: null, lines: [], staff: '', res: [], searchT: null, busy: false };
  try { S.staff = localStorage.getItem('ndk_kaitori_staff') || localStorage.getItem('ndk_hanbai_staff') || ''; } catch (e) { }

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function yen(n) { return Math.round(Number(n) || 0).toLocaleString() + '円'; }
  function N(s) { return String(s == null ? '' : s).normalize('NFKC').toUpperCase().replace(/\s+/g, ''); }
  function hm(iso) { if (!iso) return ''; var x = new Date(new Date(iso).getTime() + 9 * 3600e3); return (x.getUTCMonth() + 1) + '/' + x.getUTCDate() + ' ' + String(x.getUTCHours()).padStart(2, '0') + ':' + String(x.getUTCMinutes()).padStart(2, '0'); }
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

  /* ---------- 画面 ---------- */
  var host = document.createElement('div'); host.id = 'ndk-nyuryoku-host';
  host.setAttribute('style', 'position:fixed;inset:0;z-index:2147483000');
  document.body.appendChild(host);
  var R = host.attachShadow({ mode: 'open' });
  R.innerHTML = '<style>' +
    ':host{all:initial}*{box-sizing:border-box}' +
    '.bg{position:fixed;inset:0;background:rgba(20,20,25,.45);display:flex;justify-content:center;padding:14px;font-family:"Hiragino Sans","Noto Sans JP","Yu Gothic UI",Meiryo,sans-serif;color:#1d1d22;font-size:14px;line-height:1.55}' +
    '.win{background:#f6f5f2;border-radius:14px;width:100%;max-width:1340px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 10px 40px rgba(0,0,0,.35)}' +
    '.hd{background:#1d1d22;color:#fff;padding:10px 16px;display:flex;align-items:center;gap:12px;flex-wrap:wrap}' +
    '.hd h1{font-size:17px;margin:0;font-weight:800}.hd h1 b{color:#e8c23a}.hd .v{font-size:11px;color:#e8c23a}.hd .sp{flex:1}' +
    '.hd select,.hd input{font:inherit;font-size:13px;padding:4px 8px;border-radius:7px;border:0}' +
    '.hd label{font-size:12px;display:inline-flex;gap:6px;align-items:center}' +
    '.hd button{all:unset;cursor:pointer;color:#fff;font-weight:700;padding:5px 10px;border-radius:8px;background:rgba(255,255,255,.14)}.hd button.fbb{background:#2563eb}' +
    '.body{flex:1;overflow:auto;padding:14px 16px;display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:16px;align-items:start}' +
    '@media (max-width:900px){.body{grid-template-columns:1fr}}' +
    '.col{min-width:0}h2{font-size:15px;margin:2px 0 8px}h2 small{font-weight:400;color:#888}' +
    '.box{background:#fff;border:1.5px solid #e5e2da;border-radius:12px;padding:12px 14px;margin-bottom:12px}' +
    '.test{background:#fff4c2;border:1.5px solid #e8c23a;color:#5c4300;border-radius:10px;padding:8px 12px;font-weight:700;font-size:13px;margin-bottom:12px;grid-column:1/-1}' +
    'input.q,input.f{display:block;width:100%;padding:8px 10px;border:1.5px solid #d6d2c8;border-radius:8px;font:inherit;background:#fff}' +
    'input.n{font:inherit;font-weight:800;text-align:right;padding:5px 8px;border:1.5px solid #d6d2c8;border-radius:8px;width:110px}input.n.c{width:60px}' +
    '.rec{display:block;width:100%;text-align:left;border:1.5px solid #e5e2da;background:#fff;border-radius:10px;padding:7px 10px;margin-bottom:6px;cursor:pointer;font:inherit}.rec:hover{border-color:#1d1d22}.rec.on{border-color:#c8102e;background:#fff7f8}' +
    '.rec .a{font-weight:800}.rec .b{font-size:12px;color:#666}' +
    '#res{max-height:56vh;overflow:auto;margin-top:8px}' +
    '.it{display:flex;gap:10px;align-items:flex-start;padding:8px 0;border-top:1px solid #eceae4}.it:first-child{border-top:0}' +
    '.it img,.noimg{width:48px;height:66px;object-fit:contain;border-radius:4px;background:#f2f0ea;flex:none}' +
    '.it .g{flex:1;min-width:0}.it .n{font-weight:700;font-size:13px;word-break:break-all}.it .m{color:#777;font-size:12px}.it .y{font-size:12.5px;font-weight:800;color:#1d1d22}' +
    '.cbtn{display:flex;flex-wrap:wrap;gap:5px;margin-top:5px}.cbtn button{all:unset;cursor:pointer;font-size:12.5px;font-weight:800;border:1.5px solid #d6d2c8;border-radius:7px;padding:2px 9px;background:#fff}.cbtn button:hover{border-color:#c8102e;color:#c8102e}' +
    '.cbtn button.psa{border-color:#2952a3;color:#2952a3}' +
    '.line{border-top:1px solid #d6d2c8;padding:10px 0;display:flex;gap:10px}.line:first-child{border-top:0;padding-top:0}.line .g{flex:1;min-width:0}' +
    '.line .n{font-weight:800;font-size:13.5px}.line .m{color:#777;font-size:12px}' +
    '.cb{display:inline-block;font-size:12px;font-weight:900;padding:0 8px;border-radius:6px;border:2px solid;margin-right:6px}' +
    '.cb-A{background:#dcfce7;color:#166534;border-color:#16a34a}.cb-A-{background:#e0f2fe;color:#075985;border-color:#0284c7}.cb-B{background:#fef9c3;color:#854d0e;border-color:#eab308}.cb-C{background:#ffedd5;color:#9a3412;border-color:#f97316}.cb-D{background:#fee2e2;color:#991b1b;border-color:#dc2626}.cb-PSA{background:#e0e7ff;color:#1e3a8a;border-color:#2952a3}' +
    '.pc .lab{font-weight:800;font-size:12px;color:#555;width:84px;align-self:center}' +
    '.pc{display:flex;flex-wrap:wrap;gap:5px;margin:6px 0}.pc button{all:unset;cursor:pointer;font-size:12.5px;font-weight:800;border:1.5px solid #d6d2c8;border-radius:7px;padding:2px 10px;background:#fff;color:#555}.pc button.on{border-color:#c8102e;background:#fff7f8;color:#c8102e}' +
    '.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:6px}.row .lab{font-weight:800;font-size:12.5px;color:#555}' +
    '.ref{font-size:12.5px;margin-top:4px}.ref.rush{color:#15803d}.ref.snk{color:#b4235a}.ref.mut{color:#888}.ref b{font-weight:800}' +
    '.sale{margin-top:6px;background:#f6f5f2;border-radius:8px;padding:6px 8px;font-size:12.5px}.sale .lab{font-weight:800}.sale.ap{background:#fff4c2}' +
    '.x{all:unset;cursor:pointer;color:#999;font-size:18px;line-height:1;padding:0 4px;align-self:flex-start}.x:hover{color:#c8102e}' +
    '.sum{display:flex;gap:16px;flex-wrap:wrap;align-items:baseline;border-top:2px solid #1d1d22;margin-top:8px;padding-top:10px}.sum .big{font-size:24px;font-weight:900}' +
    'button.b{all:unset;cursor:pointer;font-weight:800;font-size:14px;padding:10px 18px;border-radius:10px;background:#1d1d22;color:#fff;text-align:center}' +
    'button.b.r{background:#c8102e}button.b.g{background:#fff;color:#1d1d22;border:1.5px solid #d6d2c8}button.b.s{font-size:12px;padding:5px 10px;border-radius:8px}' +
    'button.b[disabled]{opacity:.45;cursor:default}' +
    '.msg{padding:18px;text-align:center;color:#777}.err{color:#c8102e;font-weight:700}' +
    '.st{padding:8px 12px;border-radius:10px;font-weight:800;margin:8px 0;font-size:13px}.st.wait{background:#fff4c2;color:#5c4300}.st.ok{background:#e3f4e6;color:#15803d}.st.ng{background:#fff0f2;color:#c8102e}.st.info{background:#eef3ff;color:#1e3a8a}' +
    'a{color:#2563eb}' +
    '</style>' +
    '<div class="bg"><div class="win">' +
    '<div class="hd"><h1><b>買取</b>入力</h1><span class="v">' + VERSION + '</span>' +
    '<label>店舗 <select id="store"></select></label>' +
    '<label>担当 <input id="staff" placeholder="名前" style="width:120px"></label>' +
    '<span class="sp"></span><button id="reload">更新</button><button id="fb" class="fbb">意見を送る</button><button id="close">閉じる ×</button></div>' +
    '<div class="body" id="body">' +
    '<div class="test">🚧 試作中です。マイカに書き込めるのは通販店だけです（ほかの店では価格を見るだけ）。承認依頼は、通販店では役員の買取警告グループに届きます（テスト）。</div>' +
    '<div class="col">' +
    '<div class="box"><h2>① 買取受付を選ぶ <small>マイカの「未査定」の受付</small></h2><div id="recs"><div class="msg">読み込み中…</div></div></div>' +
    '<div class="box"><h2>② カードを探す</h2><input class="q" id="q" placeholder="カード名か型番（例：リザードンex、201/165）"><div id="res"><div class="msg">2文字以上入れてください</div></div></div>' +
    '</div>' +
    '<div class="col"><div class="box"><h2 id="rtitle">③ 買取の内容 <small>受付を選んでください</small></h2><div id="lines"></div><div id="sum"></div><div id="result"></div></div>' +
    '<div class="box" style="font-size:12px;color:#555;line-height:1.7"><b>減額のルール（買取表の価格に対して）</b><br>A 100%（傷・センタリングで80%程度もあり）／A- 90〜60%／B 50〜20%／C 20〜5%／D 5%以下（金額を入力）<br><b>販売価格の案</b>は「販売値付け」と同じ出し方です（町田式・PSA10はスニダン）。5万円以上は役員の承認が必要です。</div></div>' +
    '</div></div></div>';
  var $ = function (s) { return R.querySelector(s); };
  $('#close').onclick = function () { host.remove(); };
  $('#staff').value = S.staff;
  $('#staff').onchange = function () { S.staff = this.value.trim(); try { localStorage.setItem('ndk_kaitori_staff', S.staff); } catch (e) { } };
  $('#reload').onclick = function () { loadRecs(); };
  $('#fb').onclick = function () { window.open(FB_URL + '?tool=' + encodeURIComponent('買取入力（試作）') + '&store=' + encodeURIComponent(SHORT[S.sid] || ''), '_blank'); };
  $('#q').oninput = function () { clearTimeout(S.searchT); var v = this.value.trim(); S.searchT = setTimeout(function () { search(v); }, 450); };

  /* ---------- 初期化 ---------- */
  (async function init() {
    try {
      var all = await api('/api/store/all');
      S.stores = (all.stores || []).filter(function (s) { return SHORT[s.id]; });
      var hdr = document.body.innerText.match(/店舗：\s*([^\n​]+)/); var hname = hdr ? hdr[1].trim() : '';
      var cur = S.stores.find(function (s) { return hname && hname.indexOf(s.display_name) >= 0; }) || S.stores.find(function (s) { return s.id === 390; }) || S.stores[0];
      $('#store').innerHTML = S.stores.map(function (s) { return '<option value="' + s.id + '"' + (s.id === cur.id ? ' selected' : '') + '>' + esc(SHORT[s.id]) + '</option>'; }).join('');
      $('#store').onchange = function () { S.sid = Number(this.value); S.tx = null; S.lines = []; S.res = []; drawLines(); drawRes(); loadRecs(); };
      S.sid = cur.id;
      drawLines();
      await Promise.all([loadPrices(), loadConfig(), loadRecs()]);
    } catch (e) { $('#recs').innerHTML = '<div class="msg err">読み込みに失敗しました：' + esc(e.message) + '<br>マイカにログインした状態で、もう一度ボタンを押してください。</div>'; }
  })();
  async function loadPrices() {
    var key = 'ndk_kaitori_prices', c = null;
    try { c = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { }
    if (c && c.rows && Date.now() - c.t < 30 * 60e3) S.prices = c.rows;
    else { var j = await gas({ action: 'kprices' }); S.prices = j.rows; try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), rows: j.rows })); } catch (e) { } }
    buildIndex();
  }
  async function loadConfig() { try { S.config = (await gas({ action: 'kconfig' })).config; } catch (e) { S.config = { def: 50000, stores: { '柏': 30000 }, staff: {} }; } }
  function approvalLine() { // 買取チェックと同じ承認ライン（スタッフ別 → 雇用区分 → 店舗）
    var c = S.config || {}, st = (c.staff || {})[String(S.staff).replace(/\s+/g, '')];
    if (st) return { line: st, why: S.staff + 'さんの承認ライン' };
    var s = SHORT[S.sid], v = (c.stores || {})[s], line = v != null ? v : (c.def || 50000), why = s + '店の承認ライン';
    if (S.staff) { var ty = (c.staffType || {})[String(S.staff).replace(/\s+/g, '')] || 'アルバイト', tl = (c.types || {})[ty]; if (tl != null && tl < line) { line = tl; why = ty + 'の承認ライン'; } }
    return { line: line, why: why };
  }

  /* ---------- 買取表の索引（買取チェックと同じ照合） ---------- */
  function baseName(s) { return N(String(s || '').replace(/《[^》]*》/g, '').replace(/[（(][^）)]*[）)]\s*$/, '')).replace(/[・･]/g, ''); }
  function buildIndex() {
    var I = { model: {}, name: {} };
    (S.prices || []).forEach(function (r) {
      if (r.k === 'box') return;
      r.bn = baseName(r.n);
      if (r.m) (I.model[N(r.m)] = I.model[N(r.m)] || []).push(r);
      (I.name[r.bn] = I.name[r.bn] || []).push(r);
    });
    S.idx = I;
  }
  function nameHit(a, b) { return a && b && (a === b || (a.length >= 3 && b.indexOf(a) >= 0) || (b.length >= 3 && a.indexOf(b) >= 0)); }
  function vTag(n) { var m = String(n || '').normalize('NFKC').match(/[（(]([^）)]*)[）)]\s*$/); return m ? m[1] : ''; }
  function vParts(tag) { return String(tag || '').replace(/※/g, '').split(/[\/／・,、]/).map(function (s) { return N(s).replace(/仕様$/, ''); }).filter(function (s) { return s.length >= 2; }); }
  function pickVariant(cands, text) {
    var ys = {}; cands.forEach(function (r) { ys[r.y] = 1; });
    if (cands.length < 2 || Object.keys(ys).length < 2) return cands[0];
    var t = N(text), sc = cands.map(function (r) { var ps = vParts(vTag(r.n)), hit = ps.filter(function (p) { return t.indexOf(p) >= 0; }); return { r: r, ps: ps, hl: hit.join('').length, miss: ps.length - hit.length }; });
    var best = sc.filter(function (s) { return s.hl > 0; });
    if (best.length) { var mx = Math.max.apply(null, best.map(function (s) { return s.hl; })); best = best.filter(function (s) { return s.hl === mx; }); }
    else best = sc.filter(function (s) { return !s.ps.length; });
    if (!best.length) best = sc;
    best.sort(function (a, b) { return (a.r.y || 0) - (b.r.y || 0); });
    return best[0].r;
  }
  // マイカの商品 → 買取表の価格（シングルは状態Aの価格、PSA10はPSAタブ）。旧裏（型番なし）はマイカの商品マスタの買取価格
  function tablePrice(p, isPsa) {
    var dn = p.displayNameWithMeta || p.display_name || '', nm = p.display_name || dn;
    var model = N(p.item_cardnumber), pack = N(p.item_expansion), rar = N(p.item_rarity), bn = baseName(nm);
    if (!model) { var mp = Number(p.item_buy_price) || 0; return mp > 0 && !isPsa ? { y: mp, src: 'マイカの買取価格（旧裏）' } : { y: 0, why: isPsa ? '型番のないPSAは買取表にありません' : '旧裏：マイカの買取価格が0円' }; }
    var cands = (S.idx.model[model] || []).filter(function (r) { return isPsa ? r.k === 'psa' : r.k !== 'psa' && r.k !== 'kyouka'; });
    var promoModel = /\/[A-Z]+-P$/i.test(model);
    if (pack && !promoModel) cands = cands.filter(function (r) { if (!r.p) return true; var q = N(r.p); if (!/^[A-Z0-9\-]+$/.test(q)) return /その他|PROMO/.test(q) || q.indexOf(pack) === 0; return q === pack || q.indexOf(pack) === 0 || pack.indexOf(q) === 0; });
    if (rar && cands.length > 1) { var c3 = cands.filter(function (r) { return !r.r || N(r.r) === rar; }); if (c3.length) cands = c3; }
    cands = cands.filter(function (r) { return nameHit(r.bn, bn) && r.y; });
    if (!cands.length) return { y: 0, why: '買取表になし' };
    var r = pickVariant(cands, dn + ' ' + nm);
    return { y: r.y, src: '買取表（' + (r.t || '') + '）' };
  }

  /* ---------- 値付けのルール（販売値付けと同じ） ---------- */
  var SMALL = [30, 50, 80, 100, 200, 300, 400, 580, 680];
  var VALID = (function () { var a = SMALL.slice(); for (var v = 780; v < 10000; v += 100) a.push(v); for (var w = 10800; w < 50000; w += 1000) a.push(w); return a; })();
  function cands(x) { var a = VALID.slice(); var f = Math.floor(x / 1000) * 1000; [f - 1000, f, f + 1000, f + 2000].forEach(function (v) { if (v >= 50000) a.push(v); }); a.push(50000); return a; }
  function snap(x) { x = Number(x) || 0; if (x <= 0) return 0; var best = 0, bd = Infinity; cands(x).forEach(function (v) { var d = Math.abs(v - x); if (d < bd || (d === bd && v < best)) { best = v; bd = d; } }); return best; }
  function nextUp(v) { var a = cands(v).filter(function (w) { return w > v; }); return a.length ? Math.min.apply(null, a) : v + 1000; }
  function mid(a, b) { return (a - b) / 2 + b; }
  function machida(cost, rush, low) {
    var c7 = cost / 0.7, c8 = cost / 0.8, list = low
      ? [{ k: '①', v: cost * 2 }, { k: '②', v: mid(rush, c7) }, { k: '③', v: mid(rush, c8) }, { k: '④', v: c8 }]
      : [{ k: '①', v: mid(rush, c7) }, { k: '②', v: mid(rush, c8) }, { k: '③', v: c8 }];
    var use = null; for (var i = 0; i < list.length; i++) if (list[i].v <= rush) { use = list[i]; break; }
    if (!use) use = list[list.length - 1];
    return { k: use.k, price: snap(use.v) };
  }

  /* ---------- カードラッシュ（販売値付けと同じ探し方） ---------- */
  var rushCache = {};
  function unent(s) { return String(s == null ? '' : s).replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(Number(n)); }); }
  function rushList(q) {
    if (rushCache[q]) return rushCache[q];
    var p = (async function () {
      for (var a = 0; a < 2; a++) {
        try { var j = await fetch(RUSH + encodeURIComponent(q)).then(function (r) { return r.json(); }); if (j && j.ok) return (j.items || []).map(function (x) { x.nm = unent(x.nm); x.set = unent(x.set); return x; }); } catch (e) { }
        await new Promise(function (r) { setTimeout(r, 1200); });
      }
      throw new Error('他社のサイトを読めませんでした');
    })();
    rushCache[q] = p; p.catch(function () { delete rushCache[q]; });
    return p;
  }
  function model(n) { var m = String(n || '').normalize('NFKC').match(/([A-Za-z][A-Za-z0-9\-\+]*)\s+(\d{1,3})\/(\d{1,3}|[A-Za-z\-]+)/); return m ? { set: m[1], no: m[2], tot: m[3] } : null; }
  function cardName(n) { return String(n || '').normalize('NFKC').replace(/《[^》]*》/g, '').replace(/[（(].*$/, '').trim(); }
  function rState(nm) { var m = nm.match(/^〔状態([^〕]+)〕/); return m ? m[1].normalize('NFKC') : (/^〔/.test(nm) ? null : 'A'); }
  function rItem(x, use) { return { price: x.price, so: x.so, st: x.st, url: 'https://www.cardrush-pokemon.jp/product/' + x.id, nm: x.nm, use: use }; }
  function mirOf(t) { var m = String(t || '').normalize('NFKC').match(/([ァ-ヶー]*)ミラー/); return m ? m[1] + 'ミラー' : ''; }
  // 同じカードの、状態ごとの他社価格をまとめて返す（{A:{…}, 'A-':{…}, B:…}）
  async function rushStates(name) {
    var md = model(name), cname = cardName(name);
    if (!cname) return { why: '名前がわかりません' };
    if (!md) return rushOldStates(name);
    var names = [cname], noLv = cname.replace(/\s*LV\.?\s*\d+\s*$/i, '').trim(); if (noLv && noLv !== cname) names.push(noLv);
    var myMir = mirOf((String(name).normalize('NFKC').match(/[（(]([^（）()]*)[）)]\s*$/) || [])[1] || '');
    var items = [];
    for (var v = 0; v < names.length && !items.length; v++) {
      var nm0 = names[v];
      items = (await rushList(nm0 + ' ' + md.no)).filter(function (x) {
        if (/鑑定|PSA|状態難/.test(x.nm)) return false;
        var body = x.nm.replace(/^〔[^〕]*〕/, ''), nm = body.replace(/[【{].*$/, '');
        if (N(nm).indexOf(N(nm0)) !== 0) return false;
        var rm = mirOf((nm.match(/\(([^)]*)\)/g) || []).join(' '));
        if (myMir === 'ミラー' ? !rm : rm !== myMir) return false;
        var num = N(((body.match(/\{([^}]*)\}/) || [])[1] || '').split('~')[0]); if (num !== N(md.no + '/' + md.tot)) return false;
        var xs = N(x.set), ms = N(md.set);
        if (xs && !/その他|PROMO|鑑定|状態難/i.test(x.set) && xs.indexOf(ms) !== 0 && ms.indexOf(xs) !== 0) return false;
        return true;
      });
    }
    if (!items.length) return { why: '他社にありません' };
    var plain = function (x) { return N(x.nm.replace(/^〔[^〕]*〕/, '').replace(/[【{].*$/, '')) === N(cname); };
    var by = {}; items.forEach(function (x) { var st = rState(x.nm); if (st && (!by[st] || (!plain(by[st]) && plain(x)))) by[st] = x; });
    var out = {}; Object.keys(by).forEach(function (k) { out[k] = rItem(by[k], k); }); return { by: out };
  }
  async function rushOldStates(name) { // 旧裏：買取チェックと同じ絞り方（名前・LV・★●◆☆・PROMO・光沢）
    var s = String(name || '').normalize('NFKC'), cname = cardName(name);
    var lv = (cname.match(/LV\.?\s*(\d+)/i) || [])[1] || '', base0 = cname.replace(/\s*LV\.?\s*\d+.*$/i, '').trim() || cname;
    var tags = (s.match(/[（(]([^）)]*)[）)]/g) || []).map(function (t) { return t.slice(1, -1).trim(); });
    var rar = tags.filter(function (t) { return /^[★●◆☆]$/.test(t); })[0] || '', promo = tags.some(function (t) { return /PROMO/i.test(t); }), gloss = tags.filter(function (t) { return /光沢/.test(t); })[0] || '';
    var items = (await rushList(base0 + ' 旧裏')).filter(function (x) {
      if (/鑑定|PSA|ARS|BGS|CGC|状態難/i.test(x.nm)) return false;
      var body = x.nm.replace(/^〔[^〕]*〕/, ''), nm = body.replace(/[【{].*$/, '');
      if (/\{/.test(body) && !/旧裏|\{-\}/.test(body)) return false;
      if (/未開封|セット|プレイマット/.test(body)) return false;
      var k = N(nm), b = N(base0), rest = k.slice(b.length);
      if (k.indexOf(b) !== 0 || (rest && !/^(LV|\()/.test(rest))) return false;
      if (lv && (k.match(/LV\.?(\d+)/) || [])[1] !== lv) return false;
      if (rar && (body.match(/【([^】]*)】/) || [])[1] !== rar) return false;
      if (gloss && /光沢/.test(nm) && nm.indexOf(gloss) < 0) return false;
      return true;
    });
    var base = function (x) { return N(x.nm.replace(/^〔[^〕]*〕/, '').replace(/[【{].*$/, '')); };
    var names = function () { var o = {}; items.forEach(function (x) { o[base(x)] = 1; }); return Object.keys(o); };
    var extra = N(s.replace(/《[^》]*》/g, '').replace(/^[^（(]*/, '').replace(/[（(][^）)]*[）)]/g, ''));
    if (extra && names().length > 1) { var ex = items.filter(function (x) { return base(x).indexOf(extra) >= 0; }); if (ex.length) items = ex; }
    if (promo && names().length > 1) { var pr = items.filter(function (x) { return /【P】|キャンペーン|プロモ|\((?!マーク)[^)]+\)/.test(x.nm.replace(/^〔[^〕]*〕/, '')); }); if (pr.length) items = pr; }
    var exact = items.filter(function (x) { return base(x) === N(cname); }); if (exact.length) items = exact;
    if (!items.length) return { why: '他社にありません' };
    if (names().length > 1) return { why: '他社に同じ名前のカードが' + names().length + '種類あり、決められません' };
    var by = {}; items.forEach(function (x) { var st = rState(x.nm); if (st && !by[st]) by[st] = rItem(x, st); });
    return { by: by };
  }
  // スニダン（PSA10）：本部のシステムにまとめて聞く
  var snkQ = [], snkT = null, snkCache = {};
  function snkr(name) {
    if (snkCache[name]) return snkCache[name];
    var p = new Promise(function (res) { snkQ.push({ n: name, res: res }); clearTimeout(snkT); snkT = setTimeout(flushSnk, 300); });
    snkCache[name] = p; return p;
  }
  async function flushSnk() {
    while (snkQ.length) {
      var b = snkQ.splice(0, 10);
      try { var j = await gas({ action: 'ksnkr', n: JSON.stringify(b.map(function (x) { return x.n; })) }); b.forEach(function (x, i) { x.res((j.r || [])[i] || { why: '見つかりません' }); }); }
      catch (e) { b.forEach(function (x) { delete snkCache[x.n]; x.res({ why: e.message }); }); }
    }
  }

  /* ---------- ① 受付 ---------- */
  async function loadRecs() {
    $('#recs').innerHTML = '<div class="msg">マイカの受付を読み込んでいます…</div>';
    try {
      var j = await api('/api/store/' + S.sid + '/transaction?status=draft&transaction_kind=buy&take=100&orderBy=-finished_at');
      var since = Date.now() - 7 * 864e5;
      S.recs = (j.transactions || []).filter(function (t) { return t.platform === 'PURCHASE_RECEPTION' && new Date(t.updated_at || t.created_at).getTime() >= since; });
      drawRecs();
    } catch (e) { $('#recs').innerHTML = '<div class="msg err">' + esc(e.message) + '</div>'; }
  }
  function drawRecs() {
    var can = WRITE_OK[S.sid];
    var h = S.recs.map(function (t) {
      var n = (t.transaction_carts || []).length;
      return '<button class="rec' + (S.tx && S.tx.id === t.id ? ' on' : '') + '" data-id="' + t.id + '"><span class="a">受付' + esc(t.reception_number || '') + '　' + esc(t.customer_name || 'お客様未登録') + '</span>' +
        '<span class="b">　' + hm(t.created_at) + '　' + (t.buy__is_assessed ? '査定完了 ' + yen(t.total_price) + '（' + n + '行）' : '未査定' + (n ? '（' + n + '行）' : '')) + (t.description ? '　' + esc(t.description) : '') + '</span></button>';
    }).join('');
    $('#recs').innerHTML = (h || '<div class="msg">この店の受付（7日以内）はありません</div>') +
      (can ? '<button class="b g s" id="mkrec">＋ テスト用の受付を作る（通販店）</button>' : '');
    R.querySelectorAll('.rec').forEach(function (b) { b.onclick = function () { pickRec(Number(b.getAttribute('data-id'))); }; });
    if ($('#mkrec')) $('#mkrec').onclick = makeTestRec;
  }
  async function makeTestRec() {
    if (!WRITE_OK[S.sid] || S.busy) return;
    S.busy = true;
    try {
      var reg = await register();
      await api('/api/store/' + S.sid + '/transaction', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        store_id: S.sid, id: null, register_id: reg, customer_id: null, total_price: 0, subtotal_price: 0, tax: 0, discount_price: 0, coupon_discount_price: 0, carts: [],
        transaction_kind: 'buy', payment_method: null, recieved_price: null, change_price: null, platform: 'PURCHASE_RECEPTION', asDraft: true, buy__is_assessed: false,
        description: 'テスト（買取入力ツール）' }) });
      await loadRecs();
    } catch (e) { alert('テスト用の受付を作れませんでした：' + e.message); }
    S.busy = false;
  }
  async function register() {
    if (S.tx && S.tx.register_id) return S.tx.register_id;
    var j = await api('/api/store/' + S.sid + '/register'), rs = (j.registers || []).filter(function (r) { return !r.deleted; });
    var r = rs.filter(function (x) { return x.status === 'OPEN' && x.is_primary; })[0] || rs.filter(function (x) { return x.status === 'OPEN'; })[0] || rs[0];
    if (!r) throw new Error('レジが見つかりません');
    return r.id;
  }
  async function pickRec(id) {
    S.tx = S.recs.find(function (t) { return t.id === id; }); S.lines = [];
    drawRecs(); drawLines();
    var cs = (S.tx.transaction_carts || []);
    if (cs.length) { // マイカで入れてある明細も読み込む（続きから入力できる）
      $('#lines').innerHTML = '<div class="msg">マイカの明細を読み込んでいます…</div>';
      for (var i = 0; i < cs.length; i++) {
        try { var p = ((await api('/api/store/' + S.sid + '/product?id=' + cs[i].product_id)).products || [])[0]; if (p) addLine(p, { unit: Number(cs[i].unit_price) || 0, cnt: Number(cs[i].item_count) || 1, keep: true }); } catch (e) { }
      }
      drawLines();
    }
  }

  /* ---------- ② 検索 ---------- */
  async function search(q) {
    if (q.length < 2) { S.res = []; drawRes(); return; }
    $('#res').innerHTML = '<div class="msg">探しています…</div>';
    try {
      var qs = /\d+\/[\dA-Za-z\-]+/.test(q) ? ['item_cardnumber=' + encodeURIComponent(q.match(/\d+\/[\dA-Za-z\-]+/)[0])] : [];
      var m = /\//.test(q) ? null : q.match(/^(.*?[^\d\s])\s+(\d{1,3})$/); // 「リザードンex 201」
      var nmq = (m ? m[1] : q.replace(/\d+\/[\dA-Za-z\-]+/, '')).trim(); if (nmq.length >= 2 || !qs.length) qs.push('display_name=' + encodeURIComponent(nmq || q));
      var got = [];
      for (var i = 0; i < qs.length && !got.length; i++) { var j = await api('/api/store/' + S.sid + '/product?take=200&' + qs[i]); got = (j.products || []); }
      if (m && m[2]) got = got.filter(function (p) { return String(p.item_cardnumber || '').split('/')[0] === m[2].padStart(3, '0') || String(p.item_cardnumber || '').split('/')[0] === m[2]; });
      got = got.filter(function (p) { var c = String(p.item_category_display_name || ''); return !c || /カード/.test(c); });
      var groups = {}, order = [];
      got.forEach(function (p) { var k = p.item_id; if (!groups[k]) { groups[k] = []; order.push(k); } groups[k].push(p); });
      S.res = order.slice(0, 60).map(function (k) { return groups[k]; });
      drawRes();
    } catch (e) { $('#res').innerHTML = '<div class="msg err">' + esc(e.message) + '</div>'; }
  }
  function condOf(p) { var s = String(p.condition_option_display_name || '').normalize('NFKC'), m = s.match(/状態\s*([A-D]-?)/); return m ? m[1] : ''; }
  function isPsa10(p) { return /PSA\s*10/i.test(String(p.specialty__display_name || '') + ' ' + (p.displayNameWithMeta || '')); }
  function drawRes() {
    if (!S.res.length) { $('#res').innerHTML = '<div class="msg">' + ($('#q').value.trim().length >= 2 ? '見つかりません（名前か型番を変えてみてください）' : '2文字以上入れてください') + '</div>'; return; }
    $('#res').innerHTML = S.res.map(function (g, gi) {
      var p0 = g.filter(function (p) { return !p.specialty_id; })[0] || g[0], tp = tablePrice(p0, false);
      var btns = CONDS.map(function (c) { var p = g.filter(function (x) { return !x.specialty_id && condOf(x) === c; })[0]; return p ? '<button data-g="' + gi + '" data-p="' + p.id + '">' + c + '</button>' : ''; }).join('');
      var ps = g.filter(isPsa10)[0]; if (ps) btns += '<button class="psa" data-g="' + gi + '" data-p="' + ps.id + '">PSA10</button>';
      return '<div class="it">' + (p0.image_url ? '<img src="' + esc(p0.image_url) + '" loading="lazy">' : '<span class="noimg"></span>') +
        '<div class="g"><div class="n">' + esc(cardName(p0.displayNameWithMeta || p0.display_name)) + '</div>' +
        '<div class="m">' + esc([p0.item_expansion, p0.item_cardnumber, p0.item_rarity].filter(Boolean).join('　')) + '</div>' +
        '<div class="y">' + (tp.y ? '買取表 ' + yen(tp.y) + (tp.src && /旧裏/.test(tp.src) ? '（マイカの買取価格）' : '') : '<span style="color:#888;font-weight:400">' + esc(tp.why) + '</span>') + '</div>' +
        '<div class="cbtn">' + (btns || '<span class="m">マイカに状態ごとの商品がありません</span>') + '</div></div></div>';
    }).join('');
    R.querySelectorAll('.cbtn button').forEach(function (b) {
      b.onclick = function () {
        if (!S.tx) { alert('先に①で買取受付を選んでください'); return; }
        var g = S.res[+b.getAttribute('data-g')], p = g.find(function (x) { return String(x.id) === b.getAttribute('data-p'); });
        addLine(p, {}); drawLines();
      };
    });
  }

  /* ---------- ③ 買取の内容 ---------- */
  function addLine(p, o) {
    var psa = isPsa10(p), cond = psa ? 'PSA' : (condOf(p) || 'A'), tp = tablePrice(p, psa);
    var L = { p: p, pid: p.id, name: p.displayNameWithMeta || p.display_name, img: p.image_url, cond: cond, psa: psa, ref: tp.y || 0, refSrc: tp.src || '', refWhy: tp.why || '',
      pct: null, kizu: 0, cent: 0, unit: 0, cnt: o.cnt || 1, manual: false, sale: 0, saleManual: false, now: Number(p.actual_sell_price != null ? p.actual_sell_price : (p.specific_sell_price || p.sell_price)) || 0 };
    if (o.keep) { L.unit = o.unit; L.manual = true; }
    else if (psa) { L.pct = 100; L.unit = L.ref; }
    else if (PCTS[cond].length && L.ref) { L.pct = PCTS[cond][0]; L.unit = calc(L.ref, L.pct); }
    else L.manual = true;
    S.lines.push(L);
    loadRefs(L);
  }
  function fin(k, v) { return '<span style="font-size:12px;color:#555;align-self:center">自由 <input class="n c pin" data-k="' + k + '" value="' + (v === '' || v == null ? '' : v) + '" inputmode="decimal" style="width:56px;padding:2px 6px">%</span>'; }
  function eff(L) { return Math.max(0, (L.pct || 0) - (L.kizu || 0) - (L.cent || 0)); } // 状態の％ − 傷 − センタリング
  function recalc(L) { L.unit = calc(L.ref, eff(L)); L.manual = false; }
  function calc(ref, pct) { return Math.floor(ref * pct / 100 / 10) * 10; } // 10円未満は切り捨て
  async function loadRefs(L) {
    L.loading = true;
    try {
      if (L.psa) { L.snk = await snkr(/PSA\s*10/i.test(L.name) ? L.name : '《PSA10》' + L.name); }
      else { var r = await rushStates(L.name); L.rush = r.by || null; L.rushWhy = r.why || ''; }
    } catch (e) { L.rushWhy = '取得できませんでした（' + e.message + '）'; }
    L.loading = false; salePlan(L); if (S.lines.indexOf(L) >= 0) drawLines();
  }
  function rushFor(L) { // 同じ状態。D・Cで在庫なしなら1つ上（買取チェックと同じ考え方）
    if (!L.rush) return null;
    var h = L.rush[L.cond], up = { D: 'C', C: 'B' }[L.cond], u = up ? L.rush[up] : null;
    if (h && !h.so) return { r: h, note: '' };
    if (u) return { r: u, note: '他社に' + L.cond + 'の在庫なし→' + up };
    if (h) return { r: h, note: '' };
    return null;
  }
  function salePlan(L) {
    if (L.saleManual) return;
    L.saleHow = ''; L.sale = 0;
    if (!L.unit) return;
    if (L.psa) {
      var k = L.snk || {}, mk = Math.max(Number(k.min) || 0, Number(k.price) || 0);
      if (!mk) { L.saleHow = 'スニダンの価格がないので手で入れてください'; return; }
      var fl = Math.ceil(L.unit / (1 - PSA_MIN)), p = snap(mk); while (p < fl) p = nextUp(p);
      L.sale = p; L.saleHow = p > snap(mk) ? 'スニダン（粗利10%に引き上げ）' : 'スニダン'; return;
    }
    var rr = L.rush && L.rush[L.cond]; // 販売値付けと同じ：同じ状態の他社価格で町田式
    if (!rr) { L.saleHow = '他社に状態' + L.cond + 'がないので手で入れてください'; return; }
    var m = machida(L.unit, rr.price, /^[BCD]/.test(L.cond));
    L.sale = m.price; L.saleHow = '町田式' + m.k + '（他社' + L.cond + ' ' + yen(rr.price) + '）';
  }
  function drawLines() {
    if (!S.tx) { $('#rtitle').innerHTML = '③ 買取の内容 <small>受付を選んでください</small>'; $('#lines').innerHTML = ''; $('#sum').innerHTML = ''; return; }
    $('#rtitle').innerHTML = '③ 受付' + esc(S.tx.reception_number || '') + '　' + esc(S.tx.customer_name || '') + ' <small>' + S.lines.length + '行</small>';
    $('#lines').innerHTML = S.lines.length ? S.lines.map(lineHtml).join('') : '<div class="msg">左でカードを探して、状態のボタンを押すと追加されます</div>';
    S.lines.forEach(function (L, i) {
      var el = R.querySelector('.line[data-i="' + i + '"]'); if (!el) return;
      el.querySelectorAll('.pc button[data-v]').forEach(function (b) { b.onclick = function () { L.pct = Number(b.getAttribute('data-v')); recalc(L); salePlan(L); drawLines(); }; });
      el.querySelectorAll('.pin').forEach(function (b) { b.onchange = function () { var v = Number(String(this.value).normalize('NFKC').replace(/[^\d.]/g, '')); if (!(v >= 0) || this.value === '') return; L[b.getAttribute('data-k')] = Math.min(100, v); if (L.pct == null) L.pct = L.cond === 'D' ? 5 : (PCTS[L.cond] && PCTS[L.cond][0]) || 100; recalc(L); salePlan(L); drawLines(); }; });
      el.querySelectorAll('.pc button[data-k]').forEach(function (b) { b.onclick = function () { L[b.getAttribute('data-k')] = Number(b.getAttribute('data-d')); if (L.pct != null) recalc(L); salePlan(L); drawLines(); }; });
      el.querySelector('.unit').onchange = function () { L.unit = Math.max(0, Math.round(Number(this.value.replace(/[^\d]/g, '')) || 0)); L.manual = true; L.pct = null; salePlan(L); drawLines(); };
      el.querySelector('.cnt').onchange = function () { L.cnt = Math.max(1, Math.round(Number(this.value) || 1)); drawLines(); };
      el.querySelector('.salein').onchange = function () { var v = Math.round(Number(this.value.replace(/[^\d]/g, '')) || 0); L.sale = v; L.saleManual = !!v; if (!v) salePlan(L); drawLines(); };
      el.querySelector('.x').onclick = function () { S.lines.splice(i, 1); drawLines(); };
    });
    drawSum();
  }
  function lineHtml(L, i) {
    var rf = rushFor(L), rr = rf && rf.r, pcts = L.psa ? [100] : (PCTS[L.cond] || []);
    var refTxt = L.ref ? '買取表 ' + yen(L.ref) + (L.refSrc && /旧裏/.test(L.refSrc) ? '（マイカの買取価格）' : '') + (L.unit ? '　→ 買取は ' + Math.round(L.unit / L.ref * 100) + '%' : '') : esc(L.refWhy || '買取表になし') + '（買取額を入れてください）';
    var other = L.psa
      ? (L.loading ? '<div class="ref mut">スニダンを確認中…</div>' : L.snk && (L.snk.min || L.snk.price) ? '<div class="ref snk">スニダンPSA10　最安出品 <b>' + (L.snk.min ? yen(L.snk.min) : 'なし') + '</b>／直近の取引 <b>' + (L.snk.price ? yen(L.snk.price) : 'なし') + '</b>' + (L.unit && (L.snk.price || L.snk.min) ? '（買取は' + Math.round(L.unit / (L.snk.price || L.snk.min) * 100) + '%）' : '') + (L.snk.url ? '　<a href="' + esc(L.snk.url) + '" target="_blank">スニダン</a>' : '') + '</div>' : '<div class="ref mut">スニダン：' + esc((L.snk && L.snk.why) || '見つかりません') + '</div>')
      : (L.loading ? '<div class="ref mut">他社の価格を確認中…</div>' : rr ? '<div class="ref rush">他社販売 ' + esc(rr.use) + ' <b>' + yen(rr.price) + '</b>' + (rr.so ? '（在庫なし）' : '') + (L.unit ? '　買取は' + Math.round(L.unit / rr.price * 100) + '%' : '') + (rf.note ? '　<span style="color:#b45309">' + esc(rf.note) + '</span>' : '') + '　<a href="' + esc(rr.url) + '" target="_blank">他社</a>' +
        '<br><span style="color:#888">ほかの状態：' + CONDS.filter(function (c) { return c !== L.cond && L.rush[c]; }).map(function (c) { return c + ' ' + yen(L.rush[c].price); }).join('／') + '</span></div>' : '<div class="ref mut">他社：' + esc(L.rushWhy || '状態' + L.cond + 'がありません') + (L.rush ? '（ほかの状態：' + Object.keys(L.rush).map(function (c) { return c + ' ' + yen(L.rush[c].price); }).join('／') + '）' : '') + '</div>');
    var ap = L.sale >= SALE_LINE || L.now >= SALE_LINE, over = overRush(L);
    return '<div class="line" data-i="' + i + '">' + (L.img ? '<img src="' + esc(L.img) + '" style="width:52px;height:72px;object-fit:contain;border-radius:4px;background:#f2f0ea;flex:none">' : '<span class="noimg"></span>') +
      '<div class="g"><div class="n"><span class="cb cb-' + esc(L.cond) + '">' + (L.psa ? 'PSA10' : esc(L.cond)) + '</span>' + esc(cardName(L.name)) + '</div>' +
      '<div class="m">' + esc([L.p.item_expansion, L.p.item_cardnumber, L.p.item_rarity].filter(Boolean).join('　')) + '　' + refTxt + '</div>' +
      (L.ref ? '<div class="pc"><span class="lab">' + (L.psa ? 'PSA10' : '状態') + '</span>' + pcts.map(function (v) { return '<button data-v="' + v + '"' + (L.pct === v && !L.manual ? ' class="on"' : '') + '>' + v + '%</button>'; }).join('') + (L.cond === 'D' ? fin('pct', L.pct != null && !L.manual ? L.pct : '') : '') + '</div>' +
        [['kizu', '傷'], ['cent', 'センタリング']].map(function (k) { return '<div class="pc"><span class="lab">' + k[1] + '</span>' + DEDS.map(function (d) { return '<button data-k="' + k[0] + '" data-d="' + d + '"' + ((L[k[0]] || 0) === d ? ' class="on"' : '') + '>' + (d ? '−' + d + '%' : 'なし') + '</button>'; }).join('') + fin(k[0], DEDS.indexOf(L[k[0]] || 0) < 0 ? L[k[0]] : '') + '</div>'; }).join('') +
        (L.pct != null && !L.manual ? '<div class="ref" style="color:#1d1d22">' + esc(L.cond) + ' ' + L.pct + '%' + (L.kizu ? ' − 傷' + L.kizu + '%' : '') + (L.cent ? ' − センタリング' + L.cent + '%' : '') + ' ＝ <b>' + eff(L) + '%</b>（' + yen(calc(L.ref, eff(L))) + '）' + (eff(L) <= 0 ? '　<span class="err">0%以下になりました。金額を入れてください</span>' : '') + '</div>' : '') : (L.cond === 'D' ? '<div class="ref mut">状態Dは買取表の5%以下：金額を入れてください' + (L.ref ? '（目安 ' + yen(calc(L.ref, 5)) + 'まで）' : '') + '</div>' : '')) +
      '<div class="row"><span class="lab">買取単価</span><input class="n unit" value="' + (L.unit || '') + '" inputmode="numeric"><span class="lab">枚数</span><input class="n c cnt" value="' + L.cnt + '" inputmode="numeric"><span class="lab">小計 ' + yen(L.unit * L.cnt) + '</span></div>' +
      other + (over ? '<div class="st ng" style="margin:6px 0 0">⚠ ' + esc(over) + '</div>' : '') +
      '<div class="sale' + (ap ? ' ap' : '') + '"><span class="lab">販売価格の案</span>　<input class="n salein" value="' + (L.sale || '') + '" inputmode="numeric"> 円　' +
      '<span style="color:#666">' + esc(L.saleManual ? '手入力' : (L.saleHow || '')) + (L.now ? '／今のマイカの販売価格 ' + yen(L.now) : '') + (L.sale && L.unit ? '／粗利 ' + Math.round((L.sale - L.unit) / L.sale * 100) + '%' : '') + '</span>' +
      (ap ? '<br><b style="color:#7a5b00">5万円以上なので役員の承認が必要です（書き込むと承認依頼が送られます）</b>' : '') + '</div>' +
      '</div><button class="x" title="消す">×</button></div>';
  }
  function overRush(L) { // 買取額が他社の販売価格（同じ状態）以上なら注意
    if (!L.unit) return '';
    if (L.psa) { var k = L.snk || {}, ref = Number(k.price) || Number(k.min) || 0; return ref && L.unit >= ref ? 'スニダンの価格（' + yen(ref) + '）以上で買っています。金額を確認してください' : ''; }
    var rr = L.rush && L.rush[L.cond]; return rr && L.unit >= rr.price ? '他社の販売価格（' + L.cond + ' ' + yen(rr.price) + '）以上で買っています。金額を確認してください' : '';
  }
  function drawSum() {
    var tot = S.lines.reduce(function (s, L) { return s + L.unit * L.cnt; }, 0), pts = S.lines.reduce(function (s, L) { return s + L.cnt; }, 0);
    var al = approvalLine(), need = tot >= al.line, saleAp = S.lines.filter(function (L) { return L.sale >= SALE_LINE || L.now >= SALE_LINE; }).length;
    var zero = S.lines.filter(function (L) { return !L.unit; }).length, can = WRITE_OK[S.sid];
    $('#sum').innerHTML = S.lines.length ? '<div class="sum"><span>' + S.lines.length + '行・' + pts + '点</span><span class="big">' + yen(tot) + '</span>' +
      '<span class="' + (need ? 'err' : '') + '">' + esc(al.why) + ' ' + yen(al.line) + (need ? '：本部の承認が必要' : '：承認なし') + '</span>' + (saleAp ? '<span class="err">販売価格5万円以上 ' + saleAp + '件</span>' : '') + '</div>' +
      (zero ? '<div class="st ng">買取単価が0円の行が' + zero + '行あります</div>' : '') +
      (S.lines.filter(overRush).length ? '<div class="st ng">他社の販売価格以上で買っている行が' + S.lines.filter(overRush).length + '行あります</div>' : '') +
      '<div style="margin-top:10px;display:flex;gap:10px;flex-wrap:wrap"><button class="b r" id="write"' + (can && !zero && !S.busy ? '' : ' disabled') + '>' + (need || saleAp ? 'マイカに書き込んで承認を依頼' : 'マイカに書き込む（査定完了）') + '</button>' +
      (can ? '' : '<span class="err" style="align-self:center">試作のため、この店ではマイカに書き込めません</span>') + '</div>' : '';
    if ($('#write')) $('#write').onclick = writeMyca;
  }

  /* ---------- マイカに書き込む（マイカの「査定確定」と同じ） ---------- */
  async function writeMyca() {
    if (S.busy || !S.tx || !WRITE_OK[S.sid]) return;
    var tot = S.lines.reduce(function (s, L) { return s + L.unit * L.cnt; }, 0);
    S.staff = $('#staff').value.trim(); if (!S.staff) { $('#result').innerHTML = '<div class="st ng">上の「担当」に名前を入れてください</div>'; return; }
    if (!confirm('受付' + (S.tx.reception_number || '') + 'に ' + S.lines.length + '行・' + yen(tot) + ' を書き込んで「査定完了」にします。\n（マイカで入れていた明細は、この内容に置き換わります。会計はしません）')) return;
    S.busy = true; drawSum(); $('#result').innerHTML = '<div class="st wait">マイカに書き込んでいます…</div>';
    try {
      var merged = {}; S.lines.forEach(function (L) { var k = L.pid + '|' + L.unit; if (merged[k]) merged[k].item_count += L.cnt; else merged[k] = { product_id: L.pid, item_count: L.cnt, unit_price: L.unit, original_unit_price: Number(L.p.actual_buy_price != null ? L.p.actual_buy_price : (L.p.specific_buy_price || L.p.buy_price)) || 0, discount_price: 0 }; });
      var body = { id: S.tx.id, store_id: S.sid, register_id: await register(), staff_account_id: S.tx.staff_account_id || undefined, customer_id: S.tx.customer_id || 0,
        total_price: tot, subtotal_price: tot, tax: Math.floor(tot / 11), discount_price: 0, coupon_discount_price: 0, carts: Object.keys(merged).map(function (k) { return merged[k]; }),
        transaction_kind: 'buy', payment_method: null, recieved_price: null, change_price: null,
        asDraft: true, buy__is_assessed: true, platform: 'PURCHASE_RECEPTION' }; // asDraft を外すとマイカが会計まで進めようとするので必ず付ける
      await api('/api/store/' + S.sid + '/transaction', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      var j = await api('/api/store/' + S.sid + '/transaction?id=' + S.tx.id), t = ((j && j.transactions) || [])[0] || {};
      if (t.status !== 'draft' || Number(t.total_price) !== tot) throw new Error('書き込んだあとの合計が合いません（マイカ ' + yen(t.total_price) + '・状態 ' + t.status + '）。マイカの受付を確認してください');
      try { localStorage.setItem('ndk_nyuryoku_sale_' + S.tx.id, JSON.stringify(S.lines.map(function (L) { return { pid: L.pid, sale: L.sale, how: L.saleManual ? '手入力' : L.saleHow, cond: L.cond, pct: L.pct, kizu: L.kizu, cent: L.cent, manual: L.manual }; }))); } catch (e) { }
      $('#result').innerHTML = '<div class="st ok">受付' + esc(S.tx.reception_number || '') + 'に書き込みました（査定完了・' + yen(tot) + '）。</div>';
      if (tot >= approvalLine().line || S.lines.some(function (L) { return L.sale >= SALE_LINE || L.now >= SALE_LINE; })) await sendApproval(tot);
      else $('#result').innerHTML += '<div class="st info">承認はいりません。会計はマイカの「買取会計」で行ってください。販売価格は会計のあと「販売値付け」で入れてください。</div>';
      await loadRecs(); S.tx = S.recs.find(function (x) { return x.id === t.id; }) || S.tx; drawRecs();
    } catch (e) { $('#result').innerHTML = '<div class="st ng">書き込めませんでした：' + esc(e.message) + '</div>'; }
    S.busy = false; drawSum();
  }

  /* ---------- 承認依頼（買取額＋販売価格をまとめて）→ 承認されたら販売価格をマイカに反映 ---------- */
  function howOf(L) {
    if (L.manual || L.pct == null) return '金額を手入力';
    return (L.psa ? 'PSA10 ' : L.cond + ' ') + L.pct + '%' + (L.kizu ? '−傷' + L.kizu + '%' : '') + (L.cent ? '−センタリング' + L.cent + '%' : '') + (L.kizu || L.cent ? '＝' + eff(L) + '%' : '');
  }
  function pendAll() { try { return JSON.parse(localStorage.getItem('ndk_nyuryoku_pend') || '{}'); } catch (e) { return {}; } }
  function pendSave(o) { try { localStorage.setItem('ndk_nyuryoku_pend', JSON.stringify(o)); } catch (e) { } }
  async function sendApproval(tot) {
    $('#result').innerHTML += '<div class="st wait" id="apst">承認依頼を送っています…</div>';
    var al = approvalLine();
    var lines = S.lines.map(function (L) {
      return { n: L.name, cond: L.psa ? 'PSA10' : '状態' + L.cond, cat: 'カード', cnt: L.cnt, unit: L.unit, ref: L.ref || '', pid: L.pid, img: L.img || '', sale: L.sale || '', now: L.now || '', how: howOf(L) };
    });
    var body = { action: 'kaitori', kind: 'approval', store: S.sid === 390 ? 'テスト' : SHORT[S.sid], requester: S.staff, staff: S.staff, customer: S.tx.customer_name || '',
      total: tot, line: al.line, reason: '', warnCount: S.lines.filter(overRush).length, warnText: S.lines.filter(overRush).map(function (L) { return cardName(L.name) + '：' + overRush(L); }).join('\n'),
      text: lines.map(function (q) { return '・' + q.n + ' ' + q.cond + ' ×' + q.cnt + '　' + yen(q.unit) + '（' + q.how + '）' + (q.sale ? '　販売 ' + yen(q.sale) : ''); }).join('\n'),
      comment: '買取入力ツール（試作）から。販売価格もいっしょに承認' + (S.sid === 390 ? '（通販店でのテスト）' : ''), reception: S.tx.reception_number || '', lines: lines, txId: S.tx.id };
    try {
      $('#apst').textContent = '承認依頼の画像を作っています…';
      var pages = await sheetImages(tot); // 買取チェックと同じ査定表の画像（必ず付ける）
      body.image = pages[0]; body.sheets = pages.slice(1);
      $('#apst').textContent = '承認依頼を送っています…';
      var j = await fetch(GAS, { method: 'POST', body: JSON.stringify(body) }).then(function (r) { return r.json(); });
      if (!j.ok) throw new Error(j.error || '送信できませんでした');
      if (j.imageErr) $('#result').innerHTML += '<div class="st ng">画像を送れませんでした（' + esc(j.imageErr) + '）。文章で送っています</div>';
      var pend = pendAll();
      pend[j.id] = { sid: S.sid, tx: S.tx.id, rec: S.tx.reception_number || '', staff: S.staff, at: Date.now(), items: S.lines.filter(function (L) { return L.sale > 0 && L.sale !== L.now; }).map(function (L) { return { pid: L.pid, sale: L.sale, now: L.now, name: L.name, cond: L.psa ? 'PSA10' : '状態' + L.cond, cost: L.unit, how: L.saleManual ? '手入力' : (L.saleHow || '') }; }) };
      pendSave(pend);
      $('#apst').outerHTML = '<div class="st wait" id="apst">承認依頼を送りました（' + esc(j.id) + '）。' + (S.sid === 390 ? '通販店のテストなので、役員の買取警告グループに届きます。' : '') + '承認されたら、販売価格を自動でマイカに入れます。承認されるまで会計しないでください。</div>';
      watchPend();
    } catch (e) { $('#apst').outerHTML = '<div class="st ng">承認依頼を送れませんでした：' + esc(e.message) + '（マイカへの書き込みは済んでいます）</div>'; }
  }
  /* ---------- 承認依頼の画像（買取チェックの査定表と同じ形＋販売価格） ---------- */
  var imgCache = {};
  function loadImg(u) {
    if (!u) return Promise.resolve(null);
    if (imgCache[u]) return imgCache[u];
    imgCache[u] = fetch(GAS + '?action=img&u=' + encodeURIComponent(u)).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.ok) return null;
      return new Promise(function (res) { var im = new Image(); im.onload = function () { res(im); }; im.onerror = function () { res(null); }; im.src = 'data:' + j.mime + ';base64,' + j.b64; });
    }).catch(function () { return null; });
    return imgCache[u];
  }
  async function sheetImages(tot) {
    var list = S.lines.slice(), imgs = {}; // マイカに入力した順（買取チェックと同じ）
    await Promise.all(list.map(function (L) { return loadImg(L.img).then(function (im) { if (im) imgs[L.img] = im; }); }));
    var PER = 30, pages = [], np = Math.max(1, Math.ceil(list.length / PER));
    for (var pg = 0; pg < np; pg++) pages.push(drawSheet(list.slice(pg * PER, pg * PER + PER), imgs, pg + 1, np, tot));
    return pages;
  }
  function drawSheet(list, imgs, pg, np, tot) {
    var COLS = Math.min(6, Math.max(3, list.length)), CW = 210, CH = 470, GAP = 12, PAD = 24, W = PAD * 2 + COLS * CW + (COLS - 1) * GAP;
    var rows = Math.ceil(list.length / COLS), HEAD = 120, H = HEAD + PAD + rows * (CH + GAP) + 20;
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H; var c = cv.getContext('2d');
    var F = '"Hiragino Sans","Noto Sans JP","Yu Gothic","Meiryo",sans-serif';
    function fit(s, w) { if (c.measureText(s).width <= w) return s; while (s.length > 1 && c.measureText(s + '…').width > w) s = s.slice(0, -1); return s + '…'; }
    function wrap2(s, w) { if (c.measureText(s).width <= w) return [s]; var k = s.length; while (k > 1 && c.measureText(s.slice(0, k)).width > w) k--; return [s.slice(0, k), fit(s.slice(k), w)]; }
    c.fillStyle = '#f6f5f2'; c.fillRect(0, 0, W, H); c.fillStyle = '#1f1d1a'; c.fillRect(0, 0, W, HEAD - 8); c.textBaseline = 'top';
    c.fillStyle = '#e8c23a'; c.font = 'bold 32px ' + F; c.fillText(fit(SHORT[S.sid] + '店　買取 ' + yen(tot) + (np > 1 ? '　（' + pg + '/' + np + '枚目）' : ''), W - PAD * 2), PAD, 16);
    var pts = S.lines.reduce(function (s, L) { return s + L.cnt; }, 0);
    c.fillStyle = '#fff'; c.font = 'bold 20px ' + F;
    c.fillText(fit((S.tx.customer_name ? S.tx.customer_name + ' 様　' : '') + '受付' + (S.tx.reception_number || '') + '　' + hm(new Date().toISOString()) + '　' + S.lines.length + '行・' + pts + '点　販売価格もいっしょに承認', W - PAD * 2), PAD, 64);
    var y0 = HEAD + PAD - 8;
    list.forEach(function (L, i) {
      var x = PAD + (i % COLS) * (CW + GAP), y = y0 + Math.floor(i / COLS) * (CH + GAP);
      c.fillStyle = '#fff'; c.fillRect(x, y, CW, CH); c.strokeStyle = '#e1ddd3'; c.lineWidth = 2; c.strokeRect(x, y, CW, CH);
      var im = imgs[L.img], ih = 200;
      if (im) { var r = Math.min((CW - 16) / im.width, ih / im.height), dw = im.width * r, dh = im.height * r; c.drawImage(im, x + (CW - dw) / 2, y + 10 + (ih - dh) / 2, dw, dh); }
      else { c.fillStyle = '#eee'; c.fillRect(x + 8, y + 10, CW - 16, ih); }
      if (L.cnt > 1) { c.font = 'bold 30px ' + F; var tx = '×' + L.cnt, tw = c.measureText(tx).width + 16; c.fillStyle = '#c8102e'; c.fillRect(x + CW - tw, y, tw, 40); c.fillStyle = '#fff'; c.fillText(tx, x + CW - tw + 8, y + 4); }
      var ty = y + 220;
      c.font = 'bold 15px ' + F; c.fillStyle = L.psa ? '#2952a3' : '#666'; c.fillText(fit(L.psa ? 'PSA鑑定品' : '状態' + L.cond, CW - 16), x + 8, ty);
      c.fillStyle = '#1f1d1a'; c.font = 'bold 15px ' + F; wrap2(String(L.name).replace(/《[^》]*》/g, ''), CW - 16).forEach(function (l, k) { c.fillText(l, x + 8, ty + 20 + k * 19); });
      c.fillStyle = '#1f1d1a'; c.font = 'bold 21px ' + F; c.fillText('買取 ' + yen(L.unit), x + 8, ty + 64);
      c.font = '15px ' + F; c.fillStyle = '#555';
      c.fillText(fit(L.ref ? '買取表 ' + yen(L.ref) + '（' + Math.round(L.unit / L.ref * 100) + '%）' : '買取表になし', CW - 16), x + 8, ty + 93);
      c.font = 'bold 15px ' + F; c.fillStyle = '#1f1d1a'; c.fillText('小計 ' + yen(L.unit * L.cnt), x + 8, ty + 116);
      if (L.psa) { var sk = L.snk || {}; c.font = 'bold 15px ' + F; c.fillStyle = sk.price ? '#b4235a' : '#999';
        c.fillText(fit(sk.price ? 'スニダン ' + yen(sk.price) + '（' + Math.round(L.unit / sk.price * 100) + '%）' : 'スニダン：見つからない', CW - 16), x + 8, ty + 140);
        if (sk.price && sk.date) { c.font = '13px ' + F; c.fillStyle = '#888'; c.fillText(fit('直近の取引 ' + sk.date, CW - 16), x + 8, ty + 160); } }
      else if (/^[BCD]$/.test(L.cond)) { var rf = rushFor(L), rr = rf && rf.r; c.font = 'bold 15px ' + F; c.fillStyle = rr ? '#15803d' : '#999'; // 状態B・C・D：他社の販売価格（買取チェックと同じ）
        c.fillText(fit(rr ? '他社' + rr.use + ' ' + yen(rr.price) + '（' + Math.round(L.unit / rr.price * 100) + '%）' : L.rush ? '他社に' + L.cond + 'なし' : '他社：見つからない', CW - 16), x + 8, ty + 140);
        var sub2 = rr ? (rf.note ? rf.note : rr.so ? '他社は在庫なし' : '他社在庫' + (rr.st || '')) : '';
        if (sub2) { c.font = '13px ' + F; c.fillStyle = '#888'; c.fillText(fit(sub2, CW - 16), x + 8, ty + 160); } }
      // ここから下：買取入力ツールで増えた所（内訳と販売価格）
      c.strokeStyle = '#e1ddd3'; c.lineWidth = 1; c.beginPath(); c.moveTo(x + 8, ty + 182); c.lineTo(x + CW - 8, ty + 182); c.stroke();
      c.font = '13px ' + F; c.fillStyle = '#555'; c.fillText(fit('内訳 ' + howOf(L), CW - 16), x + 8, ty + 190);
      c.font = 'bold 17px ' + F; c.fillStyle = '#c2410c'; c.fillText(fit('販売 ' + (L.sale ? yen(L.sale) : '未入力'), CW - 16), x + 8, ty + 210);
      c.font = '13px ' + F; c.fillStyle = '#555';
      c.fillText(fit((L.now ? '今 ' + yen(L.now) + '　' : '') + (L.sale && L.unit ? '粗利 ' + Math.round((L.sale - L.unit) / L.sale * 100) + '%' : ''), CW - 16), x + 8, ty + 232);
      var ar = L.psa ? null : L.rush && L.rush[L.cond]; if (ar && !/^[BCD]$/.test(L.cond)) { c.fillStyle = '#15803d'; c.fillText(fit('他社' + L.cond + ' ' + yen(ar.price), CW - 16), x + 8, ty + 228 - 0 + 22); }
    });
    return cv.toDataURL('image/jpeg', 0.7).split(',')[1];
  }
  var watchT = null;
  function watchPend() { clearInterval(watchT); checkPend(); watchT = setInterval(checkPend, 8000); }
  async function checkPend() {
    var pend = pendAll(), ids = Object.keys(pend);
    if (!ids.length) { clearInterval(watchT); return; }
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i], p = pend[id];
      if (Date.now() - p.at > 3 * 864e5) { delete pend[id]; continue; }
      try {
        var j = await gas({ action: 'kstatus', id: id });
        if (j.status === '承認待ち') continue;
        if (j.status === '承認') {
          var ok = 0, ng = [], logs = [];
          for (var k = 0; k < p.items.length; k++) {
            var it = p.items[k];
            try {
              await api('/api/store/' + p.sid + '/product/' + it.pid, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ specific_sell_price: it.sale }) });
              var q = ((await api('/api/store/' + p.sid + '/product?id=' + it.pid)).products || [])[0];
              if (!q || Number(q.specific_sell_price) !== Number(it.sale)) throw new Error('マイカの価格が変わっていません');
              ok++; logs.push({ pid: it.pid, name: it.name, kind: 'シングル', cond: it.cond, cost: it.cost, now: it.now, price: it.sale, how: it.how, result: '承認後に反映（買取入力）', req: id, tx: p.tx, rec: p.rec });
            } catch (e) { ng.push(cardName(it.name) + '：' + e.message); }
          }
          if (logs.length) fetch(GAS, { method: 'POST', body: JSON.stringify({ action: 'nezuke', store: p.sid === 390 ? 'テスト' : SHORT[p.sid], staff: p.staff, lines: logs }) }).catch(function () { });
          note('<div class="st ok">承認されました（' + esc(id) + '・' + esc(j.by || '') + '）。販売価格を' + ok + '件マイカに入れました。会計はマイカの「買取会計」で行ってください。</div>' + (ng.length ? '<div class="st ng">入れられなかったもの：<br>' + ng.map(esc).join('<br>') + '</div>' : ''));
        } else note('<div class="st ng">' + esc(j.status || '') + '（' + esc(id) + '・' + esc(j.by || '') + '）：販売価格はマイカに入れていません。' + (j.status === '差し戻し' ? '内容を直して、もう一度書き込んでください。' : '') + '</div>');
        delete pend[id];
      } catch (e) { }
    }
    pendSave(pend);
  }
  function note(h) { var r = $('#result'); if (r) r.innerHTML += h; var a = $('#apst'); if (a) a.remove(); }
  if (Object.keys(pendAll()).length) setTimeout(watchPend, 3000); // 前に送った承認依頼の続き（ツールを閉じていても、次に開いたときに反映）

  window.__ndkNyuryokuDebug = { S: S, tablePrice: tablePrice, rushStates: rushStates, search: search, sheet: function () { return sheetImages(S.lines.reduce(function (s, L) { return s + L.unit * L.cnt; }, 0)); } };
})();
