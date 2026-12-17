# market-api-proxy — 오토프레시 3사 발주칸 API 중계 함수

쿠팡(WING) · 네이버 스마트스토어 · 토스쇼핑 OpenAPI를 브라우저 대신 서버에서 호출해 주는
Supabase Edge Function입니다. 브라우저는 이 함수만 호출하고, 마켓 키는 함수에서 그대로 쓰고 버립니다(저장 없음).

## 왜 필요한가
- **CORS**: 마켓 OpenAPI는 브라우저 직접 호출을 허용하지 않습니다.
- **고정 IP**: 네이버 커머스API·쿠팡 OpenAPI는 판매자가 등록한 IP에서만 호출을 허용합니다.
  Supabase 함수의 기본 아웃바운드 IP는 고정이 아니므로 `FIXIE_URL` 프록시를 거쳐야 합니다.
- **키 노출**: 브라우저 코드에 키를 넣지 않기 위해 서버에서만 사용합니다.

## 배포 상태 — ✅ 2026-12-17 배포 완료 (v2)
| 항목 | 값 |
| --- | --- |
| 엔드포인트 | `https://pepixaqmchgdjxipbxmd.supabase.co/functions/v1/market-api-proxy` |
| slug / version | `market-api-proxy` / **v2** (2026-12-17 02:58 UTC) |
| verify_jwt | `false` (`--no-verify-jwt`, 발주칸에서 세션 없이 호출) |
| 상태 | `ACTIVE` |
| 런타임 | `supabase-edge-runtime-1.79.1` (Deno 2.1.4 호환) |
| 아웃바운드 IP | `44.243.69.228` (`via: direct`, 고정 아님) |
| FIXIE_URL | **미설정** — 아래 「고정 IP」 참고 |

```bash
# 재배포 (Supabase CLI)
supabase functions deploy market-api-proxy \
  --project-ref pepixaqmchgdjxipbxmd --no-verify-jwt

# 재배포 (CLI 없이 Management API로 배포할 때 — 이번에 쓴 방법)
curl -sS -X POST "https://api.supabase.com/v1/projects/pepixaqmchgdjxipbxmd/functions/deploy?slug=market-api-proxy" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  -F 'metadata={"entrypoint_path":"index.ts","name":"market-api-proxy","verify_jwt":false};type=application/json' \
  -F 'file=@index.ts;type=application/typescript'
```

### 실연결 검증 (2026-12-17, `bash tests/edge-live-test.sh` → 전체 통과)
| # | 검사 | 실제 응답 |
| --- | --- | --- |
| 1 | GET 헬스체크 | `200 {ok:true, service:"market-api-proxy", proxy:"not-set", markets:[coupang,naver,toss]}` |
| 2 | OPTIONS CORS (`Origin: https://autofresh.kr`) | `204`, `access-control-allow-origin: https://autofresh.kr` |
| 3 | `check-ip` | `200 {ok:true, ip:"44.243.69.228", via:"direct", fixedIp:false}` (3회 연속 같은 IP) |
| 4 | 쿠팡 가짜 키 | `httpStatus:401` · `{"code":"ERROR","message":"Specified key is not registered."}` ← **실제 쿠팡 게이트웨이가 응답** (404 아님) |
| 5 | 네이버 가짜 시크릿(`$2a$10$…` 형식) | 서명 통과 → `httpStatus:400` · `{"code":"BadRequest","message":"client_id 항목이 유효하지 않습니다."}` ← **실제 커머스API 도달** |
| 5-1 | 네이버 형식 오류 시크릿 | `code:"invalid_secret_format"` + "`$2a$10$...` 형태의 bcrypt salt 문자열" 안내 |
| 6 | 토스 가짜 키 | `code:"not_configured"` (TOSS_API_BASE 미확정 → 구조 검증만) |
| 7 | 필수 항목 누락 / 없는 마켓 | `400 missing_credentials` / `400 unknown_market` |
| 8 | 없는 메서드 / 깨진 JSON | `405 method_not_allowed` / `400 bad_json` |

## 고정 IP (FIXIE) — 아직 미설정, 경로는 검증됨
- 이 함수는 `FIXIE_URL` 시크릿이 있을 때만 고정 IP로 나갑니다. 지금은 `via: direct`, IP `44.243.69.228`(Supabase 공용 IP, 고정 보장 없음)이라 **네이버·쿠팡의 IP 등록 검증은 통과하지 못합니다.**
- 런타임이 `Deno.createHttpClient({proxy})` 를 **지원함을 임시 진단 함수로 확인**했습니다(프록시 주소로 TCP 연결을 실제로 시도함). 즉 Fixie URL만 넣으면 `via:"fixie"` 로 전환됩니다.
- Fixie 무료 플랜(`tricycle`): **월 500요청 / 100MB, $0** — 테스트·검증용으로는 충분하지만 실운영에는 부족합니다.

```bash
# Fixie 가입 후
supabase secrets set FIXIE_URL='http://USER:PASS@SUBDOMAIN.usefixie.com:80' \
  --project-ref pepixaqmchgdjxipbxmd
# 그 뒤 check-ip 로 via:"fixie" 와 고정 IP 값을 확인해 마켓 IP 등록란에 넣습니다.
```

```bash
# (참고) 원래 CLI 배포 명령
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
- `Deno.createHttpClient` 의 `proxy` 옵션은 **이 런타임(edge-runtime 1.79.1)에서 동작함을 확인했습니다**(2026-12-17 진단). 클라이언트 생성은 성공하고, fetch가 프록시 주소로 실제 TCP 연결을 시도합니다. 연결에 실패하면 코드가 직접 호출로 내려가 `via: "direct"` 로 표시합니다.
- 발주칸 화면은 `apikey` 헤더에 publishable 키(`sb_publishable_…`)를 실어 호출합니다. 이 키는 공개값이며 권한은 게이트웨이 통과용입니다(함수는 `verify_jwt:false`).
