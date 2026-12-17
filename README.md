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
| `assets/seller-suite.js` | **셀러 3대 기능 엔진** — 마진율→3사 권장 판매가·일괄등록 CSV·API 페이로드 / 정산 파싱·집계 / 마감 계산·지각 판정·독촉 문구 |
| `assets/seller-suite-ui.js` | 셀러 3대 기능 화면 연결(④ 상품 등록 · ⑤ 순수익 정산판 · ⑥ 출고 지각 알람) |
| `supabase/functions/market-api-proxy/` | 마켓 OpenAPI 중계 Edge Function(쿠팡 HMAC · 네이버 OAuth · 토스) |

## 3사 전용 발주칸
로그인한 회원만 사용할 수 있습니다(비로그인은 기존과 동일하게 잠금).

1. **마켓** — 쿠팡(Wing) · 네이버 스마트스토어 · 토스쇼핑(파트너스)
2. **대량발주** — 마켓 주문서 열 구조 CSV 양식 → 업로드/붙여넣기 → 표 편집 → 오토프레시 표준 발주서 CSV · 마켓 주문 참조 CSV · 카카오톡 문구
3. **상품추가** — 마켓 상품 일괄등록 열 구조 CSV 양식 → 업로드 → 표 편집 → 마켓 업로드용 CSV
4. **API 연동** — 마켓별 키 입력 · 연결 테스트(상태 배지) · 고정 IP 확인 · 미배포 시 Mock 구조 검증

> 마켓 양식은 판매자센터 개편 때 열 이름이 바뀝니다. 업로드 전 마켓에서 받은 최신 양식과 열 이름을 대조하세요.
> 실시간 API 자동 연동은 2027년 1월 정식 오픈 이후 순차 지원 예정입니다.

## 셀러 3대 기능 (로그인 후)

1. **④ 원클릭 상품 등록**(`#listing`) — 농가 상품을 고르거나 직접 입력하고 **희망 마진율**만 넣으면, 쿠팡·스마트스토어·토스쇼핑 수수료(기본 10.8 / 6.63 / 4.9%, 수정 가능)를 반영한 **권장 판매가와 예상 순수익**을 계산합니다. 상품을 목록에 담아 **3사 일괄등록 CSV**(마켓 상품 양식 그대로)와 **API 등록 페이로드 미리보기**(쿠팡 WING · 네이버 커머스API · 토스쇼핑)를 만듭니다.
   - 판매가 = (원가 + 배송비) ÷ (1 − 수수료율 − 희망 마진율), 10원 단위 올림
   - 정상가는 판매가의 25% 위를 100원 단위로 올린 표시용 가격
2. **⑤ 실시간 순수익 정산판**(`#settle`) — 주문·매출 내역(붙여넣기 / CSV 파일 / 3사 발주칸 / 발주서 변환기 표)을 넣으면 **매출 − 농가 원가 − 배송비 − 마켓별 수수료 = 순수익**과 **실수익률**을 오늘/누적 · 마켓별 · 상품별로 집계합니다.
   - 열 이름은 `주문일자·마켓·상품명·수량·판매가(또는 매출액)·원가·배송비·수수료율`을 알아서 맞춤
   - 원가가 비어 있으면 ④의 상품 목록(기본 카탈로그)에서 상품명으로 찾아 채움
   - 정산 내역 CSV 다운로드
3. **⑥ 출고 마감 지각 알람**(`#alarm`) — 마감 시각(기본 14:00)과 당일/익일 기준, 임박 기준(기본 120분)을 정하면 **송장번호가 비어 있으면서 마감이 임박했거나 지난 주문만** 추려 상단 배지·리스트로 보여줍니다. 농가에게 보낼 **카톡/문자 독촉 문구**를 복사할 수 있고, 30초마다 자동으로 다시 계산합니다.
   - 취소·반품·교환은 제외, 송장번호가 있으면 출고 완료
   - 출고예정일(발송기한)이 있으면 그 날짜 + 마감 시각, 없으면 주문일(없으면 오늘) 기준

> 수수료율·마감 기준은 화면에서 언제든 고칠 수 있습니다. 실제 수수료는 카테고리·계약에 따라 다르므로 마켓 계약서의 요율로 맞춰 쓰세요. 입력값은 서버로 전송되지 않고 브라우저 메모리에만 있습니다.

## 검증
```bash
# 문법 · HTML 구조 · 단위 테스트 · API 패널 · 화면 동작(jsdom)
npm i jsdom@24 --prefix /tmp/jsd
NODE_BIN=node JSDOM_PATH=/tmp/jsd/node_modules/jsdom bash tests/run.sh
```
- `tests/orderdesk.test.js` — 3개 마켓 × 대량발주/상품추가 양식·파싱·내보내기
- `tests/market-api.test.js` — 마켓별 입력 검증 · 요청/응답 · Edge Function 소스 점검
- `tests/ui.smoke.test.js` — jsdom으로 index.html + 스크립트를 실제 실행해 탭/표/배지 동작 확인
- `tests/seller-suite.test.js` — 셀러 3대 기능 엔진(견적식·CSV·페이로드·정산 집계·마감/지각 판정·독촉 문구)
- `tests/seller-suite-ui.test.js` — jsdom으로 ④⑤⑥ 화면 동작(견적·목록·CSV·집계·배지·설정 변경·복사)
- `tests/make-fixtures.py` — EUC-KR 업로드 파일 픽스처 생성

## 마켓 API 중계 함수 배포
`supabase/functions/market-api-proxy/README.md` 참고.

```bash
supabase functions deploy market-api-proxy --project-ref pepixaqmchgdjxipbxmd --no-verify-jwt
supabase secrets set FIXIE_URL='http://USER:PASS@country-fixie.fixie.io:80'
```
