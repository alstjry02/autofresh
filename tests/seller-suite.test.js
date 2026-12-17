/* 오토프레시 셀러 3대 기능 — 엔진 검증
   실행: node tests/seller-suite.test.js
   범위: ① 마진율→3사 권장 판매가·일괄등록 CSV·API 페이로드
         ② 정산 파싱·오늘/누적·마켓별·상품별 순수익 집계
         ③ 마감 계산·지각/임박 판정·독촉 문구 · 사이트 연결 점검 */
"use strict";

var assert = require("assert");
var fs = require("fs");
var path = require("path");
var S = require("../assets/seller-suite.js");
var A = require("../assets/orderdesk.js");

var ROOT = path.resolve(__dirname, "..");
var pass = 0, fail = 0, failures = [];

function t(name, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; failures.push({ name: name, err: e }); }
}
function group(name) { console.log("\n■ " + name); }
function near(actual, expected, tol, label) {
  assert.ok(Math.abs(actual - expected) <= (tol == null ? 1 : tol),
    (label || "") + " 값 " + actual + " ≠ 기대 " + expected + " (허용 " + (tol == null ? 1 : tol) + ")");
}
function after() {
  console.log("\n──────────────────────────────");
  if (fail) {
    failures.forEach(function (f) {
      console.log("✗ " + f.name);
      console.log("   " + (f.err && f.err.message ? f.err.message : f.err));
    });
    console.log("실패 " + fail + " · 통과 " + pass);
    process.exit(1);
  }
  console.log("전체 통과: " + pass + "개 검사");
}

var TAN = S.CATALOG[0];      /* 제주 노지감귤 3kg · 원가 8,900 · 배송 3,000 */
var FEES = S.DEFAULT_FEES;
var NOW = "2026-12-17T14:20:00+09:00";

/* =====================================================================
   1. 권장 판매가 계산
   ===================================================================== */
group("① 상품 등록 — 희망 마진율로 권장 판매가 계산");
var q20 = S.priceQuote({ cost: 8900, shipping: 3000, feeRate: 10.8, marginRate: 20 });

t("계산 성공 · 판매가 17,200원(10원 올림)", function () {
  assert.strictEqual(q20.ok, true, q20.reason);
  assert.strictEqual(q20.price, 17200);
});
t("순수익 = 판매가×(1−수수료) − 원가 − 배송비", function () {
  near(q20.net, 17200 - 17200 * 0.108 - 8900 - 3000, 0.01);
  near(q20.feeAmt, 17200 * 0.108, 0.01);
});
t("실제 마진율은 희망(20%) 이상", function () {
  assert.ok(q20.rate >= 20, q20.rate + "%");
  assert.ok(q20.rate < 20.1, "올림 영향이 0.1%p를 넘습니다: " + q20.rate);
});
t("원가가 0이면 계산하지 않고 이유를 돌려준다", function () {
  var q = S.priceQuote({ cost: 0, shipping: 3000, feeRate: 10.8, marginRate: 20 });
  assert.strictEqual(q.ok, false);
  assert.ok(q.reason.indexOf("원가") !== -1, q.reason);
});
t("마진율 100%는 거부", function () {
  assert.strictEqual(S.priceQuote({ cost: 1000, feeRate: 5, marginRate: 100 }).ok, false);
});
t("수수료+마진 합이 95%를 넘으면 거부", function () {
  var q = S.priceQuote({ cost: 1000, feeRate: 30, marginRate: 66 });
  assert.strictEqual(q.ok, false);
  assert.ok(q.reason.indexOf("95") !== -1, q.reason);
});
t("마진율을 올리면 판매가가 올라간다", function () {
  var a = S.priceQuote({ cost: 8900, shipping: 3000, feeRate: 10.8, marginRate: 10 });
  var b = S.priceQuote({ cost: 8900, shipping: 3000, feeRate: 10.8, marginRate: 30 });
  assert.ok(b.price > a.price, a.price + " → " + b.price);
});
t("수수료율을 올리면 판매가가 올라간다", function () {
  var a = S.priceQuote({ cost: 8900, shipping: 3000, feeRate: 5, marginRate: 20 });
  var b = S.priceQuote({ cost: 8900, shipping: 3000, feeRate: 10.8, marginRate: 20 });
  assert.ok(b.price > a.price, a.price + " → " + b.price);
});
t("수수료 0%도 계산된다", function () {
  var q = S.priceQuote({ cost: 9000, shipping: 0, feeRate: 0, marginRate: 20 });
  assert.strictEqual(q.price, 11250);   /* 9000 / 0.8 = 11250 */
  near(q.net, 2250, 0.01);
});
t("판매가는 10원 단위로 떨어진다", function () {
  [7, 13, 22, 37].forEach(function (m) {
    var q = S.priceQuote({ cost: 7777, shipping: 1234, feeRate: 6.63, marginRate: m });
    assert.strictEqual(q.price % 10, 0, m + "% → " + q.price);
  });
});
t("배송비가 오르면 판매가가 오른다", function () {
  var a = S.priceQuote({ cost: 8900, shipping: 0, feeRate: 10.8, marginRate: 20 });
  var b = S.priceQuote({ cost: 8900, shipping: 3000, feeRate: 10.8, marginRate: 20 });
  assert.ok(b.price > a.price);
});
t("정상가는 100원 단위 · 판매가보다 크다", function () {
  var n = S.normalPriceOf(17200);
  assert.strictEqual(n % 100, 0);
  assert.ok(n > 17200, n);
  assert.strictEqual(n, 21500);
});

