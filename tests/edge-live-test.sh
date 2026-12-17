#!/usr/bin/env bash
# 오토프레시 — 배포된 market-api-proxy 실연결 테스트 (네트워크 필요, node 불필요)
#   bash tests/edge-live-test.sh
# 검증: 헬스체크 · CORS · 아웃바운드 IP · 3사(쿠팡/네이버/토스) 인증 경로 · 오류 응답
# 주의: 시험용 가짜 키만 씁니다. 실제 마켓 키는 넣지 마세요.
set -u
FN="${FN:-https://pepixaqmchgdjxipbxmd.supabase.co/functions/v1/market-api-proxy}"
ORIGIN="${ORIGIN:-https://autofresh.kr}"
KEY="${PUBLISHABLE_KEY:-sb_publishable_gEpu0PTS3_kyOE_vhHXBlw_ysKr7lay}"
FAIL=0

say() { printf "\n\033[1m%s\033[0m\n" "$1"; }
ck() { # ck "설명" "기대조건(파이썬 식, d=응답)" "HTTP" "본문"
  local name="$1" cond="$2" code="$3" body="$4"
  if printf '%s' "$body" | python3 -c "import json,sys; d=json.load(sys.stdin); import sys as s; s.exit(0 if ($cond) else 1)" 2>/dev/null; then
    echo "  ✓ $name"
  else
    echo "  ✗ $name (HTTP $code)"
    printf '%s' "$body" | head -c 300 | sed 's/^/     /'
    echo
    FAIL=1
  fi
}
post() { curl -sS -m 60 -o /tmp/elt.json -w "%{http_code}" -X POST "$FN" \
  -H 'content-type: application/json' -H "apikey: $KEY" -H "origin: $ORIGIN" -d "$1"; }

say "1) 헬스체크 (GET)"
code=$(curl -sS -m 30 -o /tmp/elt.json -w "%{http_code}" "$FN"); body=$(cat /tmp/elt.json)
ck "service=market-api-proxy, ok=true" "d['ok'] and d['service']=='market-api-proxy'" "$code" "$body"
echo "     proxy: $(printf '%s' "$body" | python3 -c "import json,sys; print(json.load(sys.stdin).get('proxy'))" 2>/dev/null)"

say "2) CORS 프리플라이트 (OPTIONS, Origin=$ORIGIN)"
acao=$(curl -sS -m 30 -D - -o /dev/null -X OPTIONS "$FN" -H "Origin: $ORIGIN" \
  -H "Access-Control-Request-Method: POST" | tr -d '\r' | awk 'tolower($1)=="access-control-allow-origin:"{print $2}')
if [ "$acao" = "$ORIGIN" ]; then echo "  ✓ allow-origin = $ORIGIN"; else echo "  ✗ allow-origin = ${acao:-없음}"; FAIL=1; fi

say "3) 아웃바운드 IP (action=check-ip)"
code=$(post '{"action":"check-ip"}'); body=$(cat /tmp/elt.json)
ck "ok=true, ip 있음" "d['ok'] and len(d.get('ip',''))>6" "$code" "$body"
echo "     ip=$(printf '%s' "$body" | python3 -c "import json,sys;print(json.load(sys.stdin).get('ip'))" 2>/dev/null) via=$(printf '%s' "$body" | python3 -c "import json,sys;print(json.load(sys.stdin).get('via'))" 2>/dev/null)"

say "4) 쿠팡 — 가짜 키로 실제 OpenAPI 호출"
code=$(post '{"action":"test","market":"coupang","credentials":{"accessKey":"TESTAK1234","secretKey":"TESTSK5678","vendorId":"A00000001"}}'); body=$(cat /tmp/elt.json)
ck "중계 함수가 실제 쿠팡 응답(401/403)을 받아옴 (404 아님)" "d.get('httpStatus') in (401,403) and d.get('mode')=='hmac-signed-call'" "$code" "$body"

say "5) 네이버 — bcrypt 서명 후 실제 커머스API 호출"
code=$(post '{"action":"token","market":"naver","credentials":{"clientId":"aaaabbbbcccc","clientSecret":"$2a$10$abcdefghijklmnopqrstuv"}}'); body=$(cat /tmp/elt.json)
ck "서명 통과 → 네이버가 client_id 오류로 응답(4xx)" "d.get('httpStatus') in (400,401) and d.get('mode')=='oauth2-client-credentials'" "$code" "$body"
code=$(post '{"action":"test","market":"naver","credentials":{"clientId":"abc","clientSecret":"not-a-bcrypt-salt"}}'); body=$(cat /tmp/elt.json)
ck "잘못된 시크릿은 invalid_secret_format" "d.get('code')=='invalid_secret_format'" "$code" "$body"

say "6) 토스 — API 기본 주소 미확정이면 구조 검증(not_configured)"
code=$(post '{"action":"test","market":"toss","credentials":{"apiKey":"test_api_key","apiSecret":"test_api_secret"}}'); body=$(cat /tmp/elt.json)
ck "not_configured 또는 실제 호출 결과" "d.get('code')=='not_configured' or 'httpStatus' in d" "$code" "$body"

say "7) 오류 처리"
code=$(post '{"action":"test","market":"coupang","credentials":{"accessKey":"only"}}'); body=$(cat /tmp/elt.json)
ck "필수 항목 누락 → missing_credentials(HTTP 400)" "d.get('code')=='missing_credentials' and '$code'=='400'" "$code" "$body"
code=$(post '{"action":"test","market":"shopee"}'); body=$(cat /tmp/elt.json)
ck "없는 마켓 → unknown_market(HTTP 400)" "d.get('code')=='unknown_market' and '$code'=='400'" "$code" "$body"

printf "\n──────────────────────────────\n"
if [ "$FAIL" = "0" ]; then echo "✅ 실연결 테스트 전체 통과"; else echo "❌ 실패한 검사가 있습니다"; fi
exit "$FAIL"
