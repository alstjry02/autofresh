/* 오토프레시 3사 발주칸 — API 연동 패널 · 중계 함수 검증
   실행: node tests/market-api.test.js
   검증 범위: 마켓별 입력 항목/형식 검증 · 요청 생성 · 응답 해석 · 미배포(Mock) 안내 · Edge Function 소스 점검 · 비밀값 미저장 */
"use strict";

var assert = require("assert");
var fs = require("fs");
var path = require("path");
var M = require("../assets/market-api.js");

var ROOT = path.resolve(__dirname, "..");
var pass = 0, fail = 0, failures = [];

function t(name, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; failures.push({ name: name, err: e }); }
}
function group(name) { console.log("\n■ " + name); }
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

var KEY = { coupang: "ABCDEFGH12345678", naver: "abcdefgh12345678", toss: "tosskey12345678" };

var VALID = {
  coupang: { accessKey: "AK-EXAMPLE-1234", secretKey: KEY.coupang, vendorId: "A00012345" },
  naver: { clientId: "naverClientId123", clientSecret: KEY.naver },
  toss: { apiKey: "tossApiKey1234", apiSecret: KEY.toss }
};

/* =====================================================================
   1. 마켓별 입력 항목 정의
   ===================================================================== */
group("마켓별 입력 항목 정의");
t("3개 마켓이 모두 정의되어 있다", function () {
  assert.deepStrictEqual(M.MARKET_KEYS, ["coupang", "naver", "toss"]);
  M.MARKET_KEYS.forEach(function (k) { assert.ok(M.MARKET_FIELDS[k], k + " 정의 없음"); });
});

t("쿠팡 — Access Key / Secret Key / Vendor ID", function () {
  var keys = M.MARKET_FIELDS.coupang.fields.map(function (f) { return f.key; });
  assert.deepStrictEqual(keys, ["accessKey", "secretKey", "vendorId"]);
  assert.strictEqual(M.MARKET_FIELDS.coupang.fields[1].secret, true, "Secret Key는 가려져야 함");
});

t("네이버 — Client ID / Client Secret", function () {
  var keys = M.MARKET_FIELDS.naver.fields.map(function (f) { return f.key; });
  assert.deepStrictEqual(keys, ["clientId", "clientSecret"]);
});

t("토스 — API Key / Secret", function () {
  var keys = M.MARKET_FIELDS.toss.fields.map(function (f) { return f.key; });
  assert.deepStrictEqual(keys, ["apiKey", "apiSecret"]);
});

t("모든 마켓이 고정 IP 안내를 포함한다", function () {
  M.MARKET_KEYS.forEach(function (k) {
    var text = M.MARKET_FIELDS[k].extra.join(" ");
    assert.ok(text.length > 10, k + " 안내문 없음");
  });
  assert.ok(M.MARKET_FIELDS.naver.extra.join(" ").indexOf("고정 IP") !== -1);
});

/* =====================================================================
   2. 입력 형식(구조) 검증
   ===================================================================== */
group("입력 형식 검증 (네트워크 없이)");
M.MARKET_KEYS.forEach(function (k) {
  t(k + " 빈 값이면 필수 항목 오류가 난다", function () {
    var v = M.validateCredentials(k, {});
    assert.strictEqual(v.ok, false);
    assert.strictEqual(v.errors.length, M.MARKET_FIELDS[k].fields.length);
    assert.strictEqual(v.mock.passed, false);
    v.checks.forEach(function (c) { assert.strictEqual(c.ok, false); });
  });

  t(k + " 정상 값이면 통과한다", function () {
    var v = M.validateCredentials(k, VALID[k]);
    assert.strictEqual(v.ok, true, v.errors.join(", "));
    assert.strictEqual(v.mock.passed, true);
    assert.deepStrictEqual(v.checks.map(function (c) { return c.ok; }), v.checks.map(function () { return true; }));
  });
});

t("공백이 들어간 키는 거부한다", function () {
  var v = M.validateCredentials("naver", { clientId: "abc def", clientSecret: KEY.naver });
  assert.strictEqual(v.ok, false);
  assert.ok(v.errors.join(" ").indexOf("공백") !== -1);
});

t("쿠팡 Vendor ID 형식을 검사한다", function () {
  var bad = M.validateCredentials("coupang", { accessKey: "AK1234", secretKey: KEY.coupang, vendorId: "!!" });
  assert.strictEqual(bad.ok, false);
  assert.ok(bad.errors.join(" ").indexOf("Vendor ID") !== -1);
  var good = M.validateCredentials("coupang", { accessKey: "AK1234", secretKey: KEY.coupang, vendorId: "A00012345" });
  assert.strictEqual(good.ok, true);
});

t("너무 짧은 시크릿은 거부한다", function () {
  var v = M.validateCredentials("toss", { apiKey: "tosskey1234", apiSecret: "short" });
  assert.strictEqual(v.ok, false);
});

t("알 수 없는 마켓은 오류로 처리한다", function () {
  var v = M.validateCredentials("gmarket", VALID.naver);
  assert.strictEqual(v.ok, false);
});

/* =====================================================================
   3. 요청 생성
   ===================================================================== */
