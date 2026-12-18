/* 모태솔라 (모두의 태산같은 선물, 솔라나) — 휴대폰 웹앱 (화면 전부)
   전략 코드는 서버에도 앱에도 없음: 트레이딩뷰 알람 → 서버(tsi) → 이 앱(푸시·화면) / 회원 OKX 시그널봇 */
"use strict";
const C = window.TSI_CONFIG;
const sb = supabase.createClient(C.SUPABASE_URL, C.SUPABASE_KEY, { auth: { flowType: "implicit", detectSessionInUrl: false, persistSession: true, autoRefreshToken: true } });
const FN = C.SUPABASE_URL.replace(/\/$/, "") + "/functions/v1/tsi";
const TERMS_VER = 4;
const BT = { "2025-12": 22.8, "2026-01": 56.6, "2026-02": 37.0, "2026-03": 36.7, "2026-04": 34.3, "2026-05": 12.5, "2026-06": 82.0, "2026-07": 23.7, "2026-08": 20.0, "2026-09": 6.7, "2026-10": 71.7, "2026-11": 114.7 };   // 엔진 백테스트 단순 합계 × 0.72 (같은 기간 11/9~11/26 트뷰 78.5% ÷ 엔진 108.6%로 보정)
const TERMS = [
  "본인 OKX 계정에서 개발자의 매매 규칙대로 자동 선물 거래를 합니다. 규칙(코드)은 공개되지 않으며 개발자가 바꿀 수 있습니다.",
  "앱은 USDT를 맡아두지 않습니다. 이체·출금은 본인 OKX에서만 합니다.",
  "자동매매는 한 달 순수익의 15%(고정)를 수수료로 개발자 주소(변경 불가)로 정산합니다. 손실이 난 달은 수수료가 없습니다. 정산이 확인되기 전에는 자동매매가 다시 켜지지 않으며, 정산 없이 출금하면 이후 자동매매를 이용할 수 없습니다.",
  "자동매매를 중지하면 중지 시점까지 수익에 대한 수수료가 정산금으로 표시됩니다. 투자금을 넣거나 빼도 수익은 OKX 시그널봇 손익으로 자동 계산되어 공개됩니다.",
  "과거 수익률은 백테스트(가상 계산) 결과이며 실제 수익이나 미래 수익을 보장하지 않습니다.",
  "(개인정보) 이름·연락처·이메일·수익·정산 내역이 개발자에게 보이며, 미정산 시 개발자가 전화·문자로 연락할 수 있습니다. 탈퇴하면 삭제합니다.",
  "회원가입에는 구글 로그인과 문자·이메일 인증이 필요합니다. OKX 연결과 수수료 정산은 문자로 확인합니다.",
  "선물 거래는 레버리지로 인해 투자금 전부를 잃을 수 있습니다. 거래소·네트워크·서버 장애로 주문이 늦거나 빠질 수 있습니다.",
  "이 앱의 화면·코드·전략 규칙·거래 기록·데이터는 개발자의 자산입니다. 복제, 모방 제작(AI 등 자동화 도구 이용 포함), 역설계, 재배포, 제3자 제공, 상업적 이용을 금지합니다. 위반 시 즉시 이용이 중지되며 손해배상 등 법적 책임을 질 수 있습니다.",
];
const TERMS_LAST = "개발자는 급변하는 코인 시장에서 발생한 손실에 대해 책임을 지지 못합니다. 동의하십니까?";

const app = document.getElementById("app");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (n, d = 2) => Number(n || 0).toLocaleString("ko-KR", { minimumFractionDigits: d, maximumFractionDigits: d });
const sign = n => (n > 0 ? "+" : n < 0 ? "−" : "") + fmt(Math.abs(n));
let ME = null, TAB = "home", CANDLES = [], ADMIN = null, ADMIN_TAB = "req", poll = null;

/* ---------- 도구 ---------- */
async function api(op, body = {}) {
  const { data: { session } } = await sb.auth.getSession();
  const r = await fetch(FN, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: C.SUPABASE_KEY, Authorization: "Bearer " + (session?.access_token || C.SUPABASE_KEY) },
    body: JSON.stringify({ op, ...body }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || "서버 응답 " + r.status); e.status = r.status; throw e; }
  return j;
}
function toast(msg, err) {
  document.querySelectorAll(".toast").forEach(t => t.remove());
  const t = document.createElement("div"); t.className = "toast" + (err ? " err" : ""); t.textContent = msg; t.setAttribute("role", "status");
  document.body.appendChild(t); setTimeout(() => t.remove(), err ? 4200 : 2600);
}
async function busy(btn, fn) {
  const old = btn.innerHTML; btn.disabled = true; btn.innerHTML = "잠시만요…";
  try { return await fn(); } catch (e) { toast(e.message || "문제가 생겼어요", true); } finally { btn.disabled = false; btn.innerHTML = old; }
}
const kstTime = ts => { const d = new Date(ts); const t = d.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul" });
  const today = new Date().toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" }) === d.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" });
  return today ? t : d.toLocaleDateString("ko-KR", { month: "numeric", day: "numeric", timeZone: "Asia/Seoul" }) + " " + t; };
const ICON = {
  home: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 19V9M10 19V5M16 19v-7M22 19H2"/></svg>',
  system: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 12h8M8 15h5"/></svg>',
  profit: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>',
  settle: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18M7 15h4"/></svg>',
  my: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>',
  warn: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17h.01"/></svg>',
  copy: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
  google: '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.5 12.3c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.5c2.1-1.9 3.3-4.7 3.3-8z"/><path fill="#34A853" d="M12 23c3 0 5.5-1 7.2-2.7l-3.5-2.7c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.2v2.8A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.8 14.2a6.6 6.6 0 0 1 0-4.3V7.1H2.2a11 11 0 0 0 0 9.9z"/><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.1-3.1A11 11 0 0 0 2.2 7.1l3.6 2.8C6.7 7.3 9.1 5.4 12 5.4z"/></svg>',
};

/* ---------- 휴대폰 종류·설치 ---------- */
const UA = navigator.userAgent;
const IS_IOS = /iPhone|iPad|iPod/.test(UA) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const IS_ANDROID = /Android/.test(UA);
const IS_KAKAO = /KAKAOTALK/i.test(UA);
const STANDALONE = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
let INSTALL_EVT = null;
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); INSTALL_EVT = e; if (TAB === "home") pushBox(); });
window.addEventListener("appinstalled", () => { INSTALL_EVT = null; toast("설치됐어요. 홈 화면의 모태솔라로 열어 주세요"); });
// 카톡 안 브라우저면 휴대폰 기본 브라우저로 넘김 (로그인·알림·설치가 카톡 안에선 안 됨)
if (IS_KAKAO) location.href = "kakaotalk://web/openExternal?url=" + encodeURIComponent(location.href);

/* ---------- 시작 ---------- */
async function boot() {
  if ("serviceWorker" in navigator) {
    const hadCtl = !!navigator.serviceWorker.controller; let reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (hadCtl && !reloaded) { reloaded = true; location.reload(); } });   // 새 버전 올라가면 자동 새로고침
    navigator.serviceWorker.register("sw.js").then(r => r.update()).catch(() => {});
  }
  // 구글에서 돌아올 때 오류가 붙어 오면 그대로 보여 줌 (반복 로그인 방지)
  const q = new URLSearchParams(location.search + "&" + location.hash.replace(/^#/, ""));
  const oauthErr = q.get("error_description") || q.get("error");
  if (oauthErr) { history.replaceState(null, "", location.pathname); return renderError("로그인 실패: " + oauthErr); }
  // 구글에서 돌아온 로그인 정보(#access_token)를 직접 저장 (브라우저에 따라 자동 인식이 안 될 때 대비)
  if (q.get("access_token") && q.get("refresh_token")) {
    const { error: ss } = await sb.auth.setSession({ access_token: q.get("access_token"), refresh_token: q.get("refresh_token") });
    history.replaceState(null, "", location.pathname);
    if (ss) return renderError("로그인 저장 실패: " + ss.message);
  }
  const { data: { session }, error: se } = await sb.auth.getSession();
  if (se) return renderError("로그인 확인 실패: " + se.message);
  if (!session) {
    if (localStorage.getItem("tsi_try") && Date.now() - Number(localStorage.getItem("tsi_try")) < 120000) {
      localStorage.removeItem("tsi_try");
      return renderError("구글에서 돌아왔지만 로그인 정보가 없어요. 주소: " + location.href.slice(0, 120));
    }
    return renderLogin();
  }
  localStorage.removeItem("tsi_try");
  try { ME = await api("me"); }
  catch (e) { return renderError((e.status === 401 ? "서버가 로그인을 확인하지 못했어요: " : "") + e.message); }
  if (!ME.member.agree_ok && localStorage.getItem("tsi_agree") === String(TERMS_VER)) {
    await api("agree", { ver: TERMS_VER, all: true }).catch(() => {});
    localStorage.removeItem("tsi_agree");
    ME = await api("me");
  }
  const m = ME.member;
  if (!(m.agree_ok && m.phone_ok)) return renderSetup();
  renderMain();
}
function renderError(msg) {
  app.innerHTML = `<div class="login"><h1>연결이 안 돼요</h1><p class="mute" style="word-break:break-all">${esc(msg)}</p><button class="btn primary" onclick="location.href=location.pathname">다시 시도</button><button class="btn ghost" id="eo">로그아웃하고 처음부터</button><p class="hint">이 화면을 캡처해서 개발자에게 보내 주세요.</p></div>`;
  document.getElementById("eo").onclick = async () => { await sb.auth.signOut().catch(() => {}); localStorage.clear(); location.href = location.pathname; };
}

/* ---------- 약관 + 구글 로그인 ---------- */
function termsHtml(idp) {
  return `<label class="box" style="border-color:var(--line2)"><input type="checkbox" id="${idp}all"><b style="font-size:15px">모두 동의합니다</b></label>
  <div class="card" style="padding:4px 16px">
    ${TERMS.map((t, i) => `<label class="check"><input type="checkbox" class="${idp}t" data-i="${i}"><span>${esc(t)}</span></label>`).join("")}
    <label class="check"><input type="checkbox" class="${idp}t" style="accent-color:var(--down)"><span style="color:#FFC2C7">${esc(TERMS_LAST.replace(" 동의하십니까?", ""))} <b style="color:var(--downTxt)">동의하십니까?</b></span></label>
  </div>`;
}
function wireTerms(idp, btn) {
  const all = document.getElementById(idp + "all"), items = [...document.querySelectorAll("." + idp + "t")];
  const sync = () => { const ok = items.every(x => x.checked); all.checked = ok; btn.disabled = !ok; };
  all.onchange = () => { items.forEach(x => x.checked = all.checked); sync(); };
  items.forEach(x => x.onchange = sync); sync();
}
function renderLogin() {
  stopPoll();
  app.innerHTML = `<div class="login">
    <div style="display:flex;align-items:center;gap:12px;margin-bottom:6px"><img src="icons/icon-192.png" alt="" width="44" height="44" style="border-radius:12px"><div><div style="font-size:20px;font-weight:700;letter-spacing:-.3px">모태솔라</div><div class="sub">모두의 태산같은 선물, 솔라나</div></div></div>
    ${stepsHtml(0)}
    <h1>시작하기 전에<br>꼭 읽고 동의해 주세요</h1>
    <p class="mute" style="margin:0;font-size:13px">모든 항목에 체크해야 가입할 수 있습니다.</p>
    ${termsHtml("lg")}
    <button class="btn primary" id="go">${ICON.google}동의하고 Google로 계속하기</button>
    <p class="hint" style="text-align:center;margin:0"><a href="terms.html">이용약관</a> · <a href="privacy.html">개인정보처리방침</a></p>
  </div>`;
  const btn = document.getElementById("go"); wireTerms("lg", btn);
  btn.onclick = async () => {
    localStorage.setItem("tsi_agree", String(TERMS_VER));
    localStorage.setItem("tsi_try", String(Date.now()));
    const { error } = await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + location.pathname } });
    if (error) toast(error.message, true);
  };
}
function stepsHtml(cur) {
  const names = ["약관", "구글", "문자", "이메일", "OKX"];
  return `<div class="steps" aria-label="5단계 중 ${cur + 1}단계">${names.map((_, i) => `<span class="${i <= cur ? "on" : ""}"></span>`).join("")}</div>
    <div class="stepnames">${names.map((n, i) => i === cur ? `<b>${n}</b>` : `<span>${n}</span>`).join("")}</div>`;
}

/* ---------- 가입 단계: 약관 → 문자 → 이메일(구글) ---------- */
async function renderSetup() {
  stopPoll();
  const m = ME.member;
  if (!m.agree_ok) {
    app.innerHTML = `<div class="login">${stepsHtml(0)}<h1>약관에 동의해 주세요</h1>${termsHtml("st")}<button class="btn primary" id="ok">동의하고 계속</button></div>`;
    const b = document.getElementById("ok"); wireTerms("st", b);
    b.onclick = () => busy(b, async () => { await api("agree", { ver: TERMS_VER, all: true }); ME = await api("me"); renderSetup(); });
    return;
  }
  if (!m.phone_ok) {
    app.innerHTML = `<div class="login">${stepsHtml(2)}
      <h1>휴대폰 문자 인증</h1><p class="mute" style="margin:0;font-size:13px">구글 계정 ${esc(m.email)} 로 로그인했어요. 이메일은 구글이 확인한 주소로 인증됩니다.</p>
      <div class="field"><label for="ph">휴대폰 번호</label><input id="ph" inputmode="numeric" autocomplete="tel" placeholder="01012345678"></div>
      <button class="btn line" id="send">인증번호 받기</button>
      <div class="field"><label for="cd">인증번호 6자리</label><input id="cd" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></div>
      <button class="btn primary" id="ok">확인</button>
      <button class="btn ghost" id="out">다른 계정으로 로그인</button></div>`;
    document.getElementById("send").onclick = e => busy(e.currentTarget, async () => {
      const r = await api("sms_send", { purpose: "join", phone: document.getElementById("ph").value }); toast(r.phone_masked + " 로 보냈어요");
    });
    document.getElementById("ok").onclick = e => busy(e.currentTarget, async () => {
      await api("sms_check", { code: document.getElementById("cd").value }); ME = await api("me"); renderSetup();
    });
    document.getElementById("out").onclick = logout;
    return;
  }
  renderMain();
}

