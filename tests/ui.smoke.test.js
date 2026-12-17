/* 오토프레시 3사 발주칸 — 화면 동작 스모크 테스트 (jsdom)
   실행:
     NODE_PATH 또는 JSDOM_PATH 로 jsdom을 지정해 실행합니다.
       npm i jsdom@24 --prefix /tmp/jsd
       JSDOM_PATH=/tmp/jsd/node_modules/jsdom node tests/ui.smoke.test.js
   검증 범위: 발주칸 탭 전환 · 샘플/행 추가 · 표 렌더 · 모드별 버튼 · API 패널 배지/로그 · 키 미저장
   (브라우저를 열지 않고, 저장소의 실제 index.html + assets/*.js 를 jsdom에서 그대로 실행합니다.) */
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
    /* 외부 스크립트(CDN·Supabase)는 빼고, 저장소의 발주칸 스크립트만 직접 주입합니다. */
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
      /* 실제 다운로드 대신 클릭만 흉내냅니다. */
      w.HTMLAnchorElement.prototype.click = function () { this._clicked = true; };
    }
  });
  var win = dom.window;
  var doc = win.document;

  ["assets/orderdesk.js", "assets/orderdesk-ui.js", "assets/market-api.js", "assets/market-api-ui.js"].forEach(function (f) {
    win.eval(fs.readFileSync(path.join(ROOT, f), "utf8"));
  });

  var $ = function (id) { return doc.getElementById(id); };
  var click = function (el) { el.dispatchEvent(new win.MouseEvent("click", { bubbles: true })); };
  var tick = function (ms) { return new Promise(function (r) { setTimeout(r, ms || 30); }); };

  console.log("\n■ 화면 로딩");
  await t("발주칸 초기 상태 — 안내문·빈 표", function () {
    assert.ok($("pfNote").textContent.length > 10, "마켓 안내문이 비었습니다");
    assert.ok($("pfHint").textContent.length > 10);
    assert.ok($("pfWrap").hidden, "표가 처음부터 보이면 안 됩니다");
    assert.strictEqual($("pfTplLabel").textContent, "쿠팡 주문서 양식");
    assert.ok($("pfDlWrap").hidden);
  });

  await t("기존 도구(발주서 변환기) 탭 상태가 깨지지 않는다", function () {
    assert.strictEqual($("ordModeImport").hidden, false);
    assert.strictEqual($("ordModeSheet").hidden, true);
  });

  console.log("\n■ 대량발주");
  await t("샘플 불러오기 → 표 렌더·건수 요약", function () {
    click($("pfSample"));
    assert.strictEqual($("pfWrap").hidden, false);
    assert.strictEqual($("pfBody").children.length, 2);
    assert.ok($("pfCount").textContent.indexOf("총 2건") !== -1);
    assert.ok($("pfCount").textContent.indexOf("수량 합계") !== -1);
    assert.strictEqual($("pfDlWrap").hidden, false);
    assert.strictEqual($("pfHead").children[0].children[0].textContent, "발주번호");
  });

  await t("[+ 행 추가] → 빈 행이 늘고 '확인 필요'로 표시", function () {
    click($("pfAdd1"));
    assert.strictEqual($("pfBody").children.length, 3);
    assert.ok($("pfCount").textContent.indexOf("확인 필요 1건") !== -1);
  });

  await t("칸을 고치면 발주번호가 다시 매겨진다", function () {
    var tr = $("pfBody").children[2];
    var idx = null;
    Array.prototype.forEach.call($("pfHead").children[0].children, function (th, i) {
      if (th.textContent === "수취인") { idx = i; }
    });
    var td = tr.children[idx];
    td.textContent = "박준호";
    td.dispatchEvent(new win.Event("input", { bubbles: true }));
    var filled = tr.children;
    filled[idx + 3].textContent = "부산 해운대구 1로 2";
    filled[idx + 3].dispatchEvent(new win.Event("input", { bubbles: true }));
    filled[idx + 4].textContent = "청송 꿀사과 5kg";
    filled[idx + 4].dispatchEvent(new win.Event("input", { bubbles: true }));
    assert.ok($("pfBody").children[2].children[0].textContent.indexOf("AF-") === 0);
    assert.ok($("pfCount").textContent.indexOf("입력 완료 3건") !== -1);
  });

  await t("표준 발주서 CSV 다운로드가 예외 없이 동작한다", function () {
    click($("pfDl"));
    click($("pfDl2"));
  });

  await t("카톡 문구 복사가 예외 없이 동작한다", function () {
    click($("pfCopy"));
  });

  await t("행 삭제", function () {
    var btn = $("pfBody").children[0].querySelector("button[data-del]");
    click(btn);
    assert.strictEqual($("pfBody").children.length, 2);
  });

  console.log("\n■ 상품추가 · 마켓 전환");
  await t("모드 전환 → 상품 열 구성", function () {
    click(doc.querySelector('[data-pfmode="product"]'));
    assert.strictEqual(doc.querySelector('[data-pfmode="product"]').classList.contains("is-on"), true);
    var heads = Array.prototype.map.call($("pfHead").children[0].children, function (th) { return th.textContent; });
    assert.ok(heads.indexOf("노출상품명") !== -1, "쿠팡 상품 헤더 없음: " + heads.join(","));
    assert.ok(heads.indexOf("공급가 (관리용)") !== -1);
  });

  await t("상품 샘플 → 2행 + 예상 마진 문구", function () {
    click($("pfSample"));
    assert.strictEqual($("pfBody").children.length, 2);
    assert.strictEqual($("pfBody").children[0].children[0].textContent, "✓");
  });

  await t("마켓을 토스쇼핑으로 바꾸면 안내·헤더가 바뀐다", function () {
    click(doc.querySelector('[data-pf="toss"]'));
    assert.ok($("pfNote").textContent.indexOf("토스쇼핑") !== -1);
    var heads = Array.prototype.map.call($("pfHead").children[0].children, function (th) { return th.textContent; });
    assert.ok(heads.indexOf("상품 관리 코드") !== -1);
  });

  await t("마켓·모드별 표가 따로 보관된다", function () {
    click(doc.querySelector('[data-pf="coupang"]'));
    assert.strictEqual($("pfBody").children.length, 2, "쿠팡 상품 표가 복원되지 않았습니다");
    var heads = Array.prototype.map.call($("pfHead").children[0].children, function (th) { return th.textContent; });
    assert.ok(heads.indexOf("노출상품명") !== -1);

    click(doc.querySelector('[data-pfmode="order"]'));
    assert.strictEqual($("pfBody").children.length, 2, "쿠팡 대량발주 표가 복원되지 않았습니다");
    var orderHeads = Array.prototype.map.call($("pfHead").children[0].children, function (th) { return th.textContent; });
    assert.strictEqual(orderHeads[0], "발주번호");
    assert.ok($("pfBody").children[0].children[0].textContent.indexOf("AF-") === 0);
  });

  console.log("\n■ API 연동 탭");
  await t("API 탭 → 패널 열림, 발주 표는 숨김", function () {
    click(doc.querySelector('[data-pfmode="api"]'));
    assert.strictEqual($("pfApiPane").hidden, false);
    assert.strictEqual($("pfWork").hidden, true);
    assert.strictEqual($("pfApiBadgeTxt").textContent, "미연결");
    assert.ok($("pfApiTitle").textContent.indexOf("쿠팡") !== -1, $("pfApiTitle").textContent);
  });

  await t("마켓별 입력 칸이 바뀐다(쿠팡=3칸, 네이버=2칸)", function () {
    click(doc.querySelector('[data-pf="coupang"]'));
    assert.strictEqual($("pfApiFields").querySelectorAll("input").length, 3);
    click(doc.querySelector('[data-pf="naver"]'));
    assert.strictEqual($("pfApiFields").querySelectorAll("input").length, 2);
    assert.ok($("pfApiIp").textContent.indexOf("아직") !== -1);
  });

  await t("빈 값으로 테스트 → 오류 배지 + 형식 오류 안내", async function () {
    click($("pfApiTest"));
    await tick();
    assert.strictEqual($("pfApiBadgeTxt").textContent, "오류");
    assert.ok($("pfApiLog").textContent.indexOf("입력값을 먼저 확인") !== -1 || $("pfApiLog").textContent.indexOf("입력") !== -1);
  });

  await t("미배포(404) → 오류 배지 + Mock 구조 검증 결과", async function () {
    var inputs = $("pfApiFields").querySelectorAll("input");
    inputs[0].value = "naverClientId123";
    inputs[0].dispatchEvent(new win.Event("input", { bubbles: true }));
    inputs[1].value = "naverSecret12345";
    inputs[1].dispatchEvent(new win.Event("input", { bubbles: true }));

    win.fetch = function () {
      return Promise.resolve({
        status: 404,
        text: function () { return Promise.resolve("<html>not found</html>"); }
      });
    };
    click($("pfApiTest"));
    await tick(80);
    assert.strictEqual($("pfApiBadgeTxt").textContent, "오류");
    var log = $("pfApiLog").textContent;
    assert.ok(log.indexOf("404") !== -1, log);
    assert.ok(log.indexOf("구조 검증(Mock): 통과") !== -1, log);
  });

  await t("네트워크 실패 → 오류 + 미배포 안내", async function () {
    win.fetch = function () { return Promise.reject(new Error("Failed to fetch")); };
    click($("pfApiTest"));
    await tick(80);
    assert.strictEqual($("pfApiBadgeTxt").textContent, "오류");
    assert.ok($("pfApiLog").textContent.indexOf("market-api-proxy") !== -1);
  });

  await t("성공 응답 → '테스트 성공' 배지", async function () {
    win.fetch = function () {
      return Promise.resolve({
        status: 200,
        text: function () {
          return Promise.resolve(JSON.stringify({
            ok: true, market: "naver", mode: "oauth2-client-credentials", httpStatus: 200,
            via: "fixie", latencyMs: 90, tokenIssued: true, expiresIn: 3600,
            message: "네이버 커머스API 토큰 발급에 성공했습니다.",
            checkedAt: "2026-12-17T02:00:00.000Z"
          }));
        }
      });
    };
    click($("pfApiTest"));
    await tick(80);
    assert.strictEqual($("pfApiBadgeTxt").textContent, "테스트 성공");
    assert.ok($("pfApiLog").textContent.indexOf("고정 IP") !== -1);
    assert.strictEqual($("pfApiLog").textContent.indexOf("naverSecret12345"), -1, "키가 로그에 노출됨");
  });

  await t("IP 확인 → 주소 표시(고정 IP 경유)", async function () {
    win.fetch = function () {
      return Promise.resolve({
        status: 200,
        text: function () { return Promise.resolve(JSON.stringify({ ok: true, ip: "203.0.113.7", via: "fixie", fixedIp: true })); }
      });
    };
    click($("pfApiIpBtn"));
    await tick(80);
    assert.ok($("pfApiIp").textContent.indexOf("203.0.113.7") !== -1, $("pfApiIp").textContent);
    assert.ok($("pfApiIpNote").textContent.indexOf("고정 IP") !== -1);
  });

  await t("입력값 지우기 → 배지 미연결·로그 숨김", function () {
    click($("pfApiClear"));
    assert.strictEqual($("pfApiBadgeTxt").textContent, "미연결");
    assert.strictEqual($("pfApiLog").hidden, true);
  });

  await t("키는 어디에도 저장되지 않는다(스토리지 비어 있음)", function () {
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
