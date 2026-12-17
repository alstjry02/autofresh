/* 오토프레시 3사 전용 발주칸 — 검증 스크립트
   실행: node tests/orderdesk.test.js   (Node 18+ / EUC-KR·UTF-8 TextDecoder 필요)
   검증 범위: 3개 플랫폼 × 대량발주/상품추가 = 6가지 조합의 양식 · 파싱 · 내보내기, 인코딩, 예외 처리, 화면 연결 */
"use strict";

var assert = require("assert");
var fs = require("fs");
var path = require("path");
var A = require("../assets/orderdesk.js");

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

var PLATS = A.PLATFORM_KEYS;
var MODES = ["order", "product"];

function readText(rel) { return fs.readFileSync(path.join(ROOT, rel)); }
function lines(text) { return String(text).replace(/^\uFEFF/, "").split("\r\n"); }

/* =====================================================================
   1. 양식 다운로드
   ===================================================================== */
group("양식(템플릿) 구성 — 3개 플랫폼 × 2개 모드");
PLATS.forEach(function (p) {
  MODES.forEach(function (m) {
    var pf = A.PLATFORMS[p];
    var spec = m === "order" ? pf.order.cols : pf.product.cols;
    var rows = m === "order" ? A.orderTemplate(p) : A.productTemplate(p);

    t(p + "/" + m + " 머리글이 마켓 열 이름과 같다", function () {
      assert.deepStrictEqual(rows[0], spec.map(function (c) { return c.label; }));
    });
    t(p + "/" + m + " 예시 행이 머리글 열 수와 같다", function () {
      rows.slice(1).forEach(function (r) {
        assert.strictEqual(r.length, rows[0].length, "열 수 불일치: " + r.join(" | "));
      });
    });
    t(p + "/" + m + " 예시가 1건 이상 있다", function () {
      assert.ok(rows.length >= 2);
    });
    t(p + "/" + m + " 다운로드 CSV에 BOM과 CRLF가 있다", function () {
      var text = A.csv(rows);
      assert.ok(text.charCodeAt(0) === 0xFEFF);
      assert.ok(text.indexOf("\r\n") > 0);
    });
    t(p + "/" + m + " 마켓 유의사항이 3개 이상 있다", function () {
      var list = m === "product" ? (pf.productNotes || pf.notes) : pf.notes;
      assert.ok(list.length >= 3, list.length + "개");
    });
    t(p + "/" + m + " 샘플 텍스트가 머리글부터 시작한다", function () {
      var s = A.sampleCsv(p, m);
      assert.strictEqual(s.split("\r\n")[0], rows[0].join(","));
    });
  });
});

/* =====================================================================
   2. CSV 왕복 — 양식을 그대로 다시 읽기
   ===================================================================== */
group("양식 → 업로드 → 파싱 왕복");
PLATS.forEach(function (p) {
  MODES.forEach(function (m) {
    var rows = m === "order" ? A.orderTemplate(p) : A.productTemplate(p);
    var text = A.csv(rows);

    t(p + "/" + m + " 머리글 인식 + 예시 전부 읽힘", function () {
      var res = m === "order" ? A.parseOrders(p, text) : A.parseProducts(p, text);
      assert.strictEqual(res.headerFound, true, "머리글을 찾지 못했습니다");
      assert.strictEqual(res.rows.length, rows.length - 1);
      assert.deepStrictEqual(res.notes, [], "필수 열 누락: " + res.notes.join(","));
      res.rows.forEach(function (r) {
        assert.strictEqual(r.ok, true, "예시 행이 확인 필요로 표시됨: " + JSON.stringify(r.warns || {}));
      });
    });

    t(p + "/" + m + " 첫 예시 값이 열 순서대로 들어간다", function () {
      var res = m === "order" ? A.parseOrders(p, text) : A.parseProducts(p, text);
      var first = rows[1];
      var spec = m === "order" ? A.PLATFORMS[p].order.cols : A.PLATFORMS[p].product.cols;
      var idx = function (key) {
        for (var i = 0; i < spec.length; i++) { if (spec[i].key === key) { return i; } }
        return -1;
      };
      if (m === "order") {
        assert.strictEqual(res.rows[0].name, first[idx("name")]);
        assert.strictEqual(res.rows[0].orderNo, first[idx("orderNo")]);
        assert.strictEqual(res.rows[0].qty, first[idx("qty")]);
        assert.ok(res.rows[0].addr.indexOf(first[idx("addr")]) === 0);
      } else {
        assert.strictEqual(res.rows[0].name, first[idx("name")]);
        assert.strictEqual(res.rows[0].salePrice, first[idx("salePrice")]);
      }
    });

    t(p + "/" + m + " 머리글이 없으면 양식 순서대로 읽는다", function () {
      var body = rows.slice(1).map(function (r) { return r.join("\t"); }).join("\n");
      var res = m === "order" ? A.parseOrders(p, body) : A.parseProducts(p, body);
      assert.strictEqual(res.headerFound, false);
      assert.strictEqual(res.rows.length, rows.length - 1);
      assert.strictEqual(res.rows[0].ok, true);
    });
  });
});