/* ---------- 메인 ---------- */
function renderMain() {
  app.innerHTML = `<main id="view" class="view"></main>
    <nav class="tabs" aria-label="메뉴">
      ${[["home", "홈"], ["system", "시스템"], ["profit", "수익"], ["settle", "정산"], ["my", "내 정보"]].map(([k, n]) => `<button data-t="${k}" class="${TAB === k ? "on" : ""}" ${TAB === k ? 'aria-current="page"' : ""}>${ICON[k]}${n}</button>`).join("")}
    </nav>`;
  app.querySelectorAll("nav.tabs button").forEach(b => b.onclick = () => go(b.dataset.t));
  draw();
  startPoll();
}
function go(t) { TAB = t; ADMIN = t === "admin" ? ADMIN : null; renderMain(); window.scrollTo(0, 0); }
function draw() {
  const v = document.getElementById("view"); if (!v) return;
  ({ home: vHome, system: vSystem, profit: vProfit, settle: vSettle, my: vMy, admin: vAdmin }[TAB] || vHome)(v);
}
async function refresh() {
  const lastEv = ME?.events?.[0]?.ts;
  try { ME = await api("me"); } catch { return; }
  if (ME?.events?.[0]?.ts !== lastEv) await loadHist(true);   // 새 알람이 왔으면 거래 기록도 바로 새로
  if (TAB === "home") { await loadCandles(); draw(); }
  else if (TAB === "profit") draw();
}
let tick = null;
async function liveTick() {   // 홈 차트: 5초마다 최신 봉만 받아서 차트·가격만 다시 그림 (화면 전체는 안 바꿈)
  if (document.visibilityState !== "visible" || TAB !== "home" || !CANDLES.length) return;
  try {
    const add = (await api("candles", { bar: CH.bar, limit: 2 })).candles || [];
    if (!add.length) return;
    const before = CANDLES.length; mergeCandles(add);
    if (CH.off > 0) CH.off += CANDLES.length - before;
    drawChart(); chartHead();
  } catch { /* 다음에 */ }
}
function startPoll() {
  stopPoll();
  poll = setInterval(() => { if (document.visibilityState === "visible" && TAB === "home") refresh(); }, 20000);
  tick = setInterval(liveTick, 5000);
}
function stopPoll() { if (poll) clearInterval(poll); poll = null; if (tick) clearInterval(tick); tick = null; }
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && ME && document.getElementById("view")) refresh(); });

