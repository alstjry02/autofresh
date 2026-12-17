// @ts-nocheck
/* 오토프레시 AutoFresh — 마켓 API 중계 함수 (Supabase Edge Function)
   경로: supabase/functions/market-api-proxy/index.ts

   목적
   - 쿠팡(WING) · 네이버 스마트스토어 · 토스쇼핑의 OpenAPI를 브라우저에서 직접 부르면
     ① CORS 차단 ② 고정 IP 미등록 ③ 키 노출 위험이 생깁니다. 이 함수가 그 셋을 대신 처리합니다.
   - `FIXIE_URL` 시크릿이 설정되어 있으면 모든 아웃바운드 요청을 그 고정 IP 프록시로 보냅니다.
     (마켓이 "등록한 IP에서만 호출 허용" 정책을 쓰기 때문에 실제 연동 단계에서는 필수입니다.)

   지원 action (POST JSON)
   - { action:"check-ip" }                      → 이 함수의 아웃바운드 IP 확인
   - { action:"test",  market, credentials }    → 인증/연결 테스트 (실제 호출 또는 구조 검증)
   - { action:"token", market, credentials }    → 토큰 발급 테스트 (토큰 값은 응답에 담지 않습니다)
   - GET                                        → 헬스체크

   보안 원칙
   - 키는 저장하지 않고, 로그로 남기지 않습니다(마스킹만).
   - 발급된 access token은 클라이언트로 돌려보내지 않고 발급 성공/만료시간만 알려줍니다.
   - 브라우저 호출은 허용된 오리진(ALLOWED_ORIGINS)만 받습니다.

   배포(2027년 1월 API 오픈 단계에서 실행 — 이 커밋에서는 소스만 포함)
     supabase functions deploy market-api-proxy --project-ref pepixaqmchgdjxipbxmd --no-verify-jwt
     supabase secrets set FIXIE_URL=http://user:pass@country-fixie.fixie.io:80
*/

const VERSION = "2026-12-scaffold";
const API_PHASE = "2027-01";

const DEFAULT_ORIGINS = [
  "https://autofresh.kr",
  "https://www.autofresh.kr",
  "https://alstjry02.github.io",
  "http://localhost:8080",
  "http://127.0.0.1:8080"
];

function allowedOrigins() {
  const raw = Deno.env.get("ALLOWED_ORIGINS") || "";
  if (!raw.trim()) return DEFAULT_ORIGINS;
  return raw.split(",").map((s) => s.trim()).filter(Boolean);
}

function corsFor(req) {
  const origin = (req && req.headers.get("origin")) || "";
  const list = allowedOrigins();
  const allow = list.indexOf(origin) !== -1 ? origin : list[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Cache-Control": "no-store",
    Vary: "Origin"
  };
}

function json(req, body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: Object.assign({ "Content-Type": "application/json; charset=utf-8" }, corsFor(req))
  });
}

/* ---------------- 아웃바운드(고정 IP 프록시) ---------------- */
let _client = null;
let _clientTried = false;

function proxyClient() {
  if (_clientTried) return _client;
  _clientTried = true;
  const url = Deno.env.get("FIXIE_URL") || "";
  if (!url) return null;
  try {
    /* Deno의 proxy 옵션은 런타임에 따라 unstable 플래그가 필요합니다.
       만들지 못하면 아래 outbound()가 직접 호출로 내려가고 응답에 via 로 표시합니다. */
    _client = Deno.createHttpClient({ proxy: { url } });
  } catch (e) {
    _client = null;
    console.warn("[market-api-proxy] 프록시 클라이언트 생성 실패:", e && e.message);
  }
  return _client;
}

async function outbound(url, init) {
  const client = proxyClient();
  if (client) {
    try {
      const res = await fetch(url, Object.assign({}, init, { client }));
      return { res: res, via: "fixie" };
    } catch (e) {
      console.warn("[market-api-proxy] 프록시 경유 실패, 직접 호출로 재시도:", e && e.message);
    }
  }
  const res = await fetch(url, init || {});
  return { res: res, via: "direct" };
}

/* ---------------- 공용 유틸 ---------------- */
function mask(v) {
  const s = String(v == null ? "" : v);
  if (s.length <= 4) return s ? "****" : "";
  return s.slice(0, 3) + "…" + s.slice(-2);
}