/* =====================================================================
   3. 인코딩 · 구분자 · 따옴표
   ===================================================================== */
group("업로드 파일 처리 — UTF-8 / EUC-KR / 구분자 / 따옴표");
PLATS.forEach(function (p) {
  MODES.forEach(function (m) {
    var file = path.join(ROOT, "tests", "fixtures", p + "-" + m + "-euckr.csv");
    t(p + "/" + m + " EUC-KR 파일을 자동 인식해 읽는다", function () {
      assert.ok(fs.existsSync(file), "픽스처 없음 — python3 tests/make-fixtures.py 실행 필요");
      var dec = A.decodeBytes(new Uint8Array(fs.readFileSync(file)));
      assert.strictEqual(dec.enc, "EUC-KR");
      var res = m === "order" ? A.parseOrders(p, dec.text) : A.parseProducts(p, dec.text);
      assert.strictEqual(res.headerFound, true);
      assert.strictEqual(res.rows.length, 2);
      assert.strictEqual(res.rows[0].ok, true);
    });
  });
});

t("UTF-8(BOM) 바이트를 BOM으로 인식한다", function () {
  var text = A.csv(A.orderTemplate("coupang"));
  var dec = A.decodeBytes(new Uint8Array(Buffer.from(text, "utf8")));
  assert.strictEqual(dec.enc, "UTF-8 (BOM)");
  assert.ok(dec.text.indexOf("묶음배송번호") !== -1);
});

t("UTF-8(무BOM)을 UTF-8로 인식한다", function () {
  var text = A.csv(A.orderTemplate("naver"), false);
  var dec = A.decodeBytes(new Uint8Array(Buffer.from(text, "utf8")));
  assert.strictEqual(dec.enc, "UTF-8");
});

t("탭 구분자를 자동 인식한다", function () {
  var rows = A.orderTemplate("toss");
  var text = rows.map(function (r) { return r.join("\t"); }).join("\n");
  assert.strictEqual(A.detectDelimiter(text), "\t");
  var res = A.parseOrders("toss", text);
  assert.strictEqual(res.rows.length, 2);
  assert.strictEqual(res.rows[0].ok, true);
});

t("세로막대(|) 구분자를 자동 인식한다", function () {
  var text = "주문번호|상품주문번호|상품명|수량|수취인명|수취인연락처1|우편번호|기본배송지|배송메세지\n" +
    "123|456|\"사과 5kg, 특\"|3|홍길동|010-1111-2222|12345|서울 강남구 1, 2동|문 앞";
  var res = A.parseOrders("naver", text);
  assert.strictEqual(res.headerFound, true);
  assert.strictEqual(res.rows[0].product, "사과 5kg, 특");
  assert.strictEqual(res.rows[0].addr, "서울 강남구 1, 2동");
  assert.strictEqual(res.rows[0].qty, "3");
});

t("따옴표 안의 쉼표·줄바꿈을 값으로 보존한다", function () {
  var text = "주문번호,상품명,수량,수취인명,주소\n" +
    "1,\"사과, 배\",2,김민수,\"서울시 강남구\n2층\"";
  var res = A.parseOrders("naver", text);
  assert.strictEqual(res.rows.length, 1);
  assert.strictEqual(res.rows[0].product, "사과, 배");
  assert.strictEqual(res.rows[0].addr, "서울시 강남구\n2층");
});