/* ---------- 홈 ---------- */
const BARS = { "3m": 180000, "15m": 900000, "1H": 3600000, "4H": 14400000 };
const CH = { bar: "3m", off: 0, n: 0, busy: false, end: false };   // off = 오른쪽 끝에서 몇 봉 왼쪽으로 끌었는지, n = 화면에 보이는 봉 수
function mergeCandles(add) {
  const m = new Map(CANDLES.map(c => [c[0], c]));
  add.forEach(c => m.set(c[0], c));
  CANDLES = [...m.values()].sort((a, b) => a[0] - b[0]);
}
let HIST = null, HIST_AT = 0;
async function loadHist(force) {   // 거래 내역·월별 수익·차트용 지난 알람 (5분마다 새로)
  if (!force && HIST && Date.now() - HIST_AT < 300000) return HIST;
  try { HIST = await api("history"); HIST_AT = Date.now(); } catch { /* 다음에 */ }
  return HIST;
}
window.APP_V = "101";   // 과거 거래 기록 파일을 바꾸면 이 숫자도 올리기
let BTT = null;   // 과거 거래 기록 (트뷰 백테스트 거래목록에서 만든 파일)
async function loadBtTrades() {
  if (BTT) return BTT;
  try { const r = await fetch("bt_trades.json?v=" + (window.APP_V || "")); BTT = r.ok ? await r.json() : []; } catch { BTT = []; }
  BTT.forEach(t => t.bt = true);
  return BTT;
}
function curPos() {   // 서버 포지션이 없으면, 알람 연결 전부터 들고 있는 포지션을 보여줌
  const p = ME.pos || {};
  if (p.dir) return p;
  const o = allTrades().find(t => t.open && t.bt);
  return o ? { dir: o.dir, avg: o.avg, entries: o.entries, e0: o.steps[0]?.px } : p;
}
function finishOpen(bt) {   // 과거 기록에서 '보유 중'이던 포지션 → 이후 실제 알람(추매·청산)을 이어 붙여 마무리
  const t = { ...bt, steps: [...bt.steps] }, t0 = new Date(bt.open_ts).getTime();
  const evs = allEvents().filter(e => new Date(e.ts).getTime() > t0).sort((a, b) => new Date(a.ts) - new Date(b.ts));
  const same = bt.dir === 1 ? "LONG" : "SHORT";
  let left = 1, real = 0, exVal = 0, exQ = 0, avg = t.avg, mf = t.mfrac || 0;
  for (const e of evs) {
    const px = Number(e.price) || 0;
    if (!e.action.endsWith(same)) {   // 반대 방향 진입 = 보유 포지션은 그 자리에서 전부 청산 (뒤집기)
      if (e.action.startsWith("ENTER")) {
        if (px) { real += left * (px / avg - 1) * t.dir; exVal += left * px; exQ += left; }
        left = 0; t.steps.push({ ts: e.ts, k: "out", px, amt: 100 }); t.open = false; t.close_ts = e.ts; break;
      }
      continue;
    }
    // 과거 기록의 진입과 같은 알람(트뷰는 봉 시작 시각, 알람은 봉 마감 시각이라 몇 분 차이) → 중복이니 건너뜀
    if (e.action.startsWith("ENTER") && bt.steps.some(s => s.k === "in" && Math.abs(new Date(e.ts) - new Date(s.ts)) <= 6 * 60000 && (!px || Math.abs(px / s.px - 1) <= 0.003))) continue;
    if (e.action.startsWith("ENTER")) {   // 추매: 비중만큼 평단·규모 반영 (잔고 % × 10배)
      const add = Number(e.amount) / 100 * 10 * left;
      if (px && add > 0) { avg = (avg * mf + px * add) / (mf + add); mf += add; }
      t.steps.push({ ts: e.ts, k: "in", px, amt: Number(e.amount), w: bt.mfrac ? add * (bt.steps[0].w || 1) / bt.mfrac : add }); t.entries++;
    } else {
      const p = Math.min(100, Number(e.amount) || 100) / 100, sold = left * p;
      if (px) { real += sold * (px / avg - 1) * t.dir; exVal += sold * px; exQ += sold; }
      left -= sold;
      t.steps.push({ ts: e.ts, k: p >= 0.999 ? "out" : (px && avg && (px - avg) * t.dir < 0 ? "cut" : "tp"), px, amt: Math.round(p * 100) });
      if (p >= 0.999) { t.open = false; t.close_ts = e.ts; break; }
    }
  }
  t.avg = Math.round(avg * 1000) / 1000;
  if (!t.open) { t.exit = exQ ? Math.round(exVal / exQ * 1000) / 1000 : null; t.pct = Math.round(real * 10000) / 100; t.acct = Math.round(real * mf * 10000) / 100; }
  return t;
}
function allTrades() {   // 백테스트 거래(트뷰) + 그 뒤의 실제 알람 거래 — 거래 목록과 차트가 같은 기준을 씀
  const btc = (BTT || []).filter(t => !t.open);
  let btEnd = btc.length ? Math.max(...btc.map(t => new Date(t.close_ts || t.open_ts).getTime())) : 0;
  // 지금 실제로 들고 있는 포지션이 백테스트 끝보다 먼저 시작했으면, 그 진입 시각부터는 실제 기록 (홈 화면과 맞춤)
  const liveOpen = (HIST?.trades || []).find(t => t.open);
  if (liveOpen) btEnd = Math.min(btEnd, new Date(liveOpen.open_ts).getTime() - 1);
  const live = (HIST?.trades || []).filter(t => new Date(t.open_ts).getTime() > btEnd).map(t => ({ ...t, live: true }));
  const bt = btc.filter(t => new Date(t.close_ts || t.open_ts).getTime() <= btEnd);
  // 서버에 실제 보유가 없으면: 트뷰 백테스트에서 지금 들고 있는 포지션을 '진행 중'으로 보여줌
  const btOpen = liveOpen ? [] : (BTT || []).filter(t => t.open && new Date(t.open_ts).getTime() > btEnd && !live.some(l => new Date(l.open_ts).getTime() >= new Date(t.open_ts).getTime())).map(finishOpen);   // 그 뒤 실제 알람(추매·익절·청산)이 오면 이어 붙여서 마무리
  const out = [...live, ...btOpen, ...bt].sort((x, y) => new Date(y.open_ts) - new Date(x.open_ts));
  out.btEnd = btEnd;
  return out;
}
function allEvents() {   // 차트 표시용: 기록 + 최신 알람 합치기
  const m = new Map();
  [...(HIST?.events || []), ...(ME.events || [])].forEach(e => m.set(e.ts + e.action, e));
  return [...m.values()];
}
async function jumpTo(ts, te) {   // 수익 탭에서 누르면 그 거래를 3분봉으로, 진입~청산 구간만 화면에
  const bar = "3m", B = BARS[bar], t = new Date(ts).getTime(), tc = te ? new Date(te).getTime() : Date.now();
  const span = Math.max(1, Math.ceil((tc - t) / B) + 1), pad = Math.max(8, Math.round(span * 0.15));
  CH.bar = bar; CH.n = 0; CH.off = 0; CH.end = false; CANDLES = [];
  TAB = "home"; renderMain(); window.scrollTo(0, 0);
  await loadCandles();
  for (let i = 0; i < 80 && CANDLES.length && CANDLES[0][0] > t - (pad + 2) * B && !CH.end; i++) {
    const add = (await api("candles", { bar, after: CANDLES[0][0], limit: 300 }).catch(() => ({}))).candles || [];
    if (!add.length) CH.end = true; else mergeCandles(add);
  }
  document.querySelectorAll("#tf button").forEach(x => x.classList.toggle("on", x.dataset.b === bar));
  const L = CANDLES.length;
  let iOpen = CANDLES.findIndex(c => c[0] + B > t); if (iOpen < 0) iOpen = L - 1;
  let iClose = CANDLES.findIndex(c => c[0] + B > tc); if (iClose < 0) iClose = L - 1;
  CH.n = Math.max(20, Math.min(400, (iClose - iOpen + 1) + pad * 2));
  const end = (iClose - iOpen + 1) + pad * 2 > 400 ? iOpen - pad + 400 : iClose + 1 + pad;   // 너무 길면 진입부터
  CH.off = Math.max(0, L - Math.min(L, end));
  chartView(); drawChart(); chartHead();
}
async function loadCandles() {   // 최신 봉 (처음·새로고침)
  try {
    const add = (await api("candles", { bar: CH.bar, limit: 300 })).candles || [];
    const before = CANDLES.length; mergeCandles(add);
    if (CH.off > 0) CH.off += CANDLES.length - before;   // 과거를 보고 있으면 그 자리 유지
  } catch { /* 다음에 */ }
}
async function loadOlder() {   // 왼쪽 끝에 닿으면 더 오래된 봉
  if (CH.busy || CH.end || !CANDLES.length) return;
  CH.busy = true;
  try {
    const add = (await api("candles", { bar: CH.bar, after: CANDLES[0][0], limit: 300 })).candles || [];
    if (!add.length) CH.end = true; else mergeCandles(add);
  } catch { /* 다음에 */ }
  CH.busy = false; drawChart();
}
async function setBar(b) {
  if (CH.bar === b) return;
  CH.bar = b; CH.off = 0; CH.n = 0; CH.end = false; CANDLES = [];
  document.querySelectorAll("#tf button").forEach(x => x.classList.toggle("on", x.dataset.b === b));
  await loadCandles(); drawChart(); chartHead();
}
function eventLabels(evs) {
  const out = []; let dir = 0, n = 0, p0 = 0;
  [...(evs || [])].reverse().forEach(e => {
    const d = e.action.endsWith("LONG") ? 1 : -1, side = d === 1 ? "롱" : "숏";
    let t, cls;
    if (e.action.startsWith("ENTER")) { if (dir !== d) { dir = d; n = 0; } n++; if (n === 1) p0 = Number(e.price) || 0; t = n === 1 ? `${side} 1차 진입` : `${side} ${n}차 추가 진입`; cls = n === 1 ? "in" : "add"; }
    else if (Number(e.amount) >= 100) { t = `${side} 전량 청산`; cls = "out"; if (dir === d) { dir = 0; n = 0; } }
    else if (p0 && Number(e.price) && (Number(e.price) - p0) * d < 0) { t = `${side} 일부 정리 ${Math.round(e.amount)}% (손실 줄이기)`; cls = "cut"; }
    else { t = `${side} 일부 익절 ${Math.round(e.amount)}%`; cls = "tp"; }
    out.push({ ...e, t, cls, tag: cls === "in" ? "진입" : cls === "add" ? "추매" : cls === "tp" ? "익절" : cls === "cut" ? "정리" : "청산" });
  });
  return out.reverse();
}
async function vHome(v) {
  const m = ME.member, p = curPos(), auto = m.mode === "auto";
  const last = CANDLES.length ? CANDLES[CANDLES.length - 1][4] : null, first = CANDLES.length ? (CANDLES.find(c => c[0] >= CANDLES[CANDLES.length - 1][0] - 864e5) || CANDLES[0])[1] : null;
  const chg = last && first ? (last / first - 1) * 100 : 0;
  const posTxt = p.dir === 1 ? '<span class="pill up up">롱 진행 중</span>' : p.dir === -1 ? '<span class="pill down down">숏 진행 중</span>' : '<span class="pill flat">포지션 없음</span>';
  const pnl = p.dir && last && p.avg ? (last / p.avg - 1) * 100 * p.dir : null;
  const evAll = eventLabels(allEvents().sort((a, b) => new Date(b.ts) - new Date(a.ts)));   // 수익 탭처럼 길게: 30개씩, 더 보기
  // 서버에 실제 보유가 없고 트뷰 백테스트 포지션을 보여주는 중이면: 그 포지션의 진입·정리도 맨 위에 (트뷰 기준 표시)
  const btO = (BTT && HIST) ? allTrades().find(t => t.open && t.bt) : null;
  if (btO) {
    const lastReal = evAll.length ? new Date(evAll[0].ts).getTime() : 0, side = btO.dir === 1 ? "롱" : "숏";
    let k = 0;
    const btEv = (btO.steps || []).filter(st => new Date(st.ts).getTime() > lastReal).map(st => {
      if (st.k === "in") { k++; return { ts: st.ts, price: st.px, bt: true, action: "ENTER_" + (btO.dir === 1 ? "LONG" : "SHORT"), t: k === 1 ? `${side} 1차 진입` : `${side} ${k}차 추가 진입`, cls: k === 1 ? "in" : "add", tag: k === 1 ? "진입" : "추매" }; }
      return { ts: st.ts, price: st.px, bt: true, action: "EXIT_" + (btO.dir === 1 ? "LONG" : "SHORT"), t: `${side} ${st.k === "cut" ? "일부 정리" : "일부 익절"} ${st.amt}%`, cls: st.k === "cut" ? "cut" : "tp", tag: st.k === "cut" ? "정리" : "익절" };
    });
    evAll.unshift(...btEv.reverse());
  }
  v.innerHTML = `
    <div class="brand"><span class="bn">모태솔라</span><span class="bs">모두의 태산같은 선물, 솔라나</span></div>
    ${m.auto_pending ? `<div class="alert blue" role="status"><span>자동매매 <b>이용 승인 요청 완료</b> · 승인되면 알림이 오고, 내 정보에서 OKX를 연결할 수 있어요.</span></div>` : ""}
    ${m.status !== "ok" ? `<div class="alert red" role="alert">${ICON.warn}<span>미정산 수수료가 있어 자동매매 진입이 멈춰 있어요. <a href="#" id="toSettle">정산하러 가기</a></span></div>` : ""}
    <div class="seg" role="group" aria-label="받는 방식">
      <button id="mAlert" class="${auto ? "" : "on"}" aria-pressed="${!auto}">알람만 받기</button>
      <button id="mAuto" class="${auto ? "on auto" : ""}" aria-pressed="${auto}">자동매매${auto ? " 켜짐" : m.auto_pending ? " 승인 대기" : !m.auto_ok ? " 🔒" : ""}</button>
    </div>
    <section class="card">
      <div style="display:flex;justify-content:space-between;align-items:flex-end">
        <div><div class="sub">SOL / USDT · 무기한</div>
        <div class="num" id="chHead" style="font-size:26px;font-weight:700;letter-spacing:-.5px;margin-top:2px">${last ? last.toFixed(2) : "—"} <span style="font-size:13px;font-weight:600" class="${chg >= 0 ? "up" : "down"}">${chg >= 0 ? "+" : ""}${chg.toFixed(2)}%</span></div></div>
        ${posTxt}
      </div>
      <div class="tfrow"><div id="tf" class="tf" role="group" aria-label="봉 간격">${Object.keys(BARS).map(b => `<button data-b="${b}" class="${CH.bar === b ? "on" : ""}">${b === "3m" ? "3분" : b === "15m" ? "15분" : b === "1H" ? "1시간" : "4시간"}</button>`).join("")}</div>
        <button id="toNow" class="tfnow" hidden>최신 ▶</button></div>
      <div class="chwrap"><canvas id="chart" aria-label="SOL 차트와 진입·청산 표시. 옆으로 끌어서 지난 기간 보기" role="img"></canvas><div id="chTip" class="chtip" hidden></div></div>
      <div class="legend"><span><i style="border-color:#EEF2F6"></i>평단</span><span><i style="border-color:#FF5D6A;border-top-width:2px"></i>손절선</span><span><i style="border-color:#2FD18A;border-top-width:2px"></i>익절선</span><span><i style="border-color:#5B8DEF"></i>추매 자리</span><span>▲▼ 진입</span><span><b class="fl tp">TP</b><b class="fl sl">SL</b>청산</span></div>
      <p class="hint" style="margin:6px 0 0">← 옆으로 끌면 지난 기간 · 두 손가락으로 벌리면 확대</p>
    </section>
    <section class="stats">
      <div class="stat"><div class="k">진입 횟수</div><div class="v num">${p.dir ? (p.entries || 0) + " / 5" : "—"}</div></div>
      <div class="stat"><div class="k">평단</div><div class="v num">${p.dir && p.avg ? Number(p.avg).toFixed(2) : "—"}</div></div>
      <div class="stat"><div class="k">평가손익</div><div class="v num ${pnl == null ? "" : pnl >= 0 ? "up" : "down"}">${pnl == null ? "—" : (pnl >= 0 ? "+" : "") + pnl.toFixed(2) + "%"}</div></div>
    </section>
    <div id="pushBox"></div>
    <section style="margin-top:4px">
      <h2 style="margin:0 0 6px;font-size:15px">최근 알람</h2>
      <div id="evList"></div>
    </section>
    <p class="hint">차트 선은 받은 알람으로 계산한 참고값이에요. 실제 손절·익절은 전략 규칙대로 알람이 옵니다.</p>`;
  document.getElementById("toSettle")?.addEventListener("click", e => { e.preventDefault(); go("settle"); });
  let evShown = 30;
  const evRow = e => `<div class="ev"><span class="ic ${e.cls}">${e.tag}</span><div class="t"><b>${esc(e.t)}</b><span class="num">${e.price ? Number(e.price).toFixed(2) : ""}${e.bt ? " · 트뷰 백테스트 기준 (실제 알람 아님)" : e.action.startsWith("ENTER") ? " · 잔고 " + Math.round(e.amount) + "% × 10배 (약 " + Math.round(e.amount) * 10 + "%)" : ""}</span></div><span class="num sub">${kstTime(e.ts)}</span></div>`;
  const drawEv = () => {
    const box = document.getElementById("evList"); if (!box) return;
    box.innerHTML = evAll.length ? evAll.slice(0, evShown).map(evRow).join("") + (evAll.length > evShown ? '<button class="btn ghost" id="evMore">더 보기</button>' : "") : '<p class="mute" style="font-size:13px">아직 받은 알람이 없어요.</p>';
    document.getElementById("evMore")?.addEventListener("click", () => { evShown += 30; drawEv(); });
  };
  drawEv();
  document.getElementById("mAuto").onclick = () => { if (auto) return; if (m.auto_pending) return toast("개발자 승인을 기다리는 중이에요"); openAutoSheet(); };
  document.getElementById("mAlert").onclick = () => { if (auto) openStopSheet(); };
  pushBox();
  document.querySelectorAll("#tf button").forEach(b => b.onclick = () => setBar(b.dataset.b));
  document.getElementById("toNow").onclick = () => { CH.off = 0; drawChart(); };
  chartGestures();
  if (!CANDLES.length) { await loadCandles(); if (TAB === "home") return vHome(v); }
  drawChart();
  if (!HIST || !BTT) Promise.all([loadHist(), loadBtTrades()]).then(() => { if (TAB === "home") { if (!(ME.pos || {}).dir && curPos().dir) vHome(v); else drawChart(); } });
}
/* 차트 선(평단·손절·익절·추매 자리)은 서버가 계산해서 값만 보내줌 */
const LINES = new Map();   // 거래키 → Map(봉시각 → {avg, sl, tp1, tp2, tp, adds})
let linesSig = "", linesBusy = false, linesTimer = null;
const tradeKey = tr => tr.dir + "|" + tr.open_ts;
function wantLines() { clearTimeout(linesTimer); linesTimer = setTimeout(fetchLines, 250); }
async function fetchLines() {
  if (!CANDLES.length || linesBusy) return;
  const t0 = CANDLES[0][0], t1 = CANDLES[CANDLES.length - 1][0] + BARS[CH.bar];
  const trs = allTrades().filter(tr => tr.avg && new Date(tr.open_ts).getTime() < t1 && (tr.close_ts ? new Date(tr.close_ts).getTime() : Infinity) > t0);
  const sig = CH.bar + "|" + CANDLES.length + "|" + CANDLES[CANDLES.length - 1][0] + "|" + trs.map(t => tradeKey(t) + (t.close_ts || "") + (t.steps || []).length).join(",");
  if (sig === linesSig || !trs.length) return;
  linesBusy = true;
  try {
    const first = Math.min(...trs.map(t => new Date(t.open_ts).getTime())) - BARS[CH.bar];
    const cs = CANDLES.filter(c => c[0] >= first);
    const r = await api("lines", { bar: CH.bar, candles: cs, trades: trs.map(t => ({ key: tradeKey(t), dir: t.dir, open_ts: t.open_ts, close_ts: t.close_ts, steps: t.steps })) });
    LINES.clear();
    Object.entries(r.series || {}).forEach(([k, rows]) => {
      const m = new Map();
      rows.forEach(x => m.set(x[0], { avg: x[1], sl: x[2], tp1: x[3] || null, tp2: x[4] || null, tp: x[5], adds: (x[6] || []).map(v => v || null) }));
      LINES.set(k, m);
    });
    linesSig = sig;
  } catch { /* 다음에 */ }
  linesBusy = false;
  if (TAB === "home") drawChart();
}
function tradeSeries(tr, cs) {
  const m = LINES.get(tradeKey(tr)); if (!m) return null;
  const out = cs.map(c => m.get(c[0]) || null);
  return out.some(Boolean) ? out : null;
}
function chartHead() {
  const h = document.getElementById("chHead"); if (!h || !CANDLES.length) return;
  const last = CANDLES[CANDLES.length - 1][4], f = (CANDLES.find(c => c[0] >= CANDLES[CANDLES.length - 1][0] - 864e5) || CANDLES[0])[1], chg = (last / f - 1) * 100;
  h.innerHTML = `${last.toFixed(2)} <span style="font-size:13px;font-weight:600" class="${chg >= 0 ? "up" : "down"}">${chg >= 0 ? "+" : ""}${chg.toFixed(2)}%</span>`;
}
function tLabel(ms, withDay) {
  const d = new Date(ms + 9 * 3600e3), hh = String(d.getUTCHours()).padStart(2, "0"), mm = String(d.getUTCMinutes()).padStart(2, "0");
  return withDay ? `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${hh}:${mm}` : `${hh}:${mm}`;
}
function chartView() {   // 지금 화면에 보이는 봉들
  const cv = document.getElementById("chart"); if (!cv) return null;
  const W = cv.clientWidth, plotW = W - 52;
  if (!CH.n) CH.n = Math.max(60, Math.floor(plotW / 3.5));
  CH.n = Math.max(20, Math.min(400, Math.round(CH.n)));
  CH.off = Math.max(0, Math.min(Math.max(0, CANDLES.length - CH.n), CH.off));
  const end = CANDLES.length - Math.round(CH.off), start = Math.max(0, end - CH.n);
  return { cv, W, plotW, cs: CANDLES.slice(start, end), step: plotW / CH.n };
}
function drawChart() {
  const vw = chartView(); if (!vw || !CANDLES.length) return;
  const { cv, W, plotW, cs, step } = vw;
  const H = cv.clientHeight, dpr = window.devicePixelRatio || 1, AX = 16, PH = H - AX;
  cv.width = W * dpr; cv.height = H * dpr; const g = cv.getContext("2d"); g.scale(dpr, dpr);
  const p = curPos(), lines = [], barMs = BARS[CH.bar];
  const tStart = cs.length ? cs[0][0] : 0, tStop = cs.length ? cs[cs.length - 1][0] + barMs : 0;
  const SER = (cs.length ? allTrades() : []).filter(tr => tr.avg && new Date(tr.open_ts).getTime() < tStop && (tr.close_ts ? new Date(tr.close_ts).getTime() : Infinity) > tStart)
    .map(tr => ({ tr, s: tradeSeries(tr, cs) })).filter(x => x.s);
  wantLines();
  const hasOpenSer = SER.some(x => x.tr.open);
  if (p.dir && p.avg && CH.off < 1 && !hasOpenSer) lines.push({ v: Number(p.avg), c: "#EEF2F6", t: "평단" });   // 서버 선이 오기 전 잠깐
  let hi = Math.max(...cs.map(c => c[2])), lo = Math.min(...cs.map(c => c[3]));
  lines.forEach(l => { if (l.v < hi * 1.012 && l.v > lo * 0.988) { hi = Math.max(hi, l.v); lo = Math.min(lo, l.v); } });
  // 트뷰처럼: 화면에 보이는 손절·익절·평단선이 다 들어오게 범위 맞춤
  SER.forEach(({ s }) => s.forEach(v => { if (!v) return; [v.sl, v.tp, v.avg].forEach(x => { if (x == null) return; hi = Math.max(hi, x); lo = Math.min(lo, x); }); }));
  const pad = (hi - lo) * 0.08; hi += pad; lo -= pad;
  const x0 = plotW - cs.length * step, X = i => x0 + i * step + step / 2, Y = v => (hi - v) / (hi - lo) * PH;
  g.strokeStyle = "#18202A"; g.lineWidth = 1;
  for (let i = 1; i < 4; i++) { const y = Math.round(PH * i / 4) + .5; g.beginPath(); g.moveTo(0, y); g.lineTo(plotW, y); g.stroke(); }
  // 시간 눈금
  g.font = "500 9.5px Inter, sans-serif"; g.fillStyle = "#6B7684";
  const span = cs.length ? cs[cs.length - 1][0] - cs[0][0] : 0, multiDay = span > 20 * 3600e3 || CH.bar === "1H" || CH.bar === "4H";
  for (let k = 0; k < 4; k++) {
    const i = Math.floor((cs.length - 1) * (k + .5) / 4); if (!cs[i]) continue;
    const t = tLabel(cs[i][0], multiDay), tw = g.measureText(t).width, x = Math.min(plotW - tw, Math.max(0, X(i) - tw / 2));
    g.fillText(t, x, H - 3);
  }
  cs.forEach((c, i) => {
    const x = X(i), up = c[4] >= c[1]; g.strokeStyle = g.fillStyle = up ? "#2FD18A" : "#FF5D6A";
    g.beginPath(); g.moveTo(Math.round(x) + .5, Y(c[2])); g.lineTo(Math.round(x) + .5, Y(c[3])); g.stroke();
    const top = Y(Math.max(c[1], c[4])), h = Math.max(1, Math.abs(Y(c[1]) - Y(c[4])));
    g.fillRect(x - Math.max(.5, step * .32), top, Math.max(1, step * .64), h);
  });
  g.font = "600 9.5px Inter, sans-serif";
  lines.forEach(l => {
    const y = Y(l.v); if (y < 0 || y > PH) return;
    g.strokeStyle = l.c; g.setLineDash(l.dash ? [4, 4] : []); g.beginPath(); g.moveTo(0, y); g.lineTo(plotW, y); g.stroke(); g.setLineDash([]);
    g.fillStyle = l.c; g.fillRect(plotW + 2, y - 7, 50, 14); g.fillStyle = "#0A0D12"; g.fillText(l.v.toFixed(2), plotW + 6, y + 3.5);
  });
  if (cs.length) {
    const t0 = cs[0][0], tEnd = cs[cs.length - 1][0] + barMs, idxOf = ts => Math.floor((new Date(ts).getTime() - t0) / barMs);
    // 거래 표시 (트뷰처럼): 진입 ▲▼ · 평단 흰 선 · TP(초록)/SL(빨강) 깃발 · 진입→청산 선 · 수익률
    const flag = (x, y, txt, col, up) => {
      g.font = "800 9px Inter, sans-serif"; const tw = g.measureText(txt).width + 6, h = 12, yy = up ? y - h - 6 : y + 6;
      g.fillStyle = col; g.fillRect(x - tw / 2, yy, tw, h);
      g.beginPath(); if (up) { g.moveTo(x - 3, yy + h); g.lineTo(x + 3, yy + h); g.lineTo(x, yy + h + 4); } else { g.moveTo(x - 3, yy); g.lineTo(x + 3, yy); g.lineTo(x, yy - 4); } g.fill();
      g.fillStyle = "#fff"; g.fillText(txt, x - tw / 2 + 3, yy + 9);
    };
    // 트뷰처럼 봉마다 바뀌는 선 (손절선은 가격 따라 움직임)
    const stepLine = (s, key, col, w, alpha, dash) => {
      g.strokeStyle = col; g.lineWidth = w; g.globalAlpha = alpha; g.setLineDash(dash || []); g.beginPath();
      let prev = null;
      s.forEach((v, i) => {
        const val = v ? v[key] : null;
        if (val == null) { prev = null; return; }
        const xa = X(i) - step / 2, xb = X(i) + step / 2, y = Y(val);
        if (prev == null) g.moveTo(xa, y); else g.lineTo(xa, y);
        g.lineTo(xb, y); prev = val;
      });
      g.stroke(); g.globalAlpha = 1; g.lineWidth = 1; g.setLineDash([]);
    };
    SER.forEach(({ tr, s }) => {
      for (let k = 0; k < 4; k++) {   // 추가 진입 자리 (아직 안 들어간 것만)
        g.strokeStyle = "#5B8DEF"; g.globalAlpha = .55; g.lineWidth = 1; g.beginPath(); let on = false;
        s.forEach((v, i) => { const lv = v && v.adds[k]; if (lv == null) { on = false; return; } const y = Y(lv); if (!on) { g.moveTo(X(i) - step / 2, y); on = true; } else g.lineTo(X(i) - step / 2, y); g.lineTo(X(i) + step / 2, y); });
        g.stroke(); g.globalAlpha = 1;
      }
      stepLine(s, "tp1", "#2FD18A", 1, .5);
      stepLine(s, "tp2", "#2FD18A", 1, .7);
      stepLine(s, "tp", "#2FD18A", 2, 1);
      stepLine(s, "avg", "#EEF2F6", 1.2, .9);
      stepLine(s, "sl", "#FF5D6A", 2, 1);
      if (tr.open) {   // 보유 중: 오른쪽에 지금 값 표시
        const v = [...s].reverse().find(Boolean); if (v) {
          g.font = "700 9px Inter, sans-serif";
          [["SL", v.sl, "#FF5D6A"], ["TP", v.tp, "#2FD18A"], ["평단", v.avg, "#EEF2F6"]].forEach(([t, val, col]) => {
            const y = Y(val); if (y < 0 || y > PH) return;
            g.fillStyle = col; g.fillRect(plotW + 2, y - 7, 50, 14); g.fillStyle = "#0A0D12"; g.fillText(val.toFixed(2), plotW + 6, y + 3.5);
          });
        }
      }
    });
    allTrades().forEach(tr => {
      if (!tr.avg) return;
      const a = new Date(tr.open_ts).getTime(), b = tr.close_ts ? new Date(tr.close_ts).getTime() : Date.now();
      if (b < t0 || a > tEnd) return;
      const i0 = idxOf(tr.open_ts), i1 = tr.close_ts ? idxOf(tr.close_ts) : cs.length - 1;
      const x0 = X(Math.max(0, i0)), x1 = X(Math.min(cs.length - 1, i1)), win = (tr.acct || 0) >= 0;
      // 진입 → 청산 선
      if (!tr.open && tr.exit) {
        g.strokeStyle = win ? "#2FD18A" : "#FF5D6A"; g.globalAlpha = .8; g.setLineDash([3, 3]);
        const fpx = (tr.steps || []).find(st => st.k === "in")?.px || tr.avg;
        g.beginPath(); g.moveTo(x0, Y(fpx)); g.lineTo(x1, Y(tr.exit)); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
      }
      // 단계별 표시
      (tr.steps || []).forEach((st, k) => {
        const i = idxOf(st.ts); if (i < 0 || i >= cs.length || !st.px) return;
        const x = X(i), y = Y(st.px);
        if (st.k === "in") {   // 캔들과 안 겹치게: 롱은 봉 아래, 숏은 봉 위로 띄움
          const cb = cs[i], gap = 14;
          g.fillStyle = tr.dir === 1 ? "#2FD18A" : "#FF5D6A"; g.strokeStyle = "#0A0D12"; g.lineWidth = 1.5; g.beginPath();
          if (tr.dir === 1) { const yy = Y(cb[3]) + gap; g.moveTo(x, yy - 6); g.lineTo(x + 6, yy + 5); g.lineTo(x - 6, yy + 5); }
          else { const yy = Y(cb[2]) - gap; g.moveTo(x, yy + 6); g.lineTo(x + 6, yy - 5); g.lineTo(x - 6, yy - 5); }
          g.closePath(); g.stroke(); g.fill(); g.lineWidth = 1;
          g.strokeStyle = tr.dir === 1 ? "rgba(47,209,138,.5)" : "rgba(255,93,106,.5)"; g.setLineDash([2, 2]); g.beginPath();   // 체결가까지 점선
          g.moveTo(x, y); g.lineTo(x, tr.dir === 1 ? Y(cb[3]) + gap - 6 : Y(cb[2]) - gap + 6); g.stroke(); g.setLineDash([]);
        } else {
          if (st.k === "cut") { flag(x, y, "½", "#F5B94A", tr.dir !== 1); return; }   // 큰 진입 일부 정리 (손실 줄이기)
          const isTp = st.k === "tp" || (st.k === "out" && win) || st.k === "tp_bt", up = tr.dir === 1 ? isTp : !isTp;
          flag(x, y, isTp ? "TP" : "SL", isTp ? "#1FA971" : "#E5484D", up);
        }
      });
      // 수익률 라벨
      if (!tr.open && tr.acct != null && tr.exit) {
        g.font = "700 10px Inter, sans-serif";
        const txt = (win ? "+" : "") + tr.acct.toFixed(2) + "%", tw = g.measureText(txt).width;
        const lx = Math.min(plotW - tw - 6, Math.max(2, x1 + 6)), ly = Math.max(2, Math.min(PH - 16, Y(tr.exit) - 7));
        g.fillStyle = "rgba(10,13,18,.85)"; g.fillRect(lx, ly, tw + 6, 14);
        g.fillStyle = win ? "#2FD18A" : "#FF5D6A"; g.fillText(txt, lx + 3, ly + 10.5);
      }
    });
    const lastC = cs[cs.length - 1][4], ly = Y(lastC);
    g.font = "600 9.5px Inter, sans-serif";
    g.fillStyle = CH.off >= 1 ? "#8A94A3" : lastC >= cs[cs.length - 1][1] ? "#2FD18A" : "#FF5D6A"; g.fillRect(plotW + 2, ly - 7, 50, 14); g.fillStyle = "#0A0D12"; g.fillText(lastC.toFixed(2), plotW + 6, ly + 3.5);
  }
  const now = document.getElementById("toNow"); if (now) now.hidden = CH.off < 1;
  if (CANDLES.length - Math.round(CH.off) - CH.n < 30) loadOlder();   // 왼쪽 끝 가까우면 미리 불러오기
}
function chartGestures() {
  const cv = document.getElementById("chart"); if (!cv) return;
  const pts = new Map(); let lastX = 0, pinch0 = 0, n0 = 0, moved = false;
  cv.addEventListener("pointerdown", e => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, e.clientX); lastX = e.clientX; moved = false;
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.abs(a - b) || 1; n0 = CH.n; } });
  cv.addEventListener("pointermove", e => {
    if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, e.clientX);
    const vw = chartView(); if (!vw) return;
    if (pts.size >= 2) { const [a, b] = [...pts.values()]; CH.n = n0 * pinch0 / (Math.abs(a - b) || 1); }
    else { const dx = e.clientX - lastX; lastX = e.clientX; if (Math.abs(dx) > 0) moved = true; CH.off += dx / vw.step; }
    requestAnimationFrame(drawChart);
  });
  const up = e => { pts.delete(e.pointerId); if (pts.size === 1) lastX = [...pts.values()][0]; };
  cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
  cv.addEventListener("wheel", e => { e.preventDefault(); if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) CH.off -= e.deltaX / 6; else CH.n *= e.deltaY > 0 ? 1.1 : 0.9; requestAnimationFrame(drawChart); }, { passive: false });
}
window.addEventListener("resize", () => { if (TAB === "home") drawChart(); });