group("중계 함수 요청 생성");
t("엔드포인트가 market-api-proxy 이다", function () {
  assert.ok(M.ENDPOINT.indexOf("/functions/v1/market-api-proxy") !== -1);
  assert.ok(M.ENDPOINT.indexOf("https://") === 0);
});

t("테스트 요청에 action·market·credentials가 담긴다", function () {
  var req = M.buildRequest("test", "naver", VALID.naver);
  assert.strictEqual(req.init.method, "POST");
  var body = JSON.parse(req.init.body);
  assert.strictEqual(body.action, "test");
  assert.strictEqual(body.market, "naver");
  assert.strictEqual(body.credentials.clientId, VALID.naver.clientId);
});

t("키는 URL(쿼리)로 나가지 않는다", function () {
  var req = M.buildRequest("test", "coupang", VALID.coupang);
  assert.strictEqual(req.url.indexOf("?"), -1, "쿼리스트링에 값이 붙으면 안 됨");
  assert.strictEqual(req.url.indexOf(VALID.coupang.secretKey), -1);
});

t("IP 확인 요청에는 자격증명을 담지 않는다", function () {
  var req = M.buildRequest("check-ip");
  var body = JSON.parse(req.init.body);
  assert.strictEqual(body.action, "check-ip");
  assert.strictEqual(body.credentials, undefined);
});

t("Supabase 게이트웨이용 공개 키 헤더가 있다", function () {
  var req = M.buildRequest("test", "toss", VALID.toss);
  assert.ok(req.init.headers.apikey, "apikey 헤더 없음");
});

/* =====================================================================
   4. 응답 해석 · 미배포 안내
   ===================================================================== */
group("응답 해석 · 상태 배지");
t("성공 응답 → 테스트 성공", function () {
  var d = M.describe({
    ok: true, market: "coupang", httpStatus: 200, via: "fixie", latencyMs: 120,
    message: "쿠팡 OpenAPI 서명 인증 통과", checkedAt: "2026-12-17T02:00:00.000Z"
  }, 200);
  assert.strictEqual(d.state, "ok");
  assert.strictEqual(d.badge, "테스트 성공");
  assert.ok(d.lines.join(" ").indexOf("고정 IP") !== -1);
});

t("실패 응답 → 오류 + 사유·안내", function () {
  var d = M.describe({
    ok: false, code: "missing_credentials", fields: ["secretKey"],
    message: "쿠팡은 Access Key · Secret Key · Vendor ID가 모두 필요합니다.", hint: "WING에서 키를 확인하세요."
  }, 400);
  assert.strictEqual(d.state, "error");
  assert.strictEqual(d.badge, "오류");
  var text = d.lines.join("\n");
  assert.ok(text.indexOf("빠진 항목: secretKey") !== -1);
  assert.ok(text.indexOf("안내:") !== -1);
});

t("토스 구조 검증(주소 미확정) 응답을 그대로 보여준다", function () {
  var d = M.describe({
    ok: false, market: "toss", code: "not_configured",
    message: "토스쇼핑 API 주소가 아직 확정되지 않아 인증 형식 검증만 수행했습니다.",
    mock: { market: "toss", checkedFields: ["apiKey", "apiSecret"], passed: true, note: "실제 호출 보류" }
  }, 502);
  assert.strictEqual(d.state, "error");
  assert.ok(d.lines.join("\n").indexOf("구조 검증(Mock): 통과") !== -1);
});

t("네이버 토큰 성공 시 토큰 값을 노출하지 않는다", function () {
  var d = M.describe({
    ok: true, market: "naver", tokenIssued: true, expiresIn: 3600, tokenType: "Bearer",
    access_token: "SHOULD-NOT-APPEAR", message: "토큰 발급 성공"
  }, 200);
  var text = d.lines.join("\n");
  assert.ok(text.indexOf("토큰 발급: 성공") !== -1);
  assert.strictEqual(text.indexOf("SHOULD-NOT-APPEAR"), -1);
});

t("중계 함수 미배포 → 오류 + Mock 검증 결과", function () {
  var v = M.validateCredentials("naver", VALID.naver);
  var d = M.unreachable("HTTP 404 · 함수 미배포", "naver", v);
  assert.strictEqual(d.state, "error");
  var text = d.lines.join("\n");
  assert.ok(text.indexOf("market-api-proxy") !== -1);
  assert.ok(text.indexOf("구조 검증(Mock): 통과") !== -1);
});

t("키 값은 화면 로그에 남지 않는다", function () {
  var secret = VALID.naver.clientSecret;
  var d = M.describe({ ok: false, message: "실패", detail: "x", mock: { passed: true, note: "" } }, 500);
  assert.strictEqual(d.lines.join("\n").indexOf(secret), -1);
});

t("마스킹은 앞3·뒤2만 남긴다", function () {
  assert.strictEqual(M.maskValue("ABCDEFGH12345678"), "ABC…78");
  assert.strictEqual(M.maskValue("abc"), "a***");
  assert.strictEqual(M.maskValue(""), "");
});

/* =====================================================================
   5. Edge Function 소스 점검
   ===================================================================== */
