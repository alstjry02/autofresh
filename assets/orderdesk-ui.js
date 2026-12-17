/* 오토프레시 AutoFresh — 3사 전용 발주칸 화면 연결(UI)
   순수 로직은 assets/orderdesk.js(AFOrderDesk)에 있고, 이 파일은 그 결과를 표·버튼·안내문에 연결만 합니다. */
(function () {
  "use strict";

  var A = window.AFOrderDesk;
  if (!A) { return; }

  function $(id) { return document.getElementById(id); }
  var el = {};
  var state = { p: "coupang", m: "order", rows: [], seq: 0, cache: {}, cols: [], hasNo: false };

  /* ---------------- 공통 ---------------- */
  function toast(text) {
    var t = $("#toast");
    if (!t) { return; }
    t.textContent = text;
    t.className = "toast on";
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.className = "toast"; }, 2200);
  }

  function download(name, text) {
    var blob = new Blob([text], { type: "text/csv;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1200);
  }

  function copyText(text, okMsg) {
    var done = function () { toast(okMsg); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(fallback);
    } else { fallback(); }
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-1000px";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); done(); }
      catch (e) { toast("복사가 막혔어요. 표를 길게 눌러 직접 복사해 주세요."); }
      ta.remove();
    }
  }

  function msg(kind, text) {
    el.msg.className = "msg " + kind;
    el.msg.textContent = text;
    el.msg.hidden = false;
  }

  function shortName() { return A.PLATFORMS[state.p].short; }
  function modeName() { return state.m === "order" ? "대량발주" : "상품추가"; }

  function save() { state.cache[state.p + ":" + state.m] = { rows: state.rows, seq: state.seq }; }
  function restore() {
    var c = state.cache[state.p + ":" + state.m];
    state.rows = c ? c.rows : [];
    state.seq = c ? c.seq : 0;
  }

  /* ---------------- 탭 / 모드 ---------------- */
  function paintPlatform() {
    var btns = el.plat.querySelectorAll("button[data-pf]");
    Array.prototype.forEach.call(btns, function (b) {
      var on = b.getAttribute("data-pf") === state.p;
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
  }

  function paintMode() {
    var btns = el.mode.querySelectorAll("button[data-pfmode]");
    Array.prototype.forEach.call(btns, function (b) {
      var on = b.getAttribute("data-pfmode") === state.m;
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
  }

  function setPlatform(p) {
    if (p === state.p) { return; }
    save();
    state.p = p;
    restore();
    paintPlatform();
    renderAll();
  }

  function setMode(m) {
    if (m === state.m) { return; }
    save();
    state.m = m;
    restore();
    paintMode();
    renderAll();
  }

  /* ---------------- 안내문 ---------------- */
  function renderNotes() {
    var p = A.PLATFORMS[state.p];
    var title = state.m === "order"
      ? "대량발주 — " + p.full + " 주문서를 그대로 읽습니다"
      : "상품추가 — " + p.full + " 상품 일괄등록 양식";

    var notes = (state.m === "product" ? p.productNotes || p.notes : p.notes).slice();
    if (state.m === "product") {
      notes.push("공급가는 마켓 업로드 양식에 없는 <b>관리용</b> 항목이라, 내려받는 업로드 CSV에는 포함되지 않습니다.");
    }

    el.note.innerHTML = "<b>" + title + "</b><ul>" +
      notes.map(function (n) { return "<li>" + n + "</li>"; }).join("") + "</ul>";

    el.hint.innerHTML = state.m === "order"
      ? "<b>주문서 파일을 올리면</b> 마켓 주문 열(주문번호·옵션·수취인·배송지)을 읽어 <b>오토프레시 표준 발주서</b>로 바꿉니다. 여기서 내려받은 양식에 채운 파일도, 마켓에서 내려받은 주문 엑셀(CSV 저장)도 됩니다. 머리글이 있으면 열 순서를 알아서 맞추고, 없으면 양식 순서대로 읽습니다."
      : "<b>상품 목록 파일을 올리면</b> 상품명·옵션·공급가/판매가·원산지·과세구분·배송비·출고지를 읽어 편집 표로 만듭니다. 표에서 고친 뒤 <b>마켓 업로드용 CSV</b>로 내보내면 됩니다. 옵션이 여러 개면 한 줄에 옵션 하나씩 넣어 주세요.";

    el.detail.innerHTML = p.tips + "<br><br><b>내려받는 양식 구성</b> — " +
      (state.m === "order"
        ? p.order.cols.map(function (c) { return "<code>" + c.label + "</code>"; }).join(" ")
        : p.product.cols.map(function (c) { return "<code>" + c.label + "</code>"; }).join(" ")) +
      "<br>마켓 양식은 판매자센터 개편 때 열 이름이 바뀔 수 있습니다. 업로드 전에 마켓에서 받은 최신 양식과 열 이름을 한 번만 대조해 주세요.";

    el.tplLabel.textContent = shortName() + " " + (state.m === "order" ? "주문서 양식" : "상품 일괄등록 양식");
  }

  function renderButtons() {
    if (state.m === "order") {
      el.dl.textContent = "표준 발주서 CSV 다운로드";
      el.dl2.hidden = false;
      el.dl2.textContent = "마켓 주문 참조 포함 CSV";
      el.copy.hidden = false;
    } else {
      el.dl.textContent = "마켓 업로드용 상품 CSV 다운로드";
      el.dl2.hidden = true;
      el.copy.hidden = true;
    }
  }

  /* ---------------- 표 ---------------- */
  function renderHead() {
    el.head.innerHTML = "";
    var tr = document.createElement("tr");
    if (state.m === "product") {
      var st = document.createElement("th");
      st.textContent = "상태";
      st.style.minWidth = "50px";
      tr.appendChild(st);
    }
    state.cols.forEach(function (c) {
      var th = document.createElement("th");
      th.textContent = c.label;
      if (c.w) { th.style.minWidth = c.w + "px"; }
      tr.appendChild(th);
    });
    var del = document.createElement("th");
    del.setAttribute("aria-label", "행 삭제");
    tr.appendChild(del);
    el.head.appendChild(tr);
  }

  function renderRows() {
    el.body.innerHTML = "";
    state.rows.forEach(function (r, i) {
      var tr = document.createElement("tr");

      if (state.m === "product") {
        var st = document.createElement("td");
        st.className = "pf-st " + (r.ok ? "is-ok" : "is-bad");
        st.textContent = r.ok ? "✓" : "!";
        st.title = (r.warns || []).join(" · ");
        tr.appendChild(st);
      }

      state.cols.forEach(function (c) {
        var td = document.createElement("td");
        if (c.ro) {
          td.textContent = r.no || "—";
          td.style.color = r.ok ? "#0F7A47" : "#8A6316";
          td.style.whiteSpace = "nowrap";
          td.style.fontWeight = "700";
        } else {
          td.textContent = r[c.key] == null ? "" : String(r[c.key]);
          td.setAttribute("contenteditable", "true");
          td.setAttribute("spellcheck", "false");
          td.dataset.key = c.key;
          td.dataset.idx = String(i);
          if (c.wide) { td.className = "wide"; }
        }
        tr.appendChild(td);
      });

      var del = document.createElement("td");
      del.className = "row-del";
      var btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = "×";
      btn.setAttribute("aria-label", (i + 1) + "번째 행 삭제");
      btn.dataset.del = String(i);
      del.appendChild(btn);
      tr.appendChild(del);
      el.body.appendChild(tr);
    });

    var empty = !state.rows.length;
    el.wrap.hidden = empty;
    el.cap.hidden = empty;
    el.dlWrap.hidden = empty;
    if (empty) { el.count.textContent = "—"; }
  }

  function renderSummary() {
    if (!state.rows.length) { el.count.textContent = "—"; return; }
    var s = A.summary(state.p, state.m, state.rows);
    var parts = ["총 " + s.total + "건"];
    if (s.good) { parts.push((state.m === "order" ? "입력 완료 " : "내보낼 수 있음 ") + s.good + "건"); }
    if (s.bad) { parts.push("확인 필요 " + s.bad + "건"); }
    if (state.m === "order" && s.qty > 0) { parts.push("수량 합계 " + s.qty + "개"); }
    if (state.m === "product" && s.margin !== null && s.margin !== undefined) {
      parts.push("예상 마진 합계 " + Math.round(s.margin).toLocaleString("ko-KR") + "원");
    }
    el.count.textContent = parts.join(" · ");
  }

  function render() {
    state.cols = A.sheetColumns(state.p, state.m);
    state.hasNo = state.cols.some(function (c) { return c.key === "no"; });
    renderHead();
    renderRows();
    renderSummary();
  }

  function renderAll() {
    var apiMode = state.m === "api";
    if (el.work) { el.work.hidden = apiMode; }
    if (el.apiPane) { el.apiPane.hidden = !apiMode; }

    if (apiMode) {
      renderApiNotes();
    } else {
      renderNotes();
      renderButtons();
      render();
    }

    el.msg.hidden = true;
    el.fileLabel.style.display = "none";
    el.fileLabel.textContent = "";
    syncApi();
  }

  /* API 연동 탭 안내문 */
  function renderApiNotes() {
    var p = A.PLATFORMS[state.p];
    el.note.innerHTML = "<b>API 연동 — " + p.full + "</b><ul>" +
      "<li>마켓에서 발급한 키를 넣고 <b>[API 연결 테스트]</b>를 누르면 중계 함수(<code>market-api-proxy</code>)가 인증을 대신 확인합니다.</li>" +
      "<li><b>실시간 API 자동 연동은 2027년 1월 정식 오픈 이후 순차 지원 예정</b>입니다. 지금 테스트는 연동 준비 상태만 알려드립니다.</li>" +
      "<li>고정 IP가 등록되지 않은 키는 401/403이 나옵니다. <b>IP 확인</b>으로 나온 주소를 마켓 IP 등록란에 넣으세요.</li>" +
      "</ul>";
    el.hint.innerHTML = "입력한 키는 <b>이 브라우저 메모리에만</b> 있고 어디에도 저장하지 않습니다. 새로고침하면 사라집니다.";
  }

  /* 마켓을 바꾸면 API 패널의 입력 폼도 그 마켓 것으로 바뀝니다. */
  function syncApi() {
    if (state.m !== "api") { return; }
    if (window.AFMarketAPIUI && window.AFMarketAPIUI.setMarket) {
      window.AFMarketAPIUI.setMarket(state.p);
    }
  }

  /* ---------------- 값 바뀔 때 ---------------- */
  function renumber() {
    if (state.m !== "order") { return; }
    state.seq = A.renumberOrderRows(state.rows);
    Array.prototype.forEach.call(el.body.children, function (tr, i) {
      var r = state.rows[i];
      if (!r || !tr.firstChild) { return; }
      tr.firstChild.textContent = r.no || "—";
      tr.firstChild.style.color = r.ok ? "#0F7A47" : "#8A6316";
    });
  }

  function sync(i) {
    var r = state.rows[i];
    if (!r) { return; }
    if (state.m === "order") { A.validateOrderRow(r); }
    else { A.validateProductRow(state.p, r); }

    var tr = el.body.children[i];
    if (tr) {
      if (state.m === "product") {
        var st = tr.firstChild;
        if (st) {
          st.className = "pf-st " + (r.ok ? "is-ok" : "is-bad");
          st.textContent = r.ok ? "✓" : "!";
          st.title = (r.warns || []).join(" · ");
        }
      }
    }
    renumber();
    renderSummary();
  }

  function addRows(n) {
    for (var k = 0; k < n; k++) {
      state.rows.push(state.m === "order" ? A.newOrderRow() : A.newProductRow());
    }
    renderRows();
    renumber();
    renderSummary();
    el.dlWrap.hidden = false;
    var trs = el.body.children;
    var first = trs[trs.length - n];
    if (first) {
      var cell = state.m === "product" ? first.children[1] : first.children[1];
      if (cell) { cell.focus(); }
    }
    msg("ok", n + "행을 추가했습니다. 칸을 눌러 입력하세요. (탭: 다음 칸 / Enter: 아래 칸)");
  }

  /* ---------------- 파일 · 실행 ---------------- */
  function run() {
    var text = el.input.value;
    if (!String(text).trim()) {
      msg("err", "주문서·상품 파일을 올리거나 붙여넣기 칸에 내용을 넣어 주세요.");
      return false;
    }
    var res = state.m === "order" ? A.parseOrders(state.p, text) : A.parseProducts(state.p, text);
    if (!res.rows.length) {
      msg("err", "읽을 수 있는 행이 없습니다. 머리글 줄까지 함께 넣었는지 확인해 주세요.");
      return false;
    }
    state.rows = res.rows;
    state.seq = 0;
    render();
    renumber();
    renderSummary();

    var s = A.summary(state.p, state.m, state.rows);
    var parts = [];
    if (!res.headerFound) {
      parts.push("머리글을 찾지 못해 양식 순서대로 읽었습니다. 표에서 열이 밀리지 않았는지 확인하세요.");
    }
    if (res.notes && res.notes.length) {
      parts.push("필수 열을 찾지 못했습니다: " + res.notes.join(", "));
    }
    if (s.bad) {
      parts.push("총 " + s.total + "건 중 " + s.good + "건만 내보낼 수 있습니다. 빈 칸을 채우면 바로 포함됩니다.");
    }
    if (parts.length) { msg("warn", parts.join(" ")); }
    else { msg("ok", s.total + "건을 불러왔습니다. 표에서 확인한 뒤 내려받으세요."); }
    return true;
  }

  function clearAll() {
    state.rows = [];
    state.seq = 0;
    el.input.value = "";
    el.body.innerHTML = "";
    el.msg.hidden = true;
    el.fileLabel.style.display = "none";
    el.fileLabel.textContent = "";
    renderRows();
    msg("ok", "표를 비웠습니다. [+ 행 추가]로 직접 입력하거나 파일을 다시 올려 주세요.");
  }

  function readFile(file) {
    el.fileLabel.style.display = "block";
    el.fileLabel.textContent = "⏳ " + file.name + " 읽는 중…";
    if (/\.xlsx?$/i.test(file.name)) {
      el.fileLabel.textContent = "⚠️ " + file.name + " — 엑셀 파일은 CSV로 저장해 주세요";
      msg("warn", "엑셀(.xlsx)은 이 칸에서 바로 읽지 못합니다. 엑셀에서 [다른 이름으로 저장 → CSV UTF-8]로 저장해 올리거나, 표를 복사해 붙여넣기 칸에 넣어 주세요.");
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      el.fileLabel.textContent = "⚠️ " + file.name + " — 파일이 너무 큽니다 (3MB 이하 권장)";
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      var dec = A.decodeBytes(new Uint8Array(reader.result));
      var text = String(dec.text || "").replace(/^\uFEFF/, "");
      if (!text.trim()) {
        el.fileLabel.textContent = "⚠️ " + file.name + " — 내용이 비어 있습니다";
        msg("err", "파일이 비어 있습니다. 다른 파일을 선택해 주세요.");
        return;
      }
      el.input.value = text;
      var ok = run();
      el.fileLabel.textContent = (ok ? "✅ " : "⚠️ ") + file.name + " · " + dec.enc + " 인식";
    };
    reader.onerror = function () {
      el.fileLabel.textContent = "⚠️ " + file.name + " — 읽지 못했습니다";
    };
    reader.readAsArrayBuffer(file);
  }

  function getText() { return el.input.value; }

  /* ---------------- 내려받기 ---------------- */
  function downloadTemplate() {
    var rows = state.m === "order" ? A.orderTemplate(state.p) : A.productTemplate(state.p);
    var name = "오토프레시_" + shortName() + "_" + (state.m === "order" ? "주문서" : "상품일괄등록") + "_양식.csv";
    download(name, A.csv(rows));
    toast(shortName() + " " + (state.m === "order" ? "주문서" : "상품") + " 양식을 내려받았습니다. 예시 행은 지우고 쓰세요");
  }

  function downloadRows(kind) {
    var stamp = A.todayStamp();
    var text, name;
    if (state.m === "order") {
      if (kind === "ref") {
        text = A.buildRefOrderCsv(state.p, state.rows, A.todayIso());
        name = "오토프레시_발주서_" + shortName() + "_주문참조_" + stamp + ".csv";
      } else {
        text = A.buildStandardOrderCsv(state.rows, A.todayIso());
        name = "오토프레시_표준발주서_" + stamp + ".csv";
      }
    } else {
      text = A.buildProductCsv(state.p, state.rows);
      name = "오토프레시_상품_" + shortName() + "_업로드용_" + stamp + ".csv";
    }
    if (!text) {
      msg("err", state.m === "order"
        ? "내보낼 행이 없습니다. 수취인·주소·상품을 확인해 주세요."
        : "내보낼 행이 없습니다. 상품명과 판매가를 확인해 주세요.");
      return;
    }
    download(name, text);
    var s = A.summary(state.p, state.m, state.rows);
    toast(s.good + "건을 내려받았습니다" + (s.bad ? " (확인 필요 " + s.bad + "건 제외)" : ""));
  }

  function copyKakao() {
    var t = A.kakaoText(state.p, state.rows);
    if (!t) {
      msg("err", "복사할 행이 없습니다. 수취인·주소·상품을 확인해 주세요.");
      return;
    }
    copyText(t, "발주 문구를 복사했어요. 카카오톡·문자에 붙여넣으세요.");
  }

  /* ---------------- 이벤트 ---------------- */
  function bind() {
    Array.prototype.forEach.call(el.plat.querySelectorAll("button[data-pf]"), function (b) {
      b.addEventListener("click", function () { setPlatform(b.getAttribute("data-pf")); });
    });
    Array.prototype.forEach.call(el.mode.querySelectorAll("button[data-pfmode]"), function (b) {
      b.addEventListener("click", function () { setMode(b.getAttribute("data-pfmode")); });
    });

    el.tpl.addEventListener("click", downloadTemplate);
    el.sample.addEventListener("click", function () {
      el.input.value = A.sampleCsv(state.p, state.m);
      run();
    });
    el.clear.addEventListener("click", clearAll);
    el.run.addEventListener("click", function () { run(); });
    el.add1.addEventListener("click", function () { addRows(1); });
    el.add5.addEventListener("click", function () { addRows(5); });
    el.rowsClear.addEventListener("click", function () {
      state.rows = [];
      state.seq = 0;
      renderRows();
      msg("ok", "표를 비웠습니다. [+ 행 추가]로 다시 시작하세요.");
    });
    el.dl.addEventListener("click", function () { downloadRows("std"); });
    el.dl2.addEventListener("click", function () { downloadRows("ref"); });
    el.copy.addEventListener("click", copyKakao);

    el.body.addEventListener("input", function (e) {
      var td = e.target.closest ? e.target.closest("td[contenteditable]") : null;
      if (!td) { return; }
      var i = Number(td.dataset.idx), k = td.dataset.key;
      var r = state.rows[i];
      if (!r) { return; }
      r[k] = td.textContent.replace(/\s+/g, " ").trim();
      sync(i);
    });

    el.body.addEventListener("keydown", function (e) {
      if (e.key !== "Enter") { return; }
      var td = e.target.closest ? e.target.closest("td[contenteditable]") : null;
      if (!td) { return; }
      e.preventDefault();
      var i = Number(td.dataset.idx), k = td.dataset.key;
      var nextTr = el.body.children[i + 1];
      var target = nextTr ? nextTr.querySelector('td[data-key="' + k + '"]') : null;
      if (target) { target.focus(); } else { td.blur(); }
    });

    el.body.addEventListener("click", function (e) {
      var btn = e.target.closest ? e.target.closest("button[data-del]") : null;
      if (!btn) { return; }
      var i = Number(btn.dataset.del);
      state.rows.splice(i, 1);
      renderRows();
      renumber();
      renderSummary();
      toast("행을 삭제했습니다 · " + state.rows.length + "건 남음");
    });

    el.drop.addEventListener("click", function () { el.file.click(); });
    el.drop.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); el.file.click(); }
    });
    ["dragenter", "dragover"].forEach(function (ev) {
      el.drop.addEventListener(ev, function (e) { e.preventDefault(); el.drop.classList.add("is-over"); });
    });
    ["dragleave", "dragend"].forEach(function (ev) {
      el.drop.addEventListener(ev, function () { el.drop.classList.remove("is-over"); });
    });
    el.drop.addEventListener("drop", function (e) {
      e.preventDefault();
      el.drop.classList.remove("is-over");
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) { readFile(f); }
    });
    el.file.addEventListener("change", function () {
      var f = el.file.files && el.file.files[0];
      if (f) { readFile(f); }
      el.file.value = "";
    });
  }

  function init() {
    el.plat = $("pfPlat");
    el.mode = $("pfMode");
    el.work = $("pfWork");
    el.apiPane = $("pfApiPane");
    el.note = $("pfNote");
    el.hint = $("pfHint");
    el.detail = $("pfDetail");
    el.tpl = $("pfTpl");
    el.tplLabel = $("pfTplLabel");
    el.input = $("pfInput");
    el.sample = $("pfSample");
    el.clear = $("pfClear");
    el.run = $("pfRun");
    el.drop = $("pfDrop");
    el.file = $("pfFile");
    el.fileLabel = $("pfFileLabel");
    el.add1 = $("pfAdd1");
    el.add5 = $("pfAdd5");
    el.rowsClear = $("pfRowsClear");
    el.msg = $("pfMsg");
    el.wrap = $("pfWrap");
    el.head = $("pfHead");
    el.body = $("pfBody");
    el.cap = $("pfCap");
    el.count = $("pfCount");
    el.dlWrap = $("pfDlWrap");
    el.dl = $("pfDl");
    el.dl2 = $("pfDl2");
    el.copy = $("pfCopy");

    if (!el.plat || !el.mode || !el.body) { return; }
    bind();
    paintPlatform();
    paintMode();
    renderAll();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  /* 다른 스크립트에서 확인할 수 있게 최소 상태만 노출 (테스트·디버그용) */
  window.AFOrderDeskUI = { state: state, getText: getText };
})();
