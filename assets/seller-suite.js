/* 오토프레시 AutoFresh — 셀러 3대 기능 엔진
   ① 원클릭 상품 등록 생성기(마진율 → 3사 권장 판매가 · 일괄등록 CSV · API 페이로드 프리뷰)
   ② 실시간 순수익 정산판(매출 − 원가 − 배송비 − 마켓 수수료 = 순수익, 마켓별·상품별·오늘/누적)
   ③ 출고 마감 지각 알람(마감 임박·지난 미송장 주문 추출 + 농가 독촉 문구)
   화면(UI)과 분리된 순수 로직입니다. 브라우저에서는 window.AFShopSuite, Node 테스트에서는 module.exports.
   브라우저에서는 같은 저장소의 assets/orderdesk.js(AFOrderDesk)를 함께 써서 마켓 상품 양식으로 CSV를 만듭니다. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module && module.exports) { module.exports = api; }
  if (root) { root.AFShopSuite = api; }
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : this), function () {
  "use strict";

  /* =========================================================================
     0. 기본값
     ========================================================================= */

  /* 마켓 수수료 기본값 — 화면에서 언제든 고칠 수 있는 '출발점'입니다.
     실제 수수료는 카테고리·계약·매출 구간에 따라 다르므로 계약서 확인을 안내합니다. */
  var DEFAULT_FEES = { coupang: 10.8, naver: 6.63, toss: 4.9 };

  var MARKET_INFO = {
    coupang: { key: "coupang", name: "쿠팡", short: "쿠팡", icon: "🟠", feeNote: "카테고리별 4~10.8% · 기본값 10.8%" },
    naver: { key: "naver", name: "네이버 스마트스토어", short: "스마트스토어", icon: "🟢", feeNote: "매출연동 수수료 포함 1.65~6.63% · 기본값 6.63%" },
    toss: { key: "toss", name: "토스쇼핑", short: "토스쇼핑", icon: "🔵", feeNote: "결제·연동 수수료 포함 추정 4.9% · 계약서 확인" }
  };
  var MARKET_KEYS = ["coupang", "naver", "toss"];

  /* 기본 농가 상품 목록 — [상품 선택]에서 고르면 폼이 채워집니다. 직접 입력해도 됩니다. */
  var CATALOG = [
    {
      id: "tan-3k", name: "제주 노지감귤 3kg", option: "가정용", price: 15900, cost: 8900, shipping: 3000,
      stock: 120, origin: "제주특별자치도 서귀포시", outbound: "제주 서귀포시 산지로 10",
      image: "https://example.com/af/tangerine-3k.jpg",
      desc: "제주 노지에서 겨울 햇살에 익은 감귤입니다. 3kg 가정용, 당도 선별 후 발송합니다."
    },
    {
      id: "str-750", name: "논산 설향 딸기 750g", option: "특", price: 18900, cost: 11500, shipping: 3000,
      stock: 60, origin: "충청남도 논산시", outbound: "충남 논산시 산지로 21",
      image: "https://example.com/af/strawberry-750.jpg",
      desc: "논산 설향 딸기 특품 750g(2~3팩). 수확 당일 선별해 아이스팩과 함께 보냅니다."
    },
    {
      id: "app-5k", name: "청송 꿀사과 5kg", option: "중과", price: 21900, cost: 13200, shipping: 3500,
      stock: 90, origin: "경상북도 청송군", outbound: "경북 청송군 산지로 5",
      image: "https://example.com/af/apple-5k.jpg",
      desc: "청송 꿀사과 중과 5kg(12~15과). 껍질째 먹기 좋은 당도 높은 사과입니다."
    },
    {
      id: "sweet-2k", name: "성주 참외 2kg", option: "상", price: 16900, cost: 9800, shipping: 3000,
      stock: 45, origin: "경상북도 성주군", outbound: "경북 성주군 산지로 33",
      image: "https://example.com/af/melon-2k.jpg",
      desc: "성주 참외 상품 2kg(6~8입). 아삭한 식감과 향이 살아 있는 당일 수확품입니다."
    }
  ];

  /* 출고 마감 기본 설정 */
  var DEFAULT_DEADLINE = {
    cutoff: "14:00",          /* 그날 출고 마감 시각 (KST) */
    basis: "same-day",        /* same-day: 주문일 당일 마감 / next-day: 주문일 다음날 마감 */
    warnMinutes: 120,         /* 마감 몇 분 전부터 '임박'으로 볼지 */
    cutoffMode: "cutoff"      /* 발주서에 출고예정일이 있으면 그 날짜 + 마감 시각 */
  };

  /* =========================================================================
     1. 공통 숫자 · 날짜 · 포맷
     ========================================================================= */
  function num(v) {
    var s = String(v == null ? "" : v).replace(/[^0-9.\-]/g, "");
    var n = parseFloat(s);
    return isFinite(n) ? n : 0;
  }
  function digits(v) { return String(v == null ? "" : v).replace(/[^0-9]/g, ""); }
  function round0(n) { return Math.round(n); }

  function fmt(n) {
    var v = round0(num(n));
    var neg = v < 0;
    var s = String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return (neg ? "-" : "") + s;
  }
  function fmtWon(n) { return fmt(n) + "원"; }
  function fmtRate(n) {
    var v = Math.round(num(n) * 10) / 10;
    return v.toFixed(1) + "%";
  }
  function pad2(n) { return String(n).padStart(2, "0"); }

  var KST_OFFSET_MIN = 9 * 60;

  /* 서버 시간대와 상관없이 한국 시간(KST) 기준으로 값을 뽑습니다. */
  function kstParts(when) {
    var t = when == null ? Date.now() : (when instanceof Date ? when.getTime() : new Date(when).getTime());
    if (!isFinite(t)) { t = Date.now(); }
    var d = new Date(t + KST_OFFSET_MIN * 60000);
    return {
      y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(),
      h: d.getUTCHours(), mi: d.getUTCMinutes(), wd: d.getUTCDay()
    };
  }
  function kstIso(when) {
    var p = kstParts(when);
    return p.y + "-" + pad2(p.mo) + "-" + pad2(p.d);
  }
  function kstDateTime(when) {
    var p = kstParts(when);
    return kstIso(when) + " " + pad2(p.h) + ":" + pad2(p.mi);
  }
  function kstLabel(when) {
    var p = kstParts(when);
    return (p.mo) + "월 " + p.d + "일 " + pad2(p.h) + ":" + pad2(p.mi);
  }
  /* KST 기준 자정(ms) */
  function kstDayStart(when) {
    var iso = kstIso(when);
    var parts = iso.split("-");
    return Date.UTC(+parts[0], +parts[1] - 1, +parts[2]) - KST_OFFSET_MIN * 60000;
  }
  function addDays(when, days) { return kstDayStart(when) + days * 86400000; }

  /* "2026-12-18", "2026.12.18", "2026/12/18 14:00", "2026-12-18T14:00" 같은 표기를 읽습니다. */
  function parseWhen(text) {
    var s = String(text == null ? "" : text).trim().replace(/[./]/g, "-").replace(/T/, " ");
    var m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?/);
    if (!m) { return null; }
    var y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) { return null; }
    var hasTime = m[4] != null;
    var h = hasTime ? +m[4] : 0, mi = hasTime ? +m[5] : 0;
    return {
      y: y, mo: mo, d: d, h: h, mi: mi, hasTime: hasTime,
      at: Date.UTC(y, mo - 1, d, h, mi) - KST_OFFSET_MIN * 60000
    };
  }
  function cutoffAt(iso, cutoff) {
    var base = parseWhen(iso);
    if (!base) { return null; }
    var t = String(cutoff || "14:00").match(/(\d{1,2}):(\d{2})/);
    var h = t ? +t[1] : 14, mi = t ? +t[2] : 0;
    return Date.UTC(base.y, base.mo - 1, base.d, h, mi) - KST_OFFSET_MIN * 60000;
  }

  /* =========================================================================
     2. ① 상품 등록 생성기 — 마진율 → 권장 판매가
     ========================================================================= */
  function ceilUnit(v, unit) {
    var u = unit && unit > 0 ? unit : 10;
    return Math.ceil((num(v) - 1e-9) / u) * u;
  }

  /* 희망 마진율(m)을 남기는 판매가
     순수익 = 판매가×(1−수수료율) − 원가 − 배송비,  목표: 순수익/판매가 = m
     → 판매가 = (원가+배송비) / (1 − 수수료율 − m)  (10원 단위 올림) */
  function priceQuote(opts) {
    var o = opts || {};
    var cost = num(o.cost), shipping = num(o.shipping);
    var feeRate = num(o.feeRate), marginRate = num(o.marginRate);
    var unit = num(o.unit) || 10;
    var fee = feeRate / 100, m = marginRate / 100;

    if (cost <= 0) { return { ok: false, reason: "농가 원가(도매가)를 입력해 주세요." }; }
    if (marginRate < 0) { return { ok: false, reason: "희망 마진율은 0% 이상이어야 합니다." }; }
    if (marginRate >= 100) { return { ok: false, reason: "희망 마진율은 100% 미만이어야 합니다." }; }
    if (fee < 0 || fee >= 50) { return { ok: false, reason: "수수료율을 0~50% 사이로 입력해 주세요." }; }
    var denom = 1 - fee - m;
    if (denom <= 0.05) {
      return { ok: false, reason: "수수료율과 희망 마진율의 합이 너무 큽니다(95% 이상). 둘 중 하나를 낮춰 주세요." };
    }
    var raw = (cost + shipping) / denom;
    var price = ceilUnit(raw, unit);
    var feeAmt = price * fee;
    var net = price - feeAmt - cost - shipping;
    return {
      ok: true,
      price: price,
      rawPrice: raw,
      feeRate: feeRate,
      feeAmt: feeAmt,
      net: net,
      rate: price > 0 ? (net / price) * 100 : 0,
      cost: cost,
      shipping: shipping,
      marginRate: marginRate
    };
  }

  function normalPriceOf(price) {
    /* 정상가(할인 전)는 판매가의 25% 위를 100원 단위 올림 — 마켓 표시용 */
    return ceilUnit(num(price) * 1.25, 100);
  }

  /* 한 상품을 3사 기준으로 계산 */
  function buildQuote(product, fees, marginRate) {
    var p = product || {};
    var f = fees || DEFAULT_FEES;
    var markets = MARKET_KEYS.map(function (k) {
      var q = priceQuote({
        cost: p.cost, shipping: p.shipping,
        feeRate: f[k], marginRate: marginRate
      });
      return {
        market: k,
        name: MARKET_INFO[k].name,
        short: MARKET_INFO[k].short,
        icon: MARKET_INFO[k].icon,
        feeRate: f[k],
        feeNote: MARKET_INFO[k].feeNote,
        quote: q
      };
    });
    return {
      product: p,
      marginRate: num(marginRate),
      markets: markets,
      listPrice: markets.filter(function (m) { return m.quote.ok; }).map(function (m) {
        return { market: m.market, price: m.quote.price };
      }),
      avgPrice: averagePrice(markets),
      best: bestMarket(markets)
    };
  }

  function averagePrice(markets) {
    var ok = (markets || []).filter(function (m) { return m.quote && m.quote.ok; });
    if (!ok.length) { return 0; }
    var sum = ok.reduce(function (a, m) { return a + m.quote.price; }, 0);
    return Math.round(sum / ok.length);
  }
  function bestMarket(markets) {
    var ok = (markets || []).filter(function (m) { return m.quote && m.quote.ok; });
    if (!ok.length) { return null; }
    return ok.slice().sort(function (a, b) { return b.quote.net - a.quote.net; })[0].market;
  }

  function sellerCode(product) {
    var base = String(product && (product.id || product.name) || "af").toLowerCase()
      .replace(/[^a-z0-9가-힣]+/g, "-").replace(/^-+|-+$/g, "");
    if (/[가-힣]/.test(base)) {
      /* 마켓 관리코드는 영문·숫자·- 만 안전합니다. 한글 이름은 짧은 해시로 바꿉니다. */
      var h = 0;
      for (var i = 0; i < base.length; i++) { h = (h * 31 + base.charCodeAt(i)) % 100000; }
      base = "af-" + h;
    }
    var opt = String(product && product.option || "").toLowerCase().replace(/[^a-z0-9가-힣]+/g, "");
    if (opt && !/[가-힣]/.test(opt)) { base += "-" + opt; }
    return base.slice(0, 60) || "af-item";
  }

  /* 마켓 업로드 양식(AFOrderDesk.product.cols)에 넣을 한 줄 */
  function listingRow(product, market, price, opts) {
    var p = product || {};
    var o = opts || {};
    var name = String(p.name || "").trim();
    var opt = String(p.option || "").trim();
    var fullName = opt ? name + " (" + opt + ")" : name;
    var row = {
      ok: true,
      regName: sellerCode(p),
      name: fullName,
      category: "",
      brand: o.brand || "오토프레시",
      maker: o.maker || "산지농가",
      model: sellerCode(p),
      salePrice: String(round0(price)),
      normalPrice: String(normalPriceOf(price)),
      stock: String(digits(p.stock) || 100),
      optionName: opt ? "옵션" : "",
      optionValue: opt,
      optionPrice: "0",
      mainImage: p.image || "",
      detailImage: p.image || "",
      detail: p.desc || "",
      segment: "",
      taxType: p.taxType || "면세",
      minorsBuy: "Y",
      origin: p.origin || "",
      originText: p.origin || "",
      shippingMethod: market === "naver" ? "택배,소포,등기" : "판매자배송",
      shippingType: "유료",
      shippingFee: String(digits(p.shipping) || 0),
      conditionFree: "",
      outbound: p.outbound || o.outbound || "",
      sellerCode: sellerCode(p),
      barcode: "",
      asPhone: o.asPhone || "",
      asGuide: "수령 후 24시간 내 사진과 함께 문의해 주세요.",
      condition: "신상품",
      keywords: keywordsOf(p),
      deliveryTemplate: o.deliveryTemplate || "기본 배송",
      returnTemplate: o.returnTemplate || "기본 교환/반품",
      adult: "N",
      imported: "N",
      overseas: "N",
      cultureDeduction: "N",
      notice: "상품 상세 참조",
      market: market
    };
    return row;
  }

  function keywordsOf(p) {
    var words = String(p.name || "").split(/\s+/).filter(Boolean);
    if (p.option) { words.push(String(p.option)); }
    words.push("산지직송");
    return words.slice(0, 6).join(",");
  }

  /* 상품 목록 × 마켓 → 업로드용 CSV. AFOrderDesk가 있으면 그 양식 그대로 만듭니다. */
  function buildListingCsv(market, products, fees, marginRate, opts, A) {
    var desk = A || (typeof window !== "undefined" ? window.AFOrderDesk : null);
    var f = fees || DEFAULT_FEES;
    var rows = [];
    var skipped = [];
    (products || []).forEach(function (p) {
      var q = priceQuote({ cost: p.cost, shipping: p.shipping, feeRate: f[market], marginRate: marginRate });
      if (!q.ok) { skipped.push({ name: p.name, reason: q.reason }); return; }
      var row = listingRow(p, market, q.price, opts);
      if (desk && desk.validateProductRow) { desk.validateProductRow(market, row); }
      if (!row.ok) { skipped.push({ name: p.name, reason: "상품명·판매가 확인 필요" }); return; }
      rows.push(row);
    });
    var text = "";
    if (desk && desk.buildProductCsv) { text = desk.buildProductCsv(market, rows); }
    return { market: market, rows: rows, skipped: skipped, csv: text, count: rows.length };
  }

  /* 마켓 등록 API에 보낼 본문 미리보기(실제 등록은 마켓 심사·카테고리 코드가 필요합니다) */
  function buildPayload(platform, product, price, opts) {
    var p = product || {};
    var o = opts || {};
    var name = String(p.name || "").trim();
    var opt = String(p.option || "").trim();
    var full = opt ? name + " (" + opt + ")" : name;
    var salePrice = round0(price);
    var normalPrice = normalPriceOf(price);
    var stock = digits(p.stock) || 100;
    var taxFree = String(p.taxType || "면세").indexOf("면세") !== -1 || String(p.taxType || "") === "N";
    var desc = p.desc || name;

    if (platform === "coupang") {
      return {
        sellerProductName: sellerCode(p),
        displayProductName: full,
        brand: o.brand || "오토프레시",
        salePrice: salePrice,
        originalPrice: normalPrice,
        deliveryChargeType: "NOT_FREE",
        deliveryCharge: num(p.shipping),
        outboundShippingPlaceCode: "",
        vendorUserId: "",
        items: [{
          itemName: full,
          originalPrice: normalPrice,
          salePrice: salePrice,
          maximumBuyCount: +stock,
          maximumBuyForPerson: 0,
          outboundShippingTimeDay: 1,
          unitCount: 1,
          adultOnly: "EVERYONE",
          taxType: taxFree ? "TAX_FREE" : "TAX",
          parallelImported: "NOT_PARALLEL_IMPORTED",
          overseasPurchased: "NOT_OVERSEAS_PURCHASED",
          pccNeeded: false,
          images: [{ imageOrder: 0, imageType: "REPRESENTATION", vendorPath: p.image || "" }],
          notices: [{ noticeCategoryName: "식품", noticeCategoryDetailName: "원산지", content: p.origin || "" }],
          attributes: [{ attributeTypeName: "중량", attributeValueName: opt || "기본" }],
          contents: [{ contentsType: "TEXT", contentDetails: [{ content: desc, detailType: "TEXT" }] }]
        }],
        requiredDocuments: {}
      };
    }

    if (platform === "naver") {
      return {
        originProduct: {
          statusType: "SALE",
          saleType: "NEW",
          leafCategoryId: "",
          name: full,
          images: { representativeImage: { url: p.image || "" } },
          detailContent: desc,
          salePrice: salePrice,
          stockQuantity: +stock,
          deliveryInfo: {
            deliveryType: "DELIVERY",
            deliveryAttributeType: "NORMAL",
            deliveryFee: {
              deliveryFeeType: "PAID",
              baseFee: num(p.shipping),
              deliveryFeePayType: "PREPAID"
            }
          },
          detailAttribute: {
            productAttributes: [{ attributeSeq: 0, attributeValueSeq: 0, attributeRealValue: p.origin || "" }],
            productInfoProvidedNotice: { productInfoProvidedNoticeType: "FOOD", food: { origin: p.origin || "", expiryDate: "수령 후 냉장 7일" } }
          }
        },
        smartstoreChannelProduct: {
          channelProductName: full,
          naverShoppingRegistration: false,
          channelProductDisplayStatusType: "ON"
        }
      };
    }

    return {
      name: full,
      salePrice: salePrice,
      originalPrice: normalPrice,
      stockQuantity: +stock,
      categoryId: "",
      thumbnailImageUrl: p.image || "",
      detailDescription: desc,
      deliveryTemplateName: o.deliveryTemplate || "기본 배송",
      returnTemplateName: o.returnTemplate || "기본 교환/반품",
      taxFree: taxFree,
      adultOnly: false,
      optionGroups: opt ? [{ name: "옵션", options: [{ name: opt, price: 0, stock: +stock }] }] : []
    };
  }

  function payloadPreview(platform, product, price, opts) {
    return JSON.stringify(buildPayload(platform, product, price, opts), null, 2);
  }

  /* =========================================================================
     3. ② 실시간 순수익 정산판
     ========================================================================= */
  var SETTLE_ALIAS = {
    date: ["주문일자", "주문일", "결제일자", "결제일", "판매일", "일자", "날짜", "orderdate", "date"],
    market: ["마켓", "플랫폼", "판매처", "채널", "몰", "market", "platform"],
    product: ["상품명", "상품", "품명", "노출상품명", "상품옵션", "product"],
    qty: ["수량", "구매수", "주문수량", "판매수량", "qty"],
    unitPrice: ["판매가", "단가", "상품가격", "결제단가", "판매단가"],
    amount: ["매출액", "결제금액", "총결제금액", "판매금액", "주문금액", "정산액", "amount"],
    unitCost: ["원가", "공급가", "매입가", "농가단가", "도매가"],
    shipping: ["배송비", "택배비", "배송료", "송장배송비"],
    feeRate: ["수수료율", "수수료율퍼센트", "수수료퍼센트", "요율"],
    feeAmount: ["수수료", "플랫폼수수료", "판매수수료", "중개수수료"],
    tracking: ["송장번호", "운송장번호"],
    status: ["주문상태", "상태"]
  };

  function norm(v) {
    return String(v == null ? "" : v)
      .replace(/^\uFEFF/, "")
      .replace(/\u00A0/g, " ")
      .toLowerCase()
      .replace(/\([^)]*\)/g, "")
      .replace(/\[[^\]]*\]/g, "")
      .replace(/\s/g, "")
      .replace(/^[*\-–]+/, "")
      .replace(/[:：]$/, "");
  }

  function headerMap(cells) {
    var map = {};
    var seen = {};
    Object.keys(SETTLE_ALIAS).forEach(function (key) {
      SETTLE_ALIAS[key].forEach(function (w) {
        var n = norm(w);
        if (!n) { return; }
        if (!(n in seen)) { seen[n] = key; }
      });
    });
    (cells || []).forEach(function (cell, i) {
      var n = norm(cell);
      if (!n) { return; }
      var key = seen[n];
      if (!key) {
        /* 부분 일치 — '판매가(원)' 같은 표기 대응. 긴 별칭을 먼저 보려고 목록을 돌며 검사합니다. */
        var keys = Object.keys(SETTLE_ALIAS);
        for (var k = 0; k < keys.length && !key; k++) {
          var list = SETTLE_ALIAS[keys[k]];
          for (var j = 0; j < list.length; j++) {
            var alias = norm(list[j]);
            if (alias && n.indexOf(alias) !== -1) { key = keys[k]; break; }
          }
        }
      }
      if (key && map[key] === undefined) { map[key] = i; }
    });
    return map;
  }

  function marketKey(v) {
    var s = norm(v);
    if (!s) { return ""; }
    if (s.indexOf("쿠팡") !== -1 || s.indexOf("coupang") !== -1) { return "coupang"; }
    if (s.indexOf("네이버") !== -1 || s.indexOf("스마트") !== -1 || s.indexOf("naver") !== -1) { return "naver"; }
    if (s.indexOf("토스") !== -1 || s.indexOf("toss") !== -1) { return "toss"; }
    if (s.indexOf("자체") !== -1 || s.indexOf("직접") !== -1) { return "direct"; }
    return "etc";
  }
  function marketName(key) {
    if (MARKET_INFO[key]) { return MARKET_INFO[key].short; }
    if (key === "direct") { return "자체몰"; }
    if (key === "etc") { return "기타"; }
    return key || "미지정";
  }

  /* 상품명 매칭 — 공백·옵션 괄호를 무시하고 서로 포함하면 같은 상품으로 봅니다. */
  function baseName(s) {
    return norm(s).replace(/\([^)]*\)/g, "");
  }
  function matchProduct(products, name) {
    var target = baseName(name);
    if (!target) { return null; }
    var best = null, bestScore = 0;
    (products || []).forEach(function (p) {
      var n = baseName(p.name);
      if (!n) { return; }
      var score = 0;
      if (n === target) { score = 1000 + n.length; }
      else if (target.indexOf(n) !== -1 || n.indexOf(target) !== -1) {
        score = Math.min(n.length, target.length);
      }
      if (score > bestScore) { bestScore = score; best = p; }
    });
    return best;
  }

  function settleRow(o) {
    return {
      date: o.date || "",
      market: o.market || "etc",
      product: o.product || "",
      qty: o.qty > 0 ? o.qty : 1,
      unitPrice: o.unitPrice,
      amount: o.amount,
      unitCost: o.unitCost,
      shipping: o.shipping,
      feeRate: o.feeRate,
      feeAmount: o.feeAmount,
      tracking: o.tracking || "",
      status: o.status || "",
      source: o.source || "",
      warn: o.warn || ""
    };
  }

  /* 텍스트(붙여넣기·CSV) → 정산 행 */
  function parseSettlement(text, opts) {
    var o = opts || {};
    var A = o.desk || (typeof window !== "undefined" ? window.AFOrderDesk : null);
    var rows = [];
    if (!A || !A.readTable) { return { rows: rows, headerFound: false, warn: "발주칸 엔진을 불러오지 못했습니다." }; }
    var t = A.readTable(text);
    if (!t.rows.length) { return { rows: rows, headerFound: false, warn: "" }; }
    var map = headerMap(t.rows[0]);
    var headerFound = map.product !== undefined && (map.amount !== undefined || map.unitPrice !== undefined);
    if (!headerFound) {
      /* 머리글이 없으면 표준 순서: 주문일자, 마켓, 상품명, 수량, 판매가, 원가, 배송비 */
      map = { date: 0, market: 1, product: 2, qty: 3, unitPrice: 4, unitCost: 5, shipping: 6, amount: 7, feeRate: 8 };
    }
    var start = headerFound ? 1 : 0;
    t.rows.slice(start).forEach(function (r) {
      var get = function (k) { var i = map[k]; return i === undefined ? "" : String(r[i] == null ? "" : r[i]).trim(); };
      var product = get("product");
      if (!product) { return; }
      var qty = num(get("qty")) || 1;
      var amount = num(get("amount"));
      var market = marketKey(get("market")) || o.defaultMarket || "etc";
      var shippingRaw = num(get("shipping"));
      var unitCost = num(get("unitCost"));
      var unitPrice = num(get("unitPrice"));
      var productRow = matchProduct(o.products, product);
      var warn = "";
      if (productRow) {
        /* 마켓 주문서에는 원가가 없습니다. 등록 생성기의 상품 목록에서 원가·배송비를 채워 넣습니다. */
        if (!unitCost) { unitCost = num(productRow.cost); }
        if (!shippingRaw) { shippingRaw = num(productRow.shipping); }
        if (!unitPrice && !amount) { unitPrice = num(productRow.price); }
        warn = "상품 원가 자동 연결";
      }
      rows.push(settleRow({
        date: get("date"),
        market: market,
        product: product,
        qty: qty,
        unitPrice: unitPrice,
        amount: amount || 0,
        unitCost: unitCost,
        shipping: shippingRaw,
        feeRate: num(get("feeRate")),
        feeAmount: num(get("feeAmount")),
        tracking: get("tracking"),
        status: get("status"),
        source: o.source || "붙여넣기",
        warn: warn
      }));
    });
    return { rows: rows, headerFound: headerFound, warn: "" };
  }

  /* 3사 발주칸·발주서 표의 행 → 정산 행 (상품 목록의 원가·판매가로 채움) */
  function ordersToSettlement(orders, opts) {
    var o = opts || {};
    var products = o.products || CATALOG;
    var defaultMarket = o.market || "coupang";
    var out = [];
    (orders || []).forEach(function (r) {
      if (!r) { return; }
      var productName = r.product || r.name || "";
      var match = matchProduct(products, productName);
      var qty = num(r.qty) || 1;
      out.push(settleRow({
        date: r.date || o.date || "",
        market: r.market || defaultMarket,
        product: productName || (match && match.name) || "상품 미기재",
        qty: qty,
        unitPrice: match ? num(match.price) : 0,
        amount: 0,
        unitCost: match ? num(match.cost) : 0,
        shipping: match ? num(match.shipping) : 0,
        feeRate: 0,
        feeAmount: 0,
        tracking: r.tracking || "",
        status: r.status || "",
        source: o.source || "3사 발주칸",
        warn: match ? "" : "상품 원가 미연결"
      }));
    });
    return out;
  }

  function feeRateFor(key, fees, row) {
    if (row && row.feeRate > 0) { return row.feeRate; }
    var f = fees || DEFAULT_FEES;
    if (f[key] != null) { return num(f[key]); }
    if (key === "direct") { return 4.63; }
    return 0;
  }

  function emptyBucket() {
    return { count: 0, qty: 0, revenue: 0, cost: 0, shipping: 0, fee: 0, net: 0, netRate: 0 };
  }
  function addTo(b, amount, cost, shipping, fee, qty) {
    b.count += 1;
    b.qty += qty;
    b.revenue += amount;
    b.cost += cost;
    b.shipping += shipping;
    b.fee += fee;
    b.net += amount - cost - shipping - fee;
  }
  function finalize(b) {
    b.netRate = b.revenue > 0 ? (b.net / b.revenue) * 100 : 0;
    ["revenue", "cost", "shipping", "fee", "net"].forEach(function (k) { b[k] = round0(b[k]); });
    return b;
  }

  /* 정산 행 → 오늘/누적 · 마켓별 · 상품별 집계 */
  function summarizeSettlement(rows, opts) {
    var o = opts || {};
    var fees = o.fees || DEFAULT_FEES;
    var today = o.today || kstIso();
    var all = emptyBucket(), todayB = emptyBucket();
    var byMarket = {}, byProduct = {};
    var warn = { noCost: 0, noMarket: 0, noPrice: 0 };
    var detail = [];

    (rows || []).forEach(function (r) {
      var qty = r.qty > 0 ? r.qty : 1;
      var amount = r.amount > 0 ? r.amount : num(r.unitPrice) * qty;
      var cost = num(r.unitCost) * qty;
      var shipping = num(r.shipping);
      var feeRate = feeRateFor(r.market, fees, r);
      var fee = r.feeAmount > 0 ? r.feeAmount : amount * (feeRate / 100);
      if (!amount) { warn.noPrice += 1; }
      if (!cost) { warn.noCost += 1; }
      if (r.market === "etc") { warn.noMarket += 1; }
      var net = amount - cost - shipping - fee;
      detail.push({
        date: r.date, market: r.market, marketName: marketName(r.market),
        product: r.product, qty: qty, amount: round0(amount), cost: round0(cost),
        shipping: round0(shipping), fee: round0(fee), feeRate: feeRate,
        net: round0(net), netRate: amount > 0 ? (net / amount) * 100 : 0,
        source: r.source, warn: r.warn || ""
      });

      addTo(all, amount, cost, shipping, fee, qty);
      var when = parseWhen(r.date);
      var isToday = !when || (when.y + "-" + pad2(when.mo) + "-" + pad2(when.d)) === today;
      if (isToday) { addTo(todayB, amount, cost, shipping, fee, qty); }

      var mk = byMarket[r.market] || (byMarket[r.market] = emptyBucket());
      addTo(mk, amount, cost, shipping, fee, qty);

      var pk = baseName(r.product) || r.product;
      var pb = byProduct[pk] || (byProduct[pk] = { name: r.product, qty: 0, revenue: 0, cost: 0, shipping: 0, fee: 0, net: 0, netRate: 0, count: 0 });
      addTo(pb, amount, cost, shipping, fee, qty);
      pb.name = pb.name || r.product;
    });

    finalize(all); finalize(todayB);
    Object.keys(byMarket).forEach(function (k) { finalize(byMarket[k]); });

    return {
      rows: detail,
      total: all,
      today: todayB,
      byMarket: Object.keys(byMarket).map(function (k) {
        var b = byMarket[k];
        b.key = k; b.name = marketName(k);
        return b;
      }).sort(function (a, b) { return b.revenue - a.revenue; }),
      byProduct: Object.keys(byProduct).map(function (k) {
        var b = byProduct[k];
        b.netRate = b.revenue > 0 ? (b.net / b.revenue) * 100 : 0;
        return finalize(b);
      }).sort(function (a, b) { return b.net - a.net; }),
      warn: warn
    };
  }

  /* 정산 내역 CSV (표에서 내려받기) */
  function settlementCsv(summary) {
    var head = ["주문일자", "마켓", "상품명", "수량", "매출액", "농가원가", "배송비", "수수료율(%)", "수수료", "순수익", "실수익률(%)"];
    var rows = [head].concat((summary && summary.rows || []).map(function (r) {
      return [r.date, r.marketName, r.product, r.qty, r.amount, r.cost, r.shipping,
        (Math.round(r.feeRate * 100) / 100), r.fee, r.net, (Math.round(r.netRate * 10) / 10)];
    }));
    var body = rows.map(function (r) {
      return r.map(function (c) {
        var s = String(c == null ? "" : c);
        return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(",");
    }).join("\r\n");
    return "\uFEFF" + body;
  }

  /* =========================================================================
     4. ③ 출고 마감 지각 알람
     ========================================================================= */
  var ALARM_ALIAS = {
    no: ["발주번호", "발주서번호", "관리번호", "발주코드"],
    orderNo: ["주문번호", "주문no", "orderid", "주문id"],
    subNo: ["상품주문번호", "주문상품번호", "묶음배송번호"],
    product: ["상품명", "상품", "품명", "노출상품명", "상품옵션"],
    qty: ["수량", "구매수", "주문수량"],
    due: ["출고예정일", "발송기한", "발송예정일", "주문시출고예정일", "출고마감", "마감일"],
    status: ["주문상태", "상태"],
    tracking: ["송장번호", "운송장번호", "trackingno"],
    courier: ["택배사", "택배사코드"],
    date: ["주문일자", "주문일", "결제일", "결제일자"]
  };

  function alarmHeaderMap(cells) {
    var lookup = {};
    Object.keys(ALARM_ALIAS).forEach(function (key) {
      ALARM_ALIAS[key].forEach(function (w) {
        var n = norm(w);
        if (n && !(n in lookup)) { lookup[n] = key; }
      });
    });
    var keys = Object.keys(ALARM_ALIAS);
    var map = {};
    (cells || []).forEach(function (cell, i) {
      var n = norm(cell);
      if (!n) { return; }
      var key = lookup[n];
      if (!key) {
        for (var k = 0; k < keys.length && !key; k++) {
          var list = ALARM_ALIAS[keys[k]];
          for (var j = 0; j < list.length; j++) {
            var alias = norm(list[j]);
            if (alias && n.indexOf(alias) !== -1) { key = keys[k]; break; }
          }
        }
      }
      if (key && map[key] === undefined) { map[key] = i; }
    });
    return map;
  }

  /* 주문서 텍스트 → 알람용 주문 행 (수취인·주소 없이도 읽습니다) */
  function parseAlarmRows(text, desk, platform) {
    var A = desk || (typeof window !== "undefined" ? window.AFOrderDesk : null);
    if (!A || !A.readTable) { return []; }
    var t = A.readTable(text);
    if (!t.rows.length) { return []; }
    var map = alarmHeaderMap(t.rows[0]);

    if (map.product === undefined && map.no === undefined && map.orderNo === undefined) {
      /* 머리글을 못 찾으면 발주칸 파서로 한 번 더 시도합니다. */
      if (!A.parseOrders) { return []; }
      return A.parseOrders(platform || "coupang", text).rows.map(function (r) {
        return {
          no: r.no || "", orderNo: r.orderNo || "", subNo: r.subNo || "",
          product: r.product || "", qty: r.qty || "", due: r.due || "",
          status: r.status || "", tracking: r.tracking || "", courier: r.courier || "",
          date: r.date || ""
        };
      });
    }

    var out = [];
    t.rows.slice(1).forEach(function (row) {
      var get = function (k) {
        var i = map[k];
        return i === undefined ? "" : String(row[i] == null ? "" : row[i]).trim();
      };
      var product = get("product");
      var no = get("no") || get("orderNo");
      if (!product && !no) { return; }
      out.push({
        no: get("no"), orderNo: get("orderNo"), subNo: get("subNo"),
        product: product, qty: get("qty"), due: get("due"),
        status: get("status"), tracking: get("tracking"), courier: get("courier"),
        date: get("date"), ok: true
      });
    });
    return out;
  }

  var DONE_STATUS = ["배송중", "배송완료", "출고완료", "발송완료", "배송시작", "구매확정", "수취완료"];
  var SKIP_STATUS = ["취소", "반품", "환불", "교환", "철회"];

  function statusHas(status, words) {
    var s = String(status || "");
    if (!s) { return false; }
    for (var i = 0; i < words.length; i++) { if (s.indexOf(words[i]) !== -1) { return true; } }
    return false;
  }

  function computeDue(order, deadline, now) {
    var d = deadline || DEFAULT_DEADLINE;
    var o = order || {};
    var dueAt = null;
    var source = "";
    var explicit = parseWhen(o.due);
    if (explicit) {
      dueAt = explicit.hasTime ? explicit.at : cutoffAt(o.due, d.cutoff);
      source = "발주서 출고예정일";
    } else {
      var base = parseWhen(o.date) || parseWhen(kstIso(now));
      var dayAt = cutoffAt(kstIso(base.at), d.cutoff);
      if (d.basis === "next-day") { dayAt += 86400000; }
      dueAt = dayAt;
      source = d.basis === "next-day" ? "주문일 다음날 마감" : "주문일 당일 마감";
    }
    if (dueAt == null) { return null; }
    return { at: dueAt, source: source };
  }

  /* 주문 한 건의 상태: done / excluded / late / soon / ok */
  function alarmFor(order, deadline, now) {
    var d = deadline || DEFAULT_DEADLINE;
    var o = order || {};
    var tracking = String(o.tracking || "").trim();
    var due = computeDue(o, d, now);
    var base = {
      order: o, due: due, dueAt: due ? due.at : null,
      dueLabel: due ? kstDateTime(due.at) : "마감일 없음",
      source: due ? due.source : "",
      tracking: tracking,
      minutes: null, bucket: "ok", label: "", detail: ""
    };

    if (statusHas(o.status, SKIP_STATUS)) {
      base.bucket = "excluded"; base.label = "제외(취소·반품)";
      base.detail = String(o.status);
      return base;
    }
    if (tracking) {
      base.bucket = "done"; base.label = "출고 완료";
      base.detail = "송장 " + tracking;
      return base;
    }
    if (statusHas(o.status, DONE_STATUS)) {
      base.bucket = "done"; base.label = "발송 처리(송장 미기재)";
      base.detail = "상태: " + o.status + " — 송장번호를 확인하세요";
      base.shippedNoTracking = true;
      return base;
    }
    if (!due) {
      base.bucket = "ok"; base.label = "마감일 없음";
      base.detail = "출고예정일을 채우면 지각 여부를 계산합니다";
      return base;
    }

    var diffMin = (due.at - (now == null ? Date.now() : new Date(now).getTime())) / 60000;
    base.minutes = Math.round(diffMin);
    var warnMin = num(d.warnMinutes) || 0;
    if (diffMin < 0) {
      base.bucket = "late";
      base.label = "마감 지남";
      base.detail = Math.abs(base.minutes) + "분 초과";
    } else if (diffMin <= warnMin) {
      base.bucket = "soon";
      base.label = "마감 임박";
      base.detail = base.minutes + "분 남음";
    } else {
      base.bucket = "ok";
      base.label = "여유";
      base.detail = base.minutes + "분 남음";
    }
    return base;
  }

  var BUCKET_ORDER = { late: 0, soon: 1, ok: 2, done: 3, excluded: 4 };

  function alarmList(orders, deadline, now) {
    var list = (orders || []).map(function (o) { return alarmFor(o, deadline, now); });
    list.sort(function (a, b) {
      var d = BUCKET_ORDER[a.bucket] - BUCKET_ORDER[b.bucket];
      if (d !== 0) { return d; }
      if (a.bucket === "late" && b.bucket === "late") { return a.minutes - b.minutes; }
      if (a.bucket === "soon" && b.bucket === "soon") { return a.minutes - b.minutes; }
      return 0;
    });
    return list;
  }

  function alarmSummary(list) {
    var s = { total: (list || []).length, late: 0, soon: 0, ok: 0, done: 0, excluded: 0, urgentQty: 0, shippedNoTracking: 0 };
    (list || []).forEach(function (x) {
      if (s[x.bucket] != null) { s[x.bucket] += 1; }
      if (x.bucket === "late" || x.bucket === "soon") { s.urgentQty += num(x.order && x.order.qty) || 1; }
      if (x.shippedNoTracking) { s.shippedNoTracking += 1; }
    });
    return s;
  }

  /* 농가에게 보낼 출고 독촉 문구 — 카톡(자세히) / 문자(짧게) */
  function urgeText(list, mode, now) {
    var target = (list || []).filter(function (x) { return x.bucket === "late" || x.bucket === "soon"; });
    var stamp = kstLabel(now);
    if (!target.length) {
      return "[오토프레시 출고 알림 · " + stamp + "]\n지금은 마감이 임박했거나 지난 미송장 주문이 없습니다.";
    }
    var late = target.filter(function (x) { return x.bucket === "late"; }).length;
    var soon = target.length - late;

    if (mode === "sms") {
      var lines = ["[오토프레시] 미송장 " + target.length + "건(지남 " + late + "/임박 " + soon + ")."];
      target.slice(0, 3).forEach(function (x, i) {
        lines.push((i + 1) + "." + shortProduct(x.order) + " " + (x.order.qty || 1) + "개 " + x.detail);
      });
      if (target.length > 3) { lines.push("외 " + (target.length - 3) + "건"); }
      lines.push("송장 회신 부탁드립니다.");
      return lines.join("\n");
    }

    var out = ["[오토프레시 출고 독촉 · " + stamp + "]"];
    out.push("아직 송장번호가 등록되지 않은 주문이 " + target.length + "건 있습니다. (마감 지남 " + late + "건 / 마감 임박 " + soon + "건)");
    out.push("");
    target.forEach(function (x, i) {
      var o = x.order || {};
      out.push((i + 1) + ") " + (o.no || o.orderNo || "발주번호 없음") + " · " + (o.product || "상품 미기재") + (o.qty ? " / " + o.qty + "개" : ""));
      out.push("   마감 " + x.dueLabel + " (" + x.detail + ")");
      if (o.status) { out.push("   주문상태 " + o.status); }
    });
    out.push("");
    out.push("마감이 지난 건은 고객 안내가 먼저 나가야 해서, 오늘 출고가 어려우시면 바로 알려 주세요.");
    out.push("송장번호는 이 대화에 번호만 보내 주시면 됩니다.");
    return out.join("\n");
  }

  function shortProduct(o) {
    var n = String(o && o.product || "상품");
    return n.length > 12 ? n.slice(0, 12) + "…" : n;
  }

  /* 샘플 주문 — 지금 시각 기준으로 지남/임박/여유/완료가 섞이게 만듭니다. */
  function alarmSample(now) {
    var t = now == null ? Date.now() : new Date(now).getTime();
    var today = kstIso(t);
    var stamp = today.replace(/-/g, "").slice(2);
    var tomorrow = kstIso(addDays(t, 1));
    var yesterday = kstIso(addDays(t, -1));
    var soonAt = kstDateTime(t + 45 * 60000);   /* 45분 뒤 마감 — '임박' 예시 */
    return [
      { no: "AF-" + stamp + "-001", orderNo: "202612170001", product: "제주 노지감귤 3kg (가정용)", qty: "2", due: today, status: "결제완료", tracking: "" },
      { no: "AF-" + stamp + "-002", orderNo: "202612170002", product: "논산 설향 딸기 750g (특)", qty: "1", due: yesterday, status: "결제완료", tracking: "" },
      { no: "AF-" + stamp + "-003", orderNo: "202612170003", product: "청송 꿀사과 5kg (중과)", qty: "3", due: soonAt, status: "결제완료", tracking: "" },
      { no: "AF-" + stamp + "-004", orderNo: "202612170004", product: "성주 참외 2kg (상)", qty: "1", due: tomorrow, status: "결제완료", tracking: "" },
      { no: "AF-" + stamp + "-005", orderNo: "202612160005", product: "성주 참외 2kg (상)", qty: "1", due: today, status: "배송중", tracking: "" },
      { no: "AF-" + stamp + "-006", orderNo: "202612160006", product: "제주 노지감귤 3kg (가정용)", qty: "2", due: today, status: "결제완료", tracking: "64253897100" },
      { no: "AF-" + stamp + "-007", orderNo: "202612160007", product: "논산 설향 딸기 750g (특)", qty: "1", due: today, status: "주문취소", tracking: "" }
    ];
  }

  /* =========================================================================
     5. 내보내기
     ========================================================================= */
  return {
    DEFAULT_FEES: DEFAULT_FEES,
    MARKET_INFO: MARKET_INFO,
    MARKET_KEYS: MARKET_KEYS,
    CATALOG: CATALOG,
    DEFAULT_DEADLINE: DEFAULT_DEADLINE,
    DONE_STATUS: DONE_STATUS,
    SKIP_STATUS: SKIP_STATUS,
    num: num,
    digits: digits,
    round0: round0,
    fmt: fmt,
    fmtWon: fmtWon,
    fmtRate: fmtRate,
    kstIso: kstIso,
    kstDateTime: kstDateTime,
    kstLabel: kstLabel,
    kstParts: kstParts,
    addDays: addDays,
    parseWhen: parseWhen,
    cutoffAt: cutoffAt,
    ceilUnit: ceilUnit,
    priceQuote: priceQuote,
    normalPriceOf: normalPriceOf,
    buildQuote: buildQuote,
    sellerCode: sellerCode,
    listingRow: listingRow,
    buildListingCsv: buildListingCsv,
    buildPayload: buildPayload,
    payloadPreview: payloadPreview,
    headerMap: headerMap,
    marketKey: marketKey,
    marketName: marketName,
    matchProduct: matchProduct,
    parseSettlement: parseSettlement,
    ordersToSettlement: ordersToSettlement,
    summarizeSettlement: summarizeSettlement,
    settlementCsv: settlementCsv,
    computeDue: computeDue,
    alarmHeaderMap: alarmHeaderMap,
    parseAlarmRows: parseAlarmRows,
    alarmFor: alarmFor,
    alarmList: alarmList,
    alarmSummary: alarmSummary,
    urgeText: urgeText,
    alarmSample: alarmSample
  };
});