group("Supabase Edge Function (market-api-proxy)");
var edgePath = path.join(ROOT, "supabase", "functions", "market-api-proxy", "index.ts");
var edge = fs.existsSync(edgePath) ? fs.readFileSync(edgePath, "utf8") : "";

t("함수 소스가 저장소에 있다", function () {
  assert.ok(edge.length > 2000, "index.ts 없음/너무 짧음");
});

t("FIXIE_URL 프록시 경유 구조가 있다", function () {
  assert.ok(edge.indexOf("FIXIE_URL") !== -1);
  assert.ok(edge.indexOf("Deno.createHttpClient") !== -1);
  assert.ok(edge.indexOf('via: "fixie"') !== -1);
  assert.ok(edge.indexOf('via: "direct"') !== -1);
});

t("check-ip · test · token 액션을 지원한다", function () {
  ["check-ip", '"test"', '"token"', "checkIp", "coupangTest", "naverToken", "tossTest"].forEach(function (k) {
    assert.ok(edge.indexOf(k) !== -1, k + " 없음");
  });
});

t("쿠팡 HMAC 서명과 네이버 bcrypt 서명을 계산한다", function () {
  assert.ok(edge.indexOf("HmacSHA256") !== -1);
  assert.ok(edge.indexOf("client_secret_sign") !== -1);
  assert.ok(edge.indexOf("bcryptjs") !== -1);
});

t("키를 저장하거나 로그로 남기지 않는다", function () {
  assert.strictEqual(edge.indexOf("localStorage"), -1);
  assert.strictEqual(edge.indexOf("console.log(credentials"), -1);
  assert.ok(edge.indexOf("mask(") !== -1);
});

t("발급 토큰을 응답 본문에 담지 않는다", function () {
  assert.ok(edge.indexOf("tokenIssued") !== -1);
  assert.strictEqual(/access_token\s*:/.test(edge), false, "access_token 을 그대로 응답에 넣으면 안 됨");
});

t("CORS 오리진을 허용 목록으로 제한한다", function () {
  assert.ok(edge.indexOf("ALLOWED_ORIGINS") !== -1);
  assert.ok(edge.indexOf("corsFor") !== -1);
});

t("토스는 주소 미확정 시 구조 검증만 한다", function () {
  assert.ok(edge.indexOf("TOSS_API_BASE") !== -1);
  assert.ok(edge.indexOf("not_configured") !== -1);
});

t("배포 안내 문서가 함께 있다", function () {
  var readme = path.join(ROOT, "supabase", "functions", "market-api-proxy", "README.md");
  assert.ok(fs.existsSync(readme));
  var text = fs.readFileSync(readme, "utf8");
  assert.ok(text.indexOf("supabase functions deploy market-api-proxy") !== -1);
  assert.ok(text.indexOf("FIXIE_URL") !== -1);
});

/* =====================================================================
   6. 화면 점검
   ===================================================================== */
group("API 패널 화면 점검");
var html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
var ui = fs.readFileSync(path.join(ROOT, "assets", "market-api-ui.js"), "utf8");

t("API 패널 마크업이 있다 (상태 배지·입력폼·IP·로그)", function () {
  ["pfApiPane", "pfApiBadge", "pfApiBadgeTxt", "pfApiFields", "pfApiTest", "pfApiIp", "pfApiIpBtn", "pfApiLog", "pfApiEndpoint"].forEach(function (id) {
    assert.ok(html.indexOf('id="' + id + '"') !== -1, id + " 없음");
  });
});

t("상태 배지 세 가지(미연결·테스트 성공·오류) 문구가 있다", function () {
  assert.ok(ui.indexOf("미연결") !== -1);
  assert.ok(ui.indexOf("테스트 성공") !== -1);
  assert.ok(ui.indexOf("오류") !== -1);
});

t("고정 IP 안내 문구가 화면에 있다", function () {
  var text = html + ui;
  assert.ok(text.indexOf("고정 IP") !== -1);
  assert.ok(text.indexOf("FIXIE_URL") !== -1);
});

t("API 스크립트가 defer로 로드된다", function () {
  assert.ok(html.indexOf('<script src="assets/market-api.js" defer></script>') !== -1);
  assert.ok(html.indexOf('<script src="assets/market-api-ui.js" defer></script>') !== -1);
});

t("브라우저 저장소(localStorage/sessionStorage)에 키를 남기지 않는다", function () {
  assert.strictEqual(ui.indexOf("localStorage"), -1);
  assert.strictEqual(ui.indexOf("sessionStorage"), -1);
  assert.strictEqual(ui.indexOf("document.cookie"), -1);
});

t("API 연동 안내가 2027년 1월 오픈 기준이다", function () {
  assert.ok(html.indexOf("2027년 1월") !== -1);
  var deskUi = fs.readFileSync(path.join(ROOT, "assets", "orderdesk-ui.js"), "utf8");
  assert.ok(deskUi.indexOf("2027년 1월") !== -1);
});

t("키는 전송 전 형식 검증을 먼저 한다", function () {
  assert.ok(ui.indexOf("validateCredentials") !== -1);
});

after();