/* 자동매매 켜기 / 멈추기 */
function sheet(html) {
  const bg = document.createElement("div"); bg.className = "sheet-bg";
  bg.innerHTML = `<section class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${html}</section>`;
  bg.onclick = e => { if (e.target === bg) bg.remove(); };
  document.body.appendChild(bg); return bg;
}
function openAutoSheet() {
  const m = ME.member;
  if (ME.dues?.length) { toast("미정산 수수료를 먼저 정산해 주세요", true); return go("settle"); }
  if (!m.auto_ok) { toast(m.auto_pending ? "관리자 승인을 기다리는 중이에요" : "먼저 내 정보에서 관리자에게 이용 승인을 요청해 주세요", !m.auto_pending); return go("my"); }
  if (!m.okx_signal_set || !m.okx_read_set) { toast("승인됐어요. 내 정보에서 OKX 시그널봇을 연결해 주세요", true); return go("my"); }
  const bg = sheet(`<div class="warnicon">${ICON.warn}</div>
    <h1>자동매매를 켜기 전에 확인하세요</h1>
    <p class="mute" style="margin:0;font-size:13px;line-height:1.55">켜면 내 OKX 시그널봇으로 알람대로 주문이 나갑니다. 세 가지 모두 체크해야 켤 수 있습니다.</p>
    <label class="box gold"><input type="checkbox" class="ac"><span>매달 <b class="gold">순수익의 15% 수수료</b>를 개발자에게 정산해야 하며, 정산하지 않으면 자동매매가 멈춥니다.</span></label>
    <label class="box red"><input type="checkbox" class="ac"><span>선물 거래는 <b class="down">투자금 전부를 잃을 수 있으며</b>, 개발자는 급변하는 코인 시장의 <b class="down">손실에 책임지지 않습니다</b>.</span></label>
    <label class="box"><input type="checkbox" class="ac" style="accent-color:var(--blue)"><span>과거 수익률은 백테스트(가상 계산) 결과이며 미래 수익을 보장하지 않습니다.</span></label>
    <p class="hint" style="margin:0">이용 승인을 받은 상태라 체크 후 누르면 바로 켜지고, 다음 진입 신호부터 주문이 나가요.</p>
    <button class="btn up" id="on" disabled style="background:var(--up);color:#04140C">모두 확인하고 자동매매 켜기</button>
    <button class="btn ghost" id="no">알람만 계속 받기</button>`);
  const cks = [...bg.querySelectorAll(".ac")], on = bg.querySelector("#on");
  cks.forEach(c => c.onchange = () => on.disabled = !cks.every(x => x.checked));
  bg.querySelector("#no").onclick = () => bg.remove();
  on.onclick = () => busy(on, async () => { const r = await api("auto_on", { checks: [1, 1, 1] }); bg.remove(); ME = await api("me"); toast(r.on ? "자동매매를 켰어요" : "신청했어요. 개발자가 승인하면 켜져요"); draw(); });
}
function openStopSheet() {
  const f = ME.month?.fee_pending || 0;
  const bg = sheet(`<h1>자동매매를 멈출까요?</h1>
    <p class="mute" style="margin:0;font-size:13px;line-height:1.6">멈추면 지금까지 수익에 대한 수수료가 정산금으로 잡혀요${f > 0 ? ` (지금 약 <b class="gold num">${fmt(f)} USDT</b>)` : ""}. 정산해야 다시 켤 수 있어요.<br>들고 있는 포지션은 다음 청산 알람이 오면 규칙대로 닫힙니다.</p>
    <button class="btn primary" id="yes">멈추기</button><button class="btn ghost" id="no">계속 자동매매</button>`);
  bg.querySelector("#no").onclick = () => bg.remove();
  bg.querySelector("#yes").onclick = e => busy(e.currentTarget, async () => {
    const r = await api("auto_off"); bg.remove(); ME = await api("me");
    toast(r.fee > 0 ? `멈췄어요. 정산금 ${fmt(r.fee)} USDT` : "멈췄어요. 정산할 수익이 없어요"); draw();
  });
}

