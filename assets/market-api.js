/* 오토프레시 AutoFresh — 3사 발주칸 API 연동 패널의 순수 로직
   마켓별 입력 항목 정의 · 입력 형식(구조) 검증 · 중계 함수 요청 생성 · 응답 해석
   브라우저에서는 window.AFMarketAPI, Node 테스트에서는 module.exports 로 같은 객체를 씁니다.
   ※ 키는 어디에도 저장하지 않습니다. 이 파일은 값을 보관·전송·기록하지 않고 형식만 검사합니다. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module && module.exports) { module.exports = api; }
  if (root) { root.AFMarketAPI = api; }
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : this), function () {
  "use strict";

  var SUPABASE_URL = "https://pepixaqmchgdjxipbxmd.supabase.co";
  var ENDPOINT = SUPABASE_URL + "/functions/v1/market-api-proxy";
  /* Supabase 게이트웨이가 요구하는 공개(publishable) 키. auth.js 와 같은 값이며 비밀값이 아닙니다. */
  var PUBLISHABLE_KEY = "sb_publishable_gEpu0PTS3_kyOE_vhHXBlw_ysKr7lay";

  var MARKET_FIELDS = {
    coupang: {
      name: "쿠팡",
      full: "쿠팡 Wing OpenAPI",
      fields: [
        { key: "accessKey", label: "Access Key", ph: "WING > 판매자 정보 > API 키", required: true },
        { key: "secretKey", label: "Secret Key", ph: "시크릿 키 (화면에 표시되지 않습니다)", required: true, secret: true },
        { key: "vendorId", label: "Vendor ID (업체코드)", ph: "예: A00012345", required: true }
      ],
      extra: [
        "쿠팡은 HMAC-SHA256 서명(access-key + signed-date + signature)으로 호출합니다. 이 발주칸이 중계 함수에서 서명을 대신 만듭니다.",
        "쿠팡 OpenAPI는 <b>WING > 판매자 정보 > API 사용 신청</b>을 먼저 승인받아야 키가 발급됩니다."
      ]
    },
    naver: {
      name: "네이버 스마트스토어",
      full: "네이버 커머스API",
      fields: [
        { key: "clientId", label: "Client ID", ph: "커머스API센터에서 발급", required: true },
        { key: "clientSecret", label: "Client Secret", ph: "시크릿 (화면에 표시되지 않습니다)", required: true, secret: true }
      ],
      extra: [
        "네이버 커머스API는 <b>등록한 고정 IP에서만</b> 호출이 허용됩니다. 아래 ‘IP 확인’으로 나온 주소를 커머스API센터 → API 신청 → IP 등록에 넣으세요.",
        "토큰 발급에는 bcrypt 서명(client_secret_sign)이 필요합니다. 중계 함수가 대신 계산합니다."
      ]
    },
    toss: {
      name: "토스쇼핑",
      full: "토스쇼핑 파트너스 API",
      fields: [
        { key: "apiKey", label: "API Key", ph: "토스쇼핑 파트너스에서 발급", required: true },
        { key: "apiSecret", label: "Secret Key", ph: "시크릿 (화면에 표시되지 않습니다)", required: true, secret: true }
      ],
      extra: [
        "토스쇼핑 OpenAPI 기본 주소는 파트너스 문서에서 확정된 뒤 서버 환경변수(<code>TOSS_API_BASE</code>)에 넣습니다. 그전까지는 <b>구조 검증</b> 결과만 돌려드립니다.",
        "주문·송장 업로드는 xlsx만 지원하므로, 이 발주칸의 CSV를 엑셀에서 xlsx로 저장해 올리세요."
      ]
    }
  };

  var MARKET_KEYS = ["coupang", "naver", "toss"];

  function maskValue(v) {
    var s = String(v == null ? "" : v);
    if (!s) { return ""; }
    if (s.length <= 6) { return s.slice(0, 1) + "***"; }
    return s.slice(0, 3) + "…" + s.slice(-2);
  }

  function trims(v) { return String(v == null ? "" : v).trim(); }

  /* 입력 형식(구조) 검증 — 네트워크 없이도 항상 돌려줄 수 있는 결과입니다. */
  function validateCredentials(market, values) {
    var conf = MARKET_FIELDS[market];
    var out = { ok: true, errors: [], checks: [], market: market };
    if (!conf) {
      out.ok = false;
      out.errors.push("알 수 없는 마켓입니다: " + market);
      return out;
    }
    var v = values || {};

    conf.fields.forEach(function (f) {
      var raw = trims(v[f.key]);
      var check = { key: f.key, label: f.label, ok: true, note: "" };
      if (!raw) {
        check.ok = false;
        check.note = "입력 없음";
        out.errors.push(f.label + "을(를) 입력해 주세요.");
      } else if (/\s/.test(raw)) {
        check.ok = false;
        check.note = "공백이 들어 있습니다";
        out.errors.push(f.label + "에 공백이 들어 있습니다.");
      } else if (!f.secret && raw.length < 4) {
        check.ok = false;
        check.note = "너무 짧습니다";
        out.errors.push(f.label + " 형식을 확인해 주세요.");
      } else if (f.secret && raw.length < 8) {
        check.ok = false;
        check.note = "8자 미만";
        out.errors.push(f.label + " 형식을 확인해 주세요(8자 이상).");
      } else if (f.key === "vendorId" && !/^[A-Za-z0-9-]{5,20}$/.test(raw)) {
        check.ok = false;
        check.note = "영문·숫자 5~20자";
        out.errors.push("Vendor ID는 영문·숫자 5~20자(예: A00012345)입니다.");
      } else {
        check.note = "형식 통과";
      }
      out.checks.push(check);
    });

    out.ok = out.errors.length === 0;
    out.mock = {
      market: market,
      checkedFields: conf.fields.map(function (f) { return f.key; }),
      passed: out.ok,
      note: out.ok ? "입력 형식 검증을 통과했습니다." : "입력 형식 검증에서 " + out.errors.length + "건이 걸렸습니다."
    };
    return out;
  }

  function buildRequest(action, market, values) {
    var body = { action: action };
    if (action !== "check-ip") {
      body.market = market;
      body.credentials = values || {};
    }
    return {
      url: ENDPOINT,
      init: {
        method: "POST",
        headers: {
          "content-type": "application/json",
          apikey: PUBLISHABLE_KEY
        },
        body: JSON.stringify(body)
      }
    };
  }

  /* 중계 함수 응답 → 화면 배지 + 로그 */
  function describe(result, httpStatus) {
    var out = { state: "error", badge: "오류", lines: [] };
    if (!result || typeof result !== "object") {
      out.lines.push("응답 본문을 해석하지 못했습니다. (HTTP " + (httpStatus || "?") + ")");
      return out;
    }
    var ok = result.ok === true;
    out.state = ok ? "ok" : "error";
    out.badge = ok ? "테스트 성공" : "오류";

    if (result.message) { out.lines.push(result.message); }
    if (result.code) { out.lines.push("code: " + result.code); }
    if (result.httpStatus) { out.lines.push("마켓 응답 HTTP: " + result.httpStatus); }
    if (result.via) { out.lines.push("경유: " + (result.via === "fixie" ? "고정 IP 프록시(FIXIE)" : "직접 호출(프록시 미경유)")); }
    if (result.latencyMs != null) { out.lines.push("소요: " + result.latencyMs + "ms"); }
    if (result.expiresIn) { out.lines.push("토큰 만료: " + result.expiresIn + "초"); }
    if (result.tokenIssued) { out.lines.push("토큰 발급: 성공 (값은 보안상 표시하지 않습니다)"); }
    if (result.fields && result.fields.length) { out.lines.push("빠진 항목: " + result.fields.join(", ")); }
    if (result.detail) { out.lines.push("상세: " + String(result.detail).slice(0, 240)); }
    if (result.hint) { out.lines.push("안내: " + result.hint); }
    if (result.mock && result.mock.passed !== undefined) {
      out.lines.push("구조 검증(Mock): " + (result.mock.passed ? "통과" : "실패") + " — " + (result.mock.note || ""));
    }
    out.lines.push("확인 시각: " + (result.checkedAt || new Date().toISOString()));
    return out;
  }

  /* 중계 함수에 닿지 못했을 때(미배포 · 오프라인) 화면에 남길 결과 */
  function unreachable(reason, market, validation) {
    var lines = [
      "market-api-proxy 중계 함수에 연결하지 못했습니다: " + reason,
      "→ 아직 배포되지 않았거나, 네트워크에서 차단되었을 수 있습니다. (배포: supabase functions deploy market-api-proxy)"
    ];
    if (validation) {
      lines.push("구조 검증(Mock): " + (validation.ok ? "통과" : "실패") + " — " + (validation.mock ? validation.mock.note : ""));
      (validation.errors || []).forEach(function (e) { lines.push("· " + e); });
    }
    lines.push("확인 시각: " + new Date().toISOString());
    return { state: "error", badge: "오류", lines: lines };
  }

  return {
    SUPABASE_URL: SUPABASE_URL,
    ENDPOINT: ENDPOINT,
    PAYLOAD_LIMIT_HINT: "키는 저장하지 않습니다",
    MARKET_FIELDS: MARKET_FIELDS,
    MARKET_KEYS: MARKET_KEYS,
    maskValue: maskValue,
    validateCredentials: validateCredentials,
    buildRequest: buildRequest,
    describe: describe,
    unreachable: unreachable
  };
});