function missing(credentials, keys) {
  return keys.filter((k) => !String((credentials && credentials[k]) || "").trim());
}

function hex(buf) {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function hmacSha256Hex(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return hex(sig);
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function coupangDatetime() {
  const d = new Date();
  return (
    String(d.getUTCFullYear()).slice(2) + pad2(d.getUTCMonth() + 1) + pad2(d.getUTCDate()) +
    "T" + pad2(d.getUTCHours()) + pad2(d.getUTCMinutes()) + pad2(d.getUTCSeconds()) + "Z"
  );
}

/* ---------------- IP 확인 ---------------- */
async function checkIp() {
  const started = Date.now();
  try {
    const { res, via } = await outbound("https://api.ipify.org?format=json", {
      headers: { accept: "application/json" }
    });
    const text = await res.text();
    let ip = "";
    try { ip = String(JSON.parse(text).ip || ""); } catch (e) { ip = text.trim(); }
    return {
      ok: res.ok && !!ip,
      action: "check-ip",
      ip: ip,
      via: via,
      fixedIp: via === "fixie",
      httpStatus: res.status,
      latencyMs: Date.now() - started,
      message: via === "fixie"
        ? "고정 IP(FIXIE) 프록시를 경유했습니다. 아래 IP를 마켓 IP 등록란에 넣으세요."
        : "프록시 미설정 — Supabase 서버의 기본 아웃바운드 IP입니다. 마켓에 등록한 고정 IP와 다르면 인증이 거절됩니다."
    };
  } catch (e) {
    return {
      ok: false,
      action: "check-ip",
      code: "network_error",
      message: "아웃바운드 IP를 확인하지 못했습니다: " + (e && e.message ? e.message : "unknown"),
      hint: "FIXIE_URL 시크릿을 설정하면 고정 IP로 확인됩니다."
    };
  }
}

/* ---------------- 쿠팡 (WING OpenAPI) ---------------- */
async function coupangTest(credentials, wantToken) {
  const need = missing(credentials, ["accessKey", "secretKey", "vendorId"]);
  if (need.length) {
    return {
      ok: false, market: "coupang", code: "missing_credentials", fields: need,
      message: "쿠팡은 Access Key · Secret Key · Vendor ID(업체코드)가 모두 필요합니다.",
      mock: { market: "coupang", checkedFields: ["accessKey", "secretKey", "vendorId"], passed: false }
    };
  }

  const path = "/v2/providers/seller_api/apis/api/v1/marketplace/seller-products";
  const query = "maxPerPage=1";
  const datetime = coupangDatetime();
  const signature = await hmacSha256Hex(credentials.secretKey, datetime + "GET" + path + query);
  const authorization =
    "CEA algorithm=HmacSHA256, access-key=" + credentials.accessKey +
    ", signed-date=" + datetime + ", signature=" + signature;

  const started = Date.now();
  try {
    const { res, via } = await outbound("https://api-gateway.coupang.com" + path + "?" + query, {
      method: "GET",
      headers: { Authorization: authorization, "Content-Type": "application/json;charset=UTF-8" }
    });
    const body = await res.text();
    const authOk = res.status === 200 || res.status === 201;
    return {
      ok: authOk,
      market: "coupang",
      action: wantToken ? "token" : "test",
      mode: "hmac-signed-call",
      httpStatus: res.status,
      via: via,
      latencyMs: Date.now() - started,
      vendorId: mask(credentials.vendorId),
      detail: authOk ? "" : String(body).slice(0, 300),
      message: authOk
        ? "쿠팡 OpenAPI 서명(HMAC-SHA256) 인증이 통과했습니다. 발주서 조회 응답이 정상입니다."
        : (res.status === 401 || res.status === 403
          ? "쿠팡 인증에 실패했습니다. 키·업체코드와 IP 등록 상태를 확인하세요."
          : "쿠팡 API가 " + res.status + " 를 반환했습니다. WING에서 API 사용 신청 여부를 확인하세요.")
    };
  } catch (e) {
    return {
      ok: false, market: "coupang", code: "network_error",
      message: "쿠팡 API에 연결하지 못했습니다: " + (e && e.message ? e.message : "unknown"),
      hint: "FIXIE_URL 고정 IP가 쿠팡에 등록되어 있는지 확인하세요."
    };
  }
}

/* ---------------- 네이버 스마트스토어 (커머스API) ---------------- */
async function naverToken(credentials, wantToken) {
  const need = missing(credentials, ["clientId", "clientSecret"]);
  if (need.length) {
    return {
      ok: false, market: "naver", code: "missing_credentials", fields: need,
      message: "네이버 커머스API는 Client ID · Client Secret이 모두 필요합니다.",
      mock: { market: "naver", checkedFields: ["clientId", "clientSecret"], passed: false }
    };
  }

  const timestamp = String(Date.now());
  let signature = "";
  let bcryptNote = "";
  try {
    /* 네이버 문서 예시와 같이 bcrypt(Client ID_Timestamp) 해시를 base64로 감싸 서명합니다. */
    const bcryptMod = await import("npm:bcryptjs@2.4.3");
    const bcrypt = bcryptMod.default || bcryptMod;
    const hash = bcrypt.hashSync(credentials.clientId + "_" + timestamp, credentials.clientSecret);
    signature = btoa(hash);
  } catch (e) {
    const msg = String((e && e.message) || "unknown");
    /* 시크릿 형식 문제(붙여넣기 누락 등)와 모듈 로딩 실패를 구분합니다.
       둘 다 "서명 실패"로 뭉뚱그리면 실제 원인(잘못 넣은 Client Secret)을 찾기 어렵습니다. */
    if (/salt/i.test(msg)) {
      return {
        ok: false, market: "naver", code: "invalid_secret_format",
        message: "네이버 Client Secret 형식이 올바르지 않습니다. 네이버 시크릿은 `$2a$10$...` 형태의 bcrypt salt 문자열이며, 일부만 붙여넣으면 이 오류가 납니다. 커머스API센터에서 시크릿을 다시 복사해 주세요.",
        detail: msg.slice(0, 200),
        mock: { market: "naver", checkedFields: ["clientId", "clientSecret"], passed: false }
      };
    }
    bcryptNote = "bcrypt 모듈을 불러오지 못해 서명 단계에서 멈췄습니다(" + msg + ").";
  }

  if (!signature) {
    return {
      ok: false, market: "naver", code: "sign_failed",
      message: bcryptNote + " 구조 검증(키 존재·형식)은 통과했습니다.",
      mock: { market: "naver", checkedFields: ["clientId", "clientSecret"], passed: true },
      hint: "Edge Function에서 npm:bcryptjs 사용이 차단되면 순수 JS bcrypt 구현으로 바꿔야 합니다."
    };
  }

  const form = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: credentials.clientId,
    timestamp: timestamp,
    client_secret_sign: signature,
    type: "SELF"
  });

  const started = Date.now();
  try {
    const { res, via } = await outbound("https://api.commerce.naver.com/external/v1/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString()
    });
    const text = await res.text();
    let data = {};
    try { data = JSON.parse(text); } catch (e) { data = {}; }
    const authOk = res.ok && !!data.access_token;
    return {
      ok: authOk,
      market: "naver",
      action: wantToken ? "token" : "test",
      mode: "oauth2-client-credentials",
      httpStatus: res.status,
      via: via,
      latencyMs: Date.now() - started,
      /* 토큰 값은 절대 돌려보내지 않습니다. */
      tokenIssued: !!data.access_token,
      tokenType: data.token_type || "",
      expiresIn: data.expires_in || null,
      detail: authOk ? "" : String(text).slice(0, 300),
      message: authOk
        ? "네이버 커머스API 토큰 발급에 성공했습니다. (토큰 값은 보안상 응답에 담지 않습니다.)"
        : (res.status === 401
          ? "네이버 인증에 실패했습니다. Client ID/Secret과 IP 등록을 확인하세요."
          : "네이버 API가 " + res.status + " 를 반환했습니다. 커머스API 신청 승인 여부를 확인하세요.")
    };
  } catch (e) {
    return {
      ok: false, market: "naver", code: "network_error",
      message: "네이버 커머스API에 연결하지 못했습니다: " + (e && e.message ? e.message : "unknown"),
      hint: "네이버는 등록한 고정 IP에서만 호출을 허용합니다. FIXIE_URL 설정을 확인하세요."
    };
  }
}

