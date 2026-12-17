#!/usr/bin/env bash
# 오토프레시 — 전체 검증 (3사 발주칸 · 셀러 3대 기능)
#   NODE_BIN=/path/to/node JSDOM_PATH=/path/to/node_modules/jsdom bash tests/run.sh
set -u
cd "$(dirname "$0")/.." || exit 1
NODE_BIN="${NODE_BIN:-node}"
FAIL=0

echo "=== 1) 문법 검사 ==="
for f in assets/orderdesk.js assets/orderdesk-ui.js assets/market-api.js assets/market-api-ui.js assets/auth.js assets/seller-suite.js assets/seller-suite-ui.js tests/orderdesk.test.js tests/market-api.test.js tests/ui.smoke.test.js tests/seller-suite.test.js tests/seller-suite-ui.test.js; do
  "$NODE_BIN" --check "$f" || { echo "문법 오류: $f"; FAIL=1; }
done
cp supabase/functions/market-api-proxy/index.ts /tmp/market-api-proxy.check.js
"$NODE_BIN" --check /tmp/market-api-proxy.check.js || { echo "문법 오류: supabase/functions/market-api-proxy/index.ts"; FAIL=1; }
[ "$FAIL" = "0" ] && echo "✓ 문법 정상"

echo
echo "=== 2) HTML 구조 ==="
python3 tests/html-check.py || FAIL=1

echo
echo "=== 3) 발주칸 단위 테스트 (3사 × 대량발주/상품추가) ==="
"$NODE_BIN" tests/orderdesk.test.js || FAIL=1

echo
echo "=== 4) API 연동 패널 · 중계 함수 ==="
"$NODE_BIN" tests/market-api.test.js || FAIL=1

echo
echo "=== 5) 화면 동작(jsdom) — 3사 발주칸 ==="
JSDOM_PATH="${JSDOM_PATH:-}" "$NODE_BIN" tests/ui.smoke.test.js || FAIL=1

echo
echo "=== 6) 셀러 3대 기능 엔진 (상품등록·정산판·출고알람) ==="
"$NODE_BIN" tests/seller-suite.test.js || FAIL=1

echo
echo "=== 7) 화면 동작(jsdom) — 셀러 3대 기능 ==="
JSDOM_PATH="${JSDOM_PATH:-}" "$NODE_BIN" tests/seller-suite-ui.test.js || FAIL=1

echo
if [ "$FAIL" = "0" ]; then
  echo "✅ 전체 검증 통과"
else
  echo "❌ 실패한 검증이 있습니다"
fi
exit "$FAIL"