group("① 상품 등록 — 3사 견적 묶음");
var quote = S.buildQuote(TAN, FEES, 20);

t("3개 마켓이 모두 계산된다", function () {
  assert.strictEqual(quote.markets.length, 3);
  quote.markets.forEach(function (m) {
    assert.strictEqual(m.quote.ok, true, m.market + ": " + m.quote.reason);
  });
});
t("쿠팡 수수료(10.8%)가 네이버(6.63%)보다 비싼 판매가를 만든다", function () {
  var cu = quote.markets.filter(function (m) { return m.market === "coupang"; })[0];
  var nv = quote.markets.filter(function (m) { return m.market === "naver"; })[0];
  assert.ok(cu.quote.price > nv.quote.price, cu.quote.price + " / " + nv.quote.price);
});
t("모든 마켓의 실수익률이 희망 마진율 이상", function () {
  quote.markets.forEach(function (m) {
    assert.ok(m.quote.rate >= 19.999, m.market + " " + m.quote.rate);
  });
});
t("최고 마진 마켓은 순수익이 가장 큰 곳", function () {
  var best = quote.markets.filter(function (m) { return m.market === quote.best; })[0];
  quote.markets.forEach(function (m) {
    assert.ok(best.quote.net >= m.quote.net, m.market + " 순수익이 더 큽니다");
  });
});
t("3사 평균 판매가는 각 판매가 사이 값", function () {
  var prices = quote.markets.map(function (m) { return m.quote.price; });
  assert.ok(quote.avgPrice >= Math.min.apply(null, prices));
  assert.ok(quote.avgPrice <= Math.max.apply(null, prices));
});
t("수수료를 고치면 그 마켓 판매가만 바뀐다", function () {
  var fees = { coupang: 3, naver: 6.63, toss: 4.9 };
  var q2 = S.buildQuote(TAN, fees, 20);
  var cu1 = quote.markets.filter(function (m) { return m.market === "coupang"; })[0].quote.price;
  var cu2 = q2.markets.filter(function (m) { return m.market === "coupang"; })[0].quote.price;
  var nv1 = quote.markets.filter(function (m) { return m.market === "naver"; })[0].quote.price;
  var nv2 = q2.markets.filter(function (m) { return m.market === "naver"; })[0].quote.price;
  assert.ok(cu2 < cu1, cu1 + " → " + cu2);
  assert.strictEqual(nv1, nv2);
});

/* =====================================================================
   2. 3사 일괄등록 CSV
   ===================================================================== */
group("① 상품 등록 — 3사 일괄등록 CSV");
var PRODUCTS = [TAN, S.CATALOG[1]];

S.MARKET_KEYS.forEach(function (mk) {
  var res = S.buildListingCsv(mk, PRODUCTS, FEES, 20, { outbound: "제주 서귀포시 산지로 10" }, A);
  var lines = String(res.csv).replace(/^\uFEFF/, "").split("\r\n");

  t(mk + " CSV — 상품 2건 · 머리글 + 2행", function () {
    assert.strictEqual(res.count, 2);
    assert.strictEqual(res.skipped.length, 0);
    assert.strictEqual(lines.length, 3);
  });
  t(mk + " CSV — 머리글이 마켓 상품 양식과 같다", function () {
    assert.deepStrictEqual(lines[0].split(","), A.productTemplate(mk)[0]);
  });
  t(mk + " CSV — 판매가가 견적과 같다", function () {
    var price = S.priceQuote({ cost: TAN.cost, shipping: TAN.shipping, feeRate: FEES[mk], marginRate: 20 }).price;
    assert.ok(lines[1].split(",").indexOf(String(price)) !== -1, "판매가 " + price + " 없음: " + lines[1]);
  });
  t(mk + " CSV — 상품명에 옵션이 붙는다", function () {
    assert.ok(lines[1].indexOf("제주 노지감귤 3kg (가정용)") !== -1, lines[1]);
  });
  if (mk !== "toss") {
    t(mk + " CSV — 원산지·배송비·이미지가 들어간다", function () {
      assert.ok(lines[1].indexOf("제주특별자치도 서귀포시") !== -1);
      assert.ok(lines[1].indexOf("3000") !== -1);
      assert.ok(lines[1].indexOf("tangerine-3k.jpg") !== -1);
    });
  } else {
    t(mk + " CSV — 토스 양식에 이미지·재고·옵션이 들어간다", function () {
      assert.ok(lines[1].indexOf("tangerine-3k.jpg") !== -1);
      assert.ok(lines[1].indexOf("120") !== -1);
      assert.ok(lines[1].indexOf("가정용") !== -1);
    });
  }
});