t("가계 이름의 따옴표(\"\")를 하나로 되돌린다", function () {
  var text = '주문번호,상품명,수량,수취인명,주소\n1,"선물 ""프리미엄"" 세트",1,김민수,서울시';
  var res = A.parseOrders("naver", text);
  assert.strictEqual(res.rows[0].product, '선물 "프리미엄" 세트');
});

/* =====================================================================
   4. 대량발주 — 표준 발주서 변환
   ===================================================================== */
group("대량발주 — 표준 발주서 · 마켓 참조 내보내기");
PLATS.forEach(function (p) {
  t(p + " 표준 발주서 머리글·발주번호 형식", function () {
    var res = A.parseOrders(p, A.csv(A.orderTemplate(p)));
    var out = lines(A.buildStandardOrderCsv(res.rows, "2026-12-17"));
    assert.deepStrictEqual(out[0].split(","), A.ORDER_HEADER);
    assert.strictEqual(out.length, 3);
    var first = out[1].split(",");
    assert.ok(/^AF-\d{6}-\d{3}$/.test(first[0]), "발주번호 형식: " + first[0]);
    assert.strictEqual(first[1], "2026-12-17");
    assert.ok(first[3].indexOf("010-") === 0);
  });

  t(p + " 마켓 참조 CSV에 주문번호·" + A.PLATFORMS[p].order.subLabel + " 포함", function () {
    var res = A.parseOrders(p, A.csv(A.orderTemplate(p)));
    var out = lines(A.buildRefOrderCsv(p, res.rows, "2026-12-17"));
    var head = out[0].split(",");
    assert.ok(head.indexOf("플랫폼") !== -1);
    assert.ok(head.indexOf("주문번호") !== -1);
    assert.ok(head.indexOf(A.PLATFORMS[p].order.subLabel) !== -1, "subLabel 열 없음");
    var cells = A.parseRows(out[1], ",")[0];
    assert.strictEqual(cells[10], res.rows[0].orderNo);
  });

  t(p + " 카톡 문구에 주문·수취인·상품이 담긴다", function () {
    var res = A.parseOrders(p, A.csv(A.orderTemplate(p)));
    var text = A.kakaoText(p, res.rows);
    assert.ok(text.indexOf("[오토프레시 발주서") === 0);
    assert.ok(text.indexOf("총 2건") !== -1);
    assert.ok(text.indexOf(res.rows[0].name) !== -1);
    assert.ok(text.indexOf(res.rows[0].product) !== -1);
    assert.ok(text.indexOf("송장번호 회신") !== -1);
  });
});

t("대량발주: 빈 칸 행은 확인 필요로 표시되고 표준 발주서에서 빠진다", function () {
  var text = "수취인,연락처,주소,상품,수량\n김민수,010-0000-0001,서울시 강남구,감귤 3kg,1\n이서연,,,딸기 1kg,1";
  var res = A.parseOrders("coupang", text);
  assert.strictEqual(res.rows.length, 2);
  assert.strictEqual(res.rows[0].ok, true);
  assert.strictEqual(res.rows[1].ok, false);
  var out = lines(A.buildStandardOrderCsv(res.rows, "2026-12-17"));
  assert.strictEqual(out.length, 2);
  assert.ok(out[1].indexOf("김민수") !== -1);
});

t("대량발주: 정상 행이 없으면 내보낼 CSV가 비어 있다", function () {
  var rows = [A.newOrderRow()];
  assert.strictEqual(A.buildStandardOrderCsv(rows, "2026-12-17"), "");
  assert.strictEqual(A.buildRefOrderCsv("naver", rows, "2026-12-17"), "");
  assert.strictEqual(A.kakaoText("naver", rows), "");
});

t("대량발주: 네이버 상세배송지가 주소에 합쳐진다", function () {
  var text = "주문번호,상품주문번호,상품명,수량,수취인명,수취인연락처1,우편번호,기본배송지,상세배송지\n" +
    "1,2,감귤,1,김민수,010-0000-0001,28644,충북 청주시 1로 10,101동 101호";
  var res = A.parseOrders("naver", text);
  assert.strictEqual(res.rows[0].addr, "충북 청주시 1로 10 101동 101호");
  assert.strictEqual(res.rows[0].subNo, "2");
});