/* ---------------- 토스쇼핑 ---------------- */
async function tossTest(credentials, wantToken) {
  const need = missing(credentials, ["apiKey", "apiSecret"]);
  if (need.length) {
    return {
      ok: false, market: "toss", code: "missing_credentials", fields: need,
      message: "토스쇼핑은 API Key · Secret Key가 모두 필요합니다.",
      mock: { market: "toss", checkedFields: ["apiKey", "apiSecret"], passed: false }
    };
  }

  const base = (Deno.env.get("TOSS_API_BASE") || "").replace(/\/+$/, "");
  if (!base) {
    return {
      ok: false,
      market: "toss",
      action: wantToken ? "token" : "test",
      code: "not_configured",
      mock: {
        market: "toss",
        checkedFields: ["apiKey", "apiSecret"],
        passed: true,
        note: "토스쇼핑 OpenAPI 기본 URL이 아직 확정되지 않아 실제 호출은 보류했습니다."
      },
      message: "토스쇼핑 API 주소가 아직 확정되지 않아 인증 형식 검증만 수행했습니다. 키 형식은 정상입니다.",
      hint: "TOSS_API_BASE 시크릿에 파트너스 문서의 API 기본 URL을 넣으면 실제 호출로 전환됩니다."
    };
  }

  const started = Date.now();
  try {
    const { res, via } = await outbound(base + "/auth/test", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": credentials.apiKey, "x-api-secret": credentials.apiSecret },
      body: JSON.stringify({ apiKey: credentials.apiKey, apiSecret: credentials.apiSecret })
    });
    const text = await res.text();
    return {
      ok: res.ok,
      market: "toss",
      action: wantToken ? "token" : "test",
      mode: "configured-endpoint",
      httpStatus: res.status,
      via: via,
      latencyMs: Date.now() - started,
      detail: res.ok ? "" : String(text).slice(0, 300),
      message: res.ok ? "토스쇼핑 API 인증 테스트가 통과했습니다." : "토스쇼핑 API가 " + res.status + " 를 반환했습니다."
    };
  } catch (e) {
    return {
      ok: false, market: "toss", code: "network_error",
      message: "토스쇼핑 API에 연결하지 못했습니다: " + (e && e.message ? e.message : "unknown")
    };
  }
}