t("부가세 표기 — 쿠팡 N · 네이버 면세상품 · 토스 Y", function () {
  var cu = S.listingRow(TAN, "coupang", 17200, {});
  var nv = S.listingRow(TAN, "naver", 17200, {});
  var ts = S.listingRow(TAN, "toss", 17200, {});
  assert.strictEqual(cu.taxType, "면세");
  assert.strictEqual(A.productCellValue("coupang", "taxType", cu), "N");
  assert.strictEqual(A.productCellValue("naver", "taxType", nv), "면세상품");
  assert.strictEqual(A.productCellValue("toss", "taxType", ts), "Y");
});
t("배송방법 — 네이버는 택배 표기", function () {
  assert.strictEqual(S.listingRow(TAN, "naver", 17200, {}).shippingMethod, "택배,소포,등기");
  assert.strictEqual(S.listingRow(TAN, "coupang", 17200, {}).shippingMethod, "판매자배송");
});
t("관리코드는 영문·숫자·하이픈만 쓴다", function () {
  var row = S.listingRow(TAN, "coupang", 17200, {});
  assert.ok(/^[a-z0-9\-]+$/.test(row.sellerCode), row.sellerCode);
  assert.ok(row.sellerCode.length <= 60);
});
t("원가가 없으면 CSV에서 제외하고 이유를 남긴다", function () {
  var res = S.buildListingCsv("coupang", [{ name: "원가없음", cost: 0, shipping: 0 }], FEES, 20, {}, A);
  assert.strictEqual(res.count, 0);
  assert.strictEqual(res.skipped.length, 1);
  assert.ok(res.skipped[0].reason.indexOf("원가") !== -1, res.skipped[0].reason);
});
t("CSV는 BOM + CRLF (엑셀 호환)", function () {
  var res = S.buildListingCsv("naver", PRODUCTS, FEES, 20, {}, A);
  assert.strictEqual(res.csv.charCodeAt(0), 0xFEFF);
  assert.ok(res.csv.indexOf("\r\n") > 0);
});
t("상품이 없으면 빈 CSV", function () {
  var res = S.buildListingCsv("toss", [], FEES, 20, {}, A);
  assert.strictEqual(res.csv, "");
  assert.strictEqual(res.count, 0);
});

/* =====================================================================
   3. API 등록 페이로드
   ===================================================================== */
group("① 상품 등록 — API 페이로드 미리보기");
t("쿠팡 — WING 상품등록 본문 구조", function () {
  var p = S.buildPayload("coupang", TAN, 17200, {});
  assert.strictEqual(p.salePrice, 17200);
  assert.strictEqual(p.originalPrice, 21500);
  assert.strictEqual(p.deliveryCharge, 3000);
  assert.strictEqual(p.items[0].taxType, "TAX_FREE");
  assert.strictEqual(p.items[0].images[0].imageType, "REPRESENTATION");
  assert.ok(p.items[0].contents[0].contentDetails[0].content.length > 0);
});
t("네이버 — originProduct + smartstoreChannelProduct", function () {
  var p = S.buildPayload("naver", TAN, 16220, {});
  assert.strictEqual(p.originProduct.salePrice, 16220);
  assert.strictEqual(p.originProduct.stockQuantity, 120);
  assert.strictEqual(p.originProduct.deliveryInfo.deliveryFee.baseFee, 3000);
  assert.strictEqual(p.smartstoreChannelProduct.channelProductDisplayStatusType, "ON");
});
t("토스 — 썸네일·옵션·면세", function () {
  var p = S.buildPayload("toss", TAN, 15850, {});
  assert.strictEqual(p.salePrice, 15850);
  assert.strictEqual(p.taxFree, true);
  assert.strictEqual(p.optionGroups[0].options[0].name, "가정용");
  assert.ok(p.thumbnailImageUrl.indexOf("http") === 0);
});
t("페이로드는 JSON으로 다시 읽힌다", function () {
  ["coupang", "naver", "toss"].forEach(function (mk) {
    var text = S.payloadPreview(mk, TAN, 17000, {});
    var obj = JSON.parse(text);
    assert.ok(obj && typeof obj === "object");
    assert.ok(text.indexOf("\n  ") !== -1, "줄바꿈 들여쓰기 없음");
  });
});
t("옵션이 없으면 옵션 그룹을 만들지 않는다", function () {
  var p = S.buildPayload("toss", { name: "옵션없는 상품", cost: 1000, shipping: 0, stock: 10 }, 5000, {});
  assert.strictEqual(p.optionGroups.length, 0);
});

/* =====================================================================
   4. 정산 — 입력 파싱
   ===================================================================== */