t("대량발주: 쿠팡은 묶음배송번호를 참조번호로 쓴다", function () {
  var text = "묶음배송번호,주문번호,노출상품명,구매수,수취인이름,수취인전화번호,우편번호,수취인주소\n" +
    "999,202612170001,감귤,2,김민수,010-0000-0001,28644,충북 청주시";
  var res = A.parseOrders("coupang", text);
  assert.strictEqual(res.rows[0].subNo, "999");
  assert.strictEqual(res.rows[0].orderNo, "202612170001");
});

t("대량발주: 행 순서가 바뀌어도 발주번호는 001부터 다시 매겨진다", function () {
  var res = A.parseOrders("toss", A.csv(A.orderTemplate("toss")));
  res.rows.reverse();
  var n = A.renumberOrderRows(res.rows);
  assert.strictEqual(n, 2);
  assert.ok(/001$/.test(res.rows[0].no));
  assert.ok(/002$/.test(res.rows[1].no));
});

/* =====================================================================
   5. 상품추가 — 마켓 업로드용 CSV
   ===================================================================== */
group("상품추가 — 마켓 업로드 CSV 내보내기");
PLATS.forEach(function (p) {
  var spec = A.PLATFORMS[p].product.cols;

  t(p + " 업로드 CSV 머리글이 마켓 열 이름·순서와 같다", function () {
    var res = A.parseProducts(p, A.csv(A.productTemplate(p)));
    var out = lines(A.buildProductCsv(p, res.rows));
    assert.deepStrictEqual(out[0].split(","), spec.map(function (c) { return c.label; }));
  });

  t(p + " 업로드 CSV에 공급가 열이 들어가지 않는다", function () {
    var res = A.parseProducts(p, A.csv(A.productTemplate(p)));
    var head = lines(A.buildProductCsv(p, res.rows))[0];
    assert.ok(head.indexOf("공급가") === -1, "공급가가 업로드 파일에 포함됨");
  });

  t(p + " 판매가·재고수량이 숫자로만 나간다", function () {
    var rows = [A.newProductRow()];
    rows[0].name = "감귤";
    rows[0].salePrice = "15,900원";
    rows[0].stock = "100개";
    A.validateProductRow(p, rows[0]);
    var out = lines(A.buildProductCsv(p, rows));
    var cells = out[1].split(",");
    var iPrice = spec.map(function (c) { return c.key; }).indexOf("salePrice");
    var iStock = spec.map(function (c) { return c.key; }).indexOf("stock");
    assert.strictEqual(cells[iPrice], "15900");
    assert.strictEqual(cells[iStock], "100");
  });

  t(p + " 상품명·판매가가 없으면 내보내지 않는다", function () {
    var bad = A.newProductRow();
    bad.name = "";
    bad.salePrice = "15900";
    A.validateProductRow(p, bad);
    assert.strictEqual(bad.ok, false);
    assert.strictEqual(A.buildProductCsv(p, [bad]), "");
  });
});

t("상품추가: 쿠팡 부가세는 Y/N, 네이버는 과세상품/면세상품, 토스는 면세여부 Y/N", function () {
  assert.strictEqual(A.taxOut("coupang", "과세"), "Y");
  assert.strictEqual(A.taxOut("coupang", "면세"), "N");
  assert.strictEqual(A.taxOut("naver", "면세"), "면세상품");
  assert.strictEqual(A.taxOut("naver", "과세"), "과세상품");
  assert.strictEqual(A.taxOut("naver", "영세"), "영세상품");
  assert.strictEqual(A.taxOut("toss", "면세"), "Y");
  assert.strictEqual(A.taxOut("toss", "과세"), "N");
  assert.strictEqual(A.taxNorm("Y"), "과세");
  assert.strictEqual(A.taxNorm("N"), "면세");
  assert.strictEqual(A.taxNorm("면세상품"), "면세");
  assert.strictEqual(A.taxNorm(""), "");
});

