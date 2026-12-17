/* 오토프레시 AutoFresh — 3사(쿠팡 · 네이버 스마트스토어 · 토스쇼핑) 전용 발주칸 엔진
   화면(UI)과 분리된 순수 로직입니다: 양식 생성 · 파일 파싱(UTF-8/EUC-KR) · 표준 발주서 변환 · 마켓 업로드 CSV 생성
   브라우저에서는 window.AFOrderDesk, Node 테스트에서는 module.exports 로 같은 객체를 씁니다.
   실제 마켓 양식은 판매자센터 개편 때마다 열 이름이 바뀌므로, 업로드 전 최신 양식과 열 이름을 대조하도록 안내합니다. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module && module.exports) { module.exports = api; }
  if (root) { root.AFOrderDesk = api; }
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : this), function () {
  "use strict";

  /* =========================================================================
     1. 플랫폼 정의 — 주문서(대량발주) 열 / 상품 일괄등록 열 / 유의사항
     ========================================================================= */
  var PLATFORMS = {
    coupang: {
      key: "coupang",
      name: "쿠팡",
      short: "쿠팡",
      full: "쿠팡 Wing",
      icon: "🟠",
      order: {
        label: "주문서(발주서)",
        subLabel: "묶음배송번호",
        cols: [
          { key: "boxNo", label: "묶음배송번호", w: 140 },
          { key: "orderNo", label: "주문번호", w: 130 },
          { key: "productId", label: "노출상품ID", w: 110 },
          { key: "optionId", label: "옵션ID", w: 100 },
          { key: "sellerCode", label: "등록상품ID", w: 110 },
          { key: "productName", label: "노출상품명(옵션명)", w: 210 },
          { key: "qty", label: "구매수", w: 70 },
          { key: "name", label: "수취인이름", w: 90 },
          { key: "phone", label: "수취인전화번호", w: 125 },
          { key: "zip", label: "우편번호", w: 80 },
          { key: "addr", label: "수취인주소", w: 230 },
          { key: "memo", label: "배송메세지", w: 150 },
          { key: "status", label: "주문상태", w: 90 },
          { key: "due", label: "주문시 출고예정일", w: 120 }
        ],
        sample: [
          ["642538971006401429", "202612170001", "8123456789", "71234567890", "6123456789", "제주 노지감귤 3kg (가정용/3kg,5kg)", "2", "김민수", "010-0000-0001", "28644", "충북 청주시 서원구 1로 10, 101동 101호", "문 앞에 놓아주세요", "결제완료", "2026-12-18"],
          ["642538971006401430", "202612170002", "8123456790", "71234567891", "6123456790", "논산 설향 딸기 750g (특/750g)", "1", "이서연", "010-0000-0002", "13529", "경기 성남시 분당구 판교역로 2, 302호", "", "결제완료", "2026-12-18"]
        ]
      },
      product: {
        label: "상품 일괄등록",
        cols: [
          { key: "regName", label: "등록상품명", w: 160 },
          { key: "name", label: "노출상품명", w: 200, req: true },
          { key: "category", label: "카테고리", w: 120 },
          { key: "brand", label: "브랜드", w: 90 },
          { key: "maker", label: "제조사", w: 110 },
          { key: "model", label: "모델명", w: 120 },
          { key: "salePrice", label: "판매가", w: 90, req: true },
          { key: "normalPrice", label: "정상가", w: 90 },
          { key: "stock", label: "재고수량", w: 85 },
          { key: "optionName", label: "옵션명", w: 90 },
          { key: "optionValue", label: "옵션값", w: 120 },
          { key: "mainImage", label: "대표이미지", w: 160 },
          { key: "detail", label: "상세설명", w: 160 },
          { key: "taxType", label: "부가세", w: 80 },
          { key: "minorsBuy", label: "미성년자 구매", w: 100 },
          { key: "origin", label: "원산지", w: 120 },
          { key: "shippingMethod", label: "배송방법", w: 110 },
          { key: "shippingFee", label: "배송비", w: 80 },
          { key: "outbound", label: "출고지", w: 200 }
        ],
        sample: [
          ["감귤_가정용_3kg_2026겨울", "제주 노지감귤 3kg 가정용", "50001234", "노브랜드", "제주 산지농가", "AF-TAN-3K", "15900", "19900", "120", "중량", "3kg,5kg", "https://example.com/af/tangerine-3k.jpg", "https://example.com/af/tangerine-detail.html", "N", "Y", "제주특별자치도", "판매자배송", "3000", "제주 서귀포시 산지로 10"],
          ["딸기_특_750g_2026겨울", "논산 설향 딸기 750g 특", "50001299", "노브랜드", "논산 산지농가", "AF-STR-750", "18900", "22900", "60", "중량", "750g", "https://example.com/af/strawberry-750.jpg", "https://example.com/af/strawberry-detail.html", "N", "Y", "충청남도 논산시", "판매자배송", "3000", "충남 논산시 산지로 21"]
        ]
      },
      notes: [
        "쿠팡은 <b>주문번호(orderId)</b>와 <b>묶음배송번호(shipmentBoxId)</b>가 따로 있습니다. 같은 묶음배송번호는 <b>한 상자로 묶어 보내는 주문</b>이니 합포장 여부를 확인하세요.",
        "WING 주문서 엑셀은 <b>상품준비중 처리 후</b> 내려받아야 취소·배송지 변경이 덜 섞입니다. 출고 직전에 취소 건이 없는지 한 번 더 보세요.",
        "행이 취소·교환으로 바뀌면 주문서에도 남아 있습니다. 출고 전에 WING에서 <b>취소 건</b>을 한 번 더 확인하세요.",
        "묶음배송번호가 같은 행은 <b>합포장</b>이므로 농가에 보낼 때 같은 상자로 묶어 전달하면 배송비를 아낄 수 있습니다."
      ],
      productNotes: [
        "상품 일괄등록은 <b>카테고리별 필수 항목이 다릅니다.</b> WING에서 카테고리를 고른 뒤 받은 최신 대량등록 양식과 이 양식의 열 이름을 먼저 대조하세요.",
        "판매가는 <b>10원 단위</b>, 옵션명은 최대 3개(옵션값은 콤마 구분)까지입니다.",
        "부가세는 <b>과세 Y / 면세 N</b>. 1차 농산물·수산물은 면세(N), 가공·포장 상품은 과세(Y)로 넣으세요.",
        "<b>등록상품명</b>은 판매자 관리용, <b>노출상품명</b>은 고객에게 보이는 이름입니다. 등록상품명이 비면 노출상품명으로 채워 내보냅니다.",
        "대량등록 양식의 1~4행 안내문은 지우지 말고 값만 고쳐야 업로드가 통과합니다."
      ],
      tips: "쿠팡 WING → 주문/배송 관리 → 발주서 다운로드에서 내려받은 파일을 그대로 올리면, 이 발주칸이 <b>묶음배송번호·옵션ID·구매수·수취인 정보</b>를 읽어 표준 발주서로 바꿉니다. 상품은 WING → 상품 관리 → 상품 일괄등록의 최신 양식을 기준으로 열 이름을 맞췄습니다. 대량등록 양식은 1~4행 안내문을 지우지 말고 값만 고쳐야 업로드가 통과합니다."
    },

    naver: {
      key: "naver",
      name: "네이버 스마트스토어",
      short: "스마트스토어",
      full: "네이버 스마트스토어",
      icon: "🟢",
      order: {
        label: "주문서(발주서)",
        subLabel: "상품주문번호",
        cols: [
          { key: "orderNo", label: "주문번호", w: 130 },
          { key: "subOrderNo", label: "상품주문번호", w: 140 },
          { key: "productId", label: "상품번호", w: 110 },
          { key: "sellerCode", label: "판매자 상품코드", w: 130 },
          { key: "optionName", label: "옵션정보", w: 130 },
          { key: "productName", label: "상품명", w: 210 },
          { key: "qty", label: "수량", w: 60 },
          { key: "name", label: "수취인명", w: 90 },
          { key: "phone", label: "수취인연락처1", w: 125 },
          { key: "phone2", label: "수취인연락처2", w: 125 },
          { key: "zip", label: "우편번호", w: 80 },
          { key: "addr", label: "기본배송지", w: 210 },
          { key: "addrDetail", label: "상세배송지", w: 130 },
          { key: "memo", label: "배송메세지", w: 150 },
          { key: "deliveryMethod", label: "배송방법", w: 100 },
          { key: "courier", label: "택배사", w: 100 },
          { key: "tracking", label: "송장번호", w: 130 },
          { key: "status", label: "주문상태", w: 90 }
        ],
        sample: [
          ["20261217Q0001", "20261217Q0001001", "1100000001", "AF-TAN-3K", "중량:3kg", "제주 노지감귤 3kg (가정용)", "2", "김민수", "010-0000-0001", "", "28644", "충북 청주시 서원구 1로 10", "101동 101호", "문 앞에 놓아주세요", "택배", "CJ대한통운", "", "발송대기"],
          ["20261217Q0002", "20261217Q0002001", "1100000002", "AF-STR-750", "중량:750g", "논산 설향 딸기 750g (특)", "1", "이서연", "010-0000-0002", "", "13529", "경기 성남시 분당구 판교역로 2", "302호", "", "택배", "CJ대한통운", "", "발송대기"]
        ]
      },
      product: {
        label: "상품 일괄등록",
        cols: [
          { key: "condition", label: "상품상태", w: 80 },
          { key: "category", label: "카테고리ID", w: 110 },
          { key: "name", label: "상품명", w: 210, req: true },
          { key: "salePrice", label: "판매가", w: 90, req: true },
          { key: "stock", label: "재고수량", w: 85 },
          { key: "sellerCode", label: "판매자 상품코드", w: 130 },
          { key: "barcode", label: "바코드", w: 120 },
          { key: "maker", label: "제조사", w: 110 },
          { key: "brand", label: "브랜드", w: 90 },
          { key: "taxType", label: "부가세", w: 90 },
          { key: "minorsBuy", label: "미성년자 구매", w: 100 },
          { key: "origin", label: "원산지 코드", w: 100 },
          { key: "originText", label: "원산지 직접입력", w: 130 },
          { key: "shippingMethod", label: "배송방법", w: 120 },
          { key: "shippingType", label: "배송비 유형", w: 110 },
          { key: "shippingFee", label: "기본 배송비", w: 100 },
          { key: "conditionFree", label: "조건부 무료 기준금액", w: 140 },
          { key: "outbound", label: "출고지", w: 200 },
          { key: "optionName", label: "옵션명", w: 90 },
          { key: "optionValue", label: "옵션값", w: 120 },
          { key: "optionPrice", label: "옵션가", w: 80 },
          { key: "mainImage", label: "대표 이미지", w: 160 },
          { key: "detail", label: "상세 설명", w: 160 },
          { key: "asPhone", label: "A/S 전화번호", w: 125 },
          { key: "asGuide", label: "A/S 안내", w: 160 }
        ],
        sample: [
          ["신상품", "50001234", "제주 노지감귤 3kg 가정용", "15900", "120", "AF-TAN-3K", "", "제주 산지농가", "노브랜드", "면세상품", "Y", "01", "제주특별자치도", "택배,소포,등기", "유료", "3000", "", "제주 서귀포시 산지로 10", "중량", "3kg,5kg", "0", "https://example.com/af/tangerine-3k.jpg", "https://example.com/af/tangerine-detail.html", "010-0000-0000", "포장을 뜯지 않은 상태로 반품해 주세요."],
          ["신상품", "50001299", "논산 설향 딸기 750g 특", "18900", "60", "AF-STR-750", "", "논산 산지농가", "노브랜드", "면세상품", "Y", "01", "충청남도 논산시", "택배,소포,등기", "유료", "3000", "", "충남 논산시 산지로 21", "중량", "750g", "0", "https://example.com/af/strawberry-750.jpg", "https://example.com/af/strawberry-detail.html", "010-0000-0000", "포장을 뜯지 않은 상태로 반품해 주세요."]
        ]
      },
      notes: [
        "스마트스토어는 <b>주문번호</b>와 <b>상품주문번호</b>가 다릅니다. 송장 일괄등록은 반드시 <b>상품주문번호</b> 기준으로 하세요.",
        "<b>상품주문번호·수취인 정보</b>는 ‘발주(주문)확인/발송관리 → 조회항목 설정’에서 열을 켜야 엑셀에 함께 내려받힙니다.",
        "<b>배송속성(배송방법)</b>이 ‘직접배송’이면 택배사·송장번호 없이 처리되므로, 일괄발송 양식의 배송방법 값을 확인하세요.",
        "주문 엑셀은 개인정보 보호를 위해 <b>비밀번호가 걸려</b> 내려오는 경우가 있습니다. 엑셀에서 암호를 풀거나 표를 복사해 붙여넣으세요."
      ],
      productNotes: [
        "상품 일괄등록은 열이 80개가 넘습니다. <b>카테고리ID·원산지코드·부가세·배송비 유형</b>은 센터의 ‘카테고리 찾기 / 원산지 찾기’로 코드를 먼저 확인하세요.",
        "<b>원산지 코드가 0으로 시작</b>하면 엑셀에서 앞자리가 지워집니다. 셀 서식을 ‘텍스트’로 바꿔 입력하세요.",
        "배송비 유형(무료·유료·조건부무료·수량별부과)과 기본 배송비를 먼저 정해야 업로드가 통과합니다.",
        "상품명은 <b>100자 이내</b>이며 * ? \" < > 같은 일부 특수문자는 쓸 수 없습니다.",
        "부가세는 <b>과세상품·면세상품·영세상품</b> 중 하나로 내보냅니다(1차 농산물은 보통 면세상품)."
      ],
      tips: "스마트스토어센터 → 발주(주문)확인/발송관리 → 엑셀 다운로드에서 받은 파일을 올리면 <b>상품주문번호·옵션정보·수취인·배송지</b>를 읽어 표준 발주서로 바꿉니다. 주문 엑셀은 개인정보 보호를 위해 <b>비밀번호가 걸려 내려오는 경우가 있습니다.</b> 그때는 엑셀에서 암호를 해제하거나, 표를 복사해 붙여넣기 칸에 넣어 주세요. 상품은 상품관리 → 상품 일괄등록의 양식을 기준으로 열 이름을 맞췄습니다."
    },

    toss: {
      key: "toss",
      name: "토스쇼핑",
      short: "토스쇼핑",
      full: "토스쇼핑 파트너스",
      icon: "🔵",
      order: {
        label: "주문서(발주서)",
        subLabel: "주문상품번호",
        cols: [
          { key: "orderNo", label: "주문번호", w: 140 },
          { key: "subOrderNo", label: "주문상품번호", w: 140 },
          { key: "productId", label: "상품ID", w: 110 },
          { key: "productName", label: "상품명", w: 210 },
          { key: "optionName", label: "옵션", w: 130 },
          { key: "qty", label: "수량", w: 60 },
          { key: "name", label: "수취인명", w: 90 },
          { key: "phone", label: "수취인연락처", w: 125 },
          { key: "zip", label: "우편번호", w: 80 },
          { key: "addr", label: "주소", w: 230 },
          { key: "memo", label: "배송메세지", w: 150 },
          { key: "status", label: "주문상태", w: 90 },
          { key: "courier", label: "택배사코드", w: 110 },
          { key: "tracking", label: "송장번호", w: 130 },
          { key: "due", label: "발송기한", w: 110 }
        ],
        sample: [
          ["T20261217001", "T20261217001001", "P100000001", "제주 노지감귤 3kg 가정용", "중량:3kg", "2", "김민수", "010-0000-0001", "28644", "충북 청주시 서원구 1로 10, 101동 101호", "문 앞에 놓아주세요", "결제완료", "", "", "2026-12-18"],
          ["T20261217002", "T20261217002001", "P100000002", "논산 설향 딸기 750g 특", "중량:750g", "1", "이서연", "010-0000-0002", "13529", "경기 성남시 분당구 판교역로 2, 302호", "", "결제완료", "", "", "2026-12-18"]
        ]
      },
      product: {
        label: "상품 일괄등록",
        cols: [
          { key: "category", label: "카테고리", w: 130 },
          { key: "name", label: "상품명", w: 210, req: true },
          { key: "brand", label: "브랜드", w: 90 },
          { key: "sellerCode", label: "상품 관리 코드", w: 130 },
          { key: "optionName", label: "옵션 유형", w: 100 },
          { key: "optionValue", label: "옵션값", w: 120 },
          { key: "optionCode", label: "옵션 관리 코드", w: 130 },
          { key: "model", label: "모델 번호", w: 120 },
          { key: "salePrice", label: "판매가", w: 90, req: true },
          { key: "normalPrice", label: "정상가", w: 90 },
          { key: "stock", label: "재고수량", w: 85 },
          { key: "mainImage", label: "상품 대표 썸네일", w: 160 },
          { key: "detailImage", label: "옵션 썸네일", w: 160 },
          { key: "keywords", label: "검색 키워드", w: 160 },
          { key: "deliveryTemplate", label: "배송 템플릿명", w: 140 },
          { key: "returnTemplate", label: "교환/반품 템플릿명", w: 150 },
          { key: "taxType", label: "면세 여부", w: 90 },
          { key: "cultureDeduction", label: "문화비소득공제가능여부", w: 150 },
          { key: "adult", label: "성인상품 여부", w: 110 },
          { key: "imported", label: "병행수입 여부", w: 110 },
          { key: "overseas", label: "해외구매대행 여부", w: 130 },
          { key: "notice", label: "상품 고시 정보", w: 160 }
        ],
        sample: [
          ["식품>과일>감귤", "제주 노지감귤 3kg 가정용", "노브랜드", "AF-TAN-3K", "중량", "3kg,5kg", "AF-TAN-3K-3", "AF-TAN-3K", "15900", "19900", "120", "https://example.com/af/tangerine-3k.jpg", "https://example.com/af/tangerine-3k-opt.jpg", "제주감귤,노지감귤,3kg", "기본 배송", "기본 교환/반품", "Y", "N", "N", "N", "N", "상품 상세 참조"],
          ["식품>과일>딸기", "논산 설향 딸기 750g 특", "노브랜드", "AF-STR-750", "중량", "750g", "AF-STR-750-750", "AF-STR-750", "18900", "22900", "60", "https://example.com/af/strawberry-750.jpg", "https://example.com/af/strawberry-750-opt.jpg", "설향딸기,논산딸기,750g", "기본 배송", "기본 교환/반품", "Y", "N", "N", "N", "N", "상품 상세 참조"]
        ]
      },
      notes: [
        "토스쇼핑 주문 엑셀은 <b>주문상태를 ‘배송중’으로 바꿔야</b> 택배사코드·송장번호가 반영됩니다. 상태를 건너뛰면 입력값이 무시됩니다.",
        "일괄등록·주문 업로드 파일은 <b>.xlsx만</b> 됩니다. 이 발주칸에서 내려받은 CSV는 엑셀에서 열어 <b>‘Excel 통합 문서(.xlsx)’</b>로 저장한 뒤 올리세요.",
        "송장 엑셀에서 열이 밀리면 <b>1~4열을 비우고 5열부터</b> 입력하는 방식도 토스 안내에 있습니다.",
        "자사 직접배송은 택배사코드에 <b>‘직접전달’</b>로 넣습니다."
      ],
      productNotes: [
        "상품 일괄등록은 <b>카테고리를 먼저 골라야 양식</b>을 받을 수 있고, <b>상품명+카테고리가 같아야</b> 한 상품의 옵션으로 묶입니다. 배송·교환/반품 템플릿명도 옵션 간 동일해야 합니다.",
        "일괄등록 파일은 <b>.xlsx만</b> 됩니다. 이 발주칸의 CSV는 엑셀에서 열어 xlsx로 저장한 뒤 올리세요.",
        "<b>면세 여부는 면세면 Y, 과세면 N</b>입니다. 문화비소득공제·성인상품·병행수입·해외구매대행은 해당될 때만 Y로 바꾸세요.",
        "배송 템플릿명·교환/반품 템플릿명은 파트너스에 <b>등록된 이름과 똑같이</b> 적어야 합니다.",
        "한 번에 최대 <b>1만 행</b>, 상품 1개당 옵션 <b>300개</b>까지 등록됩니다."
      ],
      tips: "토스쇼핑 파트너스 → 주문 → 주문·배송관리에서 기간을 고른 뒤 엑셀 다운로드한 파일을 올리면 <b>주문번호·주문상품번호·상품ID·수취인</b>을 읽어 표준 발주서로 바꿉니다. 상품은 상품 → 상품 일괄 등록에서 카테고리를 고른 뒤 받은 양식을 기준으로 열 이름을 맞췄습니다(최대 1만 행, 상품 1개당 옵션 300개)."
    }
  };

  var PLATFORM_KEYS = ["coupang", "naver", "toss"];

  /* =========================================================================
     2. 머리글 사전 — 마켓마다 다른 열 이름을 같은 내부 키로 모읍니다
     ========================================================================= */
  var ORDER_ALIAS = {
    boxNo: ["묶음배송번호", "배송번호", "shipmentboxid", "shipmentbox"],
    subOrderNo: ["상품주문번호", "주문상품번호", "주문상세번호"],
    orderNo: ["주문번호", "주문no", "주문id", "orderno", "orderid", "order"],
    productId: ["노출상품id", "상품번호", "상품id", "productid"],
    optionId: ["옵션id", "옵션번호", "vendoritemid"],
    sellerCode: ["판매자상품코드", "등록상품id", "상품관리코드", "판매자상품id"],
    deliveryMethod: ["배송방법", "배송속성"],
    productName: ["노출상품명", "상품명", "품명"],
    optionName: ["옵션정보", "옵션명", "등록옵션명", "옵션"],
    qty: ["구매수", "수량", "주문수량", "구매수량"],
    name: ["수취인이름", "수취인명", "받는분", "받는사람", "수령인", "고객명"],
    phone: ["수취인전화번호", "수취인연락처1", "수취인연락처", "연락처", "휴대폰", "핸드폰"],
    phone2: ["수취인연락처2", "수취인전화번호2"],
    zip: ["우편번호", "우편no", "zipcode"],
    addr: ["수취인주소", "기본배송지", "배송지", "주소"],
    addrDetail: ["상세배송지", "상세주소", "주소상세"],
    memo: ["배송메세지", "배송메시지", "배달메시지", "요청사항"],
    status: ["주문상태", "상태"],
    due: ["주문시출고예정일", "출고예정일", "발송기한", "발송예정일"],
    courier: ["택배사코드", "택배사"],
    tracking: ["송장번호", "운송장번호", "trackingno"]
  };

  var PRODUCT_ALIAS = {
    regName: ["등록상품명"],
    name: ["노출상품명", "상품명", "품명"],
    category: ["카테고리id", "카테고리코드", "카테고리"],
    brand: ["브랜드"],
    maker: ["제조사"],
    model: ["모델명", "모델번호"],
    salePrice: ["판매가", "판매가격"],
    normalPrice: ["정상가", "소비자가"],
    stock: ["재고수량", "재고"],
    supplyPrice: ["공급가", "매입가", "공급가격"],
    optionName: ["옵션유형", "옵션명"],
    optionValue: ["옵션값", "옵션"],
    optionPrice: ["옵션가"],
    optionCode: ["옵션관리코드"],
    sellerCode: ["판매자상품코드", "상품관리코드", "상품관리번호"],
    barcode: ["바코드", "gtin"],
    origin: ["원산지코드", "원산지"],
    originText: ["원산지직접입력"],
    taxType: ["부가세", "과세구분", "면세여부", "부가세여부"],
    minorsBuy: ["미성년자구매"],
    condition: ["상품상태"],
    shippingMethod: ["배송방법", "배송속성"],
    shippingType: ["배송비유형"],
    shippingFee: ["기본배송비", "배송비"],
    conditionFree: ["조건부무료기준금액", "조건부무료"],
    quantityPerBox: ["수량별부과수량"],
    outbound: ["출고지"],
    mainImage: ["대표이미지", "상품대표썸네일", "대표썸네일"],
    detailImage: ["상세이미지", "옵션썸네일"],
    detail: ["상세설명", "상세페이지"],
    asPhone: ["as전화번호", "as연락처"],
    asGuide: ["as안내"],
    keywords: ["검색키워드", "검색어"],
    deliveryTemplate: ["배송템플릿명"],
    returnTemplate: ["교환/반품템플릿명", "교환반품템플릿명"],
    adult: ["성인상품여부"],
    imported: ["병행수입여부"],
    overseas: ["해외구매대행여부"],
    cultureDeduction: ["문화비소득공제가능여부"],
    notice: ["상품고시정보"],
    returnFee: ["반품배송비"],
    exchangeFee: ["교환배송비"],
    extraInstall: ["별도설치비"]
  };

  function normCell(v) {
    return String(v == null ? "" : v)
      .replace(/^\uFEFF/, "")
      .replace(/\u00A0/g, " ")
      .toLowerCase()
      .replace(/\([^)]*\)/g, "")
      .replace(/\[[^\]]*\]/g, "")
      .replace(/[\s]/g, "")
      .replace(/^\*+/, "")
      .replace(/^[-–]+/, "")
      .replace(/[:：]$/, "");
  }

  function buildDict(alias) {
    var dict = {}, list = [];
    Object.keys(alias).forEach(function (key) {
      alias[key].forEach(function (word) {
        var n = normCell(word);
        if (!n) { return; }
        if (dict[n] === undefined) { dict[n] = key; }
        list.push([n, key]);
      });
    });
    /* 부분 일치용 목록은 긴 이름부터 (배송비유형 → 배송비 보다 먼저) */
    list.sort(function (a, b) { return b[0].length - a[0].length; });
    return { dict: dict, list: list };
  }

  var ORDER_DICT = buildDict(ORDER_ALIAS);
  var PRODUCT_DICT = buildDict(PRODUCT_ALIAS);

  /* 오토프레시 표준 발주서(수취인·주소·상품)처럼 짧은 머리글도 읽도록,
     다른 열을 잘못 잡지 않게 '정확히 일치할 때만' 쓰는 별칭을 따로 넣습니다. */
  ["수취인", "받는이", "받는분성함"].forEach(function (w) { ORDER_DICT.dict[normCell(w)] = "name"; });
  ["상품", "품목"].forEach(function (w) { ORDER_DICT.dict[normCell(w)] = "productName"; });

  function lookupKey(cell, table) {
    var n = normCell(cell);
    if (!n) { return null; }
    if (table.dict[n] !== undefined) { return table.dict[n]; }
    for (var i = 0; i < table.list.length; i++) {
      if (n.indexOf(table.list[i][0]) !== -1) { return table.list[i][1]; }
    }
    return null;
  }

  function mapHeader(cells, table) {
    var map = {}, hits = 0;
    (cells || []).forEach(function (cell, i) {
      var key = lookupKey(cell, table);
      if (key && map[key] === undefined) { map[key] = i; hits++; }
    });
    return { map: map, hits: hits };
  }

  /* =========================================================================
     3. 텍스트 읽기 — 구분자 자동 인식 · 따옴표 처리 · 인코딩
     ========================================================================= */
  function detectDelimiter(text) {
    var probe = String(text || "").replace(/^\uFEFF/, "").split(/\r?\n/).filter(function (l) { return l.trim() !== ""; }).slice(0, 6);
    if (!probe.length) { return ","; }
    var cands = ["\t", "|", ",", ";"], best = ",", bestScore = -1;
    cands.forEach(function (d) {
      var counts = probe.map(function (line) { return countOutsideQuotes(line, d); });
      var min = Math.min.apply(null, counts);
      var sum = counts.reduce(function (a, b) { return a + b; }, 0);
      /* 모든 줄에서 일정하게 나오는 구분자를 우선 (주소에 쉼표가 섞여도 탭이 이깁니다) */
      var score = min * 10 + sum;
      if (min > 0 && score > bestScore) { bestScore = score; best = d; }
      else if (bestScore < 0 && sum > 0 && score > bestScore) { bestScore = score; best = d; }
    });
    return best;
  }

  function countOutsideQuotes(line, d) {
    var n = 0, q = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (ch === '"') { q = !q; }
      else if (ch === d && !q) { n++; }
    }
    return n;
  }

  function parseRows(text, delim) {
    var s = String(text == null ? "" : text).replace(/^\uFEFF/, "");
    var rows = [], row = [], cell = "", q = false;
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (q) {
        if (ch === '"') {
          if (s[i + 1] === '"') { cell += '"'; i++; }
          else { q = false; }
        } else { cell += ch; }
      } else if (ch === '"') {
        q = true;
      } else if (ch === delim) {
        row.push(cell); cell = "";
      } else if (ch === "\n") {
        row.push(cell); rows.push(row); row = []; cell = "";
      } else if (ch === "\r") {
        /* \r\n · \r 모두 줄바꿈으로만 취급 */
      } else {
        cell += ch;
      }
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(function (r) {
      return r.some(function (c) { return String(c).trim() !== ""; });
    });
  }

  function readTable(text) {
    var s = String(text == null ? "" : text).replace(/^\uFEFF/, "");
    var delim = detectDelimiter(s);
    return { rows: parseRows(s, delim), delim: delim };
  }

  function decodeBytes(buf) {
    var bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    if (typeof TextDecoder === "undefined") {
      var s = "";
      for (var i = 0; i < bytes.length; i++) { s += String.fromCharCode(bytes[i]); }
      return { text: s, enc: "기본" };
    }
    if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
      return { text: new TextDecoder("utf-8").decode(bytes), enc: "UTF-8 (BOM)" };
    }
    try {
      return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), enc: "UTF-8" };
    } catch (e) { /* EUC-KR 추정 */ }
    try {
      return { text: new TextDecoder("euc-kr").decode(bytes), enc: "EUC-KR" };
    } catch (e2) {
      return { text: new TextDecoder("utf-8").decode(bytes), enc: "UTF-8 (추정)" };
    }
  }

  /* =========================================================================
     4. CSV 쓰기 / 값 다듬기
     ========================================================================= */
  function csv(rows, bom) {
    var body = (rows || []).map(function (r) {
      return (r || []).map(function (c) {
        var s = String(c == null ? "" : c);
        return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(",");
    }).join("\r\n");
    return (bom === false ? "" : "\uFEFF") + body;
  }

  function pad2(n) { return String(n).padStart(2, "0"); }
  function todayIso() {
    var d = new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }
  function todayStamp() {
    var d = new Date();
    return String(d.getFullYear()).slice(2) + pad2(d.getMonth() + 1) + pad2(d.getDate());
  }

  function digits(v) { return String(v == null ? "" : v).replace(/[^0-9]/g, ""); }
  function numStr(v) {
    var s = String(v == null ? "" : v).replace(/[^0-9.\-]/g, "");
    return s;
  }
  function num(v) {
    var n = parseFloat(numStr(v));
    return isFinite(n) ? n : 0;
  }

  function taxNorm(v) {
    var s = String(v == null ? "" : v).trim().toLowerCase();
    if (!s) { return ""; }
    if (s.indexOf("영세") !== -1) { return "영세"; }
    if (s.indexOf("면세") !== -1) { return "면세"; }
    if (s.indexOf("과세") !== -1) { return "과세"; }
    if (s === "y" || s === "yes" || s === "true" || s === "1") { return "과세"; }
    if (s === "n" || s === "no" || s === "false" || s === "0") { return "면세"; }
    return "";
  }

  function taxOut(platform, v) {
    var t = taxNorm(v);
    if (!t) { return ""; }
    if (platform === "naver") {
      return t === "영세" ? "영세상품" : (t === "면세" ? "면세상품" : "과세상품");
    }
    if (platform === "toss") { return t === "과세" ? "N" : "Y"; }
    return t === "과세" ? "Y" : "N";
  }

  /* =========================================================================
     5. 대량발주(주문서) — 양식 · 파싱 · 표준 발주서
     ========================================================================= */
  function plat(key) {
    return PLATFORMS[key] || PLATFORMS.coupang;
  }

  function orderTemplate(platform) {
    var p = plat(platform);
    var head = p.order.cols.map(function (c) { return c.label; });
    return [head].concat(p.order.sample.map(function (r) { return r.slice(); }));
  }

  function productTemplate(platform) {
    var p = plat(platform);
    var head = p.product.cols.map(function (c) { return c.label; });
    return [head].concat(p.product.sample.map(function (r) { return r.slice(); }));
  }

  function sampleCsv(platform, mode) {
    return csv(mode === "product" ? productTemplate(platform) : orderTemplate(platform), false);
  }

  function positionalMap(cols) {
    var map = {};
    cols.forEach(function (c, i) { map[c.key] = i; });
    return map;
  }

  function composeProductName(row) {
    var nm = String(row.productName || "").trim();
    var op = String(row.optionName || "").trim();
    if (nm && op && nm.indexOf(op) === -1) { return nm + " (" + op + ")"; }
    return nm || op;
  }

  function composeAddress(row) {
    var a = String(row.addr || "").trim();
    var b = String(row.addrDetail || "").trim();
    if (!b) { return a; }
    if (!a) { return b; }
    return a + " " + b;
  }

  function newOrderRow() {
    return {
      no: "", name: "", phone: "", zip: "", addr: "", product: "", qty: "", memo: "",
      orderNo: "", subNo: "", optionName: "", status: "", ok: false
    };
  }

  function parseOrders(platform, text) {
    var p = plat(platform);
    var t = readTable(text);
    var out = { rows: [], headerFound: false, map: null, delim: t.delim, notes: [] };
    if (!t.rows.length) { return out; }

    var h = mapHeader(t.rows[0], ORDER_DICT);
    var map, start;
    if (h.hits >= 2) {
      map = h.map; start = 1; out.headerFound = true;
    } else {
      map = positionalMap(p.order.cols); start = 0;
    }
    out.map = map;

    var need = ["name", "addr", "productName"];
    out.notes = need.filter(function (k) { return map[k] === undefined; });

    var get = function (row, key) {
      var i = map[key];
      return i === undefined ? "" : String(row[i] == null ? "" : row[i]).trim();
    };

    var seq = 0;
    out.rows = t.rows.slice(start).map(function (row) {
      var rec = newOrderRow();
      rec.name = get(row, "name");
      rec.phone = get(row, "phone").replace(/\s+/g, "");
      if (!rec.phone) { rec.phone = get(row, "phone2").replace(/\s+/g, ""); }
      rec.zip = get(row, "zip");
      rec.addr = get(row, "addr");
      rec.addrDetail = get(row, "addrDetail");
      rec.addr = composeAddress(rec);
      rec.product = composeProductName({
        productName: get(row, "productName"),
        optionName: get(row, "optionName")
      });
      rec.qty = digits(get(row, "qty")) || get(row, "qty");
      rec.memo = get(row, "memo");
      rec.orderNo = get(row, "orderNo");
      rec.subNo = get(row, "subOrderNo") || get(row, "boxNo");
      rec.boxNo = get(row, "boxNo");
      rec.productId = get(row, "productId");
      rec.optionId = get(row, "optionId");
      rec.sellerCode = get(row, "sellerCode");
      rec.optionName = get(row, "optionName");
      rec.status = get(row, "status");
      rec.due = get(row, "due");
      rec.courier = get(row, "courier");
      rec.tracking = get(row, "tracking");
      rec.deliveryMethod = get(row, "deliveryMethod");
      validateOrderRow(rec);
      if (rec.ok) { rec.no = null; rec._seq = ++seq; }
      return rec;
    }).filter(function (rec) {
      return Object.keys(rec).some(function (k) {
        return k.charAt(0) !== "_" && k !== "ok" && String(rec[k] || "") !== "";
      });
    });

    out.rows.forEach(function (r, i) {
      if (r.ok && !r.no) { r.no = pendingNo(i); }
    });
    out.count = out.rows.length;
    return out;
  }

  /* 발주번호는 표준 발주서를 만들 때 확정 (파싱 단계에서는 자리표시자) */
  function pendingNo(i) { return "AF-" + todayStamp() + "-" + String(i + 1).padStart(3, "0"); }

  function validateOrderRow(row) {
    row.ok = !!(String(row.name || "").trim() && String(row.addr || "").trim() && String(row.product || "").trim());
    return row.ok;
  }

  function renumberOrderRows(rows) {
    var seq = 0;
    (rows || []).forEach(function (r) {
      if (!r) { return; }
      validateOrderRow(r);
      if (r.ok) { r.no = "AF-" + todayStamp() + "-" + String(++seq).padStart(3, "0"); }
      else { r.no = ""; }
    });
    return seq;
  }

  var ORDER_HEADER = ["발주번호", "발주일", "수취인", "연락처", "우편번호", "주소", "상품", "수량", "요청사항"];

  function buildStandardOrderCsv(rows, iso) {
    var d = iso || todayIso();
    var good = (rows || []).filter(function (r) { return r && r.ok; });
    if (!good.length) { return ""; }
    var out = [ORDER_HEADER.slice()].concat(good.map(function (r) {
      return [r.no || "", d, r.name, r.phone, r.zip, r.addr, r.product, r.qty, r.memo];
    }));
    return csv(out);
  }

  function buildRefOrderCsv(platform, rows, iso) {
    var p = plat(platform);
    var d = iso || todayIso();
    var good = (rows || []).filter(function (r) { return r && r.ok; });
    if (!good.length) { return ""; }
    var head = ORDER_HEADER.concat(["플랫폼", "주문번호", p.order.subLabel, "옵션·상품코드", "주문상태", "출고예정일·발송기한"]);
    var out = [head].concat(good.map(function (r) {
      var ref = [r.optionName, r.productId || r.sellerCode || r.optionId].filter(function (v) { return v; }).join(" / ");
      return [r.no || "", d, r.name, r.phone, r.zip, r.addr, r.product, r.qty, r.memo,
        p.name, r.orderNo, r.subNo, ref, r.status, r.due];
    }));
    return csv(out);
  }

  function kakaoText(platform, rows) {
    var p = plat(platform);
    var good = (rows || []).filter(function (r) { return r && r.ok; });
    if (!good.length) { return ""; }
    var d = todayIso();
    var lines = ["[오토프레시 발주서 · " + p.name + " " + d + "]", "총 " + good.length + "건", ""];
    good.forEach(function (r, i) {
      lines.push((i + 1) + ") " + (r.no || "-") + (r.orderNo ? "  (주문 " + r.orderNo + ")" : ""));
      lines.push("· 수취인: " + r.name + (r.phone ? " (" + r.phone + ")" : ""));
      lines.push("· 주소: " + (r.zip ? "(" + r.zip + ") " : "") + r.addr);
      lines.push("· 상품: " + r.product + (r.qty ? " / 수량 " + r.qty : ""));
      if (r.memo) { lines.push("· 요청: " + r.memo); }
      if (r.due) { lines.push("· 출고 희망: " + r.due); }
      lines.push("");
    });
    lines.push("※ 출고 가능 여부와 송장번호 회신 부탁드립니다.");
    return lines.join("\n");
  }

  /* =========================================================================
     6. 상품추가 — 양식 · 파싱 · 마켓 업로드 CSV
     ========================================================================= */
  function newProductRow() {
    return {
      regName: "", name: "", category: "", brand: "", maker: "", model: "",
      salePrice: "", normalPrice: "", stock: "", supplyPrice: "",
      optionName: "", optionValue: "", optionPrice: "", optionCode: "",
      mainImage: "", detailImage: "", detail: "", taxType: "", minorsBuy: "",
      origin: "", originText: "", shippingMethod: "", shippingType: "", shippingFee: "",
      conditionFree: "", outbound: "", sellerCode: "", barcode: "", asPhone: "", asGuide: "",
      condition: "", keywords: "", deliveryTemplate: "", returnTemplate: "",
      adult: "", imported: "", overseas: "", cultureDeduction: "", notice: "", ok: false
    };
  }

  function parseProducts(platform, text) {
    var p = plat(platform);
    var t = readTable(text);
    var out = { rows: [], headerFound: false, map: null, delim: t.delim, notes: [] };
    if (!t.rows.length) { return out; }

    var h = mapHeader(t.rows[0], PRODUCT_DICT);
    var map, start;
    if (h.hits >= 2) { map = h.map; start = 1; out.headerFound = true; }
    else { map = positionalMap(p.product.cols); start = 0; }
    out.map = map;
    out.notes = ["name", "salePrice"].filter(function (k) { return map[k] === undefined; });

    var get = function (row, key) {
      var i = map[key];
      return i === undefined ? "" : String(row[i] == null ? "" : row[i]).trim();
    };

    out.rows = t.rows.slice(start).map(function (row) {
      var rec = newProductRow();
      Object.keys(rec).forEach(function (k) {
        if (k === "ok") { return; }
        if (map[k] !== undefined) { rec[k] = get(row, k); }
      });
      rec.salePrice = numStr(rec.salePrice) || rec.salePrice;
      rec.normalPrice = numStr(rec.normalPrice);
      rec.stock = digits(rec.stock);
      rec.supplyPrice = numStr(rec.supplyPrice);
      rec.shippingFee = digits(rec.shippingFee);
      rec.taxType = taxNorm(rec.taxType) || rec.taxType;
      validateProductRow(platform, rec);
      return rec;
    }).filter(function (rec) {
      return Object.keys(rec).some(function (k) {
        return k !== "ok" && String(rec[k] || "") !== "";
      });
    });

    out.count = out.rows.length;
    return out;
  }

  function validateProductRow(platform, row) {
    var warns = [];
    var name = String(row.name || "").trim();
    var price = num(row.salePrice);
    row.ok = !!(name && price > 0);
    if (!name) { warns.push("상품명 없음"); }
    if (!price) { warns.push("판매가 없음"); }
    if (price && price % 10 !== 0 && platform !== "toss") { warns.push("판매가 10원 단위 아님"); }
    if (!String(row.stock || "").trim()) { warns.push("재고수량 비어 있음"); }
    if (!String(row.mainImage || "").trim()) { warns.push("대표이미지 없음"); }
    row.warns = warns;
    return row.ok;
  }

  function productCellValue(platform, key, row) {
    if (key === "taxType") { return taxOut(platform, row.taxType); }
    if (key === "regName") { return String(row.regName || row.name || ""); }
    if (key === "salePrice" || key === "normalPrice" || key === "supplyPrice" || key === "optionPrice") {
      return numStr(row[key]);
    }
    if (key === "stock" || key === "shippingFee" || key === "conditionFree" || key === "quantityPerBox") {
      return digits(row[key]);
    }
    return String(row[key] == null ? "" : row[key]);
  }

  function buildProductCsv(platform, rows) {
    var p = plat(platform);
    var good = (rows || []).filter(function (r) { return r && r.ok; });
    if (!good.length) { return ""; }
    var head = p.product.cols.map(function (c) { return c.label; });
    var body = good.map(function (r) {
      return p.product.cols.map(function (c) { return productCellValue(platform, c.key, r); });
    });
    return csv([head].concat(body));
  }

  /* =========================================================================
     7. 화면(시트) 열 구성 · 요약
     ========================================================================= */
  var ORDER_SHEET = [
    { key: "no", label: "발주번호", w: 120, ro: true },
    { key: "name", label: "수취인", w: 90 },
    { key: "phone", label: "연락처", w: 120 },
    { key: "zip", label: "우편번호", w: 80 },
    { key: "addr", label: "주소", w: 220, wide: true },
    { key: "product", label: "상품", w: 180, wide: true },
    { key: "qty", label: "수량", w: 60 },
    { key: "memo", label: "요청사항", w: 150, wide: true },
    { key: "orderNo", label: "주문번호", w: 130 },
    { key: "subNo", label: "상품주문번호", w: 140 }
  ];

  function sheetColumns(platform, mode) {
    var p = plat(platform);
    if (mode === "product") {
      var cols = p.product.cols.map(function (c) {
        return { key: c.key, label: c.label, w: c.w, req: !!c.req };
      });
      var supply = { key: "supplyPrice", label: "공급가 (관리용)", w: 105 };
      var idx = -1;
      cols.forEach(function (c, i) { if (c.key === "salePrice") { idx = i; } });
      if (idx >= 0) { cols.splice(idx + 1, 0, supply); } else { cols.push(supply); }
      return cols;
    }
    return ORDER_SHEET.map(function (c) {
      return {
        key: c.key,
        label: c.key === "subNo" ? p.order.subLabel : c.label,
        w: c.w, wide: c.wide, ro: c.ro
      };
    });
  }

  function summary(platform, mode, rows) {
    var list = rows || [];
    var good = list.filter(function (r) { return r && r.ok; });
    var out = { total: list.length, good: good.length, bad: list.length - good.length };
    if (mode === "product") {
      var margin = 0, hasMargin = false;
      good.forEach(function (r) {
        var s = num(r.salePrice), c = num(r.supplyPrice);
        if (s && c) { margin += s - c; hasMargin = true; }
      });
      out.margin = hasMargin ? margin : null;
      out.missing = good.filter(function (r) { return (r.warns || []).length; }).length;
      return out;
    }
    var qty = 0;
    good.forEach(function (r) { qty += num(r.qty); });
    out.qty = qty;
    return out;
  }

  return {
    PLATFORMS: PLATFORMS,
    PLATFORM_KEYS: PLATFORM_KEYS,
    ORDER_HEADER: ORDER_HEADER,
    normCell: normCell,
    lookupKey: lookupKey,
    mapHeader: mapHeader,
    detectDelimiter: detectDelimiter,
    parseRows: parseRows,
    readTable: readTable,
    decodeBytes: decodeBytes,
    csv: csv,
    todayIso: todayIso,
    todayStamp: todayStamp,
    taxNorm: taxNorm,
    taxOut: taxOut,
    orderTemplate: orderTemplate,
    productTemplate: productTemplate,
    sampleCsv: sampleCsv,
    parseOrders: parseOrders,
    parseProducts: parseProducts,
    validateOrderRow: validateOrderRow,
    validateProductRow: validateProductRow,
    renumberOrderRows: renumberOrderRows,
    buildStandardOrderCsv: buildStandardOrderCsv,
    buildRefOrderCsv: buildRefOrderCsv,
    buildProductCsv: buildProductCsv,
    kakaoText: kakaoText,
    newOrderRow: newOrderRow,
    newProductRow: newProductRow,
    sheetColumns: sheetColumns,
    summary: summary,
    productCellValue: productCellValue
  };
});