group("② 정산판 — 주문·매출 파일 읽기");
var settleText = [
  "주문일자,마켓,상품명,수량,판매가",
  "2026-12-17,쿠팡,제주 노지감귤 3kg,2,15900",
  "2026-12-16,스마트스토어,논산 설향 딸기 750g,1,18900",
  "2026-12-16,토스,청송 꿀사과 5kg,3,21900"
].join("\n");
var parsed = S.parseSettlement(settleText, { desk: A, products: S.CATALOG });

t("3행을 읽고 머리글을 찾았다", function () {
  assert.strictEqual(parsed.headerFound, true);
  assert.strictEqual(parsed.rows.length, 3);
});
t("마켓 이름을 키로 바꾼다(쿠팡/스마트스토어/토스쇼핑)", function () {
  assert.deepStrictEqual(parsed.rows.map(function (r) { return r.market; }), ["coupang", "naver", "toss"]);
});
t("상품 목록에서 원가·배송비를 자동으로 채운다", function () {
  assert.strictEqual(parsed.rows[0].unitCost, 8900);
  assert.strictEqual(parsed.rows[0].shipping, 3000);
  assert.ok(parsed.rows[0].warn.indexOf("원가") !== -1);
});
t("수량·판매가를 숫자로 읽는다", function () {
  assert.strictEqual(parsed.rows[0].qty, 2);
  assert.strictEqual(parsed.rows[0].unitPrice, 15900);
});
t("열 이름이 달라도 맞춘다(결제금액·구매수·품명)", function () {
  var txt = "결제일\t판매처\t품명\t구매수\t결제금액\t원가\t택배비\n2026-12-17\t쿠팡\t제주 노지감귤 3kg\t2\t34400\t8900\t3000";
  var p = S.parseSettlement(txt, { desk: A, products: S.CATALOG });
  assert.strictEqual(p.rows.length, 1);
  assert.strictEqual(p.rows[0].amount, 34400);
  assert.strictEqual(p.rows[0].qty, 2);
  assert.strictEqual(p.rows[0].market, "coupang");
});
t("머리글이 없으면 표준 순서로 읽는다", function () {
  var txt = "2026-12-17,쿠팡,제주 노지감귤 3kg,2,15900,8900,3000";
  var p = S.parseSettlement(txt, { desk: A, products: S.CATALOG });
  assert.strictEqual(p.headerFound, false);
  assert.strictEqual(p.rows.length, 1);
  assert.strictEqual(p.rows[0].unitPrice, 15900);
});
t("상품명이 비어 있는 행은 건너뛴다", function () {
  var txt = "주문일자,마켓,상품명,수량,판매가\n2026-12-17,쿠팡,,2,15900";
  assert.strictEqual(S.parseSettlement(txt, { desk: A }).rows.length, 0);
});
t("마켓을 모르면 etc로 두고 집계에서 경고한다", function () {
  var txt = "주문일자,마켓,상품명,수량,판매가\n2026-12-17,알수없는몰,제주 노지감귤 3kg,1,15900";
  var p = S.parseSettlement(txt, { desk: A });
  assert.strictEqual(p.rows[0].market, "etc");
  assert.strictEqual(S.summarizeSettlement(p.rows, { today: "2026-12-17" }).warn.noMarket, 1);
});
t("수량이 비면 1로 본다", function () {
  var txt = "주문일자,마켓,상품명,판매가\n2026-12-17,쿠팡,제주 노지감귤 3kg,15900";
  var p = S.parseSettlement(txt, { desk: A });
  assert.strictEqual(p.rows[0].qty, 1);
});
t("빈 텍스트는 빈 결과", function () {
  assert.strictEqual(S.parseSettlement("", { desk: A }).rows.length, 0);
});
t("상품명 매칭 — 옵션 괄호·공백을 무시한다", function () {
  var m = S.matchProduct(S.CATALOG, "제주노지감귤 3kg (가정용) 대과");
  assert.ok(m, "매칭 실패");
  assert.strictEqual(m.id, "tan-3k");
});
t("상품명 매칭 — 없는 상품은 null", function () {
  assert.strictEqual(S.matchProduct(S.CATALOG, "없는상품"), null);
});

/* =====================================================================
   5. 정산 — 집계
   ===================================================================== */
group("② 정산판 — 오늘/누적 · 마켓별 · 상품별 집계");
var rows = [
  { date: "2026-12-17", market: "coupang", product: "제주 노지감귤 3kg", qty: 2, unitPrice: 17200, unitCost: 8900, shipping: 3000 },
  { date: "2026-12-17", market: "naver", product: "논산 설향 딸기 750g", qty: 1, unitPrice: 18230, unitCost: 11500, shipping: 3000 },
  { date: "2026-12-16", market: "coupang", product: "제주 노지감귤 3kg", qty: 1, unitPrice: 17200, unitCost: 8900, shipping: 3000 }
];
var sum = S.summarizeSettlement(rows, { fees: FEES, today: "2026-12-17" });