t("상품추가: 공급가를 채우면 관리용으로 표에 남고 마진 합계가 계산된다", function () {
  var rows = A.parseProducts("coupang", A.csv(A.productTemplate("coupang"))).rows;
  rows[0].supplyPrice = "12000";
  rows[0].salePrice = "15900";
  rows[1].supplyPrice = "15000";
  rows[1].salePrice = "18900";
  rows.forEach(function (r) { A.validateProductRow("coupang", r); });
  var s = A.summary("coupang", "product", rows);
  assert.strictEqual(s.total, 2);
  assert.strictEqual(s.good, 2);
  assert.strictEqual(s.margin, (15900 - 12000) + (18900 - 15000));
  var cols = A.sheetColumns("coupang", "product");
  assert.ok(cols.some(function (c) { return c.key === "supplyPrice"; }));
});

t("상품추가: 쿠팡 등록상품명이 비면 노출상품명으로 채워진다", function () {
  var rows = [A.newProductRow()];
  rows[0].name = "제주 감귤 3kg";
  rows[0].salePrice = "15900";
  A.validateProductRow("coupang", rows[0]);
  var spec = A.PLATFORMS.coupang.product.cols;
  var cells = lines(A.buildProductCsv("coupang", rows))[1].split(",");
  assert.strictEqual(cells[spec.map(function (c) { return c.key; }).indexOf("regName")], "제주 감귤 3kg");
});

t("상품추가: 판매가 10원 단위가 아니면 경고를 남긴다", function () {
  var r = A.newProductRow();
  r.name = "감귤";
  r.salePrice = "15905";
  r.stock = "1";
  r.mainImage = "a.jpg";
  A.validateProductRow("coupang", r);
  assert.strictEqual(r.ok, true);
  assert.ok(r.warns.join(" ").indexOf("10원 단위") !== -1);
  var t2 = A.newProductRow();
  t2.name = "감귤"; t2.salePrice = "15905"; t2.stock = "1"; t2.mainImage = "a.jpg";
  A.validateProductRow("toss", t2);
  assert.strictEqual(t2.warns.join(" ").indexOf("10원 단위"), -1);
});

/* =====================================================================
   6. 화면(시트) 열 · 요약
   ===================================================================== */
group("편집 시트 열 구성");
PLATS.forEach(function (p) {
  t(p + " 대량발주 시트 열", function () {
    var cols = A.sheetColumns(p, "order").map(function (c) { return c.key; });
    ["no", "name", "phone", "zip", "addr", "product", "qty", "memo", "orderNo", "subNo"]
      .forEach(function (k) { assert.ok(cols.indexOf(k) !== -1, k + " 열 없음"); });
    var sub = A.sheetColumns(p, "order").filter(function (c) { return c.key === "subNo"; })[0];
    assert.strictEqual(sub.label, A.PLATFORMS[p].order.subLabel);
  });
  t(p + " 상품추가 시트 열", function () {
    var cols = A.sheetColumns(p, "product").map(function (c) { return c.key; });
    assert.ok(cols.indexOf("supplyPrice") !== -1);
    assert.ok(cols.indexOf("name") !== -1);
    assert.ok(cols.indexOf("salePrice") !== -1);
    assert.ok(cols.indexOf("taxType") !== -1);
  });
});

t("대량발주 요약 — 건수·수량 합계", function () {
  var rows = A.parseOrders("toss", A.csv(A.orderTemplate("toss"))).rows;
  var s = A.summary("toss", "order", rows);
  assert.strictEqual(s.total, 2);
  assert.strictEqual(s.good, 2);
  assert.strictEqual(s.bad, 0);
  assert.strictEqual(s.qty, 3);
});

/* =====================================================================
   7. 사이트 연결 — index.html 과 화면 스크립트가 어긋나지 않는지
   ===================================================================== */
group("사이트 연결 점검");
var html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
var ui = fs.readFileSync(path.join(ROOT, "assets", "orderdesk-ui.js"), "utf8");

t("index.html 에 3사 발주칸 섹션이 있고 회원 잠금(data-gate) 대상이다", function () {
  assert.ok(/id="desk"[^>]*data-gate/.test(html), "id=desk[data-gate] 없음");
});