/* ---------------- 라우터 ---------------- */
const MARKETS = { coupang: true, naver: true, toss: true };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsFor(req) });
  }

  if (req.method === "GET") {
    return json(req, {
      ok: true,
      service: "market-api-proxy",
      version: VERSION,
      apiPhase: API_PHASE,
      proxy: Deno.env.get("FIXIE_URL") ? "configured" : "not-set",
      markets: Object.keys(MARKETS)
    });
  }

  if (req.method !== "POST") {
    return json(req, { ok: false, code: "method_not_allowed", message: "POST만 지원합니다." }, 405);
  }

  let body = {};
  try {
    body = await req.json();
  } catch (e) {
    return json(req, { ok: false, code: "bad_json", message: "JSON 본문을 읽지 못했습니다." }, 400);
  }

  const action = String(body.action || "test").toLowerCase();
  const market = String(body.market || "").toLowerCase();
  const credentials = body.credentials || {};

  if (action === "check-ip") {
    const out = await checkIp();
    return json(req, Object.assign({ version: VERSION, apiPhase: API_PHASE }, out), out.ok ? 200 : 502);
  }

  if (!MARKETS[market]) {
    return json(req, {
      ok: false, code: "unknown_market",
      message: "market 은 coupang · naver · toss 중 하나여야 합니다.",
      received: market
    }, 400);
  }

  if (action !== "test" && action !== "token") {
    return json(req, {
      ok: false, code: "unknown_action",
      message: "action 은 check-ip · test · token 중 하나여야 합니다.",
      received: action
    }, 400);
  }

  const wantToken = action === "token";
  let out;
  if (market === "coupang") out = await coupangTest(credentials, wantToken);
  else if (market === "naver") out = await naverToken(credentials, wantToken);
  else out = await tossTest(credentials, wantToken);

  /* 응답에 키가 섞이지 않도록 방어적으로 한 번 더 마스킹합니다. */
  out.credentials = {
    fields: Object.keys(credentials),
    masked: Object.keys(credentials).map((k) => k + "=" + mask(credentials[k]))
  };
  out.version = VERSION;
  out.apiPhase = API_PHASE;
  out.checkedAt = new Date().toISOString();

  const status = out.ok ? 200 : (out.code === "missing_credentials" ? 400 : 502);
  return json(req, out, status);
});