t("누적 매출 = 판매가 × 수량 합계", function () {
  assert.strictEqual(sum.total.revenue, 34400 + 18230 + 17200);
});
t("누적 원가 = 원가 × 수량 합계", function () {
  assert.strictEqual(sum.total.cost, 8900 * 2 + 11500 + 8900);
});
t("누적 배송비는 행마다 3,000원", function () {
  assert.strictEqual(sum.total.shipping, 9000);
});
t("마켓별 수수료율이 다르게 적용된다", function () {
  var cu = sum.byMarket.filter(function (m) { return m.key === "coupang"; })[0];
  var nv = sum.byMarket.filter(function (m) { return m.key === "naver"; })[0];
  near(cu.fee, (34400 + 17200) * 0.108, 1);
  near(nv.fee, 18230 * 0.0663, 1);
});
t("순수익 = 매출 − 원가 − 배송비 − 수수료", function () {
  near(sum.total.net, sum.total.revenue - sum.total.cost - sum.total.shipping - sum.total.fee, 2);
});
t("실수익률 = 순수익 ÷ 매출 × 100", function () {
  near(sum.total.netRate, (sum.total.net / sum.total.revenue) * 100, 0.01);
});
t("오늘 집계는 오늘 날짜 행만 센다", function () {
  assert.strictEqual(sum.today.count, 2);
  assert.strictEqual(sum.today.revenue, 34400 + 18230);
});
t("누적은 오늘보다 크다", function () {
  assert.ok(sum.total.revenue > sum.today.revenue);
});
t("마켓별 집계는 매출 큰 순서", function () {
  assert.strictEqual(sum.byMarket[0].key, "coupang");
  assert.ok(sum.byMarket[0].revenue >= sum.byMarket[1].revenue);
  assert.strictEqual(sum.byMarket[0].name, "쿠팡");
});
t("상품별 집계는 순수익 큰 순서 · 같은 상품은 하나로", function () {
  var tan = sum.byProduct.filter(function (p) { return p.name.indexOf("감귤") !== -1; })[0];
  assert.strictEqual(tan.qty, 3);
  assert.strictEqual(tan.revenue, 51600);
  assert.ok(sum.byProduct[0].net >= sum.byProduct[1].net);
});
t("상세 행에는 마켓 이름·수수료율이 붙는다", function () {
  assert.strictEqual(sum.rows[0].marketName, "쿠팡");
  assert.strictEqual(sum.rows[0].feeRate, 10.8);
});
t("행별 수수료율을 직접 넣으면 그것을 쓴다", function () {
  var s = S.summarizeSettlement([{ date: "2026-12-17", market: "coupang", product: "A", qty: 1, unitPrice: 10000, unitCost: 5000, shipping: 0, feeRate: 5 }], { fees: FEES });
  assert.strictEqual(s.total.fee, 500);
  assert.strictEqual(s.rows[0].feeRate, 5);
});
t("수수료 금액이 있으면 금액을 그대로 쓴다", function () {
  var s = S.summarizeSettlement([{ date: "2026-12-17", market: "naver", product: "A", qty: 1, unitPrice: 10000, unitCost: 5000, shipping: 0, feeAmount: 660 }], { fees: FEES });
  assert.strictEqual(s.total.fee, 660);
});
t("손해(마이너스 순수익)도 계산된다", function () {
  var s = S.summarizeSettlement([{ date: "2026-12-17", market: "coupang", product: "A", qty: 1, unitPrice: 9000, unitCost: 8000, shipping: 3000 }], { fees: FEES });
  assert.ok(s.total.net < 0, s.total.net);
  assert.ok(s.total.netRate < 0);
  assert.strictEqual(s.total.count, 1);
});
t("원가 없는 행은 경고로 센다", function () {
  var s = S.summarizeSettlement([{ date: "2026-12-17", market: "coupang", product: "A", qty: 1, unitPrice: 10000, unitCost: 0, shipping: 0 }], { fees: FEES });
  assert.strictEqual(s.warn.noCost, 1);
});
t("날짜가 없으면 오늘로 본다", function () {
  var s = S.summarizeSettlement([{ market: "coupang", product: "A", qty: 1, unitPrice: 10000, unitCost: 5000, shipping: 0 }], { fees: FEES, today: "2026-12-17" });
  assert.strictEqual(s.today.count, 1);
});
t("정산 CSV — 머리글·BOM·행 수", function () {
  var csv = S.settlementCsv(sum);
  assert.strictEqual(csv.charCodeAt(0), 0xFEFF);
  var lines = csv.replace(/^\uFEFF/, "").split("\r\n");
  assert.strictEqual(lines.length, 4);
  assert.ok(lines[0].indexOf("순수익") !== -1);
  assert.ok(lines[1].indexOf("쿠팡") !== -1);
});

