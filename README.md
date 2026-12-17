# 오토프레시 AutoFresh — B2B 산지직송 자동발주 포털

`https://autofresh.kr` (GitHub Pages · CNAME).

## 구성
| 경로 | 설명 |
| --- | --- |
| `index.html` | 전 페이지(마케팅 · 발주서/송장 변환기 · 수익 계산기 2종 · CS 자동 응대 · **3사 전용 발주칸** · FAQ) |
| `assets/auth.js` | Supabase 회원가입/로그인 · 마이페이지 · 마스터 관리자 대시보드 · 도구 잠금 |
| `assets/orderdesk.js` | 3사 발주칸 엔진 — 마켓 열 정의 · CSV 양식 생성 · 파싱(UTF-8/EUC-KR) · 표준 발주서/마켓 업로드 CSV |
| `assets/orderdesk-ui.js` | 3사 발주칸 화면 연결(마켓 탭 · 모드 탭 · 편집 시트) |
| `assets/market-api.js` | API 연동 패널 로직 — 마켓별 입력 항목 · 형식 검증 · 중계 함수 요청/응답 해석 |
| `assets/market-api-ui.js` | API 연동 패널 화면 연결(키 입력 · 연결 테스트 · 상태 배지 · IP 확인) |
| `supabase/functions/market-api-proxy/` | 마켓 OpenAPI 중계 Edge Function(쿠팡 HMAC · 네이버 OAuth · 토스) |

## 3사 전용 발주칸
로그인한 회원만 사용할 수 있습니다(비로그인은 기존과 동일하게 잠금).

1. **마켓** — 쿠팡(Wing) · 네이버 스마트스토어 · 토스쇼핑(파트너스)
2. **대량발주** — 마켓 주문서 열 구조 CSV 양식 → 업로드/붙여넣기 → 표 편집 → 오토프레시 표준 발주서 CSV · 마켓 주문 참조 CSV · 카카오톡 문구
3. **상품추가** — 마켓 상품 일괄등록 열 구조 CSV 양식 → 업로드 → 표 편집 → 마켓 업로드용 CSV
4. **API 연동** — 마켓별 키 입력 · 연결 테스트(상태 배지) · 고정 IP 확인 · 미배포 시 Mock 구조 검증

> 마켓 양식은 판매자센터 개편 때 열 이름이 바뀝니다. 업로드 전 마켓에서 받은 최신 양식과 열 이름을 대조하세요.
> 실시간 API 자동 연동은 2027년 1월 정식 오픈 이후 순차 지원 예정입니다.

## 검증
```bash
# 문법 · HTML 구조 · 단위 테스트 · API 패널 · 화면 동작(jsdom)
npm i jsdom@24 --prefix /tmp/jsd
NODE_BIN=node JSDOM_PATH=/tmp/jsd/node_modules/jsdom bash tests/run.sh
```
- `tests/orderdesk.test.js` — 3개 마켓 × 대량발주/상품추가 양식·파싱·내보내기
- `tests/market-api.test.js` — 마켓별 입력 검증 · 요청/응답 · Edge Function 소스 점검
- `tests/ui.smoke.test.js` — jsdom으로 index.html + 스크립트를 실제 실행해 탭/표/배지 동작 확인
- `tests/make-fixtures.py` — EUC-KR 업로드 파일 픽스처 생성

## 마켓 API 중계 함수 배포
`supabase/functions/market-api-proxy/README.md` 참고.

```bash
supabase functions deploy market-api-proxy --project-ref pepixaqmchgdjxipbxmd --no-verify-jwt
supabase secrets set FIXIE_URL='http://USER:PASS@country-fixie.fixie.io:80'
```
