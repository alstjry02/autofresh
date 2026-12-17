/* 오토프레시 AutoFresh — 셀러 3대 기능 화면 연결(UI)
   ① 원클릭 상품 등록 생성기(#listing) ② 실시간 순수익 정산판(#settle) ③ 출고 마감 지각 알람(#alarm)
   순수 로직은 assets/seller-suite.js(AFShopSuite), 마켓 양식은 assets/orderdesk.js(AFOrderDesk)에 있습니다. */
(function () {
  "use strict";

  var S = window.AFShopSuite;
  var A = window.AFOrderDesk;
  if (!S) { return; }

  function $(id) { return document.getElementById(id); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function on(el, ev, fn) { if (el) { el.addEventListener(ev, fn); } }
  function show(el, yes) { if (el) { el.hidden = !yes; } }

  var state = {
    fees: { coupang: S.DEFAULT_FEES.coupang, naver: S.DEFAULT_FEES.naver, toss: S.DEFAULT_FEES.toss },
    margin: 20,
    items: [],
    price: null,
    settle: { rows: [], summary: null },
    alarm: { orders: [], list: [] },
    deadline: { cutoff: S.DEFAULT_DEADLINE.cutoff, basis: S.DEFAULT_DEADLINE.basis, warnMinutes: S.DEFAULT_DEADLINE.warnMinutes },
    timer: null
  };

  /* ---------------- 공통 ---------------- */
  function toast(text) {
    var t = $("toast");
    if (!t) { return; }
    t.textContent = text;
    t.className = "toast on";
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.className = "toast"; }, 2400);
  }

  function download(name, text, mime) {
    var blob = new Blob([text], { type: (mime || "text/csv") + ";charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1200);
  }

  function copyText(text, okMsg) {
    var done = function () { toast(okMsg); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(fallback);
    } else { fallback(); }
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-1000px";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); done(); }
      catch (e) { toast("복사가 막혔어요. 문구를 길게 눌러 직접 복사해 주세요."); }
      ta.remove();
    }
  }

  function msgOf(el, kind, text) {
    if (!el) { return; }
    el.className = "msg " + kind;
    el.textContent = text;
    el.hidden = false;
  }

  function stamp() {
    var p = S.kstParts();
    return String(p.y).slice(2) + String(p.mo).padStart(2, "0") + String(p.d).padStart(2, "0");
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* =========================================================================
     ① 상품 등록 생성기
     ========================================================================= */
  var LG = {};

  function productsForMatch() {
    return state.items.concat(S.CATALOG).map(function (p) {
      if (!p.price) {
        var q = S.priceQuote({ cost: p.cost, shipping: p.shipping, feeRate: state.fees.naver, marginRate: state.margin });
        p.price = q.ok ? q.price : 0;
      }
      return p;
    });
  }

  function productFromForm() {
    return {
      id: LG.pick && LG.pick.value !== "custom" ? LG.pick.value : "",
      name: (LG.name && LG.name.value || "").trim(),
      option: (LG.option && LG.option.value || "").trim(),
      image: (LG.image && LG.image.value || "").trim(),
      desc: (LG.desc && LG.desc.value || "").trim(),
      cost: S.num(LG.cost && LG.cost.value),
      shipping: S.num(LG.ship && LG.ship.value),
      stock: S.digits(LG.stock && LG.stock.value) || 100,
      origin: (LG.origin && LG.origin.value || "").trim(),
      outbound: (LG.outbound && LG.outbound.value || "").trim(),
      taxType: "면세"
    };
  }

  function fillForm(p) {
    if (!p) { return; }
    if (LG.name) { LG.name.value = p.name || ""; }
    if (LG.option) { LG.option.value = p.option || ""; }
    if (LG.image) { LG.image.value = p.image || ""; }
    if (LG.desc) { LG.desc.value = p.desc || ""; }
    if (LG.cost) { LG.cost.value = p.cost == null ? "" : p.cost; }
    if (LG.ship) { LG.ship.value = p.shipping == null ? "" : p.shipping; }
    if (LG.stock) { LG.stock.value = p.stock == null ? 100 : p.stock; }
    if (LG.origin) { LG.origin.value = p.origin || ""; }
    if (LG.outbound) { LG.outbound.value = p.outbound || ""; }
  }

  function buildPickOptions() {
    if (!LG.pick) { return; }
    var html = S.CATALOG.map(function (p) {
      return '<option value="' + esc(p.id) + '">' + esc(p.name) + (p.option ? " · " + esc(p.option) : "") + " — 원가 " + S.fmtWon(p.cost) + "</option>";
    }).join("");
    html += '<option value="custom">✏️ 직접 입력</option>';
    LG.pick.innerHTML = html;
  }

  function marginRate() {
    var v = S.num(LG.margin && LG.margin.value);
    return v > 0 ? v : 0;
  }

  function recalc() {
    var p = productFromForm();
    state.margin = marginRate();
    var quote = S.buildQuote(p, state.fees, state.margin);
    state.price = quote;
    renderQuote(quote);
    return quote;
  }

  function renderQuote(quote) {
    if (!LG.quote) { return; }
    if (!(quote.product.cost > 0)) {
      LG.quote.innerHTML = '<p class="ss-empty">농가 원가를 입력하면 3사 권장 판매가가 계산됩니다.</p>';
      return;
    }
    var rows = quote.markets.map(function (m) {
      var q = m.quote;
      if (!q.ok) {
        return '<div class="q-row is-bad"><div class="q-mk"><b>' + m.icon + " " + esc(m.short) + "</b><small>수수료 " + m.feeRate + "%</small></div>" +
          '<div class="q-price">—</div><div class="q-meta">' + esc(q.reason) + "</div></div>";
      }
      var best = quote.best === m.market;
      return '<div class="q-row' + (best ? " is-best" : "") + '">' +
        '<div class="q-mk"><b>' + m.icon + " " + esc(m.short) + "</b><small>수수료 " + m.feeRate + "%</small></div>" +
        '<div class="q-price">' + S.fmtWon(q.price) + (best ? '<i class="q-best">최고 마진</i>' : "") + "</div>" +
        '<div class="q-meta">수수료 ' + S.fmtWon(q.feeAmt) + " · 순수익 <b>" + S.fmtWon(q.net) + "</b> · " + S.fmtRate(q.rate) + "</div>" +
        "</div>";
    }).join("");

    var avg = quote.avgPrice;
    LG.quote.innerHTML =
      '<div class="q-sum"><div><span>정상가(표시용)</span><b>' + S.fmtWon(S.normalPriceOf(avg)) + "</b></div>" +
      "<div><span>3사 평균 판매가</span><b>" + S.fmtWon(avg) + "</b></div>" +
      "<div><span>희망 마진율</span><b>" + S.fmtRate(quote.marginRate) + "</b></div></div>" +
      rows;
  }

  function addItem() {
    var p = productFromForm();
    if (!p.name) { msgOf(LG.msg, "err", "상품명을 입력해 주세요."); return; }
    if (!(p.cost > 0)) { msgOf(LG.msg, "err", "농가 원가를 입력해 주세요."); return; }
    var key = (p.name + "|" + p.option).toLowerCase();
    var exists = state.items.some(function (x) { return (x.name + "|" + x.option).toLowerCase() === key; });
    if (exists) { msgOf(LG.msg, "warn", "같은 상품·옵션이 이미 목록에 있습니다. 값을 고친 뒤에는 [목록에서 빼기] 후 다시 추가해 주세요."); return; }
    p.price = S.priceQuote({ cost: p.cost, shipping: p.shipping, feeRate: state.fees.naver, marginRate: state.margin }).price || 0;
    state.items.push(p);
    renderItems();
    msgOf(LG.msg, "ok", "일괄등록 목록에 " + p.name + (p.option ? " (" + p.option + ")" : "") + "을(를) 추가했습니다. 목록 " + state.items.length + "개.");
  }

  function renderItems() {
    if (!LG.items) { return; }
    if (LG.itemsCount) { LG.itemsCount.textContent = state.items.length + "개"; }
    if (!state.items.length) {
      LG.items.innerHTML = '<p class="ss-empty">아직 담은 상품이 없습니다. 지금 폼의 상품으로 바로 CSV를 받아도 됩니다.</p>';
      return;
    }
    LG.items.innerHTML = state.items.map(function (p, i) {
      return '<div class="ss-item"><span class="ss-item-no">' + (i + 1) + "</span>" +
        '<span class="ss-item-nm"><b>' + esc(p.name) + "</b>" + (p.option ? " · " + esc(p.option) : "") +
        "<small>원가 " + S.fmtWon(p.cost) + " · 배송 " + S.fmtWon(p.shipping) + " · 재고 " + esc(p.stock) + "</small></span>" +
        '<button type="button" class="btn ghost xs" data-lg-del="' + i + '">빼기</button></div>';
    }).join("");
  }

  function listingTargets() {
    if (state.items.length) { return state.items; }
    var p = productFromForm();
    return p.name && p.cost > 0 ? [p] : [];
  }

  function downloadListing(market) {
    if (!A) { msgOf(LG.msg2, "err", "발주칸 엔진을 불러오지 못했습니다. 새로고침해 주세요."); return null; }
    var items = listingTargets();
    if (!items.length) { msgOf(LG.msg2, "err", "내려받을 상품이 없습니다. 상품명과 원가를 입력하거나 [목록에 추가]를 눌러 주세요."); return null; }
    var res = S.buildListingCsv(market, items, state.fees, state.margin, { outbound: (LG.outbound && LG.outbound.value || "") }, A);
    if (!res.csv) {
      msgOf(LG.msg2, "err", res.skipped.length ? res.skipped[0].reason : "CSV를 만들 수 있는 상품이 없습니다.");
      return null;
    }
    var info = S.MARKET_INFO[market];
    download("오토프레시_상품등록_" + info.short + "_" + stamp() + ".csv", res.csv);
    var extra = res.skipped.length ? " (제외 " + res.skipped.length + "건: " + res.skipped[0].reason + ")" : "";
    msgOf(LG.msg2, "ok", info.short + " 업로드용 CSV를 내려받았습니다 — " + res.count + "개 상품" + extra +
      ". 마켓 센터의 최신 양식과 열 이름을 한 번 대조해 주세요.");
    toast(info.short + " 상품 CSV " + res.count + "건 내려받음");
    return res;
  }

  function downloadAllListing() {
    var markets = S.MARKET_KEYS.slice();
    var made = [];
    markets.forEach(function (m, i) {
      setTimeout(function () { if (downloadListing(m)) { made.push(m); } }, i * 450);
    });
  }

  function showPayload() {
    var market = (LG.payloadMarket && LG.payloadMarket.value) || "coupang";
    var items = listingTargets();
    if (!items.length) { msgOf(LG.msg2, "err", "페이로드를 만들 상품이 없습니다. 상품명과 원가를 입력해 주세요."); return; }
    var p = items[0];
    var q = S.priceQuote({ cost: p.cost, shipping: p.shipping, feeRate: state.fees[market], marginRate: state.margin });
    var price = q.ok ? q.price : 0;
    if (LG.payload) {
      LG.payload.textContent = S.payloadPreview(market, p, price, { outbound: (LG.outbound && LG.outbound.value || "") });
      show(LG.payload, true);
    }
    var info = S.MARKET_INFO[market];
    msgOf(LG.msg2, "warn", info.short + " 등록 API 본문 미리보기입니다. 실제 등록에는 마켓이 발급한 카테고리 코드·배송 템플릿 ID와 판매자 인증이 필요합니다(2027년 1월 순차 지원 예정).");
  }

  function resetListing() {
    if (LG.pick) { LG.pick.value = S.CATALOG[0].id; }
    fillForm(S.CATALOG[0]);
    if (LG.margin) { LG.margin.value = "20"; }
    state.items = [];
    renderItems();
    show(LG.payload, false);
    show(LG.msg, false);
    show(LG.msg2, false);
    recalc();
  }

  function setFeeInputs(except) {
    $$("[data-fee]").forEach(function (input) {
      if (input === except) { return; }
      var k = input.getAttribute("data-fee");
      if (state.fees[k] != null) { input.value = String(state.fees[k]); }
    });
  }

  function readFeeInput(e) {
    var input = e.target.closest ? e.target.closest("[data-fee]") : null;
    if (!input) { return; }
    var k = input.getAttribute("data-fee");
    var v = S.num(input.value);
    if (v < 0 || v > 50) { return; }
    state.fees[k] = v;
    /* 지금 입력 중인 칸은 건드리지 않고, 나머지 같은 수수료 칸만 맞춥니다. */
    setFeeInputs(input);
    if (LG.quote) { recalc(); }
    if (state.settle.rows.length) {
      /* 수수료가 바뀌면 보관 중인 정산 행으로 다시 집계합니다. */
      state.settle.summary = S.summarizeSettlement(state.settle.rows, { fees: state.fees, today: S.kstIso() });
      renderSettle();
    }
  }

  /* =========================================================================
     ② 순수익 정산판
     ========================================================================= */
  var ST = {};

  function settleSampleText() {
    var today = S.kstIso();
    var yday = S.kstIso(S.addDays(Date.now(), -1));
    var rows = [
      ["주문일자", "마켓", "상품명", "수량", "판매가", "원가", "배송비"],
      [today, "쿠팡", "제주 노지감귤 3kg (가정용)", "2", "17200", "8900", "3000"],
      [today, "쿠팡", "논산 설향 딸기 750g (특)", "1", "18230", "11500", "3000"],
      [today, "네이버", "제주 노지감귤 3kg (가정용)", "3", "16220", "8900", "3000"],
      [today, "토스", "청송 꿀사과 5kg (중과)", "1", "20790", "13200", "3500"],
      [yday, "네이버", "성주 참외 2kg (상)", "2", "17110", "9800", "3000"],
      [yday, "쿠팡", "청송 꿀사과 5kg (중과)", "1", "22470", "13200", "3500"]
    ];
    return rows.map(function (r) { return r.join(","); }).join("\n");
  }

  function runSettlement(text, source) {
    if (!A) { msgOf(ST.msg, "err", "발주칸 엔진을 불러오지 못했습니다. 새로고침해 주세요."); return; }
    var t = text != null ? text : (ST.input && ST.input.value || "");
    if (!String(t).trim()) {
      msgOf(ST.msg, "err", "정산할 주문·매출 내역을 붙여넣거나 3사 발주칸에서 가져와 주세요.");
      return;
    }
    var parsed = S.parseSettlement(t, { desk: A, products: productsForMatch(), defaultMarket: (ST.market && ST.market.value) || "coupang", source: source || "붙여넣기" });
    if (!parsed.rows.length) {
      msgOf(ST.msg, "err", "읽을 수 있는 행이 없습니다. 머리글(상품명·수량·판매가)까지 함께 넣었는지 확인해 주세요.");
      return;
    }
    if (ST.input) { ST.input.value = t; }
    applySettlement(parsed.rows, parsed.headerFound);
  }

  function applySettlement(rows, headerFound) {
    state.settle.rows = rows;
    state.settle.summary = S.summarizeSettlement(rows, { fees: state.fees, today: S.kstIso() });
    renderSettle();
    var s = state.settle.summary;
    var parts = [rows.length + "건을 집계했습니다. 오늘 순수익 " + S.fmtWon(s.today.net) + " (" + S.fmtRate(s.today.netRate) + ")"];
    if (!headerFound) { parts.push("머리글을 찾지 못해 표준 순서로 읽었습니다. 열이 밀리지 않았는지 확인하세요."); }
    if (s.warn.noCost) { parts.push("원가를 찾지 못한 행 " + s.warn.noCost + "건 — 상품 목록에 원가를 넣으면 자동으로 채워집니다."); }
    if (s.warn.noPrice) { parts.push("판매가·매출액이 없는 행 " + s.warn.noPrice + "건."); }
    if (s.warn.noMarket) { parts.push("마켓을 알아보지 못한 행 " + s.warn.noMarket + "건 — 기본 마켓으로 계산했습니다."); }
    msgOf(ST.msg, s.warn.noCost || s.warn.noPrice ? "warn" : "ok", parts.join(" "));
  }

  function loadFromDesk() {
    var ui = window.AFOrderDeskUI;
    if (!ui || !ui.state || !ui.state.rows || !ui.state.rows.length) {
      msgOf(ST.msg, "err", "3사 발주칸 표에 데이터가 없습니다. 위 [3사 발주칸]에서 주문서를 먼저 불러와 주세요.");
      return;
    }
    if (ui.state.m && ui.state.m !== "order") {
      msgOf(ST.msg, "warn", "3사 발주칸이 [상품추가]·[API 연동] 화면입니다. [대량발주]로 바꾼 뒤 다시 가져와 주세요.");
      return;
    }
    var platform = ui.state.p;
    var rows = ui.state.rows.filter(function (r) { return r && r.ok; });
    if (!rows.length) {
      msgOf(ST.msg, "err", "3사 발주칸 표에 입력이 끝난 행이 없습니다.");
      return;
    }
    var mapped = S.ordersToSettlement(rows, {
      products: productsForMatch(),
      market: platform,
      source: "3사 발주칸(" + S.MARKET_INFO[platform].short + ")"
    });
    state.settle.rows = mapped;
    state.settle.summary = S.summarizeSettlement(mapped, { fees: state.fees, today: S.kstIso() });
    renderSettle();
    var s = state.settle.summary;
    var missing = mapped.filter(function (r) { return r.warn; }).length;
    msgOf(ST.msg, missing ? "warn" : "ok",
      "3사 발주칸의 " + S.MARKET_INFO[platform].short + " 입력 완료 " + rows.length + "건을 가져왔습니다. 순수익 " + S.fmtWon(s.total.net) +
      (missing ? " · 상품 원가를 연결하지 못한 행 " + missing + "건은 원가 0원으로 계산했습니다." : " · 상품 목록의 원가·판매가로 계산했습니다."));
  }

  function readDomTable(headId, bodyId) {
    var head = $(headId), body = $(bodyId);
    if (!head || !body) { return null; }
    var cols = Array.prototype.map.call(head.querySelectorAll("th"), function (th) { return th.textContent.trim(); });
    var rows = Array.prototype.map.call(body.children, function (tr) {
      return Array.prototype.map.call(tr.children, function (td) { return td.textContent.trim(); });
    });
    return { cols: cols, rows: rows };
  }

  function loadFromSheet() {
    var t = readDomTable("ordHead", "ordBody");
    if (!t || !t.rows || !t.rows.length) {
      msgOf(ST.msg, "err", "발주서 변환기 표에 데이터가 없습니다. 위 [발주서 변환기]에서 발주서를 먼저 만들어 주세요.");
      return;
    }
    var idx = {};
    t.cols.forEach(function (c, i) { idx[c] = i; });
    var pIdx = idx["상품"] != null ? idx["상품"] : -1;
    var qIdx = idx["수량"] != null ? idx["수량"] : -1;
    var nIdx = idx["발주번호"] != null ? idx["발주번호"] : -1;
    if (pIdx < 0) {
      msgOf(ST.msg, "err", "표에서 상품 열을 찾지 못했습니다.");
      return;
    }
    var orders = t.rows.filter(function (r) { return r.join("").trim(); }).map(function (r) {
      return {
        product: r[pIdx] || "",
        qty: qIdx >= 0 ? r[qIdx] : "1",
        no: nIdx >= 0 ? r[nIdx] : "",
        market: (ST.market && ST.market.value) || "coupang"
      };
    });
    var mapped = S.ordersToSettlement(orders, {
      products: productsForMatch(),
      market: (ST.market && ST.market.value) || "coupang",
      source: "발주서 변환기 표"
    });
    state.settle.rows = mapped;
    state.settle.summary = S.summarizeSettlement(mapped, { fees: state.fees, today: S.kstIso() });
    renderSettle();
    msgOf(ST.msg, "ok", "발주서 변환기 표 " + orders.length + "건을 가져왔습니다. 매출은 상품 목록의 판매가(권장가)로 계산했습니다.");
  }

  function renderSettle() {
    var sum = state.settle.summary;
    if (!ST.kpi) { return; }
    if (!sum) {
      ST.kpi.innerHTML = '<p class="ss-empty">아직 집계한 내역이 없습니다. 아래에서 주문·매출 내역을 붙여넣고 [집계하기]를 눌러 주세요.</p>';
      if (ST.byMarket) { ST.byMarket.innerHTML = ""; }
      if (ST.byProduct) { ST.byProduct.innerHTML = ""; }
      if (ST.wrap) { ST.wrap.hidden = true; }
      return;
    }
    var t = sum.total, d = sum.today;
    ST.kpi.innerHTML =
      '<div class="kpi is-hero"><span>오늘 순수익</span><b class="' + (d.net < 0 ? "neg" : "") + '">' + S.fmtWon(d.net) + "</b><small>매출 " + S.fmtWon(d.revenue) + " · 실수익률 " + S.fmtRate(d.netRate) + "</small></div>" +
      '<div class="kpi"><span>누적 순수익</span><b class="' + (t.net < 0 ? "neg" : "") + '">' + S.fmtWon(t.net) + "</b><small>실수익률 " + S.fmtRate(t.netRate) + " · " + t.count + "건</small></div>" +
      '<div class="kpi"><span>누적 매출</span><b>' + S.fmtWon(t.revenue) + "</b><small>수량 " + t.qty + "개</small></div>" +
      '<div class="kpi"><span>농가 원가</span><b>' + S.fmtWon(t.cost) + "</b><small>매출의 " + S.fmtRate(t.revenue > 0 ? (t.cost / t.revenue) * 100 : 0) + "</small></div>" +
      '<div class="kpi"><span>배송비</span><b>' + S.fmtWon(t.shipping) + "</b><small>" + t.count + "건 기준</small></div>" +
      '<div class="kpi"><span>마켓 수수료</span><b>' + S.fmtWon(t.fee) + "</b><small>매출의 " + S.fmtRate(t.revenue > 0 ? (t.fee / t.revenue) * 100 : 0) + "</small></div>";

    var maxRev = sum.byMarket.reduce(function (a, m) { return Math.max(a, m.revenue); }, 0) || 1;
    ST.byMarket.innerHTML = sum.byMarket.length
      ? sum.byMarket.map(function (m) {
        var w = Math.max(2, Math.round((m.revenue / maxRev) * 100));
        return '<div class="bar-row"><div class="bar-top"><b>' + esc(m.name) + "</b><span>" + S.fmtWon(m.net) + " · " + S.fmtRate(m.netRate) + "</span></div>" +
          '<div class="bar"><i style="width:' + w + '%"></i></div>' +
          '<div class="bar-sub">매출 ' + S.fmtWon(m.revenue) + " · 원가 " + S.fmtWon(m.cost) + " · 배송 " + S.fmtWon(m.shipping) + " · 수수료 " + S.fmtWon(m.fee) + "</div></div>";
      }).join("")
      : '<p class="ss-empty">마켓별 내역이 없습니다.</p>';

    ST.byProduct.innerHTML = sum.byProduct.length
      ? '<div class="table-wrap"><table class="ss-table"><thead><tr><th>상품</th><th>수량</th><th>매출</th><th>순수익</th><th>실수익률</th></tr></thead><tbody>' +
      sum.byProduct.map(function (p) {
        return "<tr><td>" + esc(p.name) + "</td><td>" + p.qty + "</td><td>" + S.fmtWon(p.revenue) + '</td><td><b class="' + (p.net < 0 ? "neg" : "") + '">' + S.fmtWon(p.net) + "</b></td><td>" + S.fmtRate(p.netRate) + "</td></tr>";
      }).join("") + "</tbody></table></div>"
      : '<p class="ss-empty">상품별 내역이 없습니다.</p>';

    if (ST.wrap) {
      ST.wrap.hidden = !sum.rows.length;
      ST.body.innerHTML = sum.rows.map(function (r) {
        return "<tr><td>" + esc(r.date || "—") + "</td><td>" + esc(r.marketName) + "</td><td>" + esc(r.product) + "</td><td>" + r.qty +
          "</td><td>" + S.fmtWon(r.amount) + "</td><td>" + S.fmtWon(r.cost) + "</td><td>" + S.fmtWon(r.shipping) +
          "</td><td>" + r.feeRate + "% · " + S.fmtWon(r.fee) + '</td><td><b class="' + (r.net < 0 ? "neg" : "") + '">' + S.fmtWon(r.net) +
          "</b></td><td>" + S.fmtRate(r.netRate) + "</td></tr>";
      }).join("");
      ST.count.textContent = "총 " + sum.rows.length + "건 · 오늘 " + sum.today.count + "건";
    }
  }

  function downloadSettlement() {
    if (!state.settle.summary || !state.settle.summary.rows.length) {
      msgOf(ST.msg, "err", "먼저 정산을 집계해 주세요.");
      return;
    }
    download("오토프레시_순수익정산_" + stamp() + ".csv", S.settlementCsv(state.settle.summary));
    toast("정산 내역 CSV를 내려받았습니다");
  }

  function settleFromFile(file) {
    if (!file) { return; }
    if (/\.xlsx?$/i.test(file.name)) {
      msgOf(ST.msg, "warn", "엑셀 파일은 CSV로 저장해 올려 주세요. (다른 이름으로 저장 → CSV UTF-8)");
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      var dec = A ? A.decodeBytes(new Uint8Array(reader.result)) : { text: String(reader.result) };
      var text = String(dec.text || "").replace(/^\uFEFF/, "");
      if (ST.input) { ST.input.value = text; }
      runSettlement(text, "파일 " + file.name);
    };
    reader.readAsArrayBuffer(file);
  }

  /* =========================================================================
     ③ 출고 마감 지각 알람
     ========================================================================= */
  var AL = {};

  function readDeadline() {
    state.deadline.cutoff = (AL.cutoff && AL.cutoff.value) || "14:00";
    state.deadline.basis = (AL.basis && AL.basis.value) || "same-day";
    state.deadline.warnMinutes = S.num(AL.warn && AL.warn.value) || 0;
    return state.deadline;
  }

  function alarmRefresh(now) {
    if (!AL.body) { return; }
    var list = S.alarmList(state.alarm.orders, readDeadline(), now);
    state.alarm.list = list;
    var sum = S.alarmSummary(list);
    renderAlarm(list, sum, now);
  }

  function badgeClass(sum) {
    if (sum.late > 0) { return "pf-badge is-error"; }
    if (sum.soon > 0) { return "pf-badge is-wait"; }
    return "pf-badge is-ok";
  }

  function renderAlarm(list, sum, now) {
    var badgeText = sum.late > 0 ? "지각 " + sum.late + "건" : (sum.soon > 0 ? "임박 " + sum.soon + "건" : "정상");
    if (AL.badge) {
      AL.badge.className = badgeClass(sum);
      AL.badge.innerHTML = "<i aria-hidden=\"true\"></i><span>" + badgeText + "</span>";
    }
    var navBadge = $("navAlarmBadge");
    if (navBadge) {
      navBadge.textContent = sum.late > 0 ? String(sum.late) : "";
      navBadge.hidden = !sum.late;
    }
    if (AL.bar) {
      var cls = sum.late ? "is-late" : (sum.soon ? "is-soon" : "is-ok");
      var head = sum.late
        ? "🚨 마감이 지난 미송장 주문이 " + sum.late + "건 있습니다"
        : (sum.soon ? "⏰ 마감이 " + state.deadline.warnMinutes + "분 안에 닥치는 주문이 " + sum.soon + "건 있습니다" : "✅ 지금은 마감이 임박했거나 지난 미송장 주문이 없습니다");
      AL.bar.className = "ss-alert " + cls;
      AL.bar.innerHTML = "<b>" + head + "</b><span>마감 기준 " + esc(state.deadline.cutoff) + " · " +
        (state.deadline.basis === "next-day" ? "주문일 다음날" : "주문일 당일") + " · 임박 " + state.deadline.warnMinutes + "분 전부터 · 기준 시각 " + S.kstLabel(now) + "</span>";
    }

    if (!list.length) {
      AL.body.innerHTML = "";
      if (AL.wrap) { AL.wrap.hidden = true; }
      if (AL.empty) { AL.empty.hidden = false; }
      return;
    }
    if (AL.wrap) { AL.wrap.hidden = false; }
    if (AL.empty) { AL.empty.hidden = true; }

    AL.body.innerHTML = list.map(function (x) {
      var o = x.order || {};
      var cls = x.bucket === "late" ? "is-late" : (x.bucket === "soon" ? "is-soon" : (x.bucket === "done" ? "is-done" : (x.bucket === "excluded" ? "is-skip" : "")));
      return '<tr class="' + cls + '"><td><span class="ss-tag ' + cls + '">' + esc(x.label) + "</span></td>" +
        "<td>" + esc(o.no || o.orderNo || "—") + "</td>" +
        "<td>" + esc(o.product || "—") + "</td>" +
        "<td>" + esc(o.qty || 1) + "</td>" +
        "<td>" + esc(x.dueLabel) + "</td>" +
        "<td>" + esc(x.detail || "") + "</td>" +
        "<td>" + esc(o.status || "—") + "</td>" +
        "<td>" + (x.tracking ? esc(x.tracking) : '<span class="ss-miss">없음</span>') + "</td></tr>";
    }).join("");

    if (AL.count) {
      AL.count.textContent = "지각 " + sum.late + " · 임박 " + sum.soon + " · 여유 " + sum.ok + " · 출고완료 " + sum.done + " · 제외 " + sum.excluded +
        (sum.shippedNoTracking ? " (송장 미기재 발송 " + sum.shippedNoTracking + "건)" : "");
    }
  }

  function alarmFromText(text) {
    if (!A) { msgOf(AL.msg, "err", "발주칸 엔진을 불러오지 못했습니다. 새로고침해 주세요."); return; }
    var t = text != null ? text : (AL.input && AL.input.value || "");
    if (!String(t).trim()) { msgOf(AL.msg, "err", "주문서 내용을 붙여넣거나 [샘플]·[3사 발주칸에서 가져오기]를 눌러 주세요."); return; }
    /* 알람은 발주번호·상품만 있으면 됩니다. 수취인·주소가 없어도 받습니다. */
    var rows = S.parseAlarmRows(t, A, (AL.market && AL.market.value) || "coupang");
    if (!rows.length) { msgOf(AL.msg, "err", "읽을 수 있는 주문이 없습니다. 머리글(상품명·수량·출고예정일)까지 함께 넣었는지 확인해 주세요."); return; }
    if (AL.input) { AL.input.value = t; }
    state.alarm.orders = rows;
    alarmRefresh();
    var sum = S.alarmSummary(state.alarm.list);
    msgOf(AL.msg, sum.late ? "warn" : "ok", "주문 " + state.alarm.orders.length + "건을 불러왔습니다. 지각 " + sum.late + " · 임박 " + sum.soon + ".");
  }

  function alarmFromDesk() {
    var ui = window.AFOrderDeskUI;
    if (!ui || !ui.state || !ui.state.rows || !ui.state.rows.length) {
      msgOf(AL.msg, "err", "3사 발주칸 표에 데이터가 없습니다. 위 [3사 발주칸]에서 주문서를 먼저 불러와 주세요.");
      return;
    }
    if (ui.state.m && ui.state.m !== "order") {
      msgOf(AL.msg, "warn", "3사 발주칸이 [상품추가]·[API 연동] 화면입니다. [대량발주]로 바꾼 뒤 다시 가져와 주세요.");
      return;
    }
    var platform = ui.state.p;
    if (AL.market) { AL.market.value = platform; }
    state.alarm.orders = ui.state.rows.filter(function (r) { return r && r.ok; });
    alarmRefresh();
    var sum = S.alarmSummary(state.alarm.list);
    msgOf(AL.msg, sum.late ? "warn" : "ok",
      "3사 발주칸(" + S.MARKET_INFO[platform].short + ")의 입력 완료 " + state.alarm.orders.length + "건을 가져왔습니다. 지각 " + sum.late + " · 임박 " + sum.soon +
      (state.alarm.orders.some(function (r) { return !String(r.due || "").trim(); }) ? " · 출고예정일이 비어 있는 행은 주문일 기준으로 계산합니다(날짜가 없으면 오늘)." : "."));
  }

  function loadAlarmSample() {
    state.alarm.orders = S.alarmSample();
    if (AL.input) {
      AL.input.value = [
        "발주번호\t주문번호\t상품\t수량\t출고예정일\t주문상태\t송장번호",
      ].concat(state.alarm.orders.map(function (o) {
        return [o.no, o.orderNo, o.product, o.qty, o.due, o.status, o.tracking].join("\t");
      })).join("\n");
    }
    alarmRefresh();
    var sum = S.alarmSummary(state.alarm.list);
    msgOf(AL.msg, "ok", "샘플 주문 " + state.alarm.orders.length + "건을 넣었습니다. 지금 시각 기준으로 지각 " + sum.late + " · 임박 " + sum.soon + " · 여유 " + sum.ok + "건입니다.");
  }

  function copyUrge(mode) {
    var text = S.urgeText(state.alarm.list, mode);
    if (AL.text) { AL.text.textContent = text; show(AL.text, true); }
    var sum = S.alarmSummary(state.alarm.list);
    if (!sum.late && !sum.soon) {
      msgOf(AL.msg, "warn", "지금은 독촉할 주문이 없습니다. 문구 대신 현재 상태만 보여 드렸습니다.");
      return;
    }
    copyText(text, mode === "sms" ? "문자용 문구를 복사했어요. 농가 번호로 보내세요." : "카톡 독촉 문구를 복사했어요. 농가 대화방에 붙여넣으세요.");
  }

  /* =========================================================================
     초기화 · 이벤트
     ========================================================================= */
  function bindListing() {
    LG.pick = $("lgPick");
    LG.name = $("lgName");
    LG.option = $("lgOption");
    LG.image = $("lgImage");
    LG.desc = $("lgDesc");
    LG.cost = $("lgCost");
    LG.ship = $("lgShip");
    LG.stock = $("lgStock");
    LG.origin = $("lgOrigin");
    LG.outbound = $("lgOutbound");
    LG.margin = $("lgMargin");
    LG.quote = $("lgQuote");
    LG.items = $("lgItems");
    LG.itemsCount = $("lgItemsCount");
    LG.msg = $("lgMsg");
    LG.msg2 = $("lgMsg2");
    LG.payload = $("lgPayload");
    LG.payloadMarket = $("lgPayloadMarket");
    if (!LG.quote) { return; }

    buildPickOptions();
    fillForm(S.CATALOG[0]);
    if (LG.pick) { LG.pick.value = S.CATALOG[0].id; }
    renderItems();
    recalc();

    on(LG.pick, "change", function () {
      if (LG.pick.value === "custom") {
        fillForm({ name: "", option: "", image: "", desc: "", cost: "", shipping: "", stock: 100, origin: "", outbound: "" });
        if (LG.name) { LG.name.focus(); }
      } else {
        var p = S.CATALOG.filter(function (x) { return x.id === LG.pick.value; })[0];
        fillForm(p);
      }
      recalc();
    });

    [LG.name, LG.option, LG.cost, LG.ship, LG.stock, LG.origin, LG.outbound].forEach(function (el) {
      on(el, "input", function () { recalc(); });
      on(el, "change", function () { recalc(); });
    });
    on(LG.margin, "input", function () { recalc(); });
    on($("lgCalc"), "click", function () {
      var q = recalc();
      var ok = q.markets.filter(function (m) { return m.quote.ok; });
      if (!ok.length) { msgOf(LG.msg, "err", (q.markets[0] && q.markets[0].quote.reason) || "계산할 수 없습니다."); return; }
      msgOf(LG.msg, "ok", "희망 마진 " + S.fmtRate(state.margin) + " 기준 3사 권장 판매가를 다시 계산했습니다. 가장 남는 마켓은 " + S.MARKET_INFO[q.best].short + "입니다.");
    });
    on($("lgAdd"), "click", addItem);
    on($("lgReset"), "click", resetListing);
    on($("lgCsvAll"), "click", downloadAllListing);
    on($("lgCsvCoupang"), "click", function () { downloadListing("coupang"); });
    on($("lgCsvNaver"), "click", function () { downloadListing("naver"); });
    on($("lgCsvToss"), "click", function () { downloadListing("toss"); });
    on($("lgPayloadBtn"), "click", showPayload);
    on(LG.payloadMarket, "change", function () { if (LG.payload && !LG.payload.hidden) { showPayload(); } });
    on(LG.items, "click", function (e) {
      var b = e.target.closest ? e.target.closest("[data-lg-del]") : null;
      if (!b) { return; }
      var i = Number(b.getAttribute("data-lg-del"));
      state.items.splice(i, 1);
      renderItems();
      msgOf(LG.msg, "ok", "목록에서 뺐습니다. 남은 상품 " + state.items.length + "개.");
    });
  }

  function bindSettle() {
    ST.input = $("stInput");
    ST.msg = $("stMsg");
    ST.kpi = $("stKpi");
    ST.byMarket = $("stByMarket");
    ST.byProduct = $("stByProduct");
    ST.market = $("stMarket");
    ST.wrap = $("stWrap");
    ST.body = $("stBody");
    ST.count = $("stCount");
    if (!ST.kpi) { return; }

    renderSettle();
    on($("stRun"), "click", function () { runSettlement(); });
    on($("stSample"), "click", function () {
      if (ST.input) { ST.input.value = settleSampleText(); }
      runSettlement(null, "샘플");
    });
    on($("stClear"), "click", function () {
      if (ST.input) { ST.input.value = ""; }
      state.settle.rows = [];
      state.settle.summary = null;
      renderSettle();
      show(ST.msg, false);
    });
    on($("stFromDesk"), "click", loadFromDesk);
    on($("stFromSheet"), "click", loadFromSheet);
    on($("stCsv"), "click", downloadSettlement);
    on($("stFile"), "change", function (e) {
      var f = e.target.files && e.target.files[0];
      if (f) { settleFromFile(f); }
      e.target.value = "";
    });
    on($("stDrop"), "click", function () { var f = $("stFile"); if (f) { f.click(); } });
    on($("stDrop"), "keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); var f = $("stFile"); if (f) { f.click(); } }
    });
    on($("stDrop"), "dragover", function (e) { e.preventDefault(); $("stDrop").classList.add("is-over"); });
    on($("stDrop"), "dragleave", function () { $("stDrop").classList.remove("is-over"); });
    on($("stDrop"), "drop", function (e) {
      e.preventDefault();
      $("stDrop").classList.remove("is-over");
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) { settleFromFile(f); }
    });
  }

  function bindAlarm() {
    AL.cutoff = $("alCutoff");
    AL.basis = $("alBasis");
    AL.warn = $("alWarn");
    AL.input = $("alInput");
    AL.market = $("alMarket");
    AL.msg = $("alMsg");
    AL.badge = $("alBadge");
    AL.bar = $("alBar");
    AL.body = $("alBody");
    AL.wrap = $("alWrap");
    AL.empty = $("alEmpty");
    AL.count = $("alCount");
    AL.text = $("alText");
    if (!AL.body) { return; }

    alarmRefresh();
    on(AL.cutoff, "change", function () { alarmRefresh(); });
    on(AL.basis, "change", function () { alarmRefresh(); });
    on(AL.warn, "change", function () { alarmRefresh(); });
    on(AL.market, "change", function () { if (state.alarm.orders.length) { alarmFromText(); } });
    on($("alRun"), "click", function () { alarmFromText(); });
    on($("alSample"), "click", loadAlarmSample);
    on($("alFromDesk"), "click", alarmFromDesk);
    on($("alClear"), "click", function () {
      state.alarm.orders = [];
      state.alarm.list = [];
      if (AL.input) { AL.input.value = ""; }
      alarmRefresh();
      show(AL.text, false);
      show(AL.msg, false);
    });
    on($("alUrgeKakao"), "click", function () { copyUrge("kakao"); });
    on($("alUrgeSms"), "click", function () { copyUrge("sms"); });

    /* 30초마다 다시 계산 — 마감이 다가오면 배지가 알아서 바뀝니다. */
    if (state.timer) { clearInterval(state.timer); }
    state.timer = setInterval(function () {
      if (state.alarm.orders.length) { alarmRefresh(); }
    }, 30000);
  }

  function init() {
    if (!S) { return; }
    bindListing();
    bindSettle();
    bindAlarm();
    setFeeInputs();
    document.addEventListener("input", readFeeInput);
    document.addEventListener("change", readFeeInput);

    /* 다른 화면(발주칸·표)에서 넘어온 데이터를 바로 쓸 수 있게 최소 상태만 노출 */
    window.AFShopUI = {
      state: state,
      recalc: recalc,
      runSettlement: runSettlement,
      alarmRefresh: alarmRefresh,
      settleFromText: function (t) { runSettlement(t, "테스트"); },
      alarmFromText: alarmFromText,
      loadAlarmSample: loadAlarmSample,
      downloadListing: downloadListing,
      showPayload: showPayload
    };
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
