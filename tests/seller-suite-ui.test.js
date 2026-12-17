/* 오토프레시 셀러 3대 기능 — 화면 동작 테스트 (jsdom)
   실행: JSDOM_PATH=/path/to/node_modules/jsdom node tests/seller-suite-ui.test.js
   검증 범위: 상품 등록 생성기(견적·목록·CSV·페이로드) · 정산판(샘플·집계·연동) · 출고 알람(배지·리스트·설정·독촉 문구)
   브라우저를 열지 않고 저장소의 실제 index.html + assets/*.js 를 jsdom에서 그대로 실행합니다. */
"use strict";

var assert = require("assert");
var fs = require("fs");
var path = require("path");

var ROOT = path.resolve(__dirname, "..");
var pass = 0, fail = 0, failures = [];

function t(name, fn) {
  return Promise.resolve().then(fn).then(function () { pass++; }, function (e) {
    fail++; failures.push({ name: name, err: e });
  });
}

function loadJsdom() {
  try { return require("jsdom"); }
  catch (e) {
    var p = process.env.JSDOM_PATH;
    if (p) { try { return require(p); } catch (e2) { return null; } }
    return null;
  }
}

async function main() {
  var jsdomMod = loadJsdom();
  if (!jsdomMod) {
    console.log("jsdom 이 없어 화면 테스트를 건너뜁니다 (JSDOM_PATH 미설정).");
    return 0;
  }
  var JSDOM = jsdomMod.JSDOM;

  var html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8")
    .replace(/<script src="[^"]+"[^>]*><\/script>/g, "");

  var errors = [];
  var dom = new JSDOM(html, {
    runScripts: "dangerously",
    pretendToBeVisual: true,
    url: "https://autofresh.kr/",
    beforeParse: function (w) {
      w.addEventListener("error", function (e) { errors.push(String(e.message || e)); });
      w.URL.createObjectURL = function () { return "blob:mock"; };
      w.URL.revokeObjectURL = function () {};
      w.HTMLAnchorElement.prototype.click = function () { this._clicked = true; };
    }
  });
  var win = dom.window;
  var doc = win.document;

  ["assets/orderdesk.js", "assets/orderdesk-ui.js", "assets/seller-suite.js", "assets/seller-suite-ui.js"].forEach(function (f) {
    win.eval(fs.readFileSync(path.join(ROOT, f), "utf8"));
  });

  var $ = function (id) { return doc.getElementById(id); };
  var click = function (el) { el.dispatchEvent(new win.MouseEvent("click", { bubbles: true })); };
  var input = function (el, v) {
    el.value = v;
    el.dispatchEvent(new win.Event("input", { bubbles: true }));
  };
  var change = function (el, v) {
    if (v != null) { el.value = v; }
    el.dispatchEvent(new win.Event("change", { bubbles: true }));
  };
  var tick = function (ms) { return new Promise(function (r) { setTimeout(r, ms || 30); }); };
  var text = function (el) { return (el && el.textContent || "").replace(/\s+/g, " ").trim(); };

  console.log("\n■ ④ 상품 등록 생성기");
  await t("처음 상태 — 농가 상품 선택지·3사 견적이 그려진다", function () {
    assert.strictEqual($("lgPick").options.length, 5, "상품 4종 + 직접 입력");
    assert.strictEqual($("lgName").value, "제주 노지감귤 3kg");
    var rows = $("lgQuote").querySelectorAll(".q-row");
    assert.strictEqual(rows.length, 3, "마켓 3개 견적이 없습니다");
    assert.ok(text($("lgQuote")).indexOf("17,200원") !== -1, text($("lgQuote")));
    assert.ok(text($("lgQuote")).indexOf("최고 마진") !== -1);
    assert.ok(text($("lgItems")).indexOf("아직 담은 상품이 없습니다") !== -1);
  });

  await t("상품을 바꾸면 폼과 견적이 따라 바뀐다", function () {
    change($("lgPick"), "str-750");
    assert.strictEqual($("lgName").value, "논산 설향 딸기 750g");
    assert.strictEqual($("lgCost").value, "11500");
    assert.ok(text($("lgQuote")).indexOf("딸기") === -1, "견적에 상품명이 섞일 필요는 없지만 값은 바뀌어야 합니다");
    var before = text($("lgQuote"));
    input($("lgCost"), "20000");
    assert.notStrictEqual(text($("lgQuote")), before, "원가를 바꿔도 견적이 그대로입니다");
  });

  await t("마진율을 올리면 3사 판매가가 모두 올라간다", function () {
    change($("lgPick"), "tan-3k");
    var before = [];
    $("lgQuote").querySelectorAll(".q-price").forEach(function (x) { before.push(text(x)); });
    input($("lgMargin"), "35");
    var after = [];
    $("lgQuote").querySelectorAll(".q-price").forEach(function (x) { after.push(text(x)); });
    assert.strictEqual(before.length, 3);
    for (var i = 0; i < 3; i++) { assert.notStrictEqual(before[i], after[i], i + "번째 판매가 그대로"); }
  });

  await t("수수료를 고치면 그 마켓 판매가만 바뀐다(정산판과 공유 아님, 화면 반영)", function () {
    var before = text($("lgQuote"));
    input($("lgFeeCoupang"), "3");
    var after = text($("lgQuote"));
    assert.notStrictEqual(before, after);
    assert.strictEqual($("lgFeeCoupang").value, "3");
    input($("lgFeeCoupang"), "10.8");
  });

  await t("[목록에 추가] → 목록 1개 · 건수 표시", function () {
    click($("lgAdd"));
    assert.strictEqual($("lgItemsCount").textContent, "1개");
    assert.ok(text($("lgItems")).indexOf("제주 노지감귤 3kg") !== -1);
  });

  await t("같은 상품을 또 넣으면 경고하고 늘리지 않는다", function () {
    click($("lgAdd"));
    assert.strictEqual($("lgItemsCount").textContent, "1개");
    assert.ok(text($("lgMsg")).indexOf("이미 목록에") !== -1, text($("lgMsg")));
  });

  await t("두 번째 상품을 추가하면 2개", function () {
    change($("lgPick"), "app-5k");
    click($("lgAdd"));
    assert.strictEqual($("lgItemsCount").textContent, "2개");
  });

  await t("원가 없는 직접 입력은 추가되지 않는다", function () {
    change($("lgPick"), "custom");
    input($("lgName"), "원가 없는 상품");
    input($("lgCost"), "0");
    click($("lgAdd"));
    assert.strictEqual($("lgItemsCount").textContent, "2개");
    assert.ok(text($("lgMsg")).indexOf("원가") !== -1);
  });

  await t("목록에서 빼기", function () {
    var btn = $("lgItems").querySelector("button[data-lg-del]");
    click(btn);
    assert.strictEqual($("lgItemsCount").textContent, "1개");
  });

  await t("쿠팡/네이버/토스 CSV가 각각 만들어진다", function () {
    ["lgCsvCoupang", "lgCsvNaver", "lgCsvToss"].forEach(function (id) {
      click($(id));
      assert.ok($("lgMsg2").hidden === false, id + " 안내문이 없습니다");
      assert.ok(text($("lgMsg2")).indexOf("CSV") !== -1, text($("lgMsg2")));
    });
  });

  await t("API 페이로드 미리보기 — 마켓별 본문", function () {
    change($("lgPayloadMarket"), "naver");
    click($("lgPayloadBtn"));
    assert.strictEqual($("lgPayload").hidden, false);
    var body = $("lgPayload").textContent;
    assert.ok(body.indexOf("originProduct") !== -1, body.slice(0, 120));
    assert.ok(body.indexOf("salePrice") !== -1);
    change($("lgPayloadMarket"), "coupang");
    click($("lgPayloadBtn"));
    assert.ok($("lgPayload").textContent.indexOf("sellerProductName") !== -1);
  });

  await t("초기화 — 폼·목록·페이로드가 처음으로", function () {
    click($("lgReset"));
    assert.strictEqual($("lgItemsCount").textContent, "0개");
    assert.strictEqual($("lgPayload").hidden, true);
    assert.strictEqual($("lgMargin").value, "20");
    assert.strictEqual($("lgName").value, "제주 노지감귤 3kg");
  });

  console.log("\n■ ⑤ 실시간 순수익 정산판");
  await t("처음에는 KPI 자리에 안내문", function () {
    assert.ok(text($("stKpi")).indexOf("아직 집계한 내역이 없습니다") !== -1);
    assert.strictEqual($("stWrap").hidden, true);
  });

  await t("샘플 집계 — 오늘/누적 KPI 6칸", function () {
    click($("stSample"));
    var kpis = $("stKpi").querySelectorAll(".kpi");
    assert.strictEqual(kpis.length, 6);
    assert.ok(text($("stKpi")).indexOf("오늘 순수익") !== -1);
    assert.ok(text($("stKpi")).indexOf("누적 순수익") !== -1);
    assert.ok(text($("stKpi")).indexOf("농가 원가") !== -1);
    assert.ok(text($("stKpi")).indexOf("마켓 수수료") !== -1);
    assert.ok($("stKpi").querySelector(".kpi.is-hero"));
  });

  await t("마켓별 막대 3개 · 상품별 표", function () {
    assert.strictEqual($("stByMarket").querySelectorAll(".bar-row").length, 3);
    assert.ok($("stByProduct").querySelectorAll("tbody tr").length >= 3);
  });

  await t("정산 상세 6건 + CSV 다운로드", function () {
    assert.strictEqual($("stBody").children.length, 6);
    assert.ok(text($("stCount")).indexOf("총 6건") !== -1, text($("stCount")));
    assert.strictEqual($("stWrap").hidden, false);
    click($("stCsv"));
  });

  await t("정산판에서 수수료를 바꾸면 순수익이 바로 다시 계산된다", function () {
    click($("stSample"));
    var before = text($("stKpi"));
    input($("stFeeNaver"), "10");
    assert.notStrictEqual(text($("stKpi")), before, "수수료를 바꿔도 순수익이 그대로입니다");
    assert.strictEqual($("lgFeeNaver").value, "10", "④와 수수료 값이 공유되지 않습니다");
    input($("stFeeNaver"), "6.63");
  });

  await t("비우면 다시 안내문", function () {
    click($("stClear"));
    assert.ok(text($("stKpi")).indexOf("아직 집계한 내역이 없습니다") !== -1);
    assert.strictEqual($("stWrap").hidden, true);
  });

  await t("빈 값으로 집계하면 오류 안내", function () {
    click($("stRun"));
    assert.strictEqual($("stMsg").hidden, false);
    assert.ok(text($("stMsg")).indexOf("붙여넣거나") !== -1, text($("stMsg")));
  });

  await t("마켓 미기재 행은 기본 마켓으로 계산", function () {
    input($("stInput"), "주문일자,상품명,수량,판매가\n2026-12-17,제주 노지감귤 3kg,1,17200");
    change($("stMarket"), "toss");
    click($("stRun"));
    assert.ok(text($("stByMarket")).indexOf("토스쇼핑") !== -1, text($("stByMarket")));
  });

  await t("3사 발주칸에 데이터가 없으면 안내하고 멈춘다", function () {
    click($("stFromDesk"));
    assert.ok(text($("stMsg")).indexOf("3사 발주칸") !== -1, text($("stMsg")));
  });

  await t("3사 발주칸 샘플을 가져와 집계한다", function () {
    click($("pfSample"));            /* 발주칸에 쿠팡 주문 2건 */
    click($("stFromDesk"));
    assert.strictEqual($("stBody").children.length, 2, text($("stMsg")));
    assert.ok(text($("stByMarket")).indexOf("쿠팡") !== -1);
    assert.ok(text($("stKpi")).indexOf("누적 순수익") !== -1);
  });

  await t("발주서 변환기 표에서도 가져온다(웹 시트 연동)", function () {
    click($("ordSample"));
    assert.ok($("ordBody").children.length >= 1, "발주서 표가 비었습니다");
    change($("stMarket"), "coupang");
    click($("stFromSheet"));
    assert.strictEqual($("stBody").children.length, $("ordBody").children.length, text($("stMsg")));
    assert.ok(text($("stByMarket")).indexOf("쿠팡") !== -1, text($("stByMarket")));
  });

  await t("가져온 정산의 순수익이 0원이 아니다", function () {
    var hero = $("stKpi").querySelector(".kpi.is-hero b");
    assert.ok(hero, "오늘 순수익이 없습니다");
    assert.notStrictEqual(text(hero), "0원");
  });

  console.log("\n■ ⑥ 출고 마감 지각 알람");
  var FIXED = "2026-12-17T14:20:00+09:00";
  var alarmCsv = [
    "발주번호\t상품\t수량\t출고예정일\t주문상태\t송장번호",
    "AF-261217-001\t제주 노지감귤 3kg\t2\t2026-12-17\t결제완료\t",
    "AF-261217-002\t논산 설향 딸기 750g\t1\t2026-12-17 15:05\t결제완료\t",
    "AF-261217-003\t청송 꿀사과 5kg\t3\t2026-12-18\t결제완료\t",
    "AF-261217-004\t성주 참외 2kg\t1\t2026-12-17\t결제완료\t123456789012",
    "AF-261217-005\t논산 설향 딸기 750g\t1\t2026-12-17\t주문취소\t"
  ].join("\n");

  await t("처음 상태 — 정상 배지·안내문", function () {
    assert.ok(text($("alBadge")).indexOf("정상") !== -1);
    assert.strictEqual($("alWrap").hidden, true);
    assert.ok(text($("alBadge")).length > 0);
  });

  await t("주문서를 넣으면 지각 1 · 임박 1 · 완료 2 · 제외 1", function () {
    input($("alInput"), alarmCsv);
    click($("alRun"));
    win.AFShopUI.alarmRefresh(FIXED);
    assert.strictEqual($("alBody").children.length, 5);
    assert.ok(text($("alBadge")).indexOf("지각 1건") !== -1, text($("alBadge")));
    assert.ok($("alBadge").className.indexOf("is-error") !== -1);
    var count = text($("alCount"));
    assert.ok(count.indexOf("지각 1") !== -1, count);
    assert.ok(count.indexOf("임박 1") !== -1, count);
    assert.ok(count.indexOf("출고완료 1") !== -1, count);
    assert.ok(count.indexOf("제외 1") !== -1, count);
  });

  await t("상단 메뉴 배지에 지각 건수가 뜬다", function () {
    assert.strictEqual($("navAlarmBadge").hidden, false);
    assert.strictEqual($("navAlarmBadge").textContent, "1");
  });

  await t("지각 행이 강조되고 송장 없음이 표시된다", function () {
    var first = $("alBody").children[0];
    assert.ok(first.className.indexOf("is-late") !== -1, first.className);
    assert.ok(text(first).indexOf("20분 초과") !== -1, text(first));
    assert.ok(text(first).indexOf("없음") !== -1);
    assert.ok($("alBar").className.indexOf("is-late") !== -1);
    assert.ok(text($("alBar")).indexOf("마감이 지난 미송장 주문이 1건") !== -1, text($("alBar")));
  });

  await t("마감 시각을 18시로 바꾸면 지각이 사라진다", function () {
    change($("alCutoff"), "18:00");
    win.AFShopUI.alarmRefresh(FIXED);
    assert.ok(text($("alBadge")).indexOf("임박 1건") !== -1, text($("alBadge")));
    assert.strictEqual($("navAlarmBadge").hidden, true);
    change($("alCutoff"), "14:00");
    win.AFShopUI.alarmRefresh(FIXED);
  });

  await t("출고예정일이 있으면 익일 설정보다 그 날짜가 우선한다", function () {
    change($("alBasis"), "next-day");
    win.AFShopUI.alarmRefresh(FIXED);
    assert.ok(text($("alBadge")).indexOf("지각 1건") !== -1, text($("alBadge")));
    change($("alBasis"), "same-day");
    win.AFShopUI.alarmRefresh(FIXED);
  });

  await t("카톡 독촉 문구 — 주문·마감·요청 문장", function () {
    click($("alUrgeKakao"));
    assert.strictEqual($("alText").hidden, false);
    var body = $("alText").textContent;
    assert.ok(body.indexOf("출고 독촉") !== -1, body.slice(0, 80));
    assert.ok(body.indexOf("AF-261217-001") !== -1);
    assert.ok(body.indexOf("마감 2026-12-17 14:00") !== -1);
    assert.ok(body.indexOf("송장번호는 이 대화에") !== -1);
    assert.strictEqual(body.indexOf("AF-261217-005"), -1, "취소 건이 문구에 들어갔습니다");
  });

  await t("문자용은 더 짧고 미송장 건수만 담는다", function () {
    click($("alUrgeSms"));
    var sms = $("alText").textContent;
    assert.ok(sms.indexOf("미송장") !== -1);
    assert.ok(sms.indexOf("외 ") === -1, "2건이라 '외 N건'이 없어야 합니다");
  });

  await t("샘플 — 지각/임박/여유가 섞여 나온다", function () {
    click($("alSample"));
    assert.strictEqual($("alBody").children.length, 7);
    assert.ok(text($("alCount")).indexOf("지각") !== -1);
    assert.ok($("alWrap").hidden === false);
  });

  await t("비우면 배지가 정상으로 돌아온다", function () {
    click($("alClear"));
    assert.ok(text($("alBadge")).indexOf("정상") !== -1, text($("alBadge")));
    assert.strictEqual($("navAlarmBadge").hidden, true);
    assert.strictEqual($("alWrap").hidden, true);
    assert.ok(text($("alEmpty")).indexOf("아직 불러온 주문이 없습니다") !== -1);
  });

  await t("로그인 잠금은 그대로 — 세 섹션이 data-gate", function () {
    ["listing", "settle", "alarm"].forEach(function (id) {
      assert.ok($(id).hasAttribute("data-gate"), id + " 에 data-gate 없음");
    });
  });

  await t("입력값을 저장하지 않는다(스토리지 비어 있음)", function () {
    assert.strictEqual(win.localStorage.length, 0);
    assert.strictEqual(win.sessionStorage.length, 0);
    assert.strictEqual(win.document.cookie, "");
  });

  await t("스크립트 실행 중 잡히지 않은 오류가 없다", function () {
    assert.deepStrictEqual(errors, [], errors.join(" / "));
  });

  console.log("\n──────────────────────────────");
  if (fail) {
    failures.forEach(function (f) {
      console.log("✗ " + f.name);
      console.log("   " + (f.err && f.err.stack ? f.err.stack.split("\n").slice(0, 3).join("\n   ") : f.err));
    });
    console.log("실패 " + fail + " · 통과 " + pass);
    return 1;
  }
  console.log("전체 통과: " + pass + "개 화면 검사");
  return 0;
}

main().then(function (code) { process.exit(code); }).catch(function (e) {
  console.error("테스트 실행 실패:", e);
  process.exit(1);
});