/* 푸시 알림 */
const b64u = s => { const p = "=".repeat((4 - s.length % 4) % 4); const r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(r, c => c.charCodeAt(0)); };
async function pushState() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "none";
  const reg = await navigator.serviceWorker.ready; const s = await reg.pushManager.getSubscription();
  return s && Notification.permission === "granted" ? "on" : "off";
}
async function enablePush() {
  if (await pushState() === "none") throw new Error("이 화면에서는 알림을 켤 수 없어요. 홈 화면에 추가한 앱으로 열어 주세요");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("알림이 허용되지 않았어요. 휴대폰 설정에서 이 앱의 알림을 켜 주세요");
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(ME.vapid_pub) });
  await api("push_sub", { sub: sub.toJSON() });
}
const SVG_SHARE = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#5AA2FF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M5 11v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8"/></svg>';
const SVG_ADD = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#EEF2F6" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><path d="M12 8v8M8 12h8"/></svg>';
function iosGuideHtml(big) {
  const step = (n, icon, title, sub) => `<div style="display:flex;gap:12px;align-items:center;padding:10px 0">
    <span style="width:26px;height:26px;border-radius:50%;background:var(--blue);color:#fff;font-size:13px;font-weight:700;display:flex;align-items:center;justify-content:center;flex:none">${n}</span>
    <span style="width:48px;height:48px;border-radius:14px;background:var(--deep);border:1px solid var(--line2);display:flex;align-items:center;justify-content:center;flex:none">${icon}</span>
    <span style="font-size:14px;line-height:1.45"><b>${title}</b><br><span class="sub">${sub}</span></span></div>`;
  return `<div class="card" style="border-color:rgba(108,140,255,.45);${big ? "" : "padding:12px 16px"}">
    <h2 style="margin:0 0 2px">아이폰에서 알림 받기 (처음 한 번만)</h2>
    <p class="sub" style="margin:0 0 4px">애플 규칙상 홈 화면에 추가한 앱에서만 알림이 와요.</p>
    ${step(1, SVG_SHARE, "아래 가운데 공유 버튼", "사파리 화면 아래 □↑ 모양")}
    ${step(2, SVG_ADD, "‘홈 화면에 추가’ → 추가", "목록을 조금 내리면 있어요")}
    ${step(3, '<img src="icons/icon-192.png" width="34" height="34" alt="" style="border-radius:9px">', "홈 화면의 모태솔라 아이콘으로 열기", "한 번 더 로그인하면 ‘알림 켜기’가 나와요")}
  </div>`;
}
async function pushBox() {
  const box = document.getElementById("pushBox"); if (!box) return;
  const st = await pushState();
  if (st === "on") { box.innerHTML = ""; return; }
  if (IS_IOS && !STANDALONE()) { box.innerHTML = iosGuideHtml(true); return; }
  if (st === "none") { box.innerHTML = '<div class="alert blue"><span>이 브라우저는 알림을 지원하지 않아요. 크롬(안드로이드)이나 사파리(아이폰)로 열어 주세요.</span></div>'; return; }
  const denied = Notification.permission === "denied";
  box.innerHTML = `<div class="card" style="border-color:rgba(108,140,255,.45);display:flex;flex-direction:column;gap:10px">
    <div><h2 style="margin:0 0 2px">진입·청산 알림 받기</h2><p class="sub" style="margin:0">${denied ? "알림이 막혀 있어요. 휴대폰 설정 › 앱(또는 크롬) › 알림에서 모태솔라를 허용해 주세요." : "버튼을 누르고 ‘허용’을 눌러 주세요."}</p></div>
    ${denied ? "" : '<button class="btn primary" id="pOn">🔔 알림 켜기</button>'.replace("🔔 ", "")}
    ${IS_ANDROID && INSTALL_EVT ? '<button class="btn line" id="pInst">홈 화면에 앱 설치 (아이콘 만들기)</button>' : ""}
  </div>`;
  const b = document.getElementById("pOn"); if (b) b.onclick = () => busy(b, async () => { await enablePush(); toast("알림을 켰어요"); pushBox(); });
  const ib = document.getElementById("pInst"); if (ib) ib.onclick = async () => { const e = INSTALL_EVT; INSTALL_EVT = null; e.prompt(); await e.userChoice.catch(() => {}); pushBox(); };
}

/* ---------- 수익 ---------- */
/* ---------- 시스템 (전략 방식 설명) ---------- */
function vSystem(v) {
  const row = (a, b, c) => `<tr><td>${a}</td><td>${b}</td><td class="num">${c}</td></tr>`;
  v.innerHTML = `
    <div class="head"><div><div class="sub">모태솔라</div><h1>시스템</h1></div></div>
    <section class="card sys">
      <h2>한눈에 보기</h2>
      <ul>
        <li><b>종목</b> · SOL/USDT 무기한 선물, 3분봉으로 감시</li>
        <li><b>방향</b> · 오를 땐 롱, 내릴 땐 숏 — 양방향 매매</li>
        <li><b>진입 시점</b> · 1시간봉 규모의 큰 흐름이 바뀌는 순간을 잡고, 신호가 몇 분 유지돼야 들어가요</li>
        <li><b>나눠 사기</b> · 한 번에 다 사지 않고 <b>여러 번 나눠</b> 들어가요</li>
      </ul>
    </section>
    <section class="card sys">
      <h2>진입</h2>
      <table><thead><tr><th>순서</th><th>언제</th></tr></thead><tbody>
        <tr><td>1차</td><td>신호 확정</td></tr>
        <tr><td>2~4차</td><td>1차 진입가보다 불리해질 때마다 한 번씩</td></tr>
        <tr><td>5차</td><td>주문 없음 (횟수만 셈)</td></tr>
      </tbody></table>
      <p style="margin-top:12px"><b>OKX는 10배, 실제로는 약 1배</b><br>OKX 봇은 레버리지 10배로 두지만, 신호마다 <b>잔고의 일부만</b> 넣어서 포지션 전체는 보통 <b>계좌의 1배 안팎</b>이에요. 신호가 아주 강할 때만 더 크게 들어가요.</p>
      <ul>
        <li><b>강제 청산이 멀어요</b> · 증거금이 조금만 묶이고 나머지 잔고가 버팀목이 돼요.</li>
        <li><b>추가 진입 자금이 늘 남아요</b> · 불리해져도 계획대로 나눠 들어갈 수 있어요.</li>
        <li><b>필요할 때만 크게</b> · 평소엔 1배처럼 안전하게, 좋은 신호에서만 크기를 키워요.</li>
      </ul>
      <ul>
        <li>신호가 강하면 1차를 크게, 약하면 작게 들어가요.</li>
        <li>추가 진입 뒤 다시 유리하게 반등하면 한 번 더 들어갈 수 있어요(불타기).</li>
        <li>급등·급락 중에는 그 반대 방향으로 들어가지 않아요.</li>
        <li><b>큰 진입 보호</b> · 크게 들어간 진입은 손절을 더 가깝게 잡고, 불리해지면 일부를 먼저 줄여 손실이 커지지 않게 해요.</li>
      </ul>
    </section>
    <section class="card sys">
      <h2>익절 · 3단계로 나눠 팔기</h2>
      <table><thead><tr><th>단계</th><th>언제 (평단 기준)</th><th>파는 양</th></tr></thead><tbody>
        ${row("1차 익절", "+X%", "X%")}
        ${row("2차 익절", "+X% 닿은 뒤 0.2% 되돌리면", "X%")}
        ${row("최종 익절", "+X%", "나머지 전부")}
      </tbody></table>
      <ul><li>익절이 한 번 나면 <b>손절선이 수익 구간으로 올라가서</b>, 되돌려도 이익을 지키고 나와요.</li></ul>
    </section>
    <section class="card sys">
      <h2>손절 · 손실 막는 규칙</h2>
      <ul>
        <li><b>기본 손절</b> · 정해진 만큼 불리해지면 전부 정리</li>
        <li><b>손절선 올리기</b> · 수익이 나면 손절선을 따라 올려 이익을 지켜요</li>
        <li><b>시간 정리</b> · 추가 진입 뒤 반등이 없으면 미리 정리</li>
        <li><b>작게 들어가기</b> · 손실이 이어지거나, 거래량이 적거나, 잔고가 줄었을 땐 크기를 줄여요</li>
        <li><b>하루 손실 한도</b> · 한도에 닿으면 큰 진입은 쉬고, 다음 날 오전 9시에 다시 시작</li>
      </ul>
    </section>
    <section class="card sys warnbox">
      <h2>${ICON.warn} 자동매매 유의사항</h2>
      <div class="big">OKX 봇 레버리지는 <u>반드시 10배 (교차 마진)</u></div>
      <p>신호는 "잔고의 몇 %를 넣어라"로 오는데, 이 %가 <b>10배 기준으로 계산</b>돼 있어요.</p>
      <ul>
        <li><b>20배로 하면</b> · 같은 신호에 포지션이 2배 → 손실도 2배. 5분할이 다 들어간 뒤 손절까지 가면 <b>강제 청산 위험</b>이 생겨요.</li>
        <li><b>5배로 하면</b> · 포지션이 절반 → 수익도 절반. 추가 진입 금액이 모자라 계획대로 안 들어갈 수 있어요.</li>
        <li><b>모두 10배여야</b> · 백테스트·다른 회원과 같은 결과가 나오고, 수익과 수수료가 공정하게 계산돼요.</li>
      </ul>
      <ol>
        <li><b>봇 포지션을 손으로 건드리지 마세요.</b> 직접 청산·추가하면 신호와 실제 포지션이 어긋나 다음 신호가 엉뚱하게 들어가요.</li>
        <li><b>포지션이 있는 동안</b> 봇을 멈추거나 레버리지를 바꾸지 마세요.</li>
        <li><b>봇 투자금 = 운용 금액</b>이에요. 늘리거나 줄이면 앱이 반영해요. 출금하면 미정산 상태가 되어 자동매매를 쓸 수 없어요.</li>
        <li><b>원금 대비 수익</b>에 매달 <b>15% 수수료</b>가 붙어요. 손실이면 수수료가 없어요.</li>
        <li>코인 선물은 <b>손실이 날 수 있어요.</b> 과거 성과가 미래 수익을 보장하지 않으며, 손실 책임은 본인에게 있어요.</li>
      </ol>
    </section>
    <section class="card sys">
      <h2>💰 수수료 정산은 이렇게 돼요</h2>
      <ol>
        <li><b>수익 기록 (자동)</b> · 매시간 내 OKX 봇의 손익을 읽어 기록해요. 읽기 전용이라 주문·출금은 할 수 없어요.</li>
        <li><b>월말 마감 (매달 1일 0시)</b> · <b>원금 대비 수익</b>의 15%가 수수료로 잡혀요. 손실이면 수수료가 없고, 자동매매도 멈추지 않고 계속 돌아가요.</li>
        <li><b>정산 전까지는 쉬어요</b> · 새 진입(추가 진입 포함)은 멈추고, <b>청산 신호는 계속</b> 가서 들고 있던 포지션은 규칙대로 닫혀요. 마지막 청산을 끝으로 쉬는 상태가 돼요.</li>
        <li><b>정산하는 법 (정산 탭)</b> · 금액과 개발자 UID 확인 → 내 OKX에서 <b>출금 › USDT › "OKX 사용자"</b>로 정확한 금액 보내기 (수수료 0원) → 문자 인증 → 정산 확인</li>
        <li><b>정산하면 바로 다시 시작</b> · 블록체인에서 입금이 확인되는 즉시 자동매매가 켜지고 <b>다음 진입 신호부터</b> 들어가요. 예) 1일 마감 → 3일 정산 → 3일 이후 첫 신호부터 매매</li>
        <li><b>중간에 빼면</b> · 봇을 멈추거나 투자금을 줄이면 그때까지 수익에 대한 수수료가 잡혀요. <b>정산하지 않으면 다시는 자동매매를 쓸 수 없어요.</b></li>
      </ol>
    </section>
    <section class="card sys">
      <h2>📊 수수료</h2>
      <p>한 달 순수익의 <b>15% 고정</b>이에요. 수익이 얼마든 같은 비율이에요.</p>
      <table><thead><tr><th>월 순수익</th><th>수수료 (15%)</th></tr></thead><tbody>
        <tr><td>100 USDT</td><td class="num">15 USDT</td></tr>
        <tr><td>1,000 USDT</td><td class="num">150 USDT</td></tr>
        <tr><td>10,000 USDT</td><td class="num">1,500 USDT</td></tr>
      </tbody></table>
      <ul>
        <li>수익과 수수료는 모두 USDT로 계산해요.</li>
        <li>손실이 난 달은 수수료가 없고, 손실을 회복한 뒤 넘어선 수익부터 다시 계산해요.</li>
      </ul>
      <div class="gbox red" style="margin-top:10px;background:rgba(255,93,106,.10);border:1px solid rgba(255,93,106,.4);border-radius:14px;padding:12px 14px;font-size:13px;line-height:1.65">
        <b>⚠️ 정산 규칙: 정확한 금액만 인정</b>
        <ul style="margin-top:6px">
          <li><b>실제 수익은 USDT</b>로 계산돼요 (내 OKX 시그널봇 손익 기준).</li>
          <li><b>수수료도 USDT</b>로, 순수익의 15%를 소수 둘째 자리까지 계산해요. 원화 금액은 이해를 돕는 참고용이에요.</li>
          <li>정산 탭에 나온 금액과 <b>정확히 같은 금액</b>이 도착해야 정산이 확인되고 자동매매가 다시 가동돼요.</li>
          <li><b>더 많이 보내도, 덜 보내도 오류</b>가 나요. 이 경우 개발자에게 연락해 입금을 정리한 뒤 정확한 금액으로 다시 보내야 해요.</li>
          <li>정산은 <b>OKX 내부 이체</b>로 해요: OKX 앱 › 출금 › USDT › <b>"OKX 사용자"</b> › 개발자 UID. <b>수수료 0원</b>이라 보낸 금액 그대로 도착해요.</li>
        </ul>
      </div>
    </section>`;
}