group("② 정산판 — 3사 발주칸·발주서 표 연동");
var deskOrders = [
  { no: "AF-1", product: "제주 노지감귤 3kg (가정용)", qty: "2", status: "결제완료" },
  { no: "AF-2", product: "처음 보는 상품", qty: "1", status: "결제완료" }
];
var mapped = S.ordersToSettlement(deskOrders, { products: S.CATALOG, market: "coupang", source: "3사 발주칸" });
t("발주칸 행을 정산 행으로 바꾼다", function () {
  assert.strictEqual(mapped.length, 2);
  assert.strictEqual(mapped[0].market, "coupang");
  assert.strictEqual(mapped[0].qty, 2);
  assert.strictEqual(mapped[0].unitPrice, TAN.price);
  assert.strictEqual(mapped[0].unitCost, TAN.cost);
});
t("모르는 상품은 원가 0 + 경고", function () {
  assert.strictEqual(mapped[1].unitCost, 0);
  assert.ok(mapped[1].warn.indexOf("원가") !== -1);
});
t("가져온 행도 바로 집계된다", function () {
  var s = S.summarizeSettlement(mapped, { fees: FEES, today: "2026-12-17" });
  assert.strictEqual(s.total.count, 2);
  assert.ok(s.total.revenue > 0);
});

/* =====================================================================
   6. 마감 계산 · 지각 판정
   ===================================================================== */
group("③ 출고 알람 — 한국 시간(KST) 계산");
t("kstIso — 한국 시간 14:20", function () {
  assert.strictEqual(S.kstIso("2026-12-17T14:20:00+09:00"), "2026-12-17");
});
t("kstIso — UTC 16:00은 한국 다음날 01:00", function () {
  assert.strictEqual(S.kstIso("2026-12-17T16:00:00Z"), "2026-12-18");
  assert.strictEqual(S.kstDateTime("2026-12-17T16:00:00Z"), "2026-12-18 01:00");
});
t("parseWhen — 날짜·시각 표기를 읽는다", function () {
  var p = S.parseWhen("2026.12.18 09:30");
  assert.strictEqual(p.y, 2026);
  assert.strictEqual(p.mo, 12);
  assert.strictEqual(p.d, 18);
  assert.strictEqual(p.hasTime, true);
  assert.strictEqual(S.kstDateTime(p.at), "2026-12-18 09:30");
});
t("parseWhen — 잘못된 값은 null", function () {
  assert.strictEqual(S.parseWhen(""), null);
  assert.strictEqual(S.parseWhen("내일"), null);
  assert.strictEqual(S.parseWhen("2026-13-40"), null);
});
t("출고예정일이 없으면 오늘 + 마감 시각", function () {
  var d = S.computeDue({}, S.DEFAULT_DEADLINE, NOW);
  assert.strictEqual(S.kstDateTime(d.at), "2026-12-17 14:00");
});
t("익일 마감 기준은 하루 뒤", function () {
  var d = S.computeDue({}, { cutoff: "14:00", basis: "next-day", warnMinutes: 120 }, NOW);
  assert.strictEqual(S.kstDateTime(d.at), "2026-12-18 14:00");
});
t("출고예정일이 있으면 그 날짜 + 마감 시각", function () {
  var d = S.computeDue({ due: "2026-12-19" }, S.DEFAULT_DEADLINE, NOW);
  assert.strictEqual(S.kstDateTime(d.at), "2026-12-19 14:00");
  assert.ok(d.source.indexOf("출고예정일") !== -1);
});
t("출고예정일에 시각이 있으면 그 시각", function () {
  var d = S.computeDue({ due: "2026-12-19 18:30" }, S.DEFAULT_DEADLINE, NOW);
  assert.strictEqual(S.kstDateTime(d.at), "2026-12-19 18:30");
});
t("발주서 날짜(date)만 있으면 그 날짜 기준", function () {
  var d = S.computeDue({ date: "2026-12-15" }, S.DEFAULT_DEADLINE, NOW);
  assert.strictEqual(S.kstDateTime(d.at), "2026-12-15 14:00");
});

group("③ 출고 알람 — 주문서 읽기");
var alarmCsv = [
  "발주번호\t상품\t수량\t출고예정일\t주문상태\t송장번호",
  "AF-001\t제주 노지감귤 3kg\t2\t2026-12-17\t결제완료\t",
  "AF-002\t논산 설향 딸기 750g\t1\t2026-12-18\t주문취소\t"
].join("\n");
var alarmRows = S.parseAlarmRows(alarmCsv, A);
t("수취인·주소가 없는 주문서도 읽는다", function () {
  assert.strictEqual(alarmRows.length, 2);
  assert.strictEqual(alarmRows[0].no, "AF-001");
  assert.strictEqual(alarmRows[0].product, "제주 노지감귤 3kg");
  assert.strictEqual(alarmRows[0].qty, "2");
  assert.strictEqual(alarmRows[0].due, "2026-12-17");
});
t("발송기한·주문번호 별칭도 같은 뜻으로 읽는다", function () {
  var rows2 = S.parseAlarmRows("주문번호\t상품명\t수량\t발송기한\t상태\n2026121700099\t청송 꿀사과 5kg\t1\t2026-12-17 16:00\t결제완료", A);
  assert.strictEqual(rows2.length, 1);
  assert.strictEqual(rows2[0].orderNo, "2026121700099");
  assert.strictEqual(rows2[0].due, "2026-12-17 16:00");
});
t("머리글이 전혀 다르면 발주칸 파서로 넘어간다", function () {
  var rows3 = S.parseAlarmRows("수취인\t주소\t상품\t수량\n김민수\t서울 1로\t제주 노지감귤 3kg\t1", A);
  assert.strictEqual(rows3.length, 1);
  assert.strictEqual(rows3[0].product, "제주 노지감귤 3kg");
});
t("빈 텍스트는 빈 배열", function () {
  assert.deepStrictEqual(S.parseAlarmRows("", A), []);
});

