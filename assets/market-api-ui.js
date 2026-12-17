/* 오토프레시 AutoFresh — 3사 발주칸 API 연동 패널 화면 연결
   순수 로직은 assets/market-api.js(AFMarketAPI)에 있습니다.
   ※ 입력한 키는 메모리에만 있고(새로고침하면 사라짐) 어디에도 저장·기록하지 않습니다. */
(function () {
  "use strict";

  var M = window.AFMarketAPI;
  if (!M) { return; }

  function $(id) { return document.getElementById(id); }
  var el = {};
  var cur = "coupang";
  var typed = { coupang: {}, naver: {}, toss: {} };

  function toast(text) {
    var t = $("#toast");
    if (!t) { return; }
    t.textContent = text;
    t.className = "toast on";
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.className = "toast"; }, 2400);
  }

  function withTimeout(promise, ms) {
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () { reject(new Error("시간 초과(" + Math.round(ms / 1000) + "초)")); }, ms);
      promise.then(function (v) { clearTimeout(timer); resolve(v); }, function (e) { clearTimeout(timer); reject(e); });
    });
  }

  /* ---------------- 배지 · 로그 ---------------- */
  function setBadge(state) {
    if (!el.badge) { return; }
    var txt = { none: "미연결", wait: "확인 중…", ok: "테스트 성공", error: "오류" }[state] || "미연결";
    el.badge.className = "pf-badge is-" + (state || "none");
    el.badgeTxt.textContent = txt;
  }

  function renderLines(lines) {
    if (!el.log) { return; }
    el.log.hidden = false;
    el.log.textContent = (lines || []).join("\n");
  }

  /* ---------------- 마켓별 입력 폼 ---------------- */
  function collect() {
    var out = {};
    if (el.fields) {
      Array.prototype.forEach.call(el.fields.querySelectorAll("input[data-key]"), function (inp) {
        out[inp.getAttribute("data-key")] = inp.value;
      });
    }
    typed[cur] = out;
    return out;
  }

  function renderFields() {
    var conf = M.MARKET_FIELDS[cur];
    el.fields.innerHTML = "";
    conf.fields.forEach(function (f) {
      var wrap = document.createElement("div");
      wrap.className = "pf-field";
      var lab = document.createElement("label");
      lab.setAttribute("for", "pfApi_" + f.key);
      lab.textContent = f.label;
      var inp = document.createElement("input");
      inp.type = f.secret ? "password" : "text";
      inp.id = "pfApi_" + f.key;
      inp.setAttribute("autocomplete", "off");
      inp.setAttribute("autocapitalize", "off");
      inp.setAttribute("spellcheck", "false");
      inp.placeholder = f.ph || "";
      inp.value = typed[cur][f.key] || "";
      inp.setAttribute("data-key", f.key);
      inp.addEventListener("input", function () { typed[cur][f.key] = inp.value; });
      wrap.appendChild(lab);
      wrap.appendChild(inp);
      el.fields.appendChild(wrap);
    });
  }

  function renderStatic() {
    var conf = M.MARKET_FIELDS[cur];
    el.title.textContent = conf.full + " 연동 설정 · 테스트";
    el.extra.innerHTML = "<ul>" + conf.extra.map(function (t) { return "<li>" + t + "</li>"; }).join("") + "</ul>";
    el.endpoint.textContent = M.ENDPOINT;
  }

  function setMarket(p) {
    if (!M.MARKET_FIELDS[p] || p === cur) { return; }
    collect();
    cur = p;
    renderFields();
    renderStatic();
    setBadge("none");
    if (el.log) { el.log.hidden = true; el.log.textContent = ""; }
  }

  /* ---------------- API 연결 테스트 ---------------- */
  function test() {
    var values = collect();
    var v = M.validateCredentials(cur, values);

    if (!v.ok) {
      setBadge("error");
      renderLines(
        ["입력값을 먼저 확인해 주세요.", "구조 검증(Mock): 실패"].concat(v.errors.map(function (e) { return "· " + e; }))
      );
      toast("입력값을 확인해 주세요 (형식 검증 실패)");
      return;
    }

    setBadge("wait");
    el.test.disabled = true;
    renderLines(["요청 중… " + M.ENDPOINT]);

    var req = M.buildRequest("test", cur, values);
    withTimeout(fetch(req.url, req.init), 15000)
      .then(function (res) {
        return res.text().then(function (text) { return { res: res, text: text }; });
      })
      .then(function (r) {
        var data = null;
        try { data = JSON.parse(r.text); } catch (e) { data = null; }

        if (!data) {
          setBadge("error");
          renderLines(M.unreachable("HTTP " + r.res.status + " · JSON 응답이 아닙니다", cur, v).lines);
          return;
        }
        if (r.res.status === 404) {
          setBadge("error");
          renderLines(M.unreachable("HTTP 404 · market-api-proxy 함수 미배포", cur, v).lines);
          return;
        }
        var d = M.describe(data, r.res.status);
        setBadge(d.state);
        renderLines(d.lines);
        toast(d.state === "ok" ? M.MARKET_FIELDS[cur].name + " API 연결 테스트 성공" : "테스트 결과: " + d.badge);
      })
      .catch(function (e) {
        setBadge("error");
        renderLines(M.unreachable(String((e && e.message) || e), cur, v).lines);
        toast("중계 함수에 연결하지 못했습니다 (미배포 가능)");
      })
      .then(function () {
        el.test.disabled = false;
      });
  }

  /* ---------------- 고정 IP 확인 ---------------- */
  function checkIp() {
    el.ipBtn.disabled = true;
    el.ip.textContent = "확인 중…";
    el.ipNote.textContent = "";
    var req = M.buildRequest("check-ip");
    withTimeout(fetch(req.url, req.init), 15000)
      .then(function (res) {
        return res.text().then(function (text) { return { res: res, text: text }; });
      })
      .then(function (r) {
        var data = null;
        try { data = JSON.parse(r.text); } catch (e) { data = null; }
        if (!data || !data.ip) {
          el.ip.textContent = "확인 불가 (HTTP " + r.res.status + ")";
          el.ipNote.innerHTML = "중계 함수가 아직 배포되지 않았습니다. 배포 후 <code>" + M.ENDPOINT + "</code> 가 응답하면 IP가 표시됩니다.";
          return;
        }
        el.ip.textContent = data.ip;
        el.ipNote.innerHTML = (data.fixedIp
          ? "✅ <b>고정 IP 프록시(FIXIE) 경유</b> — 이 IP를 마켓 IP 등록란에 넣으세요."
          : "⚠️ <b>프록시 미경유</b> — Supabase 기본 IP입니다. 마켓에 등록한 고정 IP와 다르면 인증이 거절됩니다. <code>FIXIE_URL</code> 시크릿을 설정하세요.");
        renderLines(M.describe(Object.assign({ ok: true }, data), r.res.status).lines);
      })
      .catch(function (e) {
        el.ip.textContent = "확인 실패";
        el.ipNote.textContent = "중계 함수에 연결하지 못했습니다: " + ((e && e.message) || e);
      })
      .then(function () {
        el.ipBtn.disabled = false;
      });
  }

  function clearAll() {
    el.fields.innerHTML = "";
    typed[cur] = {};
    renderFields();
    setBadge("none");
    if (el.log) { el.log.hidden = true; el.log.textContent = ""; }
    el.ip.textContent = "아직 확인하지 않음";
    el.ipNote.textContent = "";
    toast("입력값을 지웠습니다 (어디에도 저장하지 않습니다)");
  }

  /* ---------------- 초기화 ---------------- */
  function init() {
    el.pane = $("pfApiPane");
    el.title = $("pfApiTitle");
    el.badge = $("pfApiBadge");
    el.badgeTxt = $("pfApiBadgeTxt");
    el.fields = $("pfApiFields");
    el.test = $("pfApiTest");
    el.clear = $("pfApiClear");
    el.ipBtn = $("pfApiIpBtn");
    el.ip = $("pfApiIp");
    el.ipNote = $("pfApiIpNote");
    el.endpoint = $("pfApiEndpoint");
    el.log = $("pfApiLog");
    el.extra = $("pfApiExtra");
    if (!el.pane || !el.fields) { return; }

    var st = window.AFOrderDeskUI && window.AFOrderDeskUI.state;
    if (st && M.MARKET_FIELDS[st.p]) { cur = st.p; }

    el.test.addEventListener("click", test);
    el.clear.addEventListener("click", clearAll);
    el.ipBtn.addEventListener("click", checkIp);

    renderFields();
    renderStatic();
    setBadge("none");
    if (el.endpoint) { el.endpoint.textContent = M.ENDPOINT; }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  window.AFMarketAPIUI = { setMarket: setMarket, current: function () { return cur; } };
})();