function vProfit(v) {
  const mv = ME.month;
  v.innerHTML = `<div class="head"><h1>수익</h1></div>
    <section class="card">
      ${mv ? `<div class="row" style="padding:0"><span class="sub">이번 달 순수익 · ${esc(mv.month.slice(5).replace(/^0/, ""))}월</span><span class="sub">내 시그널봇 기준</span></div>
        <div class="big num ${mv.profit >= 0 ? "up" : "down"}" style="margin-top:6px">${sign(mv.profit)} <span style="font-size:15px;color:var(--mute);font-weight:600">USDT</span></div>
        <div class="num ${mv.pct >= 0 ? "up" : "down"}" style="font-size:13px;font-weight:600">투자금 대비 ${mv.pct >= 0 ? "+" : ""}${mv.pct.toFixed(1)}%</div>
        <div style="margin-top:12px;border-top:1px solid var(--line);padding-top:8px">
          <div class="row"><span class="mute">시그널봇 투자금</span><span class="num">${fmt(mv.invest)}</span></div>
          <div class="row"><span class="mute">봇 누적 손익</span><span class="num">${sign(mv.total_pnl)}</span></div>
          <div class="row" style="border-top:1px dashed var(--line);margin-top:4px;padding-top:8px"><b>정산 예정 수수료</b><b class="num gold">${fmt(mv.fee_pending)} USDT</b></div>
        </div>
        <p class="hint" style="margin:8px 0 0">순수익 = 이번 달 OKX 시그널봇 손익 변화. 투자금을 넣거나 빼도 손익만 셉니다. 수수료는 원금 대비 수익의 15%이고, 손실이면 없습니다.</p>`
      : `<h2>이번 달 수익</h2><p class="mute" style="font-size:13px;margin:0">내 정보에서 OKX 시그널봇을 연결하면 수익과 정산 금액이 자동으로 계산돼요.</p>`}
    </section>
    <section class="card" id="tradeCard"><h2>거래 내역</h2><div class="spin"></div></section>`;
  Promise.all([loadHist(true), loadBtTrades()]).then(([h]) => { if (TAB === "profit") profitHist(h); });
}
function profitHist(h) {
  const tc = document.getElementById("tradeCard"); if (!tc) return;
  // 거래 내역
  // 트뷰 백테스트 거래만 (지금 지표 설정), 기록이 있는 최근 기간 (최대 30일)
  const btc = (BTT || []).filter(t => !t.open);
  const first = btc.length ? Math.min(...btc.map(t => new Date(t.open_ts).getTime())) : Date.now();
  const nDays = Math.max(1, Math.min(30, Math.ceil((Date.now() - first) / 864e5)));
  const since = Date.now() - nDays * 864e5;
  // 백테스트가 끝난 뒤(마지막 청산 이후)에 들어간 실제 알람 거래를 이어 붙임 → 실시간으로 늘어남
  const all = allTrades(), btEnd = all.btEnd;
  const tr = all.filter(t => t.live || new Date(t.close_ts || t.open_ts).getTime() >= since);
  if (!tr.length) { tc.innerHTML = `<h2>거래 내역</h2><p class="mute" style="font-size:13px;margin:0">표시할 백테스트 거래가 없어요.</p>`; return; }
  const base = 75, baseTxt = "75 USDT(약 10만원) 기준";
  const usd = t => t.acct / 100 * base;
  const closed = tr.filter(t => !t.open), wins = closed.filter(t => t.acct > 0).length,
    gW = closed.filter(t => t.acct > 0).reduce((a, t) => a + t.acct, 0), /* 이긴 거래 수익 합 */ sum = closed.reduce((a, t) => a + t.acct, 0), sumU = closed.reduce((a, t) => a + usd(t), 0);
  // 표시값: 이긴 합(소수 1자리) + 진 합 = 30일 합계(소수 1자리)와 정확히 같게, 진 합은 '합계 − 이긴 합'으로 계산
  const gW1 = Math.round(gW * 10), sum1 = Math.round(sum * 10), gWs = (gW1 / 10).toFixed(1), gLs = ((sum1 - gW1) / 10).toFixed(1);
  let shown = 30;
  const row = t => {
    const side = (t.dir === 1 ? '<span class="pill up">롱</span>' : '<span class="pill down">숏</span>') + (t.live ? '<span class="btag">실제</span>' : '');
    const res = t.open ? '<b class="blue">진행 중</b>' : `<b class="num ${t.acct >= 0 ? "up" : "down"}">${t.acct >= 0 ? "+" : ""}${t.acct.toFixed(2)}%</b><span class="num ${t.acct >= 0 ? "up" : "down"}" style="font-size:12px">${sign(usd(t))} USDT</span>${t.pct != null && t.pct !== 0 ? `<span class="num sub" style="font-size:11px">가격 ${t.pct >= 0 ? "+" : ""}${t.pct.toFixed(2)}% · 크기 ${Math.abs(t.acct / t.pct).toFixed(2)}배</span>` : ""}`;
    const S = t.dir === 1 ? "Long" : "Short";
    let nIn = 0;
    const stepRows = (t.steps || []).map(st => {
      const lab = st.k === "in" ? `${S} ${++nIn === 1 ? "진입" : "추매"}` : `Exit ${S} ${st.k === "out" ? 100 : (st.amt || "")}%`;
      const cls = st.k === "in" ? (t.dir === 1 ? "up" : "down") : (st.k === "sl" || (st.k === "out" && t.acct < 0)) ? "down" : "up";
      return `<div class="srow"><span class="num sub">${tTime(st.ts)}</span><b class="${cls}">${lab}</b><span class="num">${st.px ? Number(st.px).toFixed(2) : ""}</span></div>`;
    }).join("");
    return `<div class="trade" data-ts="${esc(t.open_ts)}" role="button" tabindex="0" aria-expanded="false">
      <div class="tl"><span class="sd">${side}</span><div><div class="num">${tTime(t.open_ts)} 진입 <span class="sub">${t.avg ? Number(t.avg).toFixed(2) : "—"}${t.entries > 1 ? " · " + t.entries + "회" : ""}</span></div>
      <div class="num sub">${t.open ? "아직 청산 전" : tTime(t.close_ts) + " 청산 " + (t.exit ? Number(t.exit).toFixed(2) : "")}</div></div></div>
      <div class="tr">${res}<button class="chbtn" data-ts="${esc(t.open_ts)}" data-te="${esc(t.close_ts || "")}">차트 보기</button></div>
      <div class="steps2 hide">${stepRows}</div></div>`;
  };
  const draw = () => {
    tc.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:baseline"><h2 style="margin:0">최근 ${nDays}일 거래</h2><span class="sub">10배 · ${baseTxt}</span></div>
      <div class="tsum"><div><span class="sub">${nDays}일 거래</span><b class="num">${closed.length}</b></div><div><span class="sub">이긴 거래 / 진 거래</span><b class="num" style="font-size:13px;white-space:nowrap;letter-spacing:-.3px"><span class="up">+${gWs}%</span> <span style="color:var(--mute);font-weight:500">/</span> <span class="down">${gLs}%</span></b><span class="sub" style="font-size:11px">${wins}번 이김 · ${closed.length - wins}번 짐</span></div><div><span class="sub">${nDays}일 합계</span><b class="num ${sum >= 0 ? "up" : "down"}">${sum1 >= 0 ? "+" : ""}${(sum1 / 10).toFixed(1)}%</b><span class="num ${sumU >= 0 ? "up" : "down"}" style="font-size:11.5px">${sign(sumU)} USDT</span></div></div>
      <div class="tlist">${tr.slice(0, shown).map(row).join("")}</div>
      ${tr.length > shown ? '<button class="btn ghost" id="more">더 보기</button>' : ""}
      <p class="hint" style="margin:8px 0 0">${btEnd ? tTime(new Date(btEnd).toISOString()) : ""}까지는 <b>지금 지표 설정으로 트레이딩뷰에서 계산한 백테스트 거래</b>, 그 뒤는 <b>실제 알람 거래</b>(<b style="color:#F5B94A">실제</b> 표시)예요. 백테스트는 실제 결과와 다를 수 있고 손실이 날 수 있어요. 수익률은 <b>레버리지 10배를 적용한 계좌 대비 %</b>, USDT는 ${baseTxt}으로 계산한 금액이에요 (수수료·펀딩비 제외). 진입은 평균 진입가, 청산은 일부 익절까지 합친 평균 청산가. 줄을 누르면 진입·추매·청산 단계가 펼쳐지고, <b>차트 보기</b>를 누르면 홈 차트에서 그 거래를 3분봉으로, 진입부터 청산까지 보여줘요.</p>`;
    tc.querySelectorAll(".trade").forEach(b => b.onclick = e => {
      if (e.target.closest(".chbtn")) { const cb = e.target.closest(".chbtn"); return jumpTo(cb.dataset.ts, cb.dataset.te); }
      const d = b.querySelector(".steps2"); const open = d.classList.toggle("hide") === false; b.setAttribute("aria-expanded", String(open));
    });
    document.getElementById("more")?.addEventListener("click", () => { shown += 30; draw(); });
  };
  draw();
}
function yearMonths() { const out = []; const d = new Date(Date.now() + 9 * 3600e3); for (let i = 11; i >= 0; i--) { const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)); out.push({ month: x.toISOString().slice(0, 7), pct: null }); } return out; }
function lastMonths() { const out = []; const d = new Date(Date.now() + 9 * 3600e3); for (let i = 5; i >= 0; i--) { const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)); out.push({ month: x.toISOString().slice(0, 7), pct: null }); } return out; }
function tTime(ts) { const d = new Date(new Date(ts).getTime() + 9 * 3600e3); return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`; }

function settleGuide(total) {   // 정산 순서 안내 (정산할 금액이 없어도 미리 볼 수 있게)
  const amt = total > 0 ? `<b class="num" style="color:var(--ink)">${total.toFixed(2)}</b>` : "정산 금액";
  const ol = 'style="margin:8px 0 0;padding-left:18px;font-size:12.5px;color:var(--soft);line-height:1.75"';
  return `<section class="card">
      <h2 style="margin:0">OKX 자동매매 시작하기</h2>
      <div class="alert blue" role="note" style="margin-top:10px"><span>OKX 자동매매는 <b>최소 70 USDT 이상</b>부터 할 수 있어요. 그보다 적으면 주문이 너무 작아 체결되지 않아요.</span></div>
      <p class="sub" style="margin:12px 0 0"><b>1. 업비트 → OKX로 USDT 보내기</b></p>
      <ol ${ol}>
        <li>OKX 앱 하단 <b>Assets</b> → 상단 <b>Deposit</b> → <b>USDT</b> → 네트워크 <b>Tron (TRC20)</b> → <b>Address 복사</b></li>
        <li>업비트 → <b>USDT 출금</b> → 출금 네트워크 <b>Tron (TRC20)</b> (OKX와 꼭 같게) → 받는 곳 <b>OKX</b> → 받는 사람 주소에 붙여넣기</li>
        <li><b>카카오 인증</b> 후 출금 · 처음엔 <b>소액으로 먼저</b> 보내 보세요</li></ol>
      <p class="sub" style="margin:12px 0 0"><b>2. 거래 계정으로 옮기기</b></p>
      <ol ${ol}>
        <li>하단 <b>Assets</b> → 상단 <b>Transfer</b> → <b>Funding → Trading</b>으로 USDT 보내기</li></ol>
      <p class="sub" style="margin:12px 0 0"><b>3. 시그널봇 만들기</b></p>
      <ol ${ol}>
        <li>하단 <b>Trade</b> → <b>Bots &amp; Copy</b> → <b>본인 봇</b> → <b>Create bot</b></li>
        <li><b>Select signal:</b> <b>본인 신호</b> 선택</li>
        <li><b>Trading pairs:</b> 기본 <b>BTC 삭제</b> → <b>SOL</b> 검색 → <b>SOLUSDT Perpetual</b> 선택</li>
        <li>레버리지 <b>10x</b> · Amount(투자금) 입력 (70 USDT 이상)</li>
        <li><b>Advanced settings → TP/SL:</b> 기준 <b>Price%</b> · Take profit <b>비움</b> · Stop loss <b>4</b> → <b>Confirm</b></li>
        <li>다 만들면 앱 <b>내 정보</b>에서 시그널봇 연결 상태 확인</li></ol>
    </section>
    <section class="card">
      <div style="display:flex;justify-content:space-between;align-items:center"><h2 style="margin:0">OKX로 정산하는 순서</h2><span class="sub">수수료 0원 · 즉시</span></div>
      <div class="addr" style="margin-top:10px"><div class="v"><div class="sub">받는 사람 · 개발자 OKX UID 🔒</div><div class="num">${esc(ME.dev_uid || "설정 전")}</div></div><button class="iconbtn" id="cp" aria-label="UID 복사">${ICON.copy}</button></div>
      ${total > 0 ? `<div class="addr" style="margin-top:8px"><div class="v"><div class="sub">보낼 금액 (정확히)</div><div class="num gold">${total.toFixed(2)} USDT</div></div><button class="iconbtn" id="cpAmt" aria-label="금액 복사">${ICON.copy}</button></div>` : ""}
      <ol style="margin:12px 0 0;padding-left:18px;font-size:12.5px;color:var(--soft);line-height:1.75">
        <li><b>시그널봇 멈추기</b> · 포지션이 없을 때 OKX 앱 › 거래봇 › 내 시그널봇 › <b>중지</b> (봇에 묶인 USDT가 풀려요)</li>
        <li><b>자금 계정으로 옮기기</b> · OKX 앱 › 자산 › <b>이체</b> › <b>트레이딩 → 자금</b> · USDT ${amt} 이상 (출금은 자금 계정에서만 돼요)</li>
        <li><b>개발자에게 보내기</b> · 자산 › <b>출금 › USDT › "OKX 사용자"</b>(내부 이체) › UID 고르고 위 UID 붙여넣기 › 금액 ${amt} 그대로 입력</li>
        <li><b>앱에서 정산 확인</b> · 아래에서 문자 인증 후 <b>정산 확인 요청</b></li>
        <li><b>시그널봇 다시 켜기</b> · 남은 USDT를 <b>자금 → 트레이딩</b>으로 다시 옮기고 시그널봇을 새로 만들어요
          <ul style="margin:4px 0 0;padding-left:16px">
            <li>만드는 방법은 위 <b>"OKX 자동매매 시작하기" 3번</b>과 같아요 (본인 신호 · SOLUSDT · 10배 · SL 4%)</li>
            <li>다 만들면 앱 <b>내 정보</b>에서 시그널봇 연결 상태 확인</li>
          </ul></li></ol>
      <p class="hint" style="margin:8px 0 0">"온체인 출금"이 아니라 꼭 <b>OKX 사용자</b>로 보내세요. 블록체인 주소로 보내면 수수료가 빠져 금액이 달라질 수 있어요.</p>
    </section>`;
}

/* ---------- 정산 ---------- */
function vSettle(v) {
  const m = ME.member, dues = ME.dues || [], total = dues.reduce((a, d) => a + Number(d.fee), 0);
  const why = { withdraw: "출금(시그널봇 중지·투자금 감소)이 감지되었습니다.", stopped: "자동매매를 멈췄습니다.", month_end: "이번 달 정산일입니다." }[m.block_reason] || "";
  v.innerHTML = `<div class="head"><h1>정산</h1></div>
    ${dues.length ? `${m.block_reason === "withdraw" ? `<div class="alert red" role="alert">${ICON.warn}<span>${why} 미정산 수수료를 정산하지 않으면 <b class="down">앞으로 자동매매를 이용할 수 없습니다.</b></span></div>` : ""}
    <section class="card">
      <div class="sub">미정산 수수료${why && m.block_reason !== "withdraw" ? " · " + esc(why) : ""}</div>
      <div class="big num gold" style="margin-top:6px">${fmt(total)} <span style="font-size:15px;color:var(--mute);font-weight:600">USDT</span></div>
      ${dues.map(d => `<div class="row"><span class="mute">${esc(d.label)} · 수익 ${fmt(d.profit)}</span><span class="num">${fmt(d.fee)}</span></div>`).join("")}
      <div class="sub" style="margin-top:6px">자동매매 진입 멈춤 · 정산이 확인되면 ${m.mode === "auto" ? "자동으로 다시 켜짐" : "다시 켤 수 있음"}</div>
    </section>
    <div class="alert red" role="alert">${ICON.warn}<span><b>정확히 ${total.toFixed(2)} USDT</b>가 도착해야 정산돼요. <b>더 많아도, 적어도 오류</b>가 나고 자동매매가 다시 켜지지 않아요. 수익과 수수료는 모두 USDT로 계산돼요.</span></div>
    ${settleGuide(total)}
    <section class="card" style="display:flex;flex-direction:column;gap:10px">
      <div class="field"><label for="tx">출금 ID <span class="sub">(보통은 비워 두세요 · 같은 금액이 여러 건이라고 나올 때만)</span></label><input id="tx" placeholder="OKX 출금 내역의 출금 ID" autocomplete="off"></div>
      <button class="btn line" id="sms">문자 인증번호 받기 (${esc(m.phone)})</button>
      <div class="field"><label for="cd">문자 인증번호</label><input id="cd" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></div>
      <button class="btn gold" id="ok">정산 확인 요청</button>
    </section>`
    : `${settleGuide(0)}<section class="card"><h2>정산할 금액이 없어요</h2><p class="mute" style="font-size:13px;margin:0">한 달이 끝나거나 자동매매를 멈추면 순수익에 대한 수수료(15%)가 여기에 표시돼요.${ME.month ? ` 지금까지 정산 예정 금액은 <b class="gold num">${fmt(ME.month.fee_pending)} USDT</b>입니다.` : ""}</p></section>`}`;
  document.getElementById("cp").onclick = () => navigator.clipboard.writeText(ME.dev_uid || "").then(() => toast("UID를 복사했어요"));
  const ca = document.getElementById("cpAmt"); if (ca) ca.onclick = () => navigator.clipboard.writeText(total.toFixed(2)).then(() => toast(total.toFixed(2) + " 복사했어요"));
  if (!dues.length) return;
  document.getElementById("sms").onclick = e => busy(e.currentTarget, async () => { const r = await api("sms_send", { purpose: "settle" }); toast(r.phone_masked + " 로 보냈어요"); });
  document.getElementById("ok").onclick = e => busy(e.currentTarget, async () => {
    const v = document.getElementById("tx").value.trim();
    const r = await api("settle", { ...( /^[0-9a-fA-F]{64}$/.test(v) ? { txid: v } : { wdId: v }), code: document.getElementById("cd").value });
    ME = await api("me"); toast(`${fmt(r.paid)} USDT 정산 확인! ${r.auto_resumed ? "자동매매가 다시 켜졌어요" : ""}`); draw();
  });
}

/* ---------- 내 정보 ---------- */
function helpField(id, label, type, help, link, linkText) {
  return `<div class="field">
    <div style="display:flex;justify-content:space-between;align-items:center"><label for="${id}">${label}</label>
      <button type="button" class="helpbtn" data-help="${id}" aria-expanded="false" aria-controls="h_${id}">어디 있나요?</button></div>
    <div class="helpbox hide" id="h_${id}">${help}${link ? `<br><a href="${link}" target="_blank" rel="noopener">${linkText} ↗</a>` : ""}</div>
    <input id="${id}" type="${type}" autocomplete="off" autocapitalize="off" spellcheck="false"></div>`;
}
function vMy(v) {
  const m = ME.member;
  const done = (ok, t) => `<div class="done"><span class="dot ${ok ? "ok" : "no"}">${ok ? "✓" : "·"}</span>${t}</div>`;
  v.innerHTML = `<div class="head"><h1>내 정보</h1>${ME.is_admin ? '<button class="btn line" id="adm" style="width:auto;padding:0 14px">회원정보</button>' : ""}</div>
    <section class="card"><div style="font-size:16px;font-weight:700">${esc(m.name || "회원")}</div><div class="sub">${esc(m.email)} · ${esc(m.phone)}</div>
      <div style="margin-top:8px">${done(true, "구글 로그인")}${done(m.email_ok, "이메일 (구글 확인)")}${done(m.phone_ok, "휴대폰 문자")}${done(m.okx_signal_set && m.okx_read_set, "OKX 시그널봇 연결")}</div></section>
    <section class="card" style="display:flex;flex-direction:column;gap:10px">
      ${m.auto_ok ? `<div class="appr ok"><b>✅ 자동매매 이용 승인됨</b><span>아래 유의사항을 읽고 OKX 키 4가지를 넣어 연결하세요.</span></div>`
        : m.auto_pending ? `<div class="appr wait"><b>⏳ 관리자 승인 대기 중</b><span>승인되면 알림이 오고, 아래 키 입력칸이 열려요. 승인 전에는 OKX에서 키를 만들지 않아도 돼요.</span></div>`
        : `<div class="appr req"><b>1단계 · 관리자에게 이용 승인 요청</b><span>먼저 승인을 받아야 키 입력칸이 열려요. 승인 전에 OKX 키를 만들 필요는 없어요.</span><button class="btn gold" id="useReq">관리자에게 승인 요청</button></div>`}
      <h2 style="margin:0">OKX 시그널봇 연결 시 유의사항</h2>
      <div class="okxguide sys">
        <div class="gbox"><b>💻 PC에서 하는 걸 추천해요</b>
          <p>키 4가지를 OKX에서 만들어 옮겨 넣어야 해서, 휴대폰보다 <b>PC에서 창 두 개를 띄워 놓고</b> 하는 게 훨씬 편하고 실수가 적어요.</p></div>
        <div class="gbox"><b>✅ 순서</b>
          <ol>
            <li>위에서 <b>관리자 이용 승인</b> 받기 (승인되면 키 입력칸이 열려요)</li>
            <li>OKX에 <b>70 USDT 이상</b> 입금</li>
            <li>시그널을 만들고 <b>봇 실행</b> (레버리지 <b>10배, 교차 마진</b>)</li>
            <li><b>API 키</b> 만들기 — 권한 <b>읽기(Read)만</b>, IP 비우기, 패스프레이즈 직접 정하기</li>
            <li>키 4가지를 <b>바로 메모장에 백업</b></li>
            <li>앱에서 4칸 붙여넣기 → 문자 인증 → <b>연결하기</b></li>
          </ol></div>
        <div class="gbox"><b>📝 키를 만들면 바로 메모장에 백업하세요</b>
          <table><thead><tr><th>넣을 값</th><th>어디서 나오나</th></tr></thead><tbody>
            <tr><td><b>signalToken</b></td><td>시그널 Settings › 알람 메시지 안 <code>"signalToken"</code> 값<br><span class="sub">나중에 다시 볼 수 있어요</span></td></tr>
            <tr><td><b>API 키</b></td><td>Create API key 완료 창<br><span class="sub">나중에 다시 볼 수 있어요</span></td></tr>
            <tr><td><b>비밀키 (Secret)</b></td><td>같은 완료 창<br><span class="warnt">⚠ 창을 닫으면 다시 못 봐요</span></td></tr>
            <tr><td><b>패스프레이즈</b></td><td>API 키를 만들 때 맨 아래 <b>Passphrase 칸에 내가 직접 정해서 쓴 비밀번호</b><br><span class="warnt">⚠ OKX 로그인 비밀번호가 아니에요. OKX가 다시 보여주지 않으니 정하는 순간 적어 두세요</span></td></tr>
          </tbody></table></div>
        <div class="gbox"><b>💰 연결 전에 OKX에 봇 자금이 있어야 해요</b>
          <ul>
            <li>연결하기를 누르면 OKX에서 <b>실행 중인 시그널봇</b>을 확인해요.</li>
            <li>봇을 실행하려면 OKX 계정에 <b>최소 70 USDT 이상</b>이 있어야 해요.</li>
            <li>돈이 없거나 봇을 안 켰으면 연결이 안 돼요.</li>
          </ul></div>
        <div class="gbox red"><b>⚠️ 막히면 입력한 칸이 지워져요</b>
          <ul>
            <li>연결이 안 돼서 다른 화면으로 이동하면 <b>입력했던 키 4가지가 모두 사라져요.</b></li>
            <li>메모장에 백업해 두었다면 <b>복사해서 다시 붙여넣기만</b> 하면 돼요.</li>
            <li>백업이 없으면 비밀키·패스프레이즈를 다시 볼 수 없어 API 키를 <b>지우고 처음부터 다시 만들어야</b> 해요.</li>
            <li>이미 트레이딩뷰 등 다른 곳에 연결된 시그널은 쓰지 마세요 → 주문이 2번 나가요.</li>
          </ul></div>
      </div>
      <h2 style="margin:6px 0 0">OKX 시그널봇 ${m.okx_signal_set ? "다시 " : ""}연결${m.auto_ok ? "" : ' <span class="sub">· 승인 후 열려요 🔒</span>'}</h2>
      <fieldset id="okxForm" class="okxform" ${m.auto_ok ? "" : "disabled"} style="border:0;padding:0;margin:0;display:flex;flex-direction:column;gap:10px">
      ${helpField("tk", "signalToken", "text", `<b>복사할 곳:</b> OKX 시그널 <b>Settings</b> 창 › <b>2. Input your alert message</b> 상자 › 아래로 내리면 나오는 <code>"signalToken": "<b>이 글자</b>"</code><br>
        → 따옴표 <b>안의 글자만</b> 복사해서 여기에 붙여넣기<br>
        <span class="sub">가는 길: OKX › 트레이딩 봇 › 시그널 봇 › Add custom signal(시그널 만들기) → 그 시그널로 Create bot(봇 실행) → 시그널 카드의 Settings</span><br>
        예) <code>a1B2c3D4e5F6…</code>`, "https://www.okx.com/ko/trading-bot", "OKX 트레이딩 봇 열기")}
      ${helpField("ak", "API 키 (읽기 전용)", "text", `<b>복사할 곳:</b> OKX에서 API 키를 만들면 뜨는 창의 <b>API key</b> 칸 → 오른쪽 <b>복사</b> 버튼<br>
        → 여기에 붙여넣기<br>
        <span class="sub">만드는 법: OKX › 오른쪽 위 프로필 › API › Create API key → 이름 motaesola · 권한 <b>읽기(Read)만</b> · IP 비우기 · 패스프레이즈 정하기 → 확인</span><br>
        예) <code>8f3c2a1e-7b6d-4c1a-9e2f-…</code>`, "https://www.okx.com/ko/account/my-api", "OKX API 관리 열기")}
      ${helpField("as", "비밀키 (Secret)", "password", `<b>복사할 곳:</b> 같은 창의 <b>Secret key</b> 칸 → 오른쪽 <b>복사</b> 버튼<br>
        → 여기에 붙여넣기<br>
        <span class="sub">⚠ 이 창을 닫으면 다시 볼 수 없어요. 놓쳤으면 그 API 키를 지우고 새로 만드세요.</span><br>
        예) <code>9A7F3C…E21C</code> (영문·숫자 32자)`)}
      ${helpField("ap", "패스프레이즈", "password", `<b>넣을 것:</b> API 키를 만들 때 <b>Passphrase</b> 칸에 <b>내가 직접 쓴 글자</b> 그대로<br>
        <span class="sub">OKX 로그인 비밀번호가 아니에요. OKX가 다시 보여 주지 않으니 만들 때 적어 두세요.</span><br>
        예) <code>Motae2026!sol</code>`)}
      <button class="btn line" id="sms">문자 인증번호 받기</button>
      <div class="field"><label for="cd">문자 인증번호</label><input id="cd" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></div>
      <button class="btn blue" id="save">연결하기</button>
      </fieldset>
      <p class="hint" style="margin:0">키는 암호화해서 서버에만 저장되고 화면에 다시 보이지 않아요. 읽기 전용이라 이 키로는 주문·출금을 할 수 없어요.</p>
    </section>
    <section class="card" style="display:flex;flex-direction:column;gap:8px"><h2 style="margin:0">알림</h2><div id="pushBox"></div><button class="btn line" id="pt">알림 시험 보내기</button></section>
    <button class="btn ghost" id="out">로그아웃</button>
    <p class="hint" style="text-align:center">약관 동의 ${esc(new Date().getFullYear())} · 버전 ${TERMS_VER}</p>`;
  document.getElementById("adm")?.addEventListener("click", () => { ADMIN = null; go("admin"); });
  v.querySelectorAll(".helpbtn").forEach(b => b.onclick = () => {
    const box = document.getElementById("h_" + b.dataset.help); const open = box.classList.toggle("hide") === false;
    b.setAttribute("aria-expanded", String(open)); b.textContent = open ? "닫기" : "어디 있나요?";
  });
  document.getElementById("useReq")?.addEventListener("click", e => busy(e.currentTarget, async () => {
    const r = await api("use_req"); ME = await api("me");
    toast(r.approved ? "이미 승인돼 있어요" : "승인 요청을 보냈어요. 승인되면 알림이 와요"); vMy(v);
  }));
  document.getElementById("sms").onclick = e => busy(e.currentTarget, async () => { const r = await api("sms_send", { purpose: "okx" }); toast(r.phone_masked + " 로 보냈어요"); });
  document.getElementById("save").onclick = e => busy(e.currentTarget, async () => {
    const r = await api("set_okx", { token: tk.value, key: ak.value, secret: document.getElementById("as").value, pass: ap.value, code: cd.value });
    ME = await api("me"); toast(`연결했어요 · 봇 투자금 ${fmt(r.bot.invest)} USDT`); draw();
  });
  document.getElementById("pt").onclick = e => busy(e.currentTarget, async () => { if (await pushState() !== "on") await enablePush(); await api("push_test"); toast("시험 알림을 보냈어요"); });
  document.getElementById("out").onclick = logout;
  pushBox();
}
const tk = { get value() { return document.getElementById("tk").value; } }, ak = { get value() { return document.getElementById("ak").value; } },
  ap = { get value() { return document.getElementById("ap").value; } }, cd = { get value() { return document.getElementById("cd").value; } };