group("③ 출고 알람 — 지각/임박/여유/완료/제외");
function stateOf(order, now, deadline) {
  return S.alarmFor(order, deadline || S.DEFAULT_DEADLINE, now || NOW);
}
t("마감 20분 지남 → late", function () {
  var x = stateOf({ due: "2026-12-17", product: "감귤" });
  assert.strictEqual(x.bucket, "late");
  assert.strictEqual(x.minutes, -20);
  assert.strictEqual(x.detail, "20분 초과");
});
t("정각(0분)은 지각이 아니라 임박", function () {
  var x = stateOf({ due: "2026-12-17" }, "2026-12-17T14:00:00+09:00");
  assert.strictEqual(x.bucket, "soon");
  assert.strictEqual(x.detail, "0분 남음");
});
t("임박 기준 경계(120분)는 임박", function () {
  var x = stateOf({ due: "2026-12-17" }, "2026-12-17T12:00:00+09:00");
  assert.strictEqual(x.bucket, "soon");
  assert.strictEqual(x.minutes, 120);
});
t("임박 기준을 넘으면 여유", function () {
  var x = stateOf({ due: "2026-12-17" }, "2026-12-17T11:59:00+09:00");
  assert.strictEqual(x.bucket, "ok");
  assert.strictEqual(x.minutes, 121);
});
t("임박 기준을 바꾸면 판정이 바뀐다", function () {
  var x = stateOf({ due: "2026-12-17" }, "2026-12-17T11:00:00+09:00", { cutoff: "14:00", basis: "same-day", warnMinutes: 180 });
  assert.strictEqual(x.bucket, "soon");
});
t("송장번호가 있으면 출고 완료", function () {
  var x = stateOf({ due: "2026-12-17", tracking: "123456789012" });
  assert.strictEqual(x.bucket, "done");
  assert.ok(x.detail.indexOf("123456789012") !== -1);
});
t("취소·반품은 제외", function () {
  ["주문취소", "반품요청", "환불완료", "교환접수"].forEach(function (st) {
    assert.strictEqual(stateOf({ due: "2026-12-17", status: st }).bucket, "excluded", st);
  });
});
t("배송중인데 송장이 없으면 완료(확인 필요)로 표시", function () {
  var x = stateOf({ due: "2026-12-17", status: "배송중" });
  assert.strictEqual(x.bucket, "done");
  assert.strictEqual(x.shippedNoTracking, true);
  assert.ok(x.label.indexOf("송장") !== -1, x.label);
});
t("마감일이 없어도 상태 계산이 깨지지 않는다", function () {
  var x = S.alarmFor({ product: "A" }, null, NOW);
  assert.ok(x.bucket);
  assert.strictEqual(x.dueLabel.length > 0, true);
});

group("③ 출고 알람 — 정렬 · 요약 · 샘플");
var sample = S.alarmSample(NOW);
var list = S.alarmList(sample, S.DEFAULT_DEADLINE, NOW);

t("샘플에서 지각·임박·여유·완료·제외가 모두 나온다", function () {
  var buckets = {};
  list.forEach(function (x) { buckets[x.bucket] = (buckets[x.bucket] || 0) + 1; });
  assert.ok(buckets.late >= 1, "late 없음");
  assert.ok(buckets.soon >= 1, "soon 없음");
  assert.ok(buckets.ok >= 1, "ok 없음");
  assert.ok(buckets.done >= 1, "done 없음");
  assert.ok(buckets.excluded >= 1, "excluded 없음");
});
t("정렬 — 지각 먼저, 그다음 임박", function () {
  assert.strictEqual(list[0].bucket, "late");
  var firstSoon = list.findIndex(function (x) { return x.bucket === "soon"; });
  var lastLate = list.map(function (x) { return x.bucket; }).lastIndexOf("late");
  assert.ok(firstSoon > lastLate, "임박이 지각보다 앞에 있습니다");
});
t("지각은 더 오래된 건이 위로", function () {
  var lates = list.filter(function (x) { return x.bucket === "late"; });
  if (lates.length >= 2) {
    assert.ok(lates[0].minutes <= lates[1].minutes, "정렬 안 됨");
  }
});
t("요약 — 건수와 긴급 수량", function () {
  var s = S.alarmSummary(list);
  assert.strictEqual(s.total, list.length);
  assert.strictEqual(s.late + s.soon + s.ok + s.done + s.excluded, s.total);
  assert.ok(s.urgentQty >= 1);
});
t("주문이 없으면 요약은 0", function () {
  var s = S.alarmSummary(S.alarmList([], S.DEFAULT_DEADLINE, NOW));
  assert.strictEqual(s.total, 0);
  assert.strictEqual(s.late, 0);
});

