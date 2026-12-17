# market-api-proxy — 오토프레시 3사 발주칸 API 중계 함수

쿠팡(WING) · 네이버 스마트스토어 · 토스쇼핑 OpenAPI를 브라우저 대신 서버에서 호출해 주는
Supabase Edge Function입니다. 브라우저는 이 함수만 호출하고, 마켓 키는 함수에서 그대로 쓰고 버립니다(저장 없음).

## 왜 필요한가
- **CORS**: 마켓 OpenAPI는 브라우저 직접 호출을 허용하지 않습니다.
- **고정 IP**: 네이버 커머스API·쿠팡 OpenAPI는 판매자가 등록한 IP에서만 호출을 허용합니다.
  Supabase 함수의 기본 아웃바운드 IP는 고정이 아니므로 `FIXIE_URL` 프록시를 거쳐야 합니다.
- **키 노출**: 브라우저 코드에 키를 넣지 않기 위해 서버에서만 사용합니다.

## 배포 (2027년 1월 API 정식 오픈 단계)
```bash
# 1) 함수 배포
supabase functions deploy market-api-proxy \
  --project-ref pepixaqmchgdjxipbxmd --no-verify-jwt

# 2) 고정 IP 프록시 시크릿 (Fixie 등)
supabase secrets set FIXIE_URL='http://USER:PASS@country-fixie.fixie.io:80'

# 3) (선택) 브라우저 허용 오리진 · 토스 API 기본 주소
supabase secrets set ALLOWED_ORIGINS='https://autofresh.kr,https://alstjry02.github.io'
supabase secrets set TOSS_API_BASE='https://<토스쇼핑 파트너스 문서의 API 기본 URL>'
```

> `--no-verify-jwt` 로 배포합니다. 로그인 세션과 무관하게 발주칸 화면에서 호출해야 하기 때문입니다.
> 대신 `ALLOWED_ORIGINS` 로 브라우저 오리진을 제한하고, 키는 저장하지 않습니다.

## 호출 방법
```bash
curl -sS -X POST "$SUPABASE_URL/functions/v1/market-api-proxy" \
  -H 'content-type: application/json' \
  -d '{"action":"check-ip"}'

curl -sS -X POST "$SUPABASE_URL/functions/v1/market-api-proxy" \
  -H 'content-type: application/json' \
  -d '{"action":"test","market":"coupang","credentials":{"accessKey":"...","secretKey":"...","vendorId":"A00000001"}}'
```

| action | 설명 | 응답 핵심 |
| --- | --- | --- |
| `check-ip` | 함수의 아웃바운드 IP 확인 (`via: fixie \| direct`) | `ip`, `fixedIp` |
| `test` | 마켓 인증·연결 테스트 | `ok`, `httpStatus`, `via`, `message` |
| `token` | 토큰 발급 테스트 (토큰 값은 응답에 담지 않음) | `tokenIssued`, `expiresIn` |
| `GET` | 헬스체크 | `service`, `proxy`, `version` |

## 마켓별 구현 상태 (2026-12 기준)
| 마켓 | 인증 | 상태 |
| --- | --- | --- |
| 쿠팡 | HMAC-SHA256 (`Authorization: CEA …`) 서명 후 판매자 상품 조회 1건 | 실제 호출 구현 |
| 네이버 | `client_credentials` + `bcrypt(ClientID_Timestamp)` → `client_secret_sign` | 실제 호출 구현 (npm:bcryptjs 사용) |
| 토스쇼핑 | `x-api-key` / `x-api-secret` | `TOSS_API_BASE` 설정 전에는 **구조 검증만**(주소 미확정) |

## 주의
- 이 함수는 **키를 저장하지 않습니다.** 로그에도 마스킹된 값만 남깁니다.
- `FIXIE_URL` 이 없으면 `via: "direct"` 로 응답합니다. 이때 IP는 Supabase 공용 IP이므로
  마켓의 IP 등록 검증을 통과하지 못합니다(401/403). 화면 배지에 그대로 표시됩니다.
- `Deno.createHttpClient` 의 `proxy` 옵션은 런타임 플래그에 따라 동작하지 않을 수 있습니다.
  생성에 실패하면 직접 호출로 내려가고 `via: "direct"` 로 표시됩니다.