async function logout() { await sb.auth.signOut(); ME = null; TAB = "home"; renderLogin(); }

/* ---------- 개발자 회원정보 ---------- */
let PIN = "";
async function vAdmin(v) {
  if (!ME.is_admin) return go("my");
  if (!ADMIN) {
    v.innerHTML = `<div class="head"><h1>회원정보</h1><button class="btn ghost" id="back" style="width:auto">닫기</button></div>
      <p class="mute" style="text-align:center;margin:20px 0 0">개발자 비밀번호 6자리</p>
      <div class="pindots">${[0, 1, 2, 3, 4, 5].map(i => `<i class="${i < PIN.length ? "on" : ""}"></i>`).join("")}</div>
      <div class="pinpad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, "", 0, "⌫"].map(k => k === "" ? "<span></span>" : `<button data-k="${k}" aria-label="${k === "⌫" ? "지우기" : k}">${k}</button>`).join("")}</div>`;
    v.querySelector("#back").onclick = () => { PIN = ""; go("my"); };
    v.querySelectorAll(".pinpad button").forEach(b => b.onclick = async () => {
      const k = b.dataset.k; PIN = k === "⌫" ? PIN.slice(0, -1) : (PIN + k).slice(0, 6);
      if (PIN.length === 6) {
        const pin = PIN; PIN = "";
        try { const r = await api("admin_login", { pin }); ADMIN = { tok: r.tok }; await loadAdmin(); }
        catch (e) { toast(e.message, true); }
      }
      draw();
    });
    return;
  }
  const d = ADMIN.data; if (!d) { v.innerHTML = '<div class="spin"></div>'; return; }
  const tabs = [["req", `신청 ${d.stats.requests || 0}`], ["wait", "미정산"], ["all", "전체 회원"], ["paid", "입금"]];
  v.innerHTML = `<div class="head"><div><h1>회원정보</h1><div class="sub">개발자 전용 · 30분 뒤 자동 잠금</div></div><button class="btn line" id="lock" style="width:auto;padding:0 14px">잠그기</button></div>
    <section style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">
      <div class="stat"><div class="k">전체 회원</div><div class="v num">${d.stats.members}</div></div>
      <div class="stat"><div class="k">자동매매 중</div><div class="v num up">${d.stats.auto}</div></div>
      <div class="stat" style="border-color:rgba(245,185,74,.45)"><div class="k">미정산 대기</div><div class="v num gold">${d.stats.waiting}</div></div>
      <div class="stat"><div class="k">이번 달 수수료 입금</div><div class="v num">${fmt(d.stats.month_paid)} <span class="sub">USDT</span></div></div>
    </section>
    <div class="seg" style="grid-template-columns:repeat(4,minmax(0,1fr))">${tabs.map(([k, n]) => `<button data-a="${k}" class="${ADMIN_TAB === k ? "on" : ""}">${n}</button>`).join("")}</div>
    <div id="alist" style="display:flex;flex-direction:column;gap:8px"></div>`;
  v.querySelector("#lock").onclick = () => { ADMIN = null; go("my"); };
  v.querySelectorAll("[data-a]").forEach(b => b.onclick = () => { ADMIN_TAB = b.dataset.a; draw(); });
  const L = v.querySelector("#alist");
  const call = ph => ph ? `<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:12px"><a class="btn line" href="tel:${esc(ph)}" style="text-decoration:none">전화</a><a class="btn line" href="sms:${esc(ph)}" style="text-decoration:none">문자</a></div>` : "";
  const why = { withdraw: "출금 감지", stopped: "자동매매 중지", month_end: "월말 정산" };
  const decide = async (id, decision, btn) => busy(btn, async () => {
    if (decision === "stop" && !confirm("이 회원의 자동매매를 끌까요? 지금까지 수익에 대한 수수료가 정산금으로 잡힙니다")) return;
    await api("admin_decide", { tok: ADMIN.tok, id, decision });
    toast(decision === "approve" ? "승인했어요 · 회원이 OKX를 연결할 수 있어요" : decision === "reject" ? "보류했어요" : "자동매매를 껐어요");
    await loadAdmin();
  });
  if (ADMIN_TAB === "req") {
    L.innerHTML = d.requests.length ? d.requests.map(r => `<div class="card"><div style="display:flex;justify-content:space-between;gap:8px"><div><b>${esc(r.name)}</b><div class="sub">${esc(r.email)}</div><div class="sub num">${esc(r.phone)}</div></div><div class="sub" style="text-align:right">${kstTime(r.at)} 신청${r.status !== "ok" ? '<br><span class="down">미정산 있음</span>' : ""}</div></div>
      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:12px"><button class="btn" data-ap="${esc(r.id)}" style="height:44px;background:var(--up);color:#04140C">승인</button><button class="btn line" data-rj="${esc(r.id)}">보류</button></div>${call(r.phone)}</div>`).join("") : '<p class="mute">자동매매 신청이 없어요.</p>';
    L.querySelectorAll("[data-ap]").forEach(b => b.onclick = () => decide(b.dataset.ap, "approve", b));
    L.querySelectorAll("[data-rj]").forEach(b => b.onclick = () => decide(b.dataset.rj, "reject", b));
  }
  if (ADMIN_TAB === "wait") L.innerHTML = d.waiting.length ? d.waiting.map(w => `<div class="card"><div style="display:flex;justify-content:space-between"><div><b>${esc(w.name)}</b><div class="sub num">${esc(w.phone)}</div></div><div style="text-align:right"><b class="num gold">${fmt(w.fee)} USDT</b><div class="sub down">${esc(why[w.reason] || "")} · ${w.days}일째</div></div></div>${call(w.phone)}</div>`).join("") : '<p class="mute">미정산 회원이 없어요.</p>';
  if (ADMIN_TAB === "all") L.innerHTML = d.members.map(m => `<div class="card"><div style="display:flex;justify-content:space-between;gap:8px"><div><b>${esc(m.name)}</b><div class="sub">${esc(m.email)}</div><div class="sub num">${esc(m.phone)}</div></div><div style="text-align:right"><span class="pill ${m.mode === "auto" ? "up up" : "flat"}">${m.mode === "auto" ? "자동매매" : "알람만"}</span><div class="sub" style="margin-top:6px">${m.status === "ok" ? "" : "미정산"}</div></div></div>${call(m.phone)}${m.mode === "auto" ? `<button class="btn ghost" data-st="${esc(m.id)}" style="margin-top:4px">이 회원 자동매매 끄기</button>` : ""}</div>`).join("");
  L.querySelectorAll("[data-st]").forEach(b => b.onclick = () => decide(b.dataset.st, "stop", b));
  if (ADMIN_TAB === "paid") L.innerHTML = d.paid.length ? d.paid.map(p => `<div class="alert green"><span style="flex:1"><b>${esc(p.name)}</b> · ${esc(p.label)}<br><span class="sub num">${kstTime(p.at)} · ${esc(String(p.txid).slice(0, 10))}…</span></span><b class="num">${fmt(p.amount)}</b></div>`).join("") : '<p class="mute">최근 60일 입금이 없어요.</p>';
}
async function loadAdmin() {
  try { ADMIN.data = await api("admin_data", { tok: ADMIN.tok }); }
  catch (e) { ADMIN = null; toast(e.message, true); }
  draw();
}

sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") { ME = null; } });
boot();