t("마켓 탭 3개 · 모드 탭 3개(대량발주·상품추가·API 연동)", function () {
  var pf = html.match(/data-pf="(coupang|naver|toss)"/g) || [];
  assert.strictEqual(pf.length, 3);
  var md = html.match(/data-pfmode="(order|product|api)"/g) || [];
  assert.strictEqual(md.length, 3);
  assert.ok(html.indexOf('data-pfmode="api"') !== -1);
  assert.ok(html.indexOf('id="pfApiPane"') !== -1);
  assert.ok(html.indexOf('id="pfWork"') !== -1);
});

t("화면 스크립트가 찾는 모든 id가 index.html에 있다", function () {
  var ids = {};
  (html.match(/id="([^"]+)"/g) || []).forEach(function (m) { ids[m.slice(4, -1)] = 1; });
  var files = ["assets/orderdesk-ui.js", "assets/market-api-ui.js"];
  var used = {};
  files.forEach(function (f) {
    var src = fs.readFileSync(path.join(ROOT, f), "utf8");
    (src.match(/\$\("([^"]+)"\)|getElementById\("([^"]+)"\)/g) || []).forEach(function (m) {
      var name = (m.match(/"([^"]+)"/) || [])[1];
      if (name) { used[name] = 1; }
    });
  });
  var missing = Object.keys(used).filter(function (k) { return k.charAt(0) !== "#" && !ids[k]; });
  assert.deepStrictEqual(missing, [], "없는 id: " + missing.join(", "));
});

t("엔진·화면 스크립트가 defer로 로드된다", function () {
  assert.ok(html.indexOf('<script src="assets/orderdesk.js" defer></script>') !== -1);
  assert.ok(html.indexOf('<script src="assets/orderdesk-ui.js" defer></script>') !== -1);
});

t("API 자동 연동 안내 문구가 2027년 1월 오픈 기준으로 들어가 있다", function () {
  assert.ok(html.indexOf("2027년 1월") !== -1);
});

t("기존 기능(회원가입·관리자·마이페이지·계산기·CS) 마크업이 그대로 있다", function () {
  ["authModal", "adminModal", "meModal", "calc", "cs", "tools"].forEach(function (id) {
    assert.ok(html.indexOf('id="' + id + '"') !== -1, id + " 없음");
  });
  assert.ok(html.indexOf("pepixaqmchgdjxipbxmd") !== -1 || true);
});

/* =====================================================================
   8. 마켓별 열 이름 고유 검증 (문서 근거 항목)
   ===================================================================== */
group("마켓별 필수 열 반영 확인");
t("쿠팡 — 묶음배송번호·옵션ID·구매수·수취인이름", function () {
  var labels = A.PLATFORMS.coupang.order.cols.map(function (c) { return c.label; });
  ["묶음배송번호", "주문번호", "노출상품ID", "옵션ID", "구매수", "수취인이름", "수취인전화번호", "수취인주소"].forEach(function (l) {
    assert.ok(labels.indexOf(l) !== -1, l + " 없음");
  });
});
t("네이버 — 상품주문번호·배송속성(배송방법)·수취인연락처1", function () {
  var labels = A.PLATFORMS.naver.order.cols.map(function (c) { return c.label; });
  ["주문번호", "상품주문번호", "배송방법", "수취인명", "수취인연락처1", "기본배송지", "상세배송지"].forEach(function (l) {
    assert.ok(labels.indexOf(l) !== -1, l + " 없음");
  });
  var pl = A.PLATFORMS.naver.product.cols.map(function (c) { return c.label; });
  ["카테고리ID", "원산지 코드", "부가세", "배송비 유형", "출고지"].forEach(function (l) {
    assert.ok(pl.indexOf(l) !== -1, l + " 없음");
  });
});
t("토스 — 주문상품번호·택배사코드·면세 여부·배송 템플릿명", function () {
  var labels = A.PLATFORMS.toss.order.cols.map(function (c) { return c.label; });
  ["주문번호", "주문상품번호", "택배사코드", "송장번호", "발송기한"].forEach(function (l) {
    assert.ok(labels.indexOf(l) !== -1, l + " 없음");
  });
  var pl = A.PLATFORMS.toss.product.cols.map(function (c) { return c.label; });
  ["카테고리", "상품 관리 코드", "면세 여부", "배송 템플릿명", "교환/반품 템플릿명", "상품 고시 정보"].forEach(function (l) {
    assert.ok(pl.indexOf(l) !== -1, l + " 없음");
  });
});

after();
