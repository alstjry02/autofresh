/* 오토프레시 AutoFresh — 회원가입 · 로그인 (Supabase)
   프론트에는 publishable(anon) 키만 사용합니다. service_role 키는 절대 넣지 않습니다. */
(function () {
  "use strict";

  var SB_URL = "https://pepixaqmchgdjxipbxmd.supabase.co";
  var SB_KEY = "sb_publishable_gEpu0PTS3_kyOE_vhHXBlw_ysKr7lay";

  var sb = null;
  if (window.supabase && window.supabase.createClient) {
    sb = window.supabase.createClient(SB_URL, SB_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
    });
  }

  var ADMIN_EMAIL = "alstjry02@gmail.com";
  var state = { id: null, role: null, name: null, company: null, email: null, status: null, gender: null, phone: null, birth: null, biz: null, created: null, loginId: null };

  /* ---------------- helpers ---------------- */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function toast(msg, kind) {
    var t = $("#toast");
    if (!t) { return; }
    t.textContent = msg;
    t.className = "toast on" + (kind ? " " + kind : "");
    clearTimeout(t._tm);
    t._tm = setTimeout(function () { t.className = "toast"; }, 3800);
  }
  function digits(v) { return String(v || "").replace(/[^0-9]/g, ""); }

  var MSG = {
    required: "필수 항목을 모두 입력해 주세요.",
    email: "아이디는 이메일 형식으로 입력해 주세요. (예: name@example.com)",
    pass: "비밀번호는 8자 이상으로 입력해 주세요.",
    pass2: "비밀번호가 서로 다릅니다.",
    name: "이름을 입력해 주세요.",
    birth: "생년월일은 8자리(YYYYMMDD)로 정확히 입력해 주세요.",
    phone: "휴대폰번호는 010-0000-0000 형식으로 입력해 주세요.",
    biz: "사업자등록번호 10자리 숫자를 입력해 주세요.",
    bizsum: "사업자등록번호가 올바르지 않습니다. 국세청 홈택스에서 번호를 다시 확인해 주세요.",
    gender: "성별을 선택해 주세요.",
    agree: "이용약관과 개인정보 수집·이용에 동의해 주세요."
  };

  function validEmail(v) { return /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(String(v || "").trim()); }
  function validPhone(v) { return /^010-\d{4}-\d{4}$/.test(String(v || "").trim()); }
  function validBirth(v) {
    var d = digits(v);
    if (d.length !== 8) { return false; }
    var y = +d.slice(0, 4), m = +d.slice(4, 6), day = +d.slice(6, 8);
    if (y < 1900 || m < 1 || m > 12 || day < 1) { return false; }
    var dt = new Date(y, m - 1, day);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== day) { return false; }
    var now = new Date();
    if (dt > now) { return false; }
    return true;
  }
  /* 대한민국 사업자등록번호 가중치 체크섬 (1,3,7,1,3,7,1,3,5 + 9번째 자리 carry) */
  function validBiz(v) {
    var d = digits(v);
    if (d.length !== 10) { return false; }
    var w = [1, 3, 7, 1, 3, 7, 1, 3, 5];
    var sum = 0;
    for (var i = 0; i < 9; i++) { sum += w[i] * (+d[i]); }
    sum += Math.floor((+d[8]) * 5 / 10);
    return ((10 - (sum % 10)) % 10) === (+d[9]);
  }

  /* ---------------- gate ---------------- */
  function buildGates() {
    $$("[data-gate]").forEach(function (sec) {
      var wrap = sec.querySelector(".wrap");
      if (!wrap || wrap.querySelector(".gate-card")) { return; }
      var head = wrap.querySelector(".sec-head");
      var body = document.createElement("div");
      body.className = "gate-body";
      Array.prototype.slice.call(wrap.children).forEach(function (ch) {
        if (ch !== head) { body.appendChild(ch); }
      });
      var card = document.createElement("div");
      card.className = "gate-card";
      card.innerHTML =
        '<div class="gate-ico" aria-hidden="true">🔒</div>' +
        '<h3>회원 전용 실무 도구</h3>' +
        '<p>무료 회원가입 후 <b>즉시</b> 이용할 수 있습니다. 발주서·송장 변환기, 대량발주 업로드, 웹 시트 에디터, 3사(쿠팡·스마트스토어·토스쇼핑) 전용 발주칸, 원클릭 상품 등록(3사 권장 판매가·일괄등록 CSV), 실시간 순수익 정산판, 출고 마감 지각 알람, 수익 계산기 2종, CS 자동 응대까지 전부 무료입니다.</p>' +
        '<div class="gate-btns">' +
        '<button type="button" class="btn primary" data-open-auth="farm">🚜 농가 회원가입</button>' +
        '<button type="button" class="btn dark" data-open-auth="seller">🛒 셀러 회원가입</button>' +
        '<button type="button" class="btn ghost" data-open-auth="login">🔐 로그인</button>' +
        "</div>" +
        '<p class="gate-fine">가입비·이용료 0원 · 입력하신 발주·송장 데이터는 서버로 전송되지 않습니다.</p>';
      wrap.appendChild(card);
      wrap.appendChild(body);
    });
  }

  function setLocked(locked) {
    document.body.classList.toggle("gate-locked", !!locked);
    document.body.classList.remove("auth-pending");
    $$("[data-gate]").forEach(function (s) { s.classList.toggle("is-locked", !!locked); });
  }

  /* ---------------- auth UI ---------------- */
  function paint() {
    var logged = !!state.email;
    var isAdmin = state.role === "admin";
    $$('[data-auth="out"]').forEach(function (el) { el.hidden = logged; });
    $$('[data-auth="in"]').forEach(function (el) { el.hidden = !logged; });
    var nm = $("#authName");
    if (nm) { nm.textContent = state.name || (state.email || "").split("@")[0]; }
    var badge = $("#authRole");
    if (badge) {
      var RB = {
        admin: { t: "👑 마스터 관리자", c: "is-admin" },
        farm: { t: "농가 회원", c: "is-farm" },
        seller: { t: "셀러 회원", c: "is-seller" }
      };
      var rb = RB[state.role] || { t: "회원", c: "is-seller" };
      badge.textContent = rb.t;
      badge.className = "role-badge " + rb.c;
    }
    var co = $("#authCompany");
    if (co) { co.textContent = state.company || ""; co.hidden = !state.company; }
    var meBtn = $("#meOpen");
    if (meBtn) { meBtn.hidden = !logged; }
    var adb = $("#adminOpen");
    if (adb) { adb.hidden = !isAdmin; }
    if (!isAdmin) { closeAdmin(); }
    if (!logged) { closeMe(); }
    setLocked(!logged);
    if (logged && state.role && state.role !== "admin") {
      var btn = $('.sw-btn[data-view="' + (state.role === "farm" ? "farm" : "seller") + '"]');
      if (btn && !btn.classList.contains("is-on")) { btn.click(); }
    }
  }

  function applyUser(user, profile) {
    if (!user) {
      state = { id: null, role: null, name: null, company: null, email: null, status: null, gender: null, phone: null, birth: null, biz: null, created: null, loginId: null };
      paint();
      return;
    }
    var meta = user.user_metadata || {};
    var email = user.email || "";
    var role = (profile && profile.role) || meta.role || null;
    if (isAdminEmail(email)) { role = "admin"; }
    state = {
      id: user.id,
      email: email,
      role: role,
      name: (profile && profile.full_name) || meta.full_name || "",
      company: profile && "company_name" in profile ? profile.company_name : (meta.company_name || ""),
      status: (profile && profile.status) || "active",
      gender: profile && "gender" in profile ? profile.gender : (meta.gender || null),
      phone: (profile && profile.phone) || meta.phone || "",
      birth: (profile && profile.birth_date) || meta.birth_date || "",
      biz: (profile && profile.biz_number) || meta.biz_number || "",
      created: (profile && profile.created_at) || user.created_at || null,
      loginId: (profile && profile.login_id) || email
    };
    paint();
  }

  async function loadProfile(user) {
    if (!user || !sb) { return null; }
    try {
      var res = await sb.from("autofresh_profiles")
        .select("role,full_name,company_name,status,gender,phone,birth_date,biz_number,login_id,created_at")
        .eq("id", user.id).maybeSingle();
      return res.error ? null : res.data;
    } catch (e) { return null; }
  }

  /* 정지된 계정은 세션을 끊고 잠금 상태로 되돌립니다 */
  async function blockIfSuspended(profile) {
    if (profile && profile.status === "suspended") {
      try { await sb.auth.signOut(); } catch (e) {}
      applyUser(null);
      return true;
    }
    return false;
  }

  async function restore() {
    if (!sb) {
      document.body.classList.remove("auth-pending");
      setLocked(true);
      toast("로그인 모듈을 불러오지 못했습니다. 새로고침해 주세요.", "err");
      return;
    }    try {
      var res = await sb.auth.getSession();
      var user = res && res.data ? res.data.session && res.data.session.user : null;
      if (user) {
        var prof = await loadProfile(user);
        if (await blockIfSuspended(prof)) {
          toast("이용이 정지된 계정입니다. 관리자(" + ADMIN_EMAIL + ")에게 문의해 주세요.", "err");
          return;
        }
        applyUser(user, prof);
      } else {
        applyUser(null);
      }
    } catch (e) {
      applyUser(null);
    }
  }

  /* ---------------- modal ---------------- */
  var modal = null, mode = "signup", role = "seller", busy = false;

  function openAuth(nextMode, nextRole) {
    if (!modal) { return; }
    mode = nextMode || "login";
    if (nextRole) { role = nextRole; }
    setMode(mode);
    modal.hidden = false;
    document.body.classList.add("auth-modal-open");
    var focusEl = mode === "login" ? $("#liEmail") : $("#suEmail");
    setTimeout(function () { if (focusEl) { focusEl.focus(); } }, 30);
  }
  function closeAuth() {
    if (!modal) { return; }
    modal.hidden = true;
    document.body.classList.remove("auth-modal-open");
    setMsg("");
  }
  function setMode(m) {
    mode = m;
    $$("[data-pane]").forEach(function (p) { p.hidden = p.getAttribute("data-pane") !== m; });
    $$("[data-auth-mode]").forEach(function (b) {
      var on = b.getAttribute("data-auth-mode") === m;
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    setMsg("");
  }
  function setRole(r) {
    role = r;
    $$("[data-role-tab]").forEach(function (b) {
      var on = b.getAttribute("data-role-tab") === r;
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    var hint = $("#roleHint");
    if (hint) {
      hint.innerHTML = r === "farm"
        ? "🌱 <b>농가 전형</b> — 산지에서 직접 재배·출하하시는 분. 발주서 양식 그대로 받고, 수확 사진만 보내면 상세페이지·릴스 소스를 무료로 만들어 드립니다."
        : "🏪 <b>셀러 전형</b> — 온라인에서 판매하시는 분. 발주서·송장 변환, 대량발주 업로드, 수익 계산기, CS 자동 응대를 바로 쓰실 수 있습니다.";
    }
  }
  function setMsg(text, kind) {
    var box = document.getElementById(mode === "login" ? "authMsgLogin" : "authMsgSignup");
    var other = document.getElementById(mode === "login" ? "authMsgSignup" : "authMsgLogin");
    if (other) { other.className = "auth-msg"; other.textContent = ""; }
    if (!box) { return; }
    box.textContent = text || "";
    box.className = "auth-msg" + (text ? " show " + (kind || "") : "");
  }

  function fieldError(input, msg) {
    if (!input) { return; }
    input.classList.toggle("is-bad", !!msg);
    input.setAttribute("aria-invalid", msg ? "true" : "false");
    if (msg) { setMsg(msg, "err"); }
  }

  function collectSignup() {
    var email = ($("#suEmail") || {}).value || "";
    var pass = ($("#suPass") || {}).value || "";
    var pass2 = ($("#suPass2") || {}).value || "";
    var name = ($("#suName") || {}).value || "";
    var birth = ($("#suBirth") || {}).value || "";
    var phone = ($("#suPhone") || {}).value || "";
    var biz = ($("#suBiz") || {}).value || "";
    var company = ($("#suCompany") || {}).value || "";
    var genderEl = $("#suGender");
    var gender = genderEl ? genderEl.value : "";
    var agree = $("#suAgree");

    var checks = [
      [$("#suEmail"), !email.trim() || !validEmail(email), MSG.email],
      [$("#suPass"), pass.length < 8, MSG.pass],
      [$("#suPass2"), pass2 !== pass || !pass2, MSG.pass2],
      [$("#suName"), !name.trim(), MSG.name],
      [$("#suBirth"), !validBirth(birth), MSG.birth],
      [genderEl, gender !== "M" && gender !== "F", MSG.gender],
      [$("#suPhone"), !validPhone(phone), MSG.phone],
      [$("#suBiz"), !validBiz(biz), validBiz(biz) === false && digits(biz).length === 10 ? MSG.bizsum : MSG.biz]
    ];
    for (var i = 0; i < checks.length; i++) {
      if (checks[i][1]) {
        fieldError(checks[i][0], checks[i][2]);
        if (checks[i][0]) { checks[i][0].focus(); }
        return null;
      }
      fieldError(checks[i][0], "");
    }
    if (agree && !agree.checked) { setMsg(MSG.agree, "err"); agree.focus(); return null; }
    setMsg("");
    return {
      email: email.trim(), password: pass, name: name.trim(),
      birth: digits(birth), phone: phone.trim(), biz: digits(biz),
      company: company.trim(), role: role, gender: gender
    };
  }

  async function doSignup(ev) {
    ev.preventDefault();
    if (busy || !sb) { return; }
    var f = collectSignup();
    if (!f) { return; }
    busy = true;
    setMsg("가입 처리 중입니다…", "info");
    try {
      var res = await sb.auth.signUp({
        email: f.email,
        password: f.password,
        options: {
          data: {
            role: f.role, full_name: f.name, birth_date: f.birth,
            phone: f.phone, biz_number: f.biz, company_name: f.company,
            gender: f.gender
          }
        }
      });
      if (res.error) {
        setMsg(signupError(res.error), "err");
        busy = false;
        return;
      }
      var user = res.data && (res.data.user || (res.data.session && res.data.session.user));
      if (!res.data.session) {
        setMsg("가입 신청이 접수되었습니다. 이메일로 온 인증 링크를 누른 뒤 로그인해 주세요.", "info");
        busy = false;
        return;
      }
      if (user) {
        var ins = await sb.from("autofresh_profiles").upsert({
          id: user.id, role: f.role, login_id: f.email, full_name: f.name,
          birth_date: f.birth, phone: f.phone, biz_number: f.biz,
          company_name: f.company || null, gender: f.gender
        }, { onConflict: "id" });
        if (ins.error) {
          console.warn("profile save failed", ins.error.message);
        }
        var prof = await loadProfile(user);
        var finalRole = (prof && prof.role) || (isAdminEmail(f.email) ? "admin" : f.role);
        applyUser(user, prof || {
          role: finalRole, full_name: f.name, company_name: f.company || null,
          status: "active", gender: f.gender
        });
      }
      closeAuth();
      resetSignupForm();
      if (isAdminEmail(f.email)) {
        toast("👑 마스터 관리자로 가입되었습니다. 전체 회원 관리가 열렸습니다.", "ok");
        setTimeout(function () { openAdmin(); }, 450);
      } else {
        toast((f.role === "farm" ? "농가" : "셀러") + " 회원가입이 완료되었습니다. 모든 실무 도구가 열렸습니다.", "ok");
      }
    } catch (e) {
      setMsg("가입 중 문제가 발생했습니다: " + (e && e.message ? e.message : e), "err");
    }
    busy = false;
  }

  function signupError(err) {
    var m = (err && err.message) || "";
    if (/already registered|already exists|User already/i.test(m)) { return "이미 가입된 아이디(이메일)입니다. 로그인해 주세요."; }
    if (/ADMIN_ROLE_FORBIDDEN|ROLE_FORBIDDEN/i.test(m)) { return "관리자 권한은 마스터 계정(alstjry02@gmail.com)만 가질 수 있습니다."; }
    if (/STATUS_FORBIDDEN/i.test(m)) { return "이용이 정지된 계정입니다. 관리자(alstjry02@gmail.com)에게 문의해 주세요."; }
    if (/Password should be/i.test(m)) { return "비밀번호가 너무 짧습니다. 8자 이상으로 입력해 주세요."; }
    if (/rate limit|too many/i.test(m)) { return "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요."; }
    if (/invalid.*email|Unable to validate email/i.test(m)) { return "이메일 형식이 올바르지 않습니다."; }
    return "가입에 실패했습니다: " + m;
  }
  function loginError(err) {
    var m = (err && err.message) || "";
    if (/Invalid login credentials/i.test(m)) { return "아이디(이메일) 또는 비밀번호가 올바르지 않습니다."; }
    if (/Email not confirmed/i.test(m)) { return "이메일 인증이 아직 완료되지 않았습니다. 메일함의 인증 링크를 눌러 주세요."; }
    if (/rate limit|too many/i.test(m)) { return "로그인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요."; }
    return "로그인에 실패했습니다: " + m;
  }

  async function doLogin(ev) {
    ev.preventDefault();
    if (busy || !sb) { return; }
    var email = (($("#liEmail") || {}).value || "").trim();
    var pass = ($("#liPass") || {}).value || "";
    if (!validEmail(email)) { setMsg(MSG.email, "err"); if ($("#liEmail")) { $("#liEmail").focus(); } return; }
    if (!pass) { setMsg(MSG.pass, "err"); if ($("#liPass")) { $("#liPass").focus(); } return; }
    busy = true;
    setMsg("로그인 중입니다…", "info");
    try {
      var res = await sb.auth.signInWithPassword({ email: email, password: pass });
      if (res.error) { setMsg(loginError(res.error), "err"); busy = false; return; }
      var user = res.data.user;
      var prof = await loadProfile(user);
      if (await blockIfSuspended(prof)) {
        setMsg("이용이 정지된 계정입니다. 관리자(" + ADMIN_EMAIL + ")에게 문의해 주세요.", "err");
        busy = false;
        return;
      }
      applyUser(user, prof);
      closeAuth();
      if (isAdminEmail(user.email)) {
        toast((prof && prof.full_name ? prof.full_name + "님, " : "") + "👑 마스터 관리자로 로그인되었습니다.", "ok");
      } else {
        toast((prof && prof.full_name ? prof.full_name + "님, " : "") + "로그인되었습니다. 모든 도구가 열렸습니다.", "ok");
      }
    } catch (e) {
      setMsg("로그인 중 문제가 발생했습니다: " + (e && e.message ? e.message : e), "err");
    }
    busy = false;
  }

  async function doLogout() {
    if (!sb) { return; }
    await sb.auth.signOut();
    applyUser(null);
    ADMIN_STATE.rows = [];
    ADMIN_STATE.loaded = false;
    toast("로그아웃되었습니다.");
  }

  function resetSignupForm() {
    ["suPass", "suPass2", "suName", "suBirth", "suPhone", "suBiz", "suCompany"].forEach(function (id) {
      var el = document.getElementById(id); if (el) { el.value = ""; }
    });
    var g = $("#suGender"); if (g) { g.value = ""; }
    var mh = $("#masterHint"); if (mh) { mh.classList.remove("on"); }
    var a = $("#suAgree"); if (a) { a.checked = false; }
    var em = $("#suEmail"); if (em) { em.value = ""; }
  }

  /* ---------------- 마스터 관리자 · 회원 관리 ---------------- */
  var ADMIN_STATE = { rows: [], q: "", role: "all", gender: "all", status: "all", busy: false, loaded: false, at: null };

  function isAdminEmail(email) {
    return String(email || "").trim().toLowerCase() === ADMIN_EMAIL;
  }
  function escHtml(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function ageOf(birth) {
    var d = digits(birth);
    if (d.length !== 8) { return null; }
    var y = +d.slice(0, 4), m = +d.slice(4, 6), da = +d.slice(6, 8);
    if (y < 1900 || m < 1 || m > 12 || da < 1 || da > 31) { return null; }
    var now = new Date();
    var age = now.getFullYear() - y;
    if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < da)) { age--; }
    return (age >= 0 && age < 130) ? age : null;
  }
  function fmtBirth(birth) {
    var d = digits(birth);
    return d.length === 8 ? d.slice(0, 4) + "-" + d.slice(4, 6) + "-" + d.slice(6, 8) : (birth || "");
  }
  function fmtBiz(biz) {
    var d = digits(biz);
    return d.length === 10 ? d.slice(0, 3) + "-" + d.slice(3, 5) + "-" + d.slice(5) : (biz || "");
  }
  function fmtDate(ts, withTime) {
    if (!ts) { return "—"; }
    var t = new Date(ts);
    if (isNaN(t.getTime())) { return "—"; }
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    var s = t.getFullYear() + "." + p(t.getMonth() + 1) + "." + p(t.getDate());
    if (withTime) { s += " " + p(t.getHours()) + ":" + p(t.getMinutes()); }
    return s;
  }
  function genderLabel(g) { return g === "M" ? "남성" : g === "F" ? "여성" : "미입력"; }
  function roleBadge(role) {
    if (role === "admin") { return '<span class="badge b-admin">👑 관리자</span>'; }
    if (role === "farm") { return '<span class="badge b-farm">🚜 농가</span>'; }
    return '<span class="badge b-seller">🛒 셀러</span>';
  }

  function adminList() {
    var q = String(ADMIN_STATE.q || "").trim().toLowerCase();
    return ADMIN_STATE.rows.filter(function (r) {
      var role = r.role || "seller";
      if (ADMIN_STATE.role !== "all" && role !== ADMIN_STATE.role) { return false; }
      if (ADMIN_STATE.gender !== "all" && (r.gender || "") !== ADMIN_STATE.gender) { return false; }
      if (ADMIN_STATE.status !== "all" && (r.status || "active") !== ADMIN_STATE.status) { return false; }
      if (!q) { return true; }
      var age = ageOf(r.birth_date);
      var hay = [
        r.full_name, r.company_name, r.login_id, r.phone, digits(r.phone),
        r.biz_number, digits(r.biz_number),
        age == null ? "" : String(age), age == null ? "" : age + "세",
        fmtBirth(r.birth_date), genderLabel(r.gender)
      ].join(" ").toLowerCase();
      return hay.indexOf(q) !== -1;
    });
  }

  function renderAdmin() {
    var all = ADMIN_STATE.rows;
    var farm = 0, seller = 0, noGender = 0;
    all.forEach(function (r) {
      if (r.role === "farm") { farm++; } else if (r.role === "seller") { seller++; }
      if (!r.gender) { noGender++; }
    });
    var setTxt = function (id, v) { var el = document.getElementById(id); if (el) { el.textContent = v; } };
    setTxt("stAll", all.length);
    setTxt("stFarm", farm);
    setTxt("stSeller", seller);

    var list = adminList();
    var body = document.getElementById("adminRows");
    if (body) {
      body.innerHTML = list.map(function (r) {
        var age = ageOf(r.birth_date);
        var st = r.status || "active";
        var self = state.id && r.id === state.id;
        var stBadge = st === "suspended"
          ? '<span class="badge b-susp">정지</span>'
          : '<span class="badge b-active">활성</span>';
        var act = self ? '' : '<button type="button" class="btn xs ' + (st === "suspended" ? "resume" : "suspend") +
          '" data-toggle-status="' + escHtml(r.id) + '" data-cur="' + st + '">' +
          (st === "suspended" ? "정지 해제" : "정지") + '</button>';
        return '<tr>' +
          '<td class="mono">' + escHtml(fmtDate(r.created_at)) + '</td>' +
          '<td>' + roleBadge(r.role) + '</td>' +
          '<td>' + escHtml(genderLabel(r.gender)) + '</td>' +
          '<td class="mono">' + (age == null ? "—" : age + "세") + '</td>' +
          '<td class="nm">' + escHtml(r.full_name || "—") + '</td>' +
          '<td>' + escHtml(r.company_name || "—") + '</td>' +
          '<td>' + escHtml(r.login_id || "—") + '</td>' +
          '<td class="mono">' + escHtml(r.phone || "—") + '</td>' +
          '<td class="mono">' + escHtml(fmtBiz(r.biz_number)) + '</td>' +
          '<td>' + stBadge + (act ? " " + act : "") + '</td>' +
          '</tr>';
      }).join("");
    }
    var empty = document.getElementById("adminEmpty");
    if (empty) { empty.hidden = list.length > 0; }
    var fine = document.getElementById("adminFine");
    if (fine) {
      fine.textContent = "표시 " + list.length + "명 / 전체 " + all.length + "명" +
        (ADMIN_STATE.at ? " · 조회 " + fmtDate(ADMIN_STATE.at, true) : "") +
        " · 성별 미입력 " + noGender + "명(성별 항목 추가 전 가입 계정)";
    }
  }

  async function loadMembers() {
    if (!sb || ADMIN_STATE.busy) { return; }
    ADMIN_STATE.busy = true;
    var fine = document.getElementById("adminFine");
    if (fine) { fine.textContent = "회원 목록을 불러오는 중…"; }
    try {
      var res = await sb.from("autofresh_profiles")
        .select("id,role,full_name,company_name,login_id,phone,biz_number,birth_date,gender,status,created_at")
        .order("created_at", { ascending: false });
      ADMIN_STATE.busy = false;
      if (res.error) {
        if (fine) { fine.textContent = "회원 목록을 불러오지 못했습니다: " + res.error.message; }
        toast("회원 목록 조회 실패: " + res.error.message, "err");
        return;
      }
      ADMIN_STATE.rows = res.data || [];
      ADMIN_STATE.loaded = true;
      ADMIN_STATE.at = new Date().toISOString();
      renderAdmin();
    } catch (e) {
      ADMIN_STATE.busy = false;
      if (fine) { fine.textContent = "회원 목록을 불러오지 못했습니다."; }
    }
  }

  async function toggleMember(id, cur) {
    if (!sb || !id) { return; }
    var row = null;
    ADMIN_STATE.rows.forEach(function (r) { if (r.id === id) { row = r; } });
    var next = cur === "suspended" ? "active" : "suspended";
    var who = row ? (row.full_name || row.login_id || "회원") : "회원";
    if (next === "suspended" && !window.confirm(who + " 님의 이용을 정지할까요?\n정지된 계정은 로그인할 수 없습니다.")) { return; }
    var res = await sb.from("autofresh_profiles").update({ status: next }).eq("id", id).select("id,status");
    if (res.error) { toast("상태 변경 실패: " + res.error.message, "err"); return; }
    if (!res.data || !res.data.length) {
      toast("상태가 변경되지 않았습니다. 마스터 관리자 권한을 확인해 주세요.", "err");
      return;
    }
    ADMIN_STATE.rows.forEach(function (r) { if (r.id === id) { r.status = next; } });
    renderAdmin();
    toast(who + " 님을 " + (next === "suspended" ? "정지했습니다." : "다시 활성화했습니다."), "ok");
  }

  function csvCell(v) {
    return '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
  }
  function downloadCsv() {
    var list = adminList();
    var head = ["가입일", "전형", "성별", "나이", "이름", "상호명", "이메일", "휴대폰", "사업자번호", "생년월일", "상태"];
    var lines = [head.map(csvCell).join(",")];
    list.forEach(function (r) {
      var age = ageOf(r.birth_date);
      lines.push([
        fmtDate(r.created_at),
        r.role === "admin" ? "관리자" : r.role === "farm" ? "농가" : "셀러",
        genderLabel(r.gender),
        age == null ? "" : age + "세",
        r.full_name || "", r.company_name || "", r.login_id || "",
        r.phone || "", fmtBiz(r.biz_number), fmtBirth(r.birth_date),
        (r.status || "active") === "suspended" ? "정지" : "활성"
      ].map(csvCell).join(","));
    });
    var blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    var d = new Date();
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    a.href = url;
    a.download = "autofresh-members-" + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + ".csv";
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { if (a.parentNode) { a.parentNode.removeChild(a); } URL.revokeObjectURL(url); }, 800);
    toast(list.length + "명 회원 목록을 CSV로 내려받았습니다.", "ok");
  }

  function markSeg(sel, attr, val) {
    $$(sel + " button").forEach(function (b) {
      var on = b.getAttribute(attr) === val;
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
  }

  function openAdmin() {
    var m = document.getElementById("adminModal");
    if (!m) { return; }
    if (state.role !== "admin") {
      toast("전체 회원 관리는 마스터 관리자 계정(" + ADMIN_EMAIL + ")만 열 수 있습니다.", "err");
      return;
    }
    m.hidden = false;
    document.body.classList.add("auth-modal-open");
    loadMembers();
  }
  function closeAdmin() {
    var m = document.getElementById("adminModal");
    if (!m || m.hidden) { return; }
    m.hidden = true;
    var am = document.getElementById("authModal");
    if (!am || am.hidden) { document.body.classList.remove("auth-modal-open"); }
  }

  /* ---------------- 마이페이지 · 내 정보 / 비밀번호 ---------------- */
  var meModal = null, meBusy = false;
  var ME_ROLE = { admin: "👑 마스터 관리자", farm: "🚜 농가 회원", seller: "🛒 셀러 회원" };

  function meMsg(el, text, kind) {
    if (!el) { return; }
    el.textContent = text || "";
    el.className = "auth-msg" + (text ? " show " + (kind || "") : "");
  }
  function meTxt(id, v) {
    var el = document.getElementById(id);
    if (el) { el.textContent = (v == null || v === "") ? "—" : v; }
  }

  function renderMe() {
    meTxt("meRole", ME_ROLE[state.role] || "회원");
    meTxt("meEmail", state.loginId || state.email);
    meTxt("meName", state.name);
    var age = ageOf(state.birth);
    meTxt("meBirth", state.birth
      ? fmtBirth(state.birth) + (age == null ? "" : " (만 " + age + "세)")
      : "—");
    meTxt("meBiz", state.biz ? fmtBiz(state.biz) : "—");
    meTxt("meJoined", state.created ? fmtDate(state.created) : "—");
    var susp = state.status === "suspended";
    meTxt("meStatus", susp ? "이용 정지" : "정상 이용 중");
    var stEl = document.getElementById("meStatus");
    if (stEl) { stEl.className = susp ? "is-susp" : "is-active"; }

    var ph = $("#mePhone"); if (ph) { ph.value = state.phone || ""; ph.classList.remove("is-bad"); }
    var cp = $("#meCompany"); if (cp) { cp.value = state.company || ""; }
    var gd = $("#meGender"); if (gd) { gd.value = state.gender || ""; gd.classList.remove("is-bad"); }
    var p1 = $("#mePw1"); if (p1) { p1.value = ""; p1.classList.remove("is-bad"); }
    var p2 = $("#mePw2"); if (p2) { p2.value = ""; p2.classList.remove("is-bad"); }
    meMsg($("#meMsg"), "");
    meMsg($("#mePwMsg"), "");
  }

  function openMe() {
    if (!meModal) { return; }
    if (!state.id) { toast("로그인 후 이용할 수 있습니다.", "err"); return; }
    renderMe();
    meModal.hidden = false;
    document.body.classList.add("auth-modal-open");
  }
  function closeMe() {
    if (!meModal || meModal.hidden) { return; }
    meModal.hidden = true;
    var am = document.getElementById("authModal");
    var ad = document.getElementById("adminModal");
    if ((!am || am.hidden) && (!ad || ad.hidden)) { document.body.classList.remove("auth-modal-open"); }
  }

  function saveError(err) {
    var m = (err && err.message) || "";
    if (/PHONE_FORBIDDEN|phone_fmt|violates check constraint/i.test(m)) { return "휴대폰 번호 형식이 올바르지 않습니다. 010-0000-0000 으로 입력해 주세요."; }
    if (/NAME_FORBIDDEN|BIRTH_FORBIDDEN|BIZ_FORBIDDEN|LOGIN_ID_FORBIDDEN|ROLE_FORBIDDEN|STATUS_FORBIDDEN/i.test(m)) { return m; }
    if (/row-level security|permission denied/i.test(m)) { return "본인 정보만 수정할 수 있습니다. 로그인 상태를 확인해 주세요."; }
    return "저장에 실패했습니다: " + m;
  }

  async function saveMe(ev) {
    ev.preventDefault();
    if (meBusy || !sb || !state.id) { return; }
    var phoneEl = $("#mePhone"), compEl = $("#meCompany"), genderEl = $("#meGender");
    var phone = phoneEl ? String(phoneEl.value || "").trim() : "";
    var company = compEl ? String(compEl.value || "").trim() : "";
    var gender = genderEl ? genderEl.value : "";

    if (!validPhone(phone)) {
      if (phoneEl) { phoneEl.classList.add("is-bad"); phoneEl.focus(); }
      meMsg($("#meMsg"), MSG.phone, "err");
      return;
    }
    if (phoneEl) { phoneEl.classList.remove("is-bad"); }
    if (gender !== "" && gender !== "M" && gender !== "F") {
      meMsg($("#meMsg"), MSG.gender, "err");
      return;
    }
    meBusy = true;
    var btn = $("#meSave");
    if (btn) { btn.disabled = true; }
    meMsg($("#meMsg"), "저장 중입니다…", "info");
    try {
      var res = await sb.from("autofresh_profiles")
        .update({ phone: phone, company_name: company || null, gender: gender || null })
        .eq("id", state.id)
        .select("phone,company_name,gender");
      if (res.error) {
        meMsg($("#meMsg"), saveError(res.error), "err");
      } else if (!res.data || !res.data.length) {
        meMsg($("#meMsg"), "저장되지 않았습니다. 본인 계정으로 로그인되어 있는지 확인해 주세요.", "err");
      } else {
        var row = res.data[0];
        state.phone = row.phone || phone;
        state.company = row.company_name || "";
        state.gender = row.gender || null;
        paint();
        renderMe();
        meMsg($("#meMsg"), "내 정보를 저장했습니다.", "ok");
        toast("내 정보를 저장했습니다.", "ok");
      }
    } catch (e) {
      meMsg($("#meMsg"), saveError(e), "err");
    }
    if (btn) { btn.disabled = false; }
    meBusy = false;
  }

  function pwError(err) {
    var m = (err && err.message) || "";
    if (/should be different|different from the old/i.test(m)) { return "지금 쓰시는 비밀번호와 다른 비밀번호를 입력해 주세요."; }
    if (/at least|Password should be|weak/i.test(m)) { return "비밀번호가 너무 쉽거나 짧습니다. 8자 이상으로 다시 입력해 주세요."; }
    if (/rate limit|too many/i.test(m)) { return "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요."; }
    if (/Auth session missing|not authenticated|JWT/i.test(m)) { return "로그인 세션이 만료되었습니다. 다시 로그인해 주세요."; }
    return "비밀번호 변경에 실패했습니다: " + m;
  }

  async function savePassword(ev) {
    ev.preventDefault();
    if (meBusy || !sb) { return; }
    var p1El = $("#mePw1"), p2El = $("#mePw2");
    var p1 = p1El ? p1El.value : "";
    var p2 = p2El ? p2El.value : "";
    if (!p1 || p1.length < 8) {
      if (p1El) { p1El.classList.add("is-bad"); p1El.focus(); }
      meMsg($("#mePwMsg"), MSG.pass, "err");
      return;
    }
    if (p2 !== p1) {
      if (p2El) { p2El.classList.add("is-bad"); p2El.focus(); }
      meMsg($("#mePwMsg"), MSG.pass2, "err");
      return;
    }
    if (p1El) { p1El.classList.remove("is-bad"); }
    if (p2El) { p2El.classList.remove("is-bad"); }
    meBusy = true;
    var btn = $("#mePwSave");
    if (btn) { btn.disabled = true; }
    meMsg($("#mePwMsg"), "변경 중입니다…", "info");
    try {
      var res = await sb.auth.updateUser({ password: p1 });
      if (res.error) {
        meMsg($("#mePwMsg"), pwError(res.error), "err");
      } else {
        if (p1El) { p1El.value = ""; }
        if (p2El) { p2El.value = ""; }
        meMsg($("#mePwMsg"), "비밀번호를 변경했습니다. 다음 로그인부터 새 비밀번호를 쓰시면 됩니다.", "ok");
        toast("비밀번호를 변경했습니다.", "ok");
      }
    } catch (e) {
      meMsg($("#mePwMsg"), pwError(e), "err");
    }
    if (btn) { btn.disabled = false; }
    meBusy = false;
  }

  /* ---------------- input masks ---------------- */
  function maskPhone(el) {
    el.addEventListener("input", function () {
      var d = digits(el.value).slice(0, 11);
      var out = d;
      if (d.length > 3 && d.length <= 7) { out = d.slice(0, 3) + "-" + d.slice(3); }
      else if (d.length > 7) { out = d.slice(0, 3) + "-" + d.slice(3, 7) + "-" + d.slice(7); }
      el.value = out;
    });
  }
  function maskBiz(el) {
    el.addEventListener("input", function () {
      var d = digits(el.value).slice(0, 10);
      el.value = d.length > 5 ? d.slice(0, 3) + "-" + d.slice(3, 5) + "-" + d.slice(5) : d;
    });
  }

  /* ---------------- boot ---------------- */
  document.addEventListener("DOMContentLoaded", function () {
    modal = $("#authModal");
    meModal = $("#meModal");
    buildGates();

    document.addEventListener("click", function (ev) {
      var t = ev.target.closest ? ev.target.closest("[data-open-auth]") : null;
      if (t) {
        ev.preventDefault();
        var kind = t.getAttribute("data-open-auth");
        if (kind === "login") { openAuth("login"); }
        else { setRole(kind); openAuth("signup", kind); }
        return;
      }
      var m = ev.target.closest ? ev.target.closest("[data-auth-mode]") : null;
      if (m) { ev.preventDefault(); setMode(m.getAttribute("data-auth-mode")); return; }
      var r = ev.target.closest ? ev.target.closest("[data-role-tab]") : null;
      if (r) { ev.preventDefault(); setRole(r.getAttribute("data-role-tab")); return; }
      if (ev.target.closest && ev.target.closest("[data-auth-close]")) { closeAuth(); return; }
      if (ev.target.closest && ev.target.closest("[data-me-close]")) { closeMe(); return; }
      if (ev.target === modal) { closeAuth(); }
      if (meModal && ev.target === meModal) { closeMe(); }
    });

    document.addEventListener("keydown", function (ev) {
      if (ev.key !== "Escape") { return; }
      var am = document.getElementById("adminModal");
      if (am && !am.hidden) { closeAdmin(); return; }
      if (meModal && !meModal.hidden) { closeMe(); return; }
      if (modal && !modal.hidden) { closeAuth(); }
    });

    var suForm = $("#suForm"); if (suForm) { suForm.addEventListener("submit", doSignup); }
    var liForm = $("#liForm"); if (liForm) { liForm.addEventListener("submit", doLogin); }
    var outBtn = $("#authLogout"); if (outBtn) { outBtn.addEventListener("click", doLogout); }

    /* 마이페이지 */
    var meOpenBtn = $("#meOpen");
    if (meOpenBtn) { meOpenBtn.addEventListener("click", function (ev) { ev.preventDefault(); openMe(); }); }
    var meForm = $("#meForm"); if (meForm) { meForm.addEventListener("submit", saveMe); }
    var mePwForm = $("#mePwForm"); if (mePwForm) { mePwForm.addEventListener("submit", savePassword); }
    var mePhone = $("#mePhone");
    if (mePhone) {
      maskPhone(mePhone);
      mePhone.addEventListener("input", function () { mePhone.classList.remove("is-bad"); });
    }
    var mePw1 = $("#mePw1");
    if (mePw1) { mePw1.addEventListener("input", function () { mePw1.classList.remove("is-bad"); }); }
    var mePw2 = $("#mePw2");
    if (mePw2) { mePw2.addEventListener("input", function () { mePw2.classList.remove("is-bad"); }); }

    /* 마스터 관리자 패널 */
    var adOpen = $("#adminOpen");
    if (adOpen) { adOpen.addEventListener("click", function (ev) { ev.preventDefault(); openAdmin(); }); }
    var adCsv = $("#adminCsv");
    if (adCsv) { adCsv.addEventListener("click", function (ev) { ev.preventDefault(); downloadCsv(); }); }
    var adRef = $("#adminRefresh");
    if (adRef) { adRef.addEventListener("click", function (ev) { ev.preventDefault(); loadMembers(); }); }
    var adQ = $("#adminQ");
    if (adQ) {
      adQ.addEventListener("input", function () {
        ADMIN_STATE.q = adQ.value;
        renderAdmin();
      });
    }
    document.addEventListener("click", function (ev) {
      var seg = ev.target.closest ? ev.target.closest("[data-role-f],[data-gender-f],[data-status-f]") : null;
      if (seg) {
        ev.preventDefault();
        if (seg.hasAttribute("data-role-f")) {
          ADMIN_STATE.role = seg.getAttribute("data-role-f");
          markSeg("#adminRoleSeg", "data-role-f", ADMIN_STATE.role);
        } else if (seg.hasAttribute("data-gender-f")) {
          ADMIN_STATE.gender = seg.getAttribute("data-gender-f");
          markSeg("#adminGenderSeg", "data-gender-f", ADMIN_STATE.gender);
        } else {
          ADMIN_STATE.status = seg.getAttribute("data-status-f");
          markSeg("#adminStatusSeg", "data-status-f", ADMIN_STATE.status);
        }
        renderAdmin();
        return;
      }
      var tog = ev.target.closest ? ev.target.closest("[data-toggle-status]") : null;
      if (tog) {
        ev.preventDefault();
        toggleMember(tog.getAttribute("data-toggle-status"), tog.getAttribute("data-cur"));
        return;
      }
      if (ev.target.closest && ev.target.closest("[data-admin-close]")) { closeAdmin(); return; }
      var am = document.getElementById("adminModal");
      if (am && !am.hidden && ev.target === am) { closeAdmin(); }
    });

    var suE = $("#suEmail");
    if (suE) {
      suE.addEventListener("input", function () {
        var h = $("#masterHint");
        if (h) { h.classList.toggle("on", isAdminEmail(suE.value)); }
      });
    }

    var ph = $("#suPhone"); if (ph) { maskPhone(ph); }
    var bz = $("#suBiz"); if (bz) { maskBiz(bz); }

    setRole("seller");
    restore();

    if (sb && sb.auth && sb.auth.onAuthStateChange) {
      sb.auth.onAuthStateChange(function (evt, session) {
        if (evt === "SIGNED_OUT") { applyUser(null); }
        else if (evt === "SIGNED_IN" && session && session.user && !state.email) {
          loadProfile(session.user).then(function (p) { applyUser(session.user, p); });
        }
      });
    }
  });
})();