group("③ 출고 알람 — 농가 독촉 문구");
var urge = S.urgeText(list, "kakao", NOW);
var urgeSms = S.urgeText(list, "sms", NOW);
t("카톡 문구 — 제목·건수·마감 시각", function () {
  assert.ok(urge.indexOf("출고 독촉") !== -1);
  assert.ok(urge.indexOf("12월 17일 14:20") !== -1, urge.split("\n")[0]);
  assert.ok(urge.indexOf("마감 지남") !== -1);
  assert.ok(urge.indexOf("마감 2026-12-17 14:00") !== -1);
});
t("카톡 문구 — 지각·임박 건만 들어간다", function () {
  var urgent = list.filter(function (x) { return x.bucket === "late" || x.bucket === "soon"; });
  urgent.forEach(function (x) {
    assert.ok(urge.indexOf(x.order.no) !== -1, x.order.no + " 누락");
  });
  list.filter(function (x) { return x.order.status === "주문취소"; }).forEach(function (x) {
    assert.strictEqual(urge.indexOf(x.order.no), -1, "취소 건이 문구에 들어감");
  });
});
t("문자용 문구는 카톡보다 짧다", function () {
  assert.ok(urgeSms.length < urge.length, urgeSms.length + " / " + urge.length);
  assert.ok(urgeSms.indexOf("미송장") !== -1);
});
t("독촉할 건이 없으면 안내 문구", function () {
  var txt = S.urgeText([], "kakao", NOW);
  assert.ok(txt.indexOf("없습니다") !== -1);
});

/* =====================================================================
   7. 사이트 연결 점검
   ===================================================================== */
group("사이트 연결 점검 — HTML · 스크립트 · 화면 id");
var html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
var ui = fs.readFileSync(path.join(ROOT, "assets/seller-suite-ui.js"), "utf8");

t("3개 섹션이 data-gate(회원 전용)로 들어 있다", function () {
  ["listing", "settle", "alarm"].forEach(function (id) {
    var re = new RegExp('<section[^>]*id="' + id + '"[^>]*data-gate', "m");
    var re2 = new RegExp('<section[^>]*data-gate[^>]*id="' + id + '"', "m");
    assert.ok(re.test(html) || re2.test(html), id + " 섹션에 data-gate 없음");
  });
});
t("스크립트가 순서대로 연결되어 있다", function () {
  var i1 = html.indexOf('assets/orderdesk.js');
  var i2 = html.indexOf('assets/seller-suite.js');
  var i3 = html.indexOf('assets/seller-suite-ui.js');
  assert.ok(i1 > 0 && i2 > i1, "seller-suite.js 순서 오류");
  assert.ok(i3 > i2, "seller-suite-ui.js 순서 오류");
});
t("홍보 문구 — 3대 기능이 비로그인 화면에도 보인다", function () {
  assert.ok(html.indexOf("원클릭 상품 등록") !== -1);
  assert.ok(html.indexOf("실시간 순수익 정산판") !== -1);
  assert.ok(html.indexOf("출고 마감 지각 알람") !== -1);
});
t("상단 메뉴에 세 도구와 지각 배지가 있다", function () {
  assert.ok(html.indexOf('href="#listing"') !== -1);
  assert.ok(html.indexOf('href="#settle"') !== -1);
  assert.ok(html.indexOf('href="#alarm"') !== -1);
  assert.ok(html.indexOf('id="navAlarmBadge"') !== -1);
});
t("화면 스크립트가 쓰는 id가 HTML에 모두 있다", function () {
  var missing = [];
  var re = /\$\("([A-Za-z0-9_-]+)"\)/g, m;
  while ((m = re.exec(ui))) {
    var id = m[1];
    if (html.indexOf('id="' + id + '"') === -1) { missing.push(id); }
  }
  assert.deepStrictEqual(missing, [], "HTML에 없는 id: " + missing.join(", "));
});
t("정산판 버튼이 3사 발주칸·발주서 표와 연결돼 있다", function () {
  assert.ok(html.indexOf('id="stFromDesk"') !== -1);
  assert.ok(html.indexOf('id="stFromSheet"') !== -1);
  assert.ok(ui.indexOf("AFOrderDeskUI") !== -1);
  assert.ok(ui.indexOf("ordBody") !== -1);
});
t("알람은 농가에게 자동으로 보내지 않고 복사만 한다", function () {
  assert.strictEqual(ui.indexOf("subagent"), -1);
  assert.strictEqual(ui.indexOf("sms:"), -1);
  assert.ok(ui.indexOf("copyText") !== -1);
});
t("새 파일이 저장소에 있다", function () {
  ["assets/seller-suite.js", "assets/seller-suite-ui.js"].forEach(function (f) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), f + " 없음");
  });
});

after();
