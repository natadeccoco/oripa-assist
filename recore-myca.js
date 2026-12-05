/* ナタデココ RECORE（宅配買取）→ マイカ 在庫移し
 * 1つのブックマークで2つの画面に対応する。
 *  ① RECOREの宅配買取ケース画面で押す → ケースの買取商品を読み、マイカの「発注管理」を新しいタブで開く（データはURLの#に入れて渡す）
 *  ② 開いたマイカの画面でもう一度押す → 移す先（横浜／中野）を選び、商品をマイカの商品に照合 → 確認して「マイカに登録」
 *     登録は今の手作業と同じ「入荷（仕入先＝初期在庫、仕入値＝RECOREの買取単価・税込）」を作って、そのまま納品まで行う。
 * RECOREには何も書き込まない。マイカへの書き込みは「マイカに登録」を押したときだけ。 */
(function () {
  'use strict';
  var VERSION = '2026-12-05 版E';
  var FB_URL = 'https://script.google.com/macros/s/AKfycbwl-ZCZ1LyefvSzEGkBEpTFTuFyvW0p-AYye6jBWaLP9t7-bC9_Owfeh4jKScNkFys6Fw/exec';
  var FB_TOOL = 'RECORE→マイカ在庫移し';
  var MYCA_URL = 'https://pos.mycalinks.com/auth/arrival';
  var STORES = [[326, '中野'], [325, '横浜']];      // 移す先（選択制）
  var SUPPLIER_NAME = '初期在庫';
  var SKIP_TITLES = /キャッシュバック|送料|レターパック/;   // 送料返金など、在庫ではない行
  var HOST_ID = 'ndk-recore-myca-host';
  var LS_MAP = 'ndk_rm_map';      // RECOREの商品コード → マイカの商品名（覚えた照合）
  var LS_DONE = 'ndk_rm_done';    // 移したケース（二重登録防止）
  var LS_STORE = 'ndk_rm_store';

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function yen(n) { return '¥' + Math.round(Number(n) || 0).toLocaleString(); }
  function nfkc(s) { return String(s == null ? '' : s).normalize('NFKC'); }
  function norm(s) {
    return nfkc(s).replace(/[ァィゥェォ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) + 1); }).replace(/モンボ(?!ール)/g, 'モンスターボール').replace(/マスボ(?!ール)/g, 'マスターボール').toLowerCase()
      .replace(/グレード別\s*グロス|グロス/g, '')
      .replace(/ポケモンカードゲーム|スカーレット&バイオレット|ソード&シールド|サン&ムーン|強化拡張パック|拡張パック|ハイクラスパック/g, '')
      .replace(/[\s　【】\[\]{}()（）「」『』〔〕《》<>・,、。:：\/]/g, '')
      .replace(/[‐－―ー−-]/g, '-');
  }
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }
  function b64e(o) { return btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function b64d(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return JSON.parse(decodeURIComponent(escape(atob(s)))); }

  var old = document.getElementById(HOST_ID); if (old) old.remove();
  var host = document.createElement('div'); host.id = HOST_ID;
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483000';
  document.body.appendChild(host);
  var root = host.attachShadow({ mode: 'open' });
  root.innerHTML = '<style>' +
    ':host{all:initial}*{box-sizing:border-box}' +
    '.bg{position:fixed;inset:0;background:rgba(15,23,42,.45)}' +
    '.pn{position:fixed;top:3vh;left:50%;transform:translateX(-50%);width:min(1180px,96vw);max-height:94vh;display:flex;flex-direction:column;background:#fff;color:#1d1d22;border-radius:14px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.35);font:14px/1.6 "Hiragino Sans","Noto Sans JP","Yu Gothic UI",Meiryo,sans-serif}' +
    '.hd{display:flex;align-items:center;gap:10px;padding:12px 16px;background:#1d1d22;color:#fff}.hd b{font-size:16px}.hd .v{opacity:.6;font-size:11px}.sp{flex:1}' +
    'button{font:inherit;cursor:pointer;border:0;border-radius:8px;padding:7px 14px;background:#e5e7eb;color:#1d1d22;font-weight:700}' +
    'button.p{background:#c8102e;color:#fff}button.p:disabled{background:#e9a3ae;cursor:default}button.s{padding:3px 10px;font-size:12px}' +
    '.fbb{background:#2563eb;color:#fff;border-radius:999px;font-size:12px}' +
    '.bd{padding:14px 16px;overflow:auto}.row{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:10px}' +
    'select,input{font:inherit;padding:5px 8px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#1d1d22}' +
    'table{width:100%;border-collapse:collapse;font-size:13px}th,td{border-bottom:1px solid #eef0f3;padding:6px;text-align:left;vertical-align:middle}th{background:#f8fafc;position:sticky;top:0;z-index:1}' +
    'td.n{text-align:right;white-space:nowrap}.pick{max-width:470px;width:100%}.q{width:150px}' +
    '.chip{display:inline-block;border-radius:999px;padding:1px 9px;font-size:12px;font-weight:700;white-space:nowrap}' +
    '.ok{background:#dcfce7;color:#166534}.ch{background:#fef3c7;color:#92400e}.sk{background:#f1f5f9;color:#64748b}.ng{background:#fee2e2;color:#991b1b}' +
    'tr.off td{opacity:.45}' +
    '.msg{padding:10px 12px;border-radius:10px;margin:8px 0;white-space:pre-wrap}.msg.e{background:#fee2e2;color:#991b1b}.msg.i{background:#f1f5f9}.msg.s{background:#dcfce7;color:#166534}.msg.w{background:#fef3c7;color:#92400e}' +
    '.ft{display:flex;gap:12px;align-items:center;padding:12px 16px;border-top:1px solid #eef0f3;background:#fafafa;flex-wrap:wrap}.tot{font-weight:700}' +
    '.ig{display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:8px;margin-top:6px;max-height:420px;overflow:auto;padding:2px}' +
    '.it{border:2px solid #e5e7eb;border-radius:10px;padding:5px;cursor:pointer;background:#fff;text-align:left;font:inherit;font-size:11px;line-height:1.35;color:#1d1d22}' +
    '.it:hover{border-color:#94a3b8}.it.on{border-color:#16a34a;background:#f0fdf4}' +
    '.it img{width:100%;aspect-ratio:63/88;object-fit:contain;background:#f1f5f9;border-radius:6px;display:block;margin-bottom:4px}' +
    '.it b{display:block;font-size:12px}' +
    '.mut{color:#64748b;font-size:12px}.st label{display:inline-flex;gap:6px;align-items:center;border:2px solid #cbd5e1;border-radius:10px;padding:6px 14px;font-weight:800;cursor:pointer}.st label.on{border-color:#c8102e;background:#fff1f2;color:#c8102e}' +
    '</style><div class="bg"></div><div class="pn">' +
    '<div class="hd"><b>RECORE → マイカ 在庫移し</b><span class="v">' + VERSION + '</span><span class="sp"></span><button id="fb" class="fbb">意見を送る</button><button id="close">閉じる ×</button></div>' +
    '<div class="bd" id="bd"></div><div class="ft" id="ft"></div></div>';
  var $ = function (q) { return root.querySelector(q); };
  var S = { busy: false }; window.__ndkRm = S;
  $('#close').onclick = function () { if (!S.busy) host.remove(); };
  $('#fb').onclick = function () { window.open(FB_URL + '?tool=' + encodeURIComponent(FB_TOOL) + '&store=' + encodeURIComponent(S.storeName || '中野'), '_blank'); };
  function body(h) { $('#bd').innerHTML = h; }
  function foot(h) { $('#ft').innerHTML = h; }
  function fail(m) { body('<div class="msg e">' + esc(m) + '</div>'); foot(''); }
  function errText(e) { return (e && (e.response && e.response.data && (e.response.data.message || JSON.stringify(e.response.data)))) || (e && e.message) || String(e); }

  if (location.hostname === 'app.recore-pos.com') recoreSide();
  else if (location.hostname === 'pos.mycalinks.com') mycaSide();
  else fail('RECOREの宅配買取のケース画面で押してください。');

  /* =====================================================================
   * ① RECORE側：ケースを読んでマイカを開く
   * ===================================================================== */
  async function recoreSide() {
    var R = window.$nuxt && window.$nuxt.$resource;
    if (!R) return fail('RECOREの画面がまだ読み込まれていません。少し待ってからもう一度押してください。');
    var m = location.pathname.match(/^\/bad\/case\/(\d+)/);
    if (!m) return fail('宅配買取のケース画面（宅配買取 → ケースリスト → お客様のケース）を開いてから押してください。');
    body('<div class="msg i">ケースを読み込んでいます…</div>');
    var cs;
    try { cs = (await R.get('/bad_cases/' + m[1])).data; } catch (e) { return fail('ケースを読み込めませんでした：' + errText(e)); }
    function f(o, a, b) { return o == null ? undefined : (o[a] !== undefined ? o[a] : o[b]); }   // RECOREの画面側はキャメルケースで返すことがある
    var goods = (cs.goods || []).filter(function (g) { return !f(g, 'is_canceled', 'isCanceled'); });
    if (!goods.length) return fail('このケースには（不成約以外の）買取商品がありません。');
    var data = {
      v: 1, caseId: cs.id, code: cs.code, total: cs.summary && cs.summary.total, status: cs.status,
      stockedAt: f(cs, 'stocked_at', 'stockedAt') || null,
      goods: goods.map(function (g) {
        return {
          t: (g.product && g.product.title) || '', pc: (g.product && g.product.code) || '', cat: (g.product && g.product.category && g.product.category.name) || '',
          gr: (g.grade && g.grade.name) || '', q: Number(g.quantity) || 0, u: Number(f(g, 'unit_price', 'unitPrice')) || 0, nt: [f(g, 'condition_note', 'conditionNote'), g.note].filter(Boolean).join(' ')
        };
      })
    };
    var notStocked = ['STOCKED', 'PAID'].indexOf(cs.status) < 0;
    var url = MYCA_URL + '#ndkrm=' + b64e(data);
    body((notStocked ? '<div class="msg w">⚠️ このケースはまだ「買取完了（入庫済み）」になっていません（今：' + esc(cs.status) + '）。査定が確定してから移すのがおすすめです。</div>' : '') +
      '<div class="msg i">ケース ' + esc(cs.code) + '（' + goods.length + '行・' + yen(data.total) + '）を読み込みました。\n「マイカを開く」を押すと、マイカの発注管理が新しいタブで開きます。\n<b>開いたマイカの画面で、もう一度このブックマークを押してください。</b></div>');
    foot('<span class="sp"></span><button class="p" id="go">マイカを開く</button>');
    $('#go').onclick = function () { window.open(url, '_blank'); host.remove(); };
  }

  /* =====================================================================
   * ② マイカ側：照合して入荷を作る
   * ===================================================================== */
  async function api(method, path, bodyObj) {
    var r = await fetch('/api' + path, { method: method, headers: bodyObj ? { 'Content-Type': 'application/json' } : {}, body: bodyObj ? JSON.stringify(bodyObj) : undefined, credentials: 'include' });
    var t = await r.text(); var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { }
    if (!r.ok) throw new Error((j && (j.error || j.message)) || ('HTTP ' + r.status));
    return j;
  }

  async function mycaSide() {
    var mh = location.hash.match(/ndkrm=([A-Za-z0-9_-]+)/);
    var data = null;
    if (mh) { try { data = b64d(mh[1]); sessionStorage.setItem('ndk_rm_data', JSON.stringify(data)); history.replaceState(null, '', location.pathname + location.search); } catch (e) { } }
    if (!data) { try { data = JSON.parse(sessionStorage.getItem('ndk_rm_data') || 'null'); } catch (e) { } }
    if (!data) return fail('移すケースがありません。\n先にRECOREの宅配買取ケース画面でこのブックマークを押し、「マイカを開く」から開いたマイカのタブで押してください。');
    S.data = data;
    S.rows = data.goods.map(function (g, i) { return { i: i, g: g, use: !SKIP_TITLES.test(g.t) && g.q > 0, cands: [], pick: null, st: '' }; });
    var saved = Number(lsGet(LS_STORE, 326));
    S.sid = STORES.some(function (s) { return s[0] === saved; }) ? saved : STORES[0][0];
    drawStorePick();
  }

  function drawStorePick() {
    var d = S.data;
    var done = lsGet(LS_DONE, {})[d.code];
    body('<div class="msg i">RECOREケース <b>' + esc(d.code) + '</b>（' + d.goods.length + '行・RECORE合計 ' + yen(d.total) + '）</div>' +
      (done ? '<div class="msg w">⚠️ このケースは ' + esc(done.at) + ' に ' + esc(done.store) + ' のマイカへ移しています（入荷 #' + esc(done.id) + '）。二重登録に注意してください。</div>' : '') +
      '<div class="row st"><b>移す先のマイカ：</b>' + STORES.map(function (s) { return '<label class="' + (s[0] === S.sid ? 'on' : '') + '"><input type="radio" name="st" value="' + s[0] + '"' + (s[0] === S.sid ? ' checked' : '') + '>' + s[1] + '</label>'; }).join('') + '</div>');
    foot('<span class="sp"></span><button class="p" id="next">商品を照合する</button>');
    root.querySelectorAll('input[name=st]').forEach(function (r) {
      r.onchange = function () { S.sid = Number(r.value); root.querySelectorAll('.st label').forEach(function (l) { l.classList.toggle('on', l.querySelector('input').checked); }); };
    });
    $('#next').onclick = function () { lsSet(LS_STORE, S.sid); S.storeName = STORES.filter(function (s) { return s[0] === S.sid; })[0][1]; runMatch(); };
  }

  /* ---------- 店舗の基本情報 ---------- */
  async function loadStoreInfo() {
    var cat = await api('GET', '/store/' + S.sid + '/item/category');
    var cats = cat.itemCategories || cat.categories || cat.data || cat || [];
    S.cond = {};       // condition_option_id → {name, cat}
    (Array.isArray(cats) ? cats : []).forEach(function (c) { (c.condition_options || []).forEach(function (o) { S.cond[o.id] = { name: o.display_name, cat: c.display_name }; }); });
    var sup = await api('GET', '/store/' + S.sid + '/stocking/supplier?take=-1');
    var s = (sup.data || []).filter(function (x) { return x.display_name === SUPPLIER_NAME; })[0];
    if (!s) throw new Error(S.storeName + 'のマイカに仕入先「' + SUPPLIER_NAME + '」がありません');
    S.supplierId = s.id;
  }
  var cache = {};
  async function search(kw, maxPages) {
    kw = nfkc(kw).trim(); if (!kw) return [];
    maxPages = maxPages || 2;
    var key = S.sid + '|' + kw + '|' + maxPages; if (cache[key]) return cache[key];
    // 1回200件まで（500件だとマイカが止まる）。200件ちょうど返ってきたら次の200件も取る（通常2ページ＝400件、旧裏や名前探しは最大1000件）
    // マイカの検索はたまに応答が遅い。20秒で打ち切って1回だけやり直し、それでもだめなら「検索失敗」として記録（黙って0件にしない）
    async function once(skip) {
      for (var tries = 0; tries < 2; tries++) {
        var ctl = new AbortController(), tm = setTimeout(function () { ctl.abort(); }, 20000);
        try {
          var r = await fetch('/api/store/' + S.sid + '/product?display_name=' + encodeURIComponent(kw) + '&take=200&skip=' + skip, { credentials: 'include', signal: ctl.signal });
          if (r.ok) return (await r.json()).products || [];
        } catch (e) { } finally { clearTimeout(tm); }
      }
      return null;
    }
    var all = [], failed = false;
    for (var page = 0; page < maxPages; page++) {
      var got = await once(page * 200);
      if (got === null) { failed = true; break; }
      all = all.concat(got);
      if (got.length < 200) break;
    }
    if (failed) { S.searchFailed = true; return all.filter(function (p) { return !p.deleted; }); }
    return (cache[key] = all.filter(function (p) { return !p.deleted; }));
  }

  /* ---------- 旧裏：商品（状態ごと）ではなく「カード単位（item）」で探す ----------
   * 「ピカチュウ」は商品だと数千件あるが、カード単位なら662件。そこから旧裏の印が付いたものに絞り、
   * そのカードの商品（状態A〜D）を取り出す。カードには収録パック名と画像が付いている。 */
  var itemCache = {}, prodOfItemCache = {};
  async function searchItems(kw, maxPages) {
    kw = nfkc(kw).trim(); if (!kw) return [];
    var key = S.sid + '|' + kw; if (itemCache[key]) return itemCache[key];
    var all = [];
    for (var page = 0; page < (maxPages || 5); page++) {
      var got = null;
      for (var tries = 0; tries < 2 && got === null; tries++) {
        var ctl = new AbortController(), tm = setTimeout(function () { ctl.abort(); }, 20000);
        try { var r = await fetch('/api/store/' + S.sid + '/item?display_name=' + encodeURIComponent(kw) + '&take=200&skip=' + (page * 200), { credentials: 'include', signal: ctl.signal }); if (r.ok) got = (await r.json()).items || []; } catch (e) { } finally { clearTimeout(tm); }
      }
      if (got === null) { S.searchFailed = true; break; }
      all = all.concat(got);
      if (got.length < 200) break;
    }
    return (itemCache[key] = all);
  }
  function isOldItem(i) {
    return i.option3 === '旧裏' || /旧裏/.test(i.keyword || '') || /^(ポケットモンスターカードゲーム|ポケモンカード★neo|ポケモンカード★web|ポケモンカードe)$/.test(i.cardseries || '');
  }
  async function productsOfItem(it) {
    var key = S.sid + '|' + it.id; if (prodOfItemCache[key]) return prodOfItemCache[key];
    var l = [];
    try { var r = await fetch('/api/store/' + S.sid + '/product?item_id=' + it.id + '&take=20', { credentials: 'include' }); if (r.ok) l = ((await r.json()).products || []).filter(function (p) { return !p.deleted; }); } catch (e) { }
    l.forEach(function (p) { p._item = { pack: it.pack_name || '', series: it.cardseries || '', old: isOldItem(it), image: it.image_url || p.image_url || '', rel: (it.release_date || '').slice(0, 10) }; });
    return (prodOfItemCache[key] = l);
  }
  /* kw：探す名前、filterWords：ほかに含むべき言葉（名前・パック名・キーワードのどこかに）、oldOnly：旧裏だけ */
  async function itemRoute(kw, pt, filterWords, oldOnly) {
    var items = await searchItems(kw, 5);
    if (oldOnly) items = items.filter(isOldItem);
    var fw = (filterWords || []).map(norm).filter(Boolean);
    if (fw.length) items = items.filter(function (i) { var f = norm([i.displayNameWithMeta, i.display_name, i.pack_name, i.keyword, i.rarity, i.cardseries].join(' ')); return fw.every(function (w) { return f.indexOf(w) >= 0; }); });
    // 名前が近い順に並べ、上位だけ状態ごとの商品を取りに行く
    var a = norm(pt.name || kw);
    items.forEach(function (i) {
      var b = norm(i.display_name || ''), sc = 0;
      if (b === a) sc += 50; else if (b.indexOf(a) >= 0 || a.indexOf(b) >= 0) sc += 40 - Math.min(15, Math.abs(b.length - a.length));
      if (pt.lv) { var lv = (nfkc(i.display_name || '').match(/LV\.?\s*(\d{1,3})/i) || [])[1]; if (lv) sc += lv === pt.lv ? 30 : -30; }
      var re = pt.packCode && PACK_OF[pt.packCode]; if (re && i.pack_name) sc += re.test(i.pack_name) ? 40 : -20;
      i._s = sc;
    });
    items.sort(function (x, y) { return y._s - x._s; });
    var top = items.slice(0, 16), out = [];
    for (var k = 0; k < top.length; k += 6) {
      var part = await Promise.all(top.slice(k, k + 6).map(productsOfItem));
      part.forEach(function (l) { out = out.concat(l); });
    }
    return out;
  }

  /* ---------- 照合 ---------- */
  function condWanted(g) {
    var gr = nfkc(g.gr).replace(/\s/g, '');
    if (/^中古A-|A-$/.test(gr)) return { card: '状態A-', other: '中古' };
    if (/^中古A|^A$/.test(gr)) return { card: '状態A', other: '中古' };
    if (/B/.test(gr)) return { card: '状態B', other: '中古' };
    if (/C/.test(gr)) return { card: '状態C', other: '中古' };
    if (/D/.test(gr)) return { card: '状態D', other: '中古' };
    if (/未使用/.test(gr)) return { card: '状態A', other: '未使用' };
    if (/新品/.test(gr)) return { card: '状態A', other: '新品' };
    return { card: '状態A', other: '中古' };
  }
  function condName(p) { if (p.condition_option_display_name) return p.condition_option_display_name; var c = S.cond[p.condition_option_id]; return c ? c.name : ''; }
  function fullName(p) { return p.displayNameWithMeta || p.display_name || ''; }
  function condOk(p, g) {
    var n = condName(p); if (!n || n === '状態なし') return true;
    // サプライ＠札はRECOREのグレードにかかわらず「中古」（2026/12/04 雄司）
    if (/サプライ\s*[@＠]/.test(nfkc(g.t))) return n === '中古';
    var w = condWanted(g);
    return /^状態/.test(n) ? n === w.card : n === w.other;
  }
  var GRADER = /(PSA|ARS|BGS|CGC)\s*(\d{1,2}(?:\.5)?)/i;
  function parseTitle(t) {
    var s = nfkc(t);
    var num = (s.match(/[A-Za-z]{2,6}#\d{1,4}/) || s.match(/(\d{1,3})\s*\/\s*([A-Za-z]*-?[A-Za-z0-9]+)/) || [])[0] || '';
    num = num.replace(/\s/g, '');
    var exp = '';
    var m1 = s.match(/\[([A-Za-z0-9-]+)\]/); if (m1) exp = m1[1];
    var m2 = s.match(/\d{1,3}\/\d{1,3}\/([A-Za-z0-9-]+)\//); if (!exp && m2) exp = m2[1];
    var gm = s.match(GRADER), grade = gm ? gm[1].toUpperCase() + gm[2] : '';
    var lvm = s.match(/LV\.?\s*(\d{1,3})/i), lv = lvm ? lvm[1] : '';
    // 旧裏の弾の記号（RECOREの「LV12HP50NO133-ORG2」の ORG2 など）
    var pcm = s.match(/NO\s*\d{1,3}-([A-Za-z]+\d*)/), packCode = '';
    if (pcm) { var c = pcm[1].toUpperCase(); var m3 = c.match(/^(NEOPF|ORG\d|GYM\d|NEO\d|ISLAND|VS|WEB|E\d)/); packCode = m3 ? m3[1] : ''; }
    var old = /LV\s*\d+\s*HP\s*\d+\s*NO\s*\d+|旧裏|ポケットモンスター/i.test(s) || (!!lv && /HP\s*\d+/i.test(s) && !/\d{1,3}\s*\/\s*\d{1,3}/.test(s));
    var pack = /未開封パック|【パック】|1パック|パック単品|バラパック/.test(s) && !/BOX|ボックス/i.test(s);
    var box = !pack && /BOX|ボックス|シュリンク/i.test(s);
    var unopened = /未開封/.test(s) && !pack && !box;
    var overseas = /英語版|海外版|英語|中国語|韓国語/.test(s);
    // 値段で決まる札（トレーナーズ・ストレージ・サプライ）
    var tm = s.match(/(トレーナーズ|ストレージ|サプライ)\s*【?\s*[@＠]\s*(\d+)/);
    var tag = tm ? { kind: tm[1], price: tm[2] } : null;
    var quoted = (s.match(/[「『]([^」』]+)[」』]/) || [])[1] || '';
    var name = s.replace(/ポケットモンスター|ポケモンカードゲーム|ポケモンカード|ポケモンSV|ノーマル|旧裏|Rキラ|キラ|明治プロモ|No\.?\s*\d{1,3}|\b\d{3}\s*[●◆★]|HP\s*\d+|スカーレット\s*&\s*バイオレット|ソード\s*&\s*シールド|サン\s*&\s*ムーン|\bMEGA\b|強化拡張パック|拡張パックデラックス|拡張パック|ハイクラスパック|スペシャルパック|グレード別\s*グロス|シュリンク(あり|付き?|なし)?|英語版|海外版/g, ' ')
      .replace(/【[^】]*】|\[[^\]]*\]|\{[^}]*\}|\([^)]*\)|（[^）]*）|〔[^〕]*〕/g, ' ')
      .replace(/LV\s*\d+\s*HP\s*\d+\s*NO\s*\d+(-[A-Za-z0-9]+)?/ig, ' ').replace(/NO\s*\d{3}(-[A-Za-z0-9]+)?/g, ' ')
      .replace(/\d{1,3}\s*\/\s*[A-Za-z0-9\/-]+/g, ' ').replace(/[A-Za-z]{2,6}#\d{1,4}/g, ' ').replace(GRADER, ' ').replace(/鑑定(済|品)?/g, ' ')
      .replace(/LV\.?\s*\d+/ig, ' ').replace(/\b1ED\)?/g, ' ').replace(/\b\d+th\/\d+\b/g, ' ').replace(/[「」『』]/g, ' ').replace(/\s+/g, ' ').trim();
    return { num: num, exp: exp, grade: grade, lv: lv, old: old, packCode: packCode, unopened: unopened, pack: pack, box: box, overseas: overseas, tag: tag, quoted: quoted, name: name };
  }
  var PACK_OF = {
    ORG1: /第1弾拡張パック|拡張パック第1弾$|第1弾スターター|スターターパック$/, ORG2: /ジャングル/, ORG3: /化石/, ORG4: /ロケット団/,
    GYM1: /リーダーズスタジアム|ジム拡張第1弾/, GYM2: /闇からの挑戦|ジム拡張第2弾/,
    NEO1: /金、銀|新世界/, NEO2: /遺跡/, NEO3: /めざめる伝説/, NEO4: /闇、そして光/, NEOPF: /プレミアムファイル/,
    ISLAND: /南の島/, VS: /VS/i, WEB: /web/i
  };
  function packHit(pt, p) { var re = pt.packCode && PACK_OF[pt.packCode]; if (!re || !p._item || !p._item.pack) return 0; return re.test(p._item.pack) ? 1 : -1; }
  /* 検索に使う語：日本語を含む長い語を優先（LV/HP/型番の残りなどは使わない） */
  function keyWord(pt) {
    var ws = pt.name.split(/\s+/).filter(function (x) { return x.length >= 2 && !/^(BOX|ボックス|未開封|パック|セット|ポケモン|プロモ|PROMO)$/i.test(x); });
    ws.sort(function (a, b) { var ja = /[ぁ-んァ-ヶ一-龠]/.test(a) ? 1 : 0, jb = /[ぁ-んァ-ヶ一-龠]/.test(b) ? 1 : 0; return (jb - ja) || (b.length - a.length); });
    return ws[0] || '';
  }
  function score(p, g, pt) {
    var nm = nfkc(fullName(p)), n = norm(nm), s = 0;
    var cn = nfkc(p.item_cardnumber || '').replace(/\s/g, '').toLowerCase();
    if (pt.num) { var pn = pt.num.toLowerCase(); if (cn && cn === pn) s += 45; else if (cn && (cn.indexOf(pn) === 0 || pn.indexOf(cn) === 0)) s += 35; else if (nm.replace(/\s/g, '').toLowerCase().indexOf(pn) >= 0) s += 40; else s -= 20; }
    if (pt.exp) { var pe = norm(pt.exp); if (norm(p.item_expansion || '') === pe) s += 25; else if (n.indexOf(pe) >= 0) s += 20; else s -= 10; }
    var pg = nm.match(GRADER), pgs = pg ? pg[1].toUpperCase() + pg[2] : '';
    if (pt.grade) s += (pgs === pt.grade ? 40 : -60); else if (pgs) s -= 60;
    if (pt.unopened) s += (/未開封/.test(nm) ? 15 : -10); else if (/未開封/.test(nm)) s -= 40;
    // 《…》の付き物（未開封・PSA・BOX状態以外）がRECOREの名前に無ければ別物とみなす
    (nm.match(/《[^》]+》/g) || []).forEach(function (mk) { if (!/未開封|PSA|ARS|BGS|CGC|BOX状態/.test(mk) && norm(g.t).indexOf(norm(mk)) < 0) s -= 40; });
    if (pt.overseas) s += (/海外版|英語/.test(nm) ? 30 : -30); else if (/海外版/.test(nm)) s -= 30;
    if (/在庫移動/.test(nm)) s -= 40;
    // BOXは状態違いが別商品（《BOX状態A-》など）になっている。RECOREのグレードに合わせる
    var bm = nm.match(/《BOX状態([^》]+)》/), gl = (nfkc(g.gr).match(/(A-|B|C|D)$/) || [])[1] || '';
    // 中古A（グレードの印なし）のBOXは通常のBOX（《BOX状態A》は使わない：2026/12/01 雄司）
    if (bm) s += (gl && bm[1] === gl) ? 30 : (!gl ? -45 : -25);
    else if (pt.box && gl) s -= 10;
    var a = norm(pt.name), b = norm(p.item_name || p.display_name || nm);
    if (a && b) {
      if (a === b) s += 50;
      else if (b.indexOf(a) >= 0 || a.indexOf(b) >= 0) s += 40 - Math.min(15, Math.abs(b.length - a.length));
      else { var hit = 0; for (var i = 0; i < a.length - 1; i++) if (b.indexOf(a.substr(i, 2)) >= 0) hit++; var ra = hit / Math.max(1, a.length - 1); s += Math.round(35 * ra); if (ra < 0.3) s -= 30; }
    }
    if (pt.quoted && b.indexOf(norm(pt.quoted)) >= 0) s += 25;
    // 名前以外の言葉（ミラーの種類など）が、マイカのフル名（弁・レアリティ込み）に入っていれば少し加点
    pt.name.split(/\s+/).forEach(function (w) { var nw = norm(w); if (nw.length >= 3 && b.indexOf(nw) < 0 && n.indexOf(nw) >= 0) s += 12; });
    if (pt.tag) { var tg = nfkc(p.item_name || p.display_name).match(/(トレーナーズ|ストレージ|サプライ)\s*【?\s*[@＠]\s*(\d+)/); if (tg && tg[1] === pt.tag.kind && tg[2] === pt.tag.price) s += 80; else s -= 100; }
    if (condOk(p, g)) s += 20; else s -= 15;
    // デッキ・セット・サプライ類なのにカード（シングル）を選ばない
    if (/スターター|デッキ|セット|プレイマット|スリーブ|ケース|ファイル|ローダー/.test(nfkc(g.t)) && /カード/.test(p.item_category_display_name || '')) s -= 30;
    var isBoxP = /BOX|ボックス/i.test(nm.replace(/《[^》]*》/g, ''));   // 《BOX状態A》の「BOX」は数えない   // カテゴリ「ボックス」にはパック単品も入っているので名前で判断
    if (pt.box) s += isBoxP ? 25 : -25;
    if (pt.pack) s += isBoxP ? -30 : 10;
    // 旧裏：型番が無いのでLVと「カード」カテゴリで寄せる
    if (pt.lv && /カード/.test(p.item_category_display_name || '')) { var plv = (nm.match(/LV\.?\s*(\d{1,3})/i) || [])[1]; if (plv) s += (plv === pt.lv ? 30 : -30); }
    if (pt.old && !pt.num && !/カード/.test(p.item_category_display_name || '')) s -= 40;
    if (pt.old && !pt.num && p.item_cardnumber && p.item_cardnumber !== '-') s -= 30;
    if (pt.old && p._item) s += p._item.old ? 25 : -25;
    var ph = packHit(pt, p); if (ph) s += ph > 0 ? 40 : -30;
    // 値段の近さ：RECOREの買取単価とマイカの買取価格が近い商品を少し優先（BOXとパック、PSAと素の区別に効く）
    var bp = Number(p.buy_price) || 0, u = Number(g.u) || 0;
    if (bp > 0 && u > 0) { var ratio = u / bp; if (ratio >= 0.5 && ratio <= 1.6) s += 15; else if (ratio > 4 || ratio < 0.25) s -= 20; }
    if (p.is_active) s += 3;
    if (p.stock_number > 0) s += 2;
    return s;
  }
  async function matchRow(row) {
    var g = row.g, pt = parseTitle(g.t), list = [], seen = {};
    S.searchFailed = false; row.err = '';
    function add(arr) { arr.forEach(function (p) { if (!seen[p.id]) { seen[p.id] = 1; list.push(p); } }); }
    var learned = lsGet(LS_MAP, {})[g.pc];   // {kw, full}
    if (learned && learned.kw) add(await search(learned.kw));
    if (pt.tag) { add(await search(pt.tag.kind === 'トレーナーズ' ? '@' + pt.tag.price + '】' : pt.tag.kind)); }
    if (pt.num) add(await search(pt.num.replace(/-.*$/, '')));
    if (!pt.num && !pt.tag) {
      if (pt.quoted) add(await search(pt.quoted));
      var w = keyWord(pt);
      if (pt.box && (pt.quoted || w)) add(await search((pt.quoted || w) + ' BOX'));
      if (w && pt.old) add(await itemRoute(w, pt, [], true));          // 旧裏はカード単位で探す（同名カードが多いため）
      if (w && w !== pt.quoted && (!pt.old || !list.length)) add(await search(w, pt.old ? 5 : 2));
      // 「ウィンディ」と「ウインディ」のような小さい字の揺れ
      if (w && /[ァィゥェォ]/.test(w)) { var wb = w.replace(/[ァィゥェォ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) + 1); }); add(pt.old ? await itemRoute(wb, pt, [], true) : await search(wb, 2)); }
    }
    if (!list.length) { var w2 = keyWord(pt); if (w2 && w2.length > 4) add(await search(w2.slice(0, 4))); }
    function isLearned(p) { return learned && learned.full && nfkc(fullName(p)) === nfkc(learned.full) && condOk(p, g); }
    function rescore() { list.forEach(function (p) { p._s = score(p, g, pt); if (isLearned(p)) p._s += 60; }); list.sort(function (a, b) { return b._s - a._s; }); }
    rescore();
    // 型番だけだと候補が多すぎて目当てが漏れることがある → 名前でも探す
    if ((!list.length || list[0]._s < 90) && pt.num) {
      var nmKw = keyWord(pt);
      if (nmKw) { add(await search(nmKw, 4)); rescore(); }
    }
    row.cands = list.slice(0, 25);
    row.pick = row.cands[0] || null;
    var top = row.cands[0], second = row.cands[1];
    if (S.searchFailed && (!top || top._s < 75)) row.err = 'マイカの検索が応答しませんでした。右の検索欄で探し直してください';
    if (!top) row.st = 'ng';
    else if (isLearned(top) || (top._s >= 75 && (!second || top._s - second._s >= 15) && condOk(top, g))) row.st = 'ok';
    else row.st = 'ch';
    // 旧裏で型番が無いとき：同じ名前で収録パック違いのカードがあれば、パックが確かめられない限り「確認」
    if (row.st === 'ok' && pt.old && !pt.num && !isLearned(top)) {
      var nm0 = norm(top.display_name || ''), others = row.cands.filter(function (p) { return p.item_id !== top.item_id && norm(p.display_name || '') === nm0; });
      if (others.length && packHit(pt, top) <= 0) row.st = 'ch';
    }
  }

  async function runMatch() {
    S.busy = true;
    body('<div class="msg i">' + esc(S.storeName) + 'のマイカで商品を照合しています…</div>'); foot('');
    try { await loadStoreInfo(); } catch (e) { S.busy = false; return fail('マイカの情報を読み込めませんでした：' + e.message + '\nマイカに管理モードでログインしているか確認してください。'); }
    for (var i = 0; i < S.rows.length; i++) {
      var r = S.rows[i];
      if (!r.use) { r.st = 'sk'; continue; }
      try { await matchRow(r); } catch (e) { r.st = 'ng'; r.err = e.message; }
      $('#bd').innerHTML = '<div class="msg i">照合中… ' + (i + 1) + ' / ' + S.rows.length + '</div>';
    }
    S.busy = false;
    drawTable();
  }

  function label(p) { return fullName(p) + (condName(p) ? '［' + condName(p) + '］' : '') + (p.is_active ? '' : '（非表示）') + '　在庫' + (p.stock_number || 0); }
  function chip(r) {
    if (!r.use) return '<span class="chip sk">移さない</span>';
    if (r.err && (!r.pick || r.st !== 'ok')) return '<span class="chip ng" title="' + esc(r.err) + '">⚠️ 検索失敗</span>';
    if (!r.pick) return '<span class="chip ng">❌ 見つからない</span>';
    return r.st === 'ok' ? '<span class="chip ok">✅ 一致</span>' : '<span class="chip ch">⚠️ 確認</span>';
  }
  /* 画像で選ぶ：候補をカード単位（絵柄ごと）に画像で並べる。旧裏で未確定のときは最初から開く */
  function itemGroups(r) {
    var by = {}, order = [];
    r.cands.forEach(function (p) { var k = p.item_id; if (!by[k]) { by[k] = []; order.push(k); } by[k].push(p); });
    return order.map(function (k) { var ps = by[k]; var best = ps.filter(function (p) { return condOk(p, r.g); })[0] || ps[0]; return { id: k, ps: ps, rep: best }; });
  }
  function imgBox(r) {
    if (r.showImg == null) r.showImg = !!(parseTitle(r.g.t).old && r.st !== 'ok');
    var gs = itemGroups(r);
    if (!r.showImg) return '<div><button class="s ib" style="margin-top:4px">🖼 画像で選ぶ（' + gs.length + '種類）</button></div>';
    return '<div style="margin-top:6px"><button class="s ib">🖼 画像をしまう</button> <span class="mut">絵柄で選んでください（状態はRECOREのグレードに合わせて選ばれます）</span></div>' +
      '<div class="ig">' + gs.map(function (gr) {
        var p = gr.rep, it = p._item || {}, img = it.image || p.image_url || '';
        var on = r.pick && r.pick.item_id === gr.id;
        var sub = it.pack || [p.item_expansion, p.item_cardnumber, p.item_rarity].filter(Boolean).join(' ');
        return '<button class="it' + (on ? ' on' : '') + '" data-item="' + gr.id + '">' +
          (img && !/noimage/.test(img) ? '<img loading="lazy" src="' + esc(img) + '">' : '<img alt="画像なし">') +
          '<b>' + esc(p.display_name || fullName(p)) + '</b>' + (sub ? '<span class="mut">' + esc(sub) + '</span><br>' : '') +
          '<span>' + esc(condName(p) || '') + '・在庫' + (p.stock_number || 0) + '</span></button>';
      }).join('') + '</div>';
  }
  /* 行ごとの検索欄：候補が無い・見つからない・検索失敗のときは最初から開いておく */
  function searchBox(r) {
    var need = !r.cands.length || !r.pick || r.err;
    if (!need && !r.open) return '<div><button class="s tg" style="margin-top:4px">🔍 別の商品を探す</button></div>';
    if (r.q == null) { var pt = parseTitle(r.g.t); r.q = pt.num || keyWord(pt) || pt.name; }
    return '<div style="display:flex;gap:6px;margin-top:6px;align-items:center;flex-wrap:wrap">' +
      '<input class="q" style="flex:1;min-width:180px" value="' + esc(r.q) + '" placeholder="例：ブラッキー／142/103／PSA10 リザードン">' +
      '<button class="s sb p">検索</button></div>' +
      (r.msg ? '<div class="mut" style="color:' + (/見つかりません|できません/.test(r.msg) ? '#991b1b' : '#166534') + '">' + esc(r.msg) + '</div>' : '<div class="mut">言葉はスペースで区切ると全部を含む商品にしぼれます</div>');
  }
  /* 手で探す：いちばん長い言葉でマイカを検索し、残りの言葉を全部含むものにしぼる */
  async function manualSearch(r, text) {
    var words = nfkc(text).split(/[\s　]+/).filter(Boolean);
    if (!words.length) return;
    var pt = parseTitle(r.g.t);
    var wantOld = pt.old || words.some(function (w) { return /旧裏/.test(w); });
    words = words.filter(function (w) { return !/^旧裏$/.test(w); });
    if (!words.length) return;
    var main = words.slice().sort(function (a, b) { return b.length - a.length; })[0];
    var rest = words.filter(function (w) { return w !== main; });
    S.searchFailed = false;
    var l;
    if (wantOld) l = await itemRoute(main, { name: main, lv: pt.lv }, rest, true);   // 旧裏：カード単位で探す（パック名でもしぼれる）
    else {
      l = await search(main, 5);
      var rn = rest.map(norm);
      if (rn.length) l = l.filter(function (p) { var f = norm(fullName(p) + ' ' + (p.item_cardnumber || '') + ' ' + (p.item_expansion || '') + ' ' + condName(p)); return rn.every(function (w) { return f.indexOf(w) >= 0; }); });
      if (!l.length) l = await itemRoute(main, { name: main }, rest, false);           // 商品で出ないときはカード単位でも探す
    } l.forEach(function (p) { p._s = score(p, r.g, pt); }); l.sort(function (a, b) { return b._s - a._s; });
    r.use = true; r.err = '';
    if (!l.length) { r.msg = (S.searchFailed ? 'マイカの検索が応答しませんでした。もう一度押してください' : '「' + text + '」は見つかりません。言葉を短くするか、型番（例：142/103）で探してください'); return; }
    r.cands = l.slice(0, 60); r.pick = r.cands[0]; r.st = 'ch'; r.showImg = true;
    r.msg = l.length + '件見つかりました。上の一覧から正しい商品（状態も）を選んでください' + (l.length > 60 ? '（多いので上位60件。言葉を足すとしぼれます）' : '');
    r.open = true;
  }
  function drawTable() {
    var d = S.data;
    var html = '<div class="row"><span>RECOREケース <b>' + esc(d.code) + '</b> → <b style="color:#c8102e">' + esc(S.storeName) + 'のマイカ</b>（仕入先：' + SUPPLIER_NAME + '）</span><span class="sp"></span><button class="s" id="back">移す先を変える</button></div>' +
      '<div class="mut">✅ 一致はそのままでOK。⚠️ 確認は候補から正しい商品（状態も）を選ぶか、一番上で正しければ「これでOK」を押してください。候補が出ないときや違うときは、その行の検索欄で探せます。送料（キャッシュバック）は最初から「移さない」になっています。</div>' +
      '<table><thead><tr><th>移す</th><th>RECOREの商品</th><th>グレード</th><th class="n">数</th><th class="n">単価</th><th>マイカの商品</th><th></th></tr></thead><tbody>' +
      S.rows.map(function (r) {
        var g = r.g;
        var opts = r.cands.map(function (p) { return '<option value="' + p.id + '"' + (r.pick && r.pick.id === p.id ? ' selected' : '') + '>' + esc(label(p)) + '</option>'; }).join('');
        return '<tr class="' + (r.use ? '' : 'off') + '" data-i="' + r.i + '"><td><input type="checkbox" class="use"' + (r.use ? ' checked' : '') + '></td>' +
          '<td>' + esc(g.t) + (g.nt ? '<div class="mut">' + esc(g.nt) + '</div>' : '') + '</td><td>' + esc(g.gr) + '</td><td class="n">' + g.q + '</td><td class="n">' + yen(g.u) + '</td>' +
          '<td>' + (r.cands.length ? '<div style="display:flex;gap:6px;align-items:center"><select class="pick">' + opts + '</select>' +
            (r.use && r.pick && r.st !== 'ok' ? '<button class="s okb" style="background:#16a34a;color:#fff;white-space:nowrap">これでOK</button>' : '') + '</div>'
            : '<span class="mut">候補が出ませんでした。下の欄で探してください</span>') +
          (r.use && r.cands.length ? imgBox(r) : '') +
          (r.use ? searchBox(r) : '') + '</td><td>' + chip(r) + '</td></tr>';
      }).join('') + '</tbody></table>';
    body(html);
    drawFoot();
    $('#back').onclick = drawStorePick;
    root.querySelectorAll('tr[data-i]').forEach(function (tr) {
      var r = S.rows[Number(tr.dataset.i)];
      tr.querySelector('.use').onchange = function (e) { r.use = e.target.checked; if (r.use && !r.cands.length && !r.searched) { r.searched = 1; matchRow(r).then(drawTable); } else drawTable(); };
      var sel = tr.querySelector('.pick');
      if (sel) sel.onchange = function () { r.pick = r.cands.filter(function (p) { return String(p.id) === sel.value; })[0]; r.st = 'ok'; drawTable(); };
      var ib = tr.querySelector('.ib');
      if (ib) ib.onclick = function () { r.showImg = !r.showImg; drawTable(); };
      tr.querySelectorAll('.it').forEach(function (t) {
        t.onclick = function () {
          var gr = itemGroups(r).filter(function (x) { return String(x.id) === t.dataset.item; })[0];
          if (!gr) return;
          r.pick = gr.rep; r.st = 'ok'; r.err = ''; drawTable();
        };
      });
      var okb = tr.querySelector('.okb');
      if (okb) okb.onclick = function () { r.st = 'ok'; r.err = ''; drawTable(); };
      var tg = tr.querySelector('.tg');
      if (tg) tg.onclick = function () { r.open = true; drawTable(); var qq = root.querySelector('tr[data-i="' + r.i + '"] .q'); if (qq) qq.focus(); };
      var q = tr.querySelector('.q'), sb = tr.querySelector('.sb');
      if (q && sb) {
        q.oninput = function () { r.q = q.value; };
        sb.onclick = async function () {
          r.q = q.value; if (!r.q.trim()) return;
          sb.disabled = true; sb.textContent = '検索中…';
          try { await manualSearch(r, r.q); } catch (e) { r.msg = '検索できませんでした：' + e.message; }
          drawTable();
        };
        q.onkeydown = function (e) { if (e.key === 'Enter') sb.click(); };
      }
    });
  }
  function drawFoot() {
    var use = S.rows.filter(function (r) { return r.use; });
    var tot = use.reduce(function (a, r) { return a + r.g.u * r.g.q; }, 0);
    var cnt = use.reduce(function (a, r) { return a + r.g.q; }, 0);
    var bad = use.filter(function (r) { return !r.pick; }).length;
    var chk = use.filter(function (r) { return r.pick && r.st !== 'ok'; }).length;
    var skipTot = S.rows.filter(function (r) { return !r.use; }).reduce(function (a, r) { return a + r.g.u * r.g.q; }, 0);
    foot('<span class="tot">登録する仕入値合計 ' + yen(tot) + '（' + use.length + '行・' + cnt + '点）</span>' +
      '<span class="mut">RECORE合計 ' + yen(S.data.total) + (skipTot ? '／移さない分 ' + yen(skipTot) : '') + '</span>' +
      (bad ? '<span class="chip ng">商品未選択 ' + bad + '行</span>' : '') + (chk ? '<span class="chip ch">⚠️ 未確認 ' + chk + '行</span>' : '') +
      '<span class="sp"></span><button class="p" id="reg"' + (bad || chk || !use.length ? ' disabled' : '') + '>' + esc(S.storeName) + 'のマイカに登録</button>');
    var b = $('#reg'); if (b) b.onclick = register;
  }

  /* ---------- 二重登録チェック（同じ店の最近の「初期在庫」入荷と中身が同じか） ---------- */
  async function findDuplicate(lines) {
    var j = await api('GET', '/store/' + S.sid + '/stocking?take=40&skip=0');
    var key = function (arr) { return arr.map(function (x) { return x[0] + 'x' + x[1] + '@' + x[2]; }).sort().join(','); };
    var mine = key(lines.map(function (l) { return [l.product_id, l.planned_item_count, l.unit_price]; }));
    var recent = (j.data || []).filter(function (x) { return x.supplier_id === S.supplierId && x.status !== 'CANCELED' && Date.now() - new Date(x.created_at) < 21 * 864e5; });
    for (var i = 0; i < recent.length; i++) {
      var x = recent[i];
      var tot = lines.reduce(function (a, l) { return a + l.unit_price * l.planned_item_count; }, 0);
      if (x.total_wholesale_price != null && x.total_wholesale_price !== tot) continue;
      var dj = await api('GET', '/store/' + S.sid + '/stocking/' + x.id);
      var sp = (dj.data.stocking_products || []).map(function (p) { return [p.product_id, p.actual_item_count || p.planned_item_count, p.unit_price]; });
      if (key(sp) === mine) return x;
    }
    return null;
  }

  /* ---------- 登録（入荷を作って納品まで） ---------- */
  function jstMidnightISO() { var n = new Date(Date.now() + 9 * 3600e3); return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()) - 9 * 3600e3).toISOString(); }
  async function register() {
    if (S.busy) return;
    var use = S.rows.filter(function (r) { return r.use && r.pick; });
    // 同じ商品・同じ単価はまとめる
    var map = {};
    use.forEach(function (r) { var k = r.pick.id + '@' + r.g.u; if (!map[k]) map[k] = { product_id: r.pick.id, planned_item_count: 0, unit_price: r.g.u, unit_price_without_tax: null }; map[k].planned_item_count += r.g.q; });
    var lines = Object.keys(map).map(function (k) { return map[k]; });
    var tot = lines.reduce(function (a, l) { return a + l.unit_price * l.planned_item_count; }, 0);
    S.busy = true; $('#reg').disabled = true;
    try {
      var dup = await findDuplicate(lines);
      if (dup && !confirm('同じ中身の入荷（#' + dup.id + '・' + yen(dup.total_wholesale_price) + '）がすでに' + S.storeName + 'のマイカにあります。\nそれでも登録しますか？')) { S.busy = false; drawFoot(); return; }
      if (!confirm(S.storeName + 'のマイカに入荷を登録して、納品（在庫に追加）まで行います。\n仕入先：' + SUPPLIER_NAME + '\n' + lines.length + '商品・合計 ' + yen(tot) + '\nよろしいですか？')) { S.busy = false; drawFoot(); return; }
      body('<div class="msg i">登録しています…</div>'); foot('');
      var today = jstMidnightISO();
      var cr = await api('POST', '/store/' + S.sid + '/stocking', { planned_date: today, supplier_id: S.supplierId, stocking_products: lines });
      var sid = (cr && (cr.id || (cr.data && cr.data.id) || (cr.stocking && cr.stocking.id)));
      if (!sid) { // 返り値にIDが無いときは最新の入荷から探す
        var lj = await api('GET', '/store/' + S.sid + '/stocking?take=5&skip=0');
        var f = (lj.data || []).filter(function (x) { return x.supplier_id === S.supplierId && x.status === 'NOT_YET'; })[0];
        sid = f && f.id;
      }
      if (!sid) throw new Error('入荷は作れましたが番号が分かりませんでした。マイカの発注管理で「未納品」を確認し、手で納品してください。');
      var det = (await api('GET', '/store/' + S.sid + '/stocking/' + sid)).data;
      await api('POST', '/store/' + S.sid + '/stocking/' + sid + '/apply', {
        actual_date: today,
        stocking_products: det.stocking_products.map(function (p) { return { id: p.id, actual_item_count: p.planned_item_count }; })
      });
      // 照合を覚える・移したケースを記録
      var lm = lsGet(LS_MAP, {}); use.forEach(function (r) { if (r.g.pc && !/トレーナーズ|ストレージ/.test(r.g.t)) lm[r.g.pc] = { kw: r.pick.item_cardnumber ? String(r.pick.item_cardnumber).replace(/-.*$/, '') : (r.pick.item_name || r.pick.display_name), full: fullName(r.pick) }; }); lsSet(LS_MAP, lm);
      var dn = lsGet(LS_DONE, {}); dn[S.data.code] = { id: sid, store: S.storeName, at: new Date().toLocaleString('ja-JP') }; lsSet(LS_DONE, dn);
      try { sessionStorage.removeItem('ndk_rm_data'); } catch (e) { }
      S.busy = false;
      body('<div class="msg s">✅ ' + esc(S.storeName) + 'のマイカに登録しました（入荷 #' + sid + '・' + lines.length + '商品・' + yen(tot) + '）。\n発注管理の「納品済み」で確認できます。</div>');
      foot('<span class="sp"></span><button id="ok2">閉じる</button>');
      $('#ok2').onclick = function () { host.remove(); location.reload(); };
    } catch (e) {
      S.busy = false;
      body('<div class="msg e">登録できませんでした：' + esc(e.message) + '\nマイカの発注管理を開き、途中まで作られた入荷（未納品）が無いか確認してください。</div>');
      foot('<span class="sp"></span><button id="rt">照合画面に戻る</button>');
      $('#rt').onclick = drawTable;
    }
  }
})();
