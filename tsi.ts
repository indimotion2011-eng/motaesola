// 모태솔라 (모두의 태산같은 선물, 솔라나) 앱 서버 프로그램 (Supabase Edge Function 이름: tsi, "Verify JWT" 끔)
//
// 들어오는 곳 3가지
//   1) 트레이딩뷰 알람 웹훅   POST .../functions/v1/tsi?hook=<HOOK_KEY>
//        → 지금 포지션 계산 · 자동매매 회원들의 OKX 시그널봇으로 같은 신호 전달 · 모든 회원 폰에 푸시
//   2) 정기 실행(cron-job.org) GET  .../functions/v1/tsi?cron=<CRON_KEY>   (1시간마다)
//        → 회원 시그널봇 손익 기록 · 월말 정산 만들기 · 출금(봇 중지·투자금 감소) 감지
//   3) 앱                     POST .../functions/v1/tsi  { op: "...", ... }  (로그인 토큰 필요)
//
// 비밀값 (Supabase > Edge Functions > Secrets) — 값은 대화창에 붙여넣지 말 것
//   ENC_KEY        아무 긴 문장 (OKX 키 암호화용, 한 번 정하면 바꾸지 말 것)
//   HOOK_KEY       트레이딩뷰 웹훅 주소에 붙일 비밀 글자
//   CRON_KEY       정기 실행 주소에 붙일 비밀 글자
//   ADMIN_EMAIL    개발자 구글 이메일 (이 계정에만 회원정보란이 보임)
//   ADMIN_PIN      회원정보란 숫자 6자리
//   ADMIN_PHONE    자동매매 신청 문자를 받을 개발자 휴대폰 (숫자만)
//   DEV_ADDR       개발자 USDT(TRC20) 받는 주소 — 앱에서 바꿀 수 없음
//   SOLAPI_API_KEY / SOLAPI_API_SECRET / SOLAPI_SENDER   문자 인증
//   TRONGRID_KEY   (선택) TronGrid API 키
import { createClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const TERMS_VER = 5;   // 2: 구간별 수수료, 3: 복제·재배포 금지, 4: 수수료 15% 고정, 5: 후원 문구
// 수수료: 한 달 순수익의 15% 고정 (손실이면 0)
const FEE_RATE = 0.15;
function feeOf(profit: number) {
  return profit > 0 ? profit * FEE_RATE : 0;
}
const INST = "SOL-USDT-SWAP";
const OKX = "https://www.okx.com";
const USDT_TRC20 = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";   // 테더 공식 USDT(TRC20) 계약 — 같은 이름의 가짜 토큰 거르기

// 공식 앱 주소: 다른 주소에 베껴 올린 앱은 서버를 못 씀 (주소가 바뀌면 Secrets에 APP_ORIGIN 넣기)
const APP_ORIGIN = (Deno.env.get("APP_ORIGIN") || "https://indimotion2011-eng.github.io").replace(/\/+$/, "");
const CORS = {
  "Access-Control-Allow-Origin": APP_ORIGIN,
  "Vary": "Origin",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
class UserErr extends Error { constructor(msg: string, public status = 400) { super(msg); } }
const env = (k: string) => {
  const v = Deno.env.get(k);
  if (!v) throw new Error(`서버 설정이 빠졌어요 (${k})`);
  return v;
};
const envOpt = (k: string) => Deno.env.get(k) || "";
// deno-lint-ignore no-explicit-any
type DB = any;
// 새 키(SUPABASE_SECRET_KEYS·PUBLISHABLE_KEYS, JSON)를 먼저, 없으면 옛 키(service_role·anon)
function keyFrom(jsonName: string, legacy: string) {
  try {
    const j = JSON.parse(Deno.env.get(jsonName) || "{}");
    const v = j.default || Object.values(j)[0];
    if (typeof v === "string" && v) return v;
  } catch { /* 옛 키 사용 */ }
  return env(legacy);
}
const SERVICE_KEY = () => keyFrom("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY");
const ANON_KEY = () => keyFrom("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY");
const SB = (): DB => createClient(env("SUPABASE_URL"), SERVICE_KEY(), { auth: { persistSession: false } });
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const r2 = (n: number) => Math.round(n * 100) / 100;

/* ---------------- 시간 (한국) ---------------- */
const kst = (d = new Date()) => new Date(d.getTime() + 9 * 3600e3);
const kstDay = (d = new Date()) => kst(d).toISOString().slice(0, 10);
const kstMonth = (d = new Date()) => kst(d).toISOString().slice(0, 7);
const prevMonth = (m: string) => { const [y, mo] = m.split("-").map(Number); const d = new Date(Date.UTC(y, mo - 2, 1)); return d.toISOString().slice(0, 7); };

/* ---------------- 암호 도구 ---------------- */
const te = new TextEncoder();
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function hmac(secret: string, msg: string) {
  const key = await crypto.subtle.importKey("raw", te.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, te.encode(msg)));
}
const hex = (u: Uint8Array) => [...u].map(b => b.toString(16).padStart(2, "0")).join("");
async function sha(s: string) { return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", te.encode(s)))); }
function sameText(a: string, b: string) {
  if (a.length !== b.length) return false;
  let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}
let aesKeyP: Promise<CryptoKey> | null = null;
function aesKey() {
  aesKeyP ??= crypto.subtle.digest("SHA-256", te.encode(env("ENC_KEY")))
    .then(raw => crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]));
  return aesKeyP;
}
async function enc(text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(), te.encode(text)));
  return b64(iv) + "." + b64(ct);
}
async function dec(s: string | null) {
  if (!s) return "";
  const [iv, ct] = s.split(".");
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, await aesKey(), unb64(ct));
  return new TextDecoder().decode(pt);
}
function randDigits(n: number) {
  const a = new Uint32Array(1); crypto.getRandomValues(a);
  return String(a[0] % 10 ** n).padStart(n, "0");
}
function randSalt(n = 32) {
  const ch = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
  return [...crypto.getRandomValues(new Uint8Array(n))].map(x => ch[x % ch.length]).join("");
}
const maskPhone = (p: string) => p ? p.slice(0, 3) + "-****-" + p.slice(-4) : "";

/* ---------------- 설정 저장소 ---------------- */
async function kvGet(db: DB, k: string) {
  const { data } = await db.from("app_kv").select("v").eq("k", k).maybeSingle();
  return data ? data.v : null;
}
async function kvSet(db: DB, k: string, v: unknown) {
  await db.from("app_kv").upsert({ k, v, updated_at: new Date().toISOString() });
}

/* ---------------- OKX ---------------- */
async function okxPrice(): Promise<number | null> {
  const r = await fetch(`${OKX}/api/v5/market/ticker?instId=${INST}`);
  const j = await r.json().catch(() => ({}));
  const p = num(j?.data?.[0]?.last);
  return p > 0 ? p : null;
}
async function okxGet(path: string, key: string, secret: string, pass: string) {
  const ts = new Date().toISOString();
  const sign = b64(await hmac(secret, ts + "GET" + path));
  const r = await fetch(OKX + path, {
    headers: { "OK-ACCESS-KEY": key, "OK-ACCESS-SIGN": sign, "OK-ACCESS-TIMESTAMP": ts, "OK-ACCESS-PASSPHRASE": pass },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || String(j.code) !== "0") throw new UserErr(`OKX 조회 실패: ${j.msg || r.status}`, 502);
  return j.data || [];
}
type Bot = { algoId: string; state: string; totalPnl: number; investAmt: number; name: string };
// deno-lint-ignore no-explicit-any
async function memberBots(m: any): Promise<Bot[]> {
  const [k, s, p] = await Promise.all([dec(m.okx_key_enc), dec(m.okx_secret_enc), dec(m.okx_pass_enc)]);
  if (!k || !s || !p) return [];
  const rows = await okxGet("/api/v5/tradingBot/signal/orders-algo-pending?algoOrdType=contract", k, s, p);
  // deno-lint-ignore no-explicit-any
  return rows.map((b: any) => ({
    algoId: String(b.algoId), state: String(b.state || ""), totalPnl: num(b.totalPnl),
    investAmt: num(b.investAmt), name: String(b.signalChanName || ""),
  }));
}
// deno-lint-ignore no-explicit-any
async function memberBot(m: any): Promise<Bot | null> {
  const bots = await memberBots(m);
  return bots.find(b => b.algoId === m.okx_algo_id) || null;
}
async function forwardSignal(token: string, msg: Record<string, unknown>) {
  const body = { ...msg, signalToken: token, timestamp: new Date().toISOString() };
  const r = await fetch(`${OKX}/algo/signal/trigger`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || (j && j.code !== undefined && String(j.code) !== "0")) throw new Error(j?.msg || String(r.status));
}

/* ---------------- 문자 (솔라피) ---------------- */
async function sendSms(to: string, text: string) {
  const apiKey = env("SOLAPI_API_KEY"), secret = env("SOLAPI_API_SECRET"), from = env("SOLAPI_SENDER");
  const date = new Date().toISOString(), salt = randSalt();
  const signature = hex(await hmac(secret, date + salt));
  const res = await fetch("https://api.solapi.com/messages/v4/send-many/detail", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `HMAC-SHA256 apiKey=${apiKey}, date=${date}, salt=${salt}, signature=${signature}` },
    body: JSON.stringify({ messages: [{ to, text, from: from.replace(/\D/g, "") }] }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new UserErr(`문자를 보내지 못했어요: ${body.errorMessage || body.message || res.status}`, 502);
  const failed = body.failedMessageList || [];
  if (failed.length) throw new UserErr(`문자를 보내지 못했어요: ${failed[0].statusMessage || "알 수 없는 이유"}`, 502);
}
async function smsSend(db: DB, mid: string, phoneIn: string, purpose: string) {
  const phone = String(phoneIn || "").replace(/\D/g, "");
  if (!/^01[016789]\d{7,8}$/.test(phone)) throw new UserErr("휴대폰 번호를 정확히 넣어 주세요 (010으로 시작)");
  const since = new Date(Date.now() - 24 * 3600e3).toISOString();
  const { data: recent } = await db.from("sms_codes").select("created_at").eq("member_id", mid).gte("created_at", since).order("created_at", { ascending: false });
  if ((recent || []).length >= 8) throw new UserErr("오늘은 인증 문자를 더 보낼 수 없어요. 내일 다시 해 주세요", 429);
  if (recent?.[0] && Date.now() - new Date(recent[0].created_at).getTime() < 60e3) throw new UserErr("1분 뒤에 다시 보내 주세요", 429);
  const code = randDigits(6);
  const { data: row, error } = await db.from("sms_codes").insert({
    member_id: mid, phone, purpose, code_hash: "-", expires_at: new Date(Date.now() + 5 * 60e3).toISOString(),
  }).select("id").single();
  if (error) throw error;
  await db.from("sms_codes").update({ code_hash: await sha(row.id + ":" + code) }).eq("id", row.id);
  const what = purpose === "settle" ? "후원 확인" : purpose === "okx" ? "OKX 연결" : "회원가입";
  await sendSms(phone, `[모태솔라] ${what} 인증번호 ${code}\n5분 안에 입력하세요. 요청하지 않았다면 무시하세요`);
  return { phone_masked: maskPhone(phone) };
}
async function smsCheck(db: DB, mid: string, purpose: string, codeIn: string) {
  const code = String(codeIn || "").replace(/\D/g, "");
  const { data: row } = await db.from("sms_codes").select("*").eq("member_id", mid).eq("purpose", purpose).eq("used", false)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!row || new Date(row.expires_at).getTime() < Date.now()) throw new UserErr("인증번호가 없거나 시간이 지났어요. 다시 받아 주세요");
  if (row.tries >= 5) throw new UserErr("5번 틀렸어요. 인증번호를 다시 받아 주세요");
  if (!sameText(await sha(row.id + ":" + code), row.code_hash)) {
    await db.from("sms_codes").update({ tries: row.tries + 1 }).eq("id", row.id);
    throw new UserErr("인증번호가 맞지 않아요");
  }
  await db.from("sms_codes").update({ used: true }).eq("id", row.id);
  return row.phone as string;
}

/* ---------------- 웹 푸시 ---------------- */
async function vapid(db: DB) {
  let v = await kvGet(db, "vapid");
  if (!v) { v = webpush.generateVAPIDKeys(); await kvSet(db, "vapid", v); }
  return v as { publicKey: string; privateKey: string };
}
async function pushAll(db: DB, title: string, body: string, onlyMember?: string) {
  const v = await vapid(db);
  webpush.setVapidDetails("mailto:" + (envOpt("ADMIN_EMAIL") || "admin@example.com"), v.publicKey, v.privateKey);
  let q = db.from("push_subs").select("*");
  if (onlyMember) q = q.eq("member_id", onlyMember);
  const { data: subs } = await q;
  const payload = JSON.stringify({ title, body, ts: Date.now() });
  // deno-lint-ignore no-explicit-any
  await Promise.allSettled((subs || []).map(async (s: any) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 600, urgency: "high" });
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.from("push_subs").delete().eq("endpoint", s.endpoint);
    }
  }));
}

/* ---------------- 포지션 (알람으로 계산) ---------------- */
// deno-lint-ignore no-explicit-any
function nextPos(ps: any, action: string, type: string, amt: number, px: number | null) {
  const dir = action.endsWith("LONG") ? 1 : -1, now = new Date().toISOString();
  // deno-lint-ignore no-explicit-any
  let s: any = { dir: ps.dir, e0: ps.e0, avg: ps.avg, used: num(ps.used), left_ratio: ps.left_ratio == null ? 1 : num(ps.left_ratio), entries: ps.entries || 0, opened_at: ps.opened_at, updated_at: now };
  let label = "";
  if (action.startsWith("ENTER")) {
    if (s.dir !== dir) s = { ...s, dir, e0: px, avg: px, used: 0, left_ratio: 1, entries: 0, opened_at: now };
    const piece = type === "percentage_balance" ? (1 - s.used) * Math.min(100, Math.max(0, amt)) / 100 : 0.2;
    if (px && piece > 0) s.avg = s.used > 0 && s.avg ? (num(s.avg) * s.used + px * piece) / (s.used + piece) : px;
    s.used = Math.min(1, s.used + piece); s.entries += 1;
    label = s.entries === 1 ? "1차 진입" : `${s.entries}차 추가 진입`;
  } else {
    if (s.dir !== dir) return { s, label: "청산(포지션 없음)" };
    const p = Math.min(100, amt || 100) / 100;
    if (p >= 0.999) { s = { ...s, dir: 0, used: 0, left_ratio: 1, entries: 0 }; label = "전량 청산"; }
    else { s.left_ratio = s.left_ratio * (1 - p); label = `일부 익절 ${Math.round(p * 100)}%`; }
  }
  return { s, label };
}

/* ---------------- 1) 트레이딩뷰 웹훅 ---------------- */
async function onHook(req: Request) {
  const raw = await req.text();
  let msg: Record<string, unknown>;
  try { msg = JSON.parse(raw); } catch { return json({ error: "JSON이 아니에요" }, 400); }
  const action = String(msg.action || "");
  if (!/^(ENTER|EXIT)_(LONG|SHORT)$/.test(action)) return json({ ok: true, skip: action });
  delete msg.signalToken;                          // 원래 토큰은 저장·전달하지 않음
  // 트뷰는 약 3초 안에 답이 없으면 실패로 봄 → 먼저 "받았어요" 답하고, 전달·기록·알림은 이어서 처리
  const job = processHook(msg, action).catch(e => console.error("hook", e));
  // deno-lint-ignore no-explicit-any
  const rt0 = (globalThis as any).EdgeRuntime;
  if (rt0?.waitUntil) { rt0.waitUntil(job); return json({ ok: true, queued: true }); }
  return json(await job);
}
async function processHook(msg: Record<string, unknown>, action: string) {
  const db = SB();

  // 시그널봇으로 먼저 전달 (가장 급함)
  //  - 진입(ENTER): 자동매매 켜짐 + 미정산 없는 회원만
  //  - 청산(EXIT): 시그널봇을 연결한 모든 회원 (중지·미정산이어도 들고 있는 포지션은 규칙대로 닫히게)
  const isEnter = action.startsWith("ENTER");
  let q = db.from("members").select("id, okx_token_enc").not("okx_token_enc", "is", null);
  if (isEnter) q = q.eq("mode", "auto").eq("status", "ok");
  const { data: ms } = await q;
  // deno-lint-ignore no-explicit-any
  const res = await Promise.allSettled((ms || []).map(async (m: any) => forwardSignal(await dec(m.okx_token_enc), msg)));
  const sent = res.filter(r => r.status === "fulfilled").length, failed = res.length - sent;

  const px = await okxPrice().catch(() => null);
  const { data: ps } = await db.from("pos_state").select("*").eq("id", 1).single();
  const { s, label } = nextPos(ps || {}, action, String(msg.investmentType || ""), num(msg.amount), px);
  await db.from("events").insert({ action, inv_type: String(msg.investmentType || ""), amount: num(msg.amount), price: px, sent, failed, raw: msg });
  {
    const { data: rec } = await db.from("events").select("ts,action,amount,price,inv_type").order("ts", { ascending: false }).limit(300);
    const fp = posFromEvents([...(rec || [])].reverse());
    await db.from("pos_state").update({ ...s, ...fp, updated_at: new Date().toISOString() }).eq("id", 1);
  }

  const side = action.endsWith("LONG") ? "롱" : "숏";
  const work = pushAll(db, `${side} ${label}`, `SOL ${px ? px.toFixed(2) : ""} · ${action.startsWith("ENTER") ? `잔고 ${num(msg.amount)}%` : "모태솔라"}`)
    .catch(() => {});
  await work;
  return { ok: true, sent, failed };
}

/* ---------------- 수익 계산 ---------------- */
async function lastSnapBefore(db: DB, mid: string, day: string) {
  const { data } = await db.from("pnl_snaps").select("*").eq("member_id", mid).lt("day", day).order("day", { ascending: false }).limit(1).maybeSingle();
  return data;
}
async function latestSnap(db: DB, mid: string) {
  const { data } = await db.from("pnl_snaps").select("*").eq("member_id", mid).order("day", { ascending: false }).limit(1).maybeSingle();
  return data;
}
// 수수료 기준점: 마지막 정산 구간의 끝 손익. 없으면 처음 기록한 손익
async function feeBase(db: DB, mid: string) {
  const { data: st } = await db.from("settlements").select("pnl_end").eq("member_id", mid).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (st) return num(st.pnl_end);
  const { data: first } = await db.from("pnl_snaps").select("total_pnl").eq("member_id", mid).order("day", { ascending: true }).limit(1).maybeSingle();
  return first ? num(first.total_pnl) : null;
}
async function monthView(db: DB, mid: string) {
  const now = await latestSnap(db, mid);
  if (!now) return null;
  const month = kstMonth();
  const startRow = await lastSnapBefore(db, mid, month + "-01");
  let start = startRow ? num(startRow.total_pnl) : null;
  if (start === null) {
    const { data: f } = await db.from("pnl_snaps").select("total_pnl").eq("member_id", mid).gte("day", month + "-01").order("day", { ascending: true }).limit(1).maybeSingle();
    start = f ? num(f.total_pnl) : num(now.total_pnl);
  }
  const base = await feeBase(db, mid);
  const profit = num(now.total_pnl) - start;
  const pending = base === null ? 0 : feeOf(Math.max(0, num(now.total_pnl) - base));
  return {
    month, invest: r2(num(now.invest_amt)), profit: r2(profit),
    pct: num(now.invest_amt) > 0 ? r2(profit / num(now.invest_amt) * 100) : 0,
    total_pnl: r2(num(now.total_pnl)), fee_pending: r2(pending), as_of: now.updated_at,
  };
}
// deno-lint-ignore no-explicit-any
async function snapMember(db: DB, m: any) {
  const bot = await memberBot(m);
  const day = kstDay();
  const prev = await latestSnap(db, m.id);
  if (bot) await db.from("pnl_snaps").upsert({ member_id: m.id, day, total_pnl: bot.totalPnl, invest_amt: bot.investAmt, bot_state: bot.state, updated_at: new Date().toISOString() });
  return { bot, prev };
}
async function addSettlement(db: DB, mid: string, label: string, pnlEnd: number, reason: string) {
  const base = await feeBase(db, mid);
  if (base === null) return 0;
  const profit = pnlEnd - base;
  if (profit <= 0.005) return 0;                    // 손실이면 정산 없음 (손실을 회복해야 다음 수수료)
  const fee = r2(feeOf(profit));
  await db.from("settlements").insert({ member_id: mid, label, pnl_start: base, pnl_end: pnlEnd, profit: r2(profit), fee, status: "due" });
  await db.from("members").update({ status: reason === "withdraw" ? "blocked" : "due", block_reason: reason, ...(reason === "month_end" ? {} : { mode: "alert" }) }).eq("id", mid);
  return fee;
}

/* ---------------- 2) 정기 실행 ---------------- */
async function onCron() {
  const db = SB();
  const month = kstMonth();
  const closed = await kvGet(db, "month_closed");
  const closing = closed && closed !== month ? prevMonth(month) : null;   // 달이 바뀐 뒤 첫 실행
  const { data: ms } = await db.from("members").select("*").not("okx_key_enc", "is", null).not("okx_algo_id", "is", null);
  const out = { members: 0, settled: 0, withdraw: 0, errors: 0 };
  for (const m of ms || []) {
    try {
      out.members++;
      if (closing) {                                  // 지난달 마지막 손익으로 월말 정산 (전환 전에 기록)
        const last = await lastSnapBefore(db, m.id, month + "-01");
        if (last && (await addSettlement(db, m.id, closing, num(last.total_pnl), "month_end")) > 0) out.settled++;
      }
      const { bot, prev } = await snapMember(db, m);
      const investDrop = bot && prev && num(prev.invest_amt) > 0 && bot.investAmt < num(prev.invest_amt) * 0.98;
      const gone = !bot || bot.state === "stopped" || bot.state === "stopping";
      if (m.mode === "auto" && (gone || investDrop)) {   // 봇을 멈추거나 투자금을 뺌 = 출금으로 봄
        const pnl = bot ? bot.totalPnl : num(prev?.total_pnl);
        const fee = await addSettlement(db, m.id, `${kstDay()} 출금`, pnl, "withdraw");
        if (fee > 0) {
          out.withdraw++;
          await pushAll(db, "후원 금액이 있어요", `${fee.toFixed(2)} USDT 후원이 확인되면 자동매매를 다시 켤 수 있어요`, m.id).catch(() => {});
        } else await db.from("members").update({ mode: "alert" }).eq("id", m.id);
      }
    } catch (_e) { out.errors++; }
  }
  if (!closed || closing) await kvSet(db, "month_closed", month);
  if (closing) {
    // deno-lint-ignore no-explicit-any
    const { data: dues } = await db.from("members").select("id").eq("status", "due");
    for (const d of dues || []) await pushAll(db, "이번 달 마감", "후원이 확인되면 자동매매가 바로 다시 켜집니다", d.id).catch(() => {});
  }
  try { await db.rpc("tsi_cleanup"); } catch { /* 정리 실패는 무시 */ }
  return json({ ok: true, ...out });
}

/* ---------------- 3) 앱 ---------------- */
type U = { id: string; email: string; name: string; aal: string };
async function getUser(req: Request): Promise<U | null> {
  const auth = req.headers.get("Authorization") || "";
  const c = createClient(env("SUPABASE_URL"), ANON_KEY(), { global: { headers: { Authorization: auth } } });
  const { data: { user } } = await c.auth.getUser();
  if (!user || user.is_anonymous) return null;
  let aal = "aal1";
  try {
    const part = auth.replace(/^Bearer /, "").split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    aal = JSON.parse(atob(part + "=".repeat((4 - part.length % 4) % 4))).aal || "aal1";
  } catch { /* 기본값 */ }
  const md = user.user_metadata || {};
  return { id: user.id, email: user.email || "", name: String(md.full_name || md.name || ""), aal };
}
async function ensureMember(db: DB, u: U) {
  const { data } = await db.from("members").select("*").eq("id", u.id).maybeSingle();
  if (data) { await db.from("members").update({ last_seen: new Date().toISOString() }).eq("id", u.id); return data; }
  const { data: m, error } = await db.from("members").insert({ id: u.id, email: u.email, name: u.name, last_seen: new Date().toISOString() }).select("*").single();
  if (error) throw error;
  return m;
}
async function totpOk(db: DB, uid: string) {
  const { data } = await db.auth.admin.mfa.listFactors({ userId: uid });
  // deno-lint-ignore no-explicit-any
  return (data?.factors || []).some((f: any) => f.factor_type === "totp" && f.status === "verified");
}
const isAdminEmail = (u: U) => !!envOpt("ADMIN_EMAIL") && u.email.toLowerCase() === envOpt("ADMIN_EMAIL").toLowerCase();
async function duesOf(db: DB, mid: string) {
  const { data } = await db.from("settlements").select("id,label,profit,fee,created_at").eq("member_id", mid).eq("status", "due").order("created_at");
  return data || [];
}

// deno-lint-ignore no-explicit-any
async function opMe(db: DB, u: U, m: any) {
  const [pos, evs, mv, dues, totp, v] = await Promise.all([
    db.from("pos_state").select("*").eq("id", 1).single().then((r: { data: unknown }) => r.data),
    db.from("events").select("ts,action,amount,price,inv_type").order("ts", { ascending: false }).limit(300).then((r: { data: unknown }) => r.data),
    monthView(db, m.id), duesOf(db, m.id), totpOk(db, u.id), vapid(db),
  ]);
  return {
    member: {
      email: m.email, name: m.name, phone: maskPhone(m.phone || ""), phone_ok: m.phone_ok,
      agree_ok: m.agree_ver >= TERMS_VER, totp_ok: totp, email_ok: !!u.email,
      mode: m.mode, status: m.status, block_reason: m.block_reason, auto_pending: !!m.auto_req_at && m.mode !== "auto", auto_ok: !!m.auto_ok || isAdminEmail(u),
      okx_signal_set: !!m.okx_token_enc, okx_read_set: !!m.okx_key_enc && !!m.okx_algo_id,
    },
    aal: u.aal, terms_ver: TERMS_VER, is_admin: isAdminEmail(u),
    // deno-lint-ignore no-explicit-any
    pos: { ...(pos as any || {}), ...posFromEvents([...((evs as any[]) || [])].reverse()) }, events: evs, month: mv, dues, dev_addr: envOpt("DEV_ADDR"), network: "TRC20", dev_uid: envOpt("DEV_OKX_UID"), vapid_pub: v.publicKey,
  };
}

// deno-lint-ignore no-explicit-any
async function opSetOkx(db: DB, u: U, m: any, b: any) {
  if (!m.phone_ok) throw new UserErr("먼저 휴대폰 인증을 해 주세요");
  if (!m.auto_ok && !isAdminEmail(u)) throw new UserErr("관리자 승인 후에 OKX를 연결할 수 있어요. 먼저 '관리자에게 승인 요청'을 눌러 주세요", 403);
  await smsCheck(db, m.id, "okx", b.code);
  const token = String(b.token || "").trim(), key = String(b.key || "").trim(), secret = String(b.secret || "").trim(), pass = String(b.pass || "").trim();
  if (token.length < 10) throw new UserErr("OKX 시그널의 signalToken을 붙여넣어 주세요");
  if (!key || !secret || !pass) throw new UserErr("OKX 읽기 전용 API 키 3가지를 모두 넣어 주세요");
  const tmp = { okx_key_enc: await enc(key), okx_secret_enc: await enc(secret), okx_pass_enc: await enc(pass) };
  const bots = await memberBots(tmp);
  if (!bots.length) throw new UserErr("OKX에서 실행 중인 시그널봇을 찾지 못했어요. 시그널봇을 먼저 만들어 실행해 주세요");
  const bot = bots.find(x => x.algoId === String(b.algo_id || "")) || bots[0];
  await db.from("members").update({ ...tmp, okx_token_enc: await enc(token), okx_algo_id: bot.algoId }).eq("id", m.id);
  await db.from("pnl_snaps").upsert({ member_id: m.id, day: kstDay(), total_pnl: bot.totalPnl, invest_amt: bot.investAmt, bot_state: bot.state, updated_at: new Date().toISOString() });
  return { ok: true, bot: { name: bot.name, invest: bot.investAmt, state: bot.state }, bots: bots.length };
}

// deno-lint-ignore no-explicit-any
async function opUseReq(db: DB, u: U, m: any) {
  if (m.agree_ver < TERMS_VER) throw new UserErr("약관 동의가 필요해요");
  if (!m.phone_ok) throw new UserErr("휴대폰 인증이 필요해요");
  if (m.auto_ok || isAdminEmail(u)) return { ok: true, approved: true };
  const again = m.auto_req_at && Date.now() - new Date(m.auto_req_at).getTime() < 10 * 60e3;
  await db.from("members").update({ auto_req_at: new Date().toISOString() }).eq("id", m.id);
  if (!again && envOpt("ADMIN_PHONE")) {
    const who = (m.name || m.email || "회원") + (m.phone ? ` (${maskPhone(m.phone)})` : "");
    await sendSms(envOpt("ADMIN_PHONE").replace(/\D/g, ""), `[모태솔라] 자동매매 이용 승인 요청: ${who}\n앱 내 정보 > 회원정보 > 신청에서 승인/거절해 주세요`).catch(() => {});
  }
  return { ok: true, pending: true };
}

// deno-lint-ignore no-explicit-any
async function opAutoOn(db: DB, u: U, m: any, b: any) {
  const c = b.checks || [];
  if (!(c[0] && c[1] && c[2])) throw new UserErr("세 가지를 모두 체크해 주세요");
  if (m.agree_ver < TERMS_VER) throw new UserErr("약관 동의가 필요해요");
  if (!m.phone_ok) throw new UserErr("휴대폰 인증이 필요해요");
  if (!m.okx_token_enc || !m.okx_key_enc || !m.okx_algo_id) throw new UserErr("OKX 시그널봇 연결이 필요해요");
  if ((await duesOf(db, m.id)).length) throw new UserErr("이번 달 후원을 먼저 확인해 주세요", 402);
  const { bot } = await snapMember(db, m);
  if (!bot || bot.state !== "running") throw new UserErr("OKX 시그널봇이 실행 중이 아니에요. OKX 앱에서 봇을 켜 주세요");
  if (m.auto_ok || isAdminEmail(u)) {   // 이미 이용 승인된 회원은 바로 켜짐
    await db.from("members").update({ mode: "auto", status: "ok", block_reason: null, auto_req_at: null, auto_agreed_at: new Date().toISOString() }).eq("id", m.id);
    return { ok: true, on: true };
  }
  // 승인 전이면 신청으로 처리 → 개발자 휴대폰으로 신청 문자
  const again = m.auto_req_at && Date.now() - new Date(m.auto_req_at).getTime() < 10 * 60e3;
  await db.from("members").update({ auto_req_at: new Date().toISOString(), auto_agreed_at: new Date().toISOString() }).eq("id", m.id);
  if (!again && envOpt("ADMIN_PHONE")) {
    const who = (m.name || m.email || "회원") + (m.phone ? ` (${maskPhone(m.phone)})` : "");
    await sendSms(envOpt("ADMIN_PHONE").replace(/\D/g, ""), `[모태솔라] 자동매매 신청: ${who}\n봇 투자금 ${bot.investAmt.toFixed(2)} USDT\n앱 내 정보 > 회원정보에서 승인해 주세요`).catch(() => {});
  }
  return { ok: true, pending: true };
}

// deno-lint-ignore no-explicit-any
async function opAutoOff(db: DB, m: any) {
  if (m.auto_req_at) await db.from("members").update({ auto_req_at: null }).eq("id", m.id);
  if (m.mode !== "auto") return { ok: true, fee: 0 };
  let pnl: number | null = null;
  try { const { bot } = await snapMember(db, m); if (bot) pnl = bot.totalPnl; } catch { /* 아래에서 기록값 사용 */ }
  if (pnl === null) { const s = await latestSnap(db, m.id); pnl = s ? num(s.total_pnl) : null; }
  await db.from("members").update({ mode: "alert" }).eq("id", m.id);
  const fee = pnl === null ? 0 : await addSettlement(db, m.id, `${kstDay()} 중지`, pnl, "stopped");
  return { ok: true, fee };
}

// deno-lint-ignore no-explicit-any
async function opSettle(db: DB, m: any, b: any) {
  await smsCheck(db, m.id, "settle", b.code);
  const dues = await duesOf(db, m.id);
  if (!dues.length) throw new UserErr("확인된 금액이 없어요");
  const need = r2(dues.reduce((a: number, d: { fee: number }) => a + num(d.fee), 0));
  const tx = String(b.txid || "").trim().toLowerCase();
  let amount = 0, ref = "";
  if (/^[0-9a-f]{64}$/.test(tx)) {
    // (예비) TRC20 블록체인 송금: TXID로 확인
    const addr = env("DEV_ADDR");
    const h: Record<string, string> = {};
    if (envOpt("TRONGRID_KEY")) h["TRON-PRO-API-KEY"] = envOpt("TRONGRID_KEY");
    const r = await fetch(`https://api.trongrid.io/v1/accounts/${addr}/transactions/trc20?only_to=true&only_confirmed=true&limit=200&contract_address=${USDT_TRC20}`, { headers: h });
    const j = await r.json().catch(() => ({}));
    // deno-lint-ignore no-explicit-any
    const t = (j.data || []).find((x: any) => String(x.transaction_id).toLowerCase() === tx);
    if (!t) throw new UserErr("아직 확인되지 않았어요. 1~3분 뒤에 다시 눌러 주세요", 404);
    if (t.to !== addr || t.token_info?.address !== USDT_TRC20) throw new UserErr("개발자 주소로 보낸 USDT(TRC20)가 아니에요");
    amount = num(t.value) / 10 ** num(t.token_info?.decimals ?? 6); ref = tx;
  } else {
    // 기본: OKX 내부 이체 (OKX 사용자에게 출금, 수수료 0). 개발자 OKX 입금 내역에서 같은 금액을 찾음
    const key = envOpt("DEV_OKX_KEY"), sec = envOpt("DEV_OKX_SECRET"), pass = envOpt("DEV_OKX_PASS");
    if (!key || !sec || !pass) throw new UserErr("개발자 후원 조회 설정 전이에요. 개발자에게 알려 주세요", 503);
    const deps = await okxGet("/api/v5/asset/deposit-history?ccy=USDT&limit=100", key, sec, pass);
    const since = Date.now() - 3 * 86400e3;
    const { data: usedRows } = await db.from("settlements").select("txid").like("txid", "okx:%");
    const used = new Set((usedRows || []).map((x: { txid: string }) => x.txid));
    const wd = String(b.wdId || "").trim();
    // deno-lint-ignore no-explicit-any
    let cand = deps.filter((d: any) => ["1", "2"].includes(String(d.state)) && num(d.ts) >= since && !used.has("okx:" + d.depId));
    // deno-lint-ignore no-explicit-any
    if (wd) cand = cand.filter((d: any) => String(d.fromWdId || "") === wd || String(d.depId) === wd);
    // deno-lint-ignore no-explicit-any
    const exact = cand.filter((d: any) => Math.abs(num(d.amt) - need) <= 0.005);
    if (exact.length > 1 && !wd) throw new UserErr("같은 금액 입금이 여러 건이라 구분이 필요해요. OKX 출금 내역의 '출금 ID'를 넣고 다시 눌러 주세요", 409);
    if (!exact.length) {
      // deno-lint-ignore no-explicit-any
      const near = cand.sort((x: any, y: any) => num(y.ts) - num(x.ts))[0];
      if (near && wd) throw new UserErr(`도착 금액 ${num(near.amt).toFixed(2)} USDT가 후원 금액 ${need.toFixed(2)} USDT와 달라요. 정확한 금액만 인정돼요. 개발자에게 연락해 정리한 뒤 정확한 금액으로 다시 보내 주세요`);
      throw new UserErr(`${need.toFixed(2)} USDT 입금을 아직 찾지 못했어요. 'OKX 사용자에게 출금'으로 정확한 금액을 보냈는지 확인하고 1분 뒤 다시 눌러 주세요. 금액이 다르면 인정되지 않아요`, 404);
    }
    amount = num(exact[0].amt); ref = "okx:" + exact[0].depId;
  }
  const { data: dup } = await db.from("settlements").select("id").eq("txid", ref).limit(1);
  if (dup?.length) throw new UserErr("이미 확인에 사용한 입금이에요");
  // 정산은 금액이 정확히 같아야 함 (USDT 소수 둘째 자리). 많아도 적어도 오류
  if (amount < need - 0.005) throw new UserErr(`도착 금액 ${amount.toFixed(2)} USDT가 후원 금액 ${need.toFixed(2)} USDT보다 적어요. 정확한 금액만 인정돼요. 개발자에게 연락해 정리한 뒤 다시 보내 주세요`);
  if (amount > need + 0.005) throw new UserErr(`도착 금액 ${amount.toFixed(2)} USDT가 후원 금액 ${need.toFixed(2)} USDT보다 많아요. 정확한 금액만 인정돼요. 개발자에게 연락해 차액을 돌려받고 다시 보내 주세요`);
  const now = new Date().toISOString();
  await db.from("settlements").update({ status: "paid", txid: ref, paid_at: now, paid_amount: amount }).in("id", dues.map((d: { id: number }) => d.id));
  // 월말 정산은 자동매매가 켜진 채로 멈춰 있었으므로 바로 다시 진입 신호를 받음. 중지·출금은 다시 켜야 함
  await db.from("members").update({ status: "ok", block_reason: null }).eq("id", m.id);
  return { ok: true, paid: amount, auto_resumed: m.mode === "auto" };
}


/* ---------------- 거래 내역·월별 수익 (공개 기록) ---------------- */
// 받은 알람(events)을 포지션 단위로 묶음: 진입 → (추가 진입·일부 익절) → 전량 청산
// 수익률 = 가격 기준(레버리지 1배), 진입 비중은 알람의 '남은 잔고 %'를 그대로 따라 계산
const TRADE_LEV = 10;   // OKX 봇 레버리지 (모든 회원 10배 고정)
// deno-lint-ignore no-explicit-any
function buildTrades(evs: any[]) {
  // deno-lint-ignore no-explicit-any
  const out: any[] = []; let t: any = null;
  const close = (ts: string | null) => {
    if (!t) return;
    t.pct = t.cost > 0 ? r2(t.pnl / t.cost * 100) : 0;      // 가격 기준 (1배)
    t.acct = r2(t.pnl * TRADE_LEV * 100);                    // 계좌 기준 (10배): 알람 비중이 잔고 대비 증거금이므로
    t.margin = r2(t.cost * 100);                             // 이 거래에 쓴 잔고 %
    t.exit = t.exQty > 0 ? r2(t.exVal / t.exQty) : null;
    t.close_ts = ts; t.open = ts === null;
    delete t.qty; delete t.pcost; delete t.used; delete t.exQty; delete t.exVal; delete t.pnl; delete t.cost;
    out.push(t); t = null;
  };
  for (const e of evs) {
    const dir = String(e.action).endsWith("LONG") ? 1 : -1, px = num(e.price);
    if (String(e.action).startsWith("ENTER")) {
      if (t && t.dir !== dir) {                         // 반대 방향 진입 = 이전 포지션을 그 가격에 전부 청산 (뒤집기)
        if (px > 0 && t.qty > 0) { t.pnl += t.dir * (t.qty * px - t.pcost); t.exQty += t.qty; t.exVal += t.qty * px; t.qty = 0; t.pcost = 0; }
        t.steps.push({ ts: e.ts, k: "out", px, amt: 100 });
        close(e.ts);
      }
      if (!t) t = { dir, open_ts: e.ts, close_ts: null, entries: 0, avg: null, qty: 0, pcost: 0, cost: 0, used: 0, exQty: 0, exVal: 0, pnl: 0, steps: [] };
      const piece = e.inv_type === "percentage_balance" ? (1 - t.used) * Math.min(100, Math.max(0, num(e.amount))) / 100 : 0.2;
      if (px > 0 && piece > 0) { t.qty += piece / px; t.pcost += piece; t.cost += piece; t.avg = r2(t.pcost / t.qty); }
      t.used = Math.min(1, t.used + piece); t.entries++;
      t.steps.push({ ts: e.ts, k: "in", px, amt: num(e.amount) });
    } else {
      if (!t || t.dir !== dir) continue;
      const p = Math.min(100, num(e.amount) || 100) / 100;
      if (px > 0 && t.qty > 0) {
        const sold = t.qty * p, cs = t.pcost * p;
        t.pnl += dir * (sold * px - cs); t.exQty += sold; t.exVal += sold * px;
        t.qty -= sold; t.pcost -= cs;
      }
      t.steps.push({ ts: e.ts, k: p >= 0.999 ? "out" : "tp", px, amt: Math.round(p * 100) });
      if (p >= 0.999) close(e.ts);
    }
  }
  close(null);
  return out.reverse();
}
// 알람 기록(오래된 순)으로 지금 포지션 계산 — 동시에 온 알람 두 개가 서로 덮어쓰는 문제 없이 항상 기록과 같음
// deno-lint-ignore no-explicit-any
function posFromEvents(evsAsc: any[]) {
  const last = buildTrades(evsAsc)[0];
  if (!last || !last.open) return { dir: 0, avg: null, e0: null, entries: 0, used: 0, left_ratio: 1, opened_at: null };
  const ins = last.steps.filter((x: { k: string }) => x.k === "in");
  const tps = last.steps.filter((x: { k: string }) => x.k === "tp");
  const left = tps.reduce((r: number, x: { amt: number }) => r * (1 - Math.min(100, x.amt) / 100), 1);
  return { dir: last.dir, avg: last.avg, e0: ins[0]?.px ?? null, entries: last.entries, left_ratio: left, opened_at: last.open_ts };
}
// deno-lint-ignore no-explicit-any
async function refMonthly(db: DB) {
  // 기준 계좌 = 개발자(ADMIN_EMAIL) 본인 시그널봇의 실제 손익
  const em = envOpt("ADMIN_EMAIL").trim().toLowerCase();
  if (!em) return [];
  const { data: adm } = await db.from("members").select("id").ilike("email", em).limit(1).maybeSingle();
  if (!adm) return [];
  const { data: snaps } = await db.from("pnl_snaps").select("day,total_pnl,invest_amt").eq("member_id", adm.id).order("day", { ascending: true });
  const rows = snaps || [];
  const months: string[] = []; let m = kstMonth();
  for (let i = 0; i < 6; i++) { months.unshift(m); m = prevMonth(m); }
  return months.map(mo => {
    // deno-lint-ignore no-explicit-any
    const inM = rows.filter((r: any) => String(r.day).startsWith(mo));
    if (!inM.length) return { month: mo, pct: null };
    // deno-lint-ignore no-explicit-any
    const before = rows.filter((r: any) => String(r.day) < mo + "-01").pop();
    const start = before ? num(before.total_pnl) : num(inM[0].total_pnl);
    const end = inM[inM.length - 1], inv = num(end.invest_amt) || num(inM[0].invest_amt);
    return { month: mo, pct: inv > 0 ? r2((num(end.total_pnl) - start) / inv * 100) : null, partial: !before, days: inM.length };
  });
}
// deno-lint-ignore no-explicit-any
async function opHistory(db: DB) {
  const { data: desc } = await db.from("events").select("ts,action,amount,price,inv_type").order("ts", { ascending: false }).limit(5000);
  const evs = [...(desc || [])].reverse();
  const trades = buildTrades(evs);
  return { trades: trades.slice(0, 300), monthly: await refMonthly(db), events: evs.slice(-3000) };
}


/* ---------------- 차트 선 계산 (규칙은 서버에만 있음, 앱에는 결과 값만 보냄) ---------------- */
const RULE_CUT = Date.parse("2026-12-09T16:33:00+09:00");   // 이 시각 이후 진입한 거래부터 지금 규칙으로 선을 그림
const RULE_CUT2 = Date.parse("2026-12-10T14:30:00+09:00");   // 이 시각 전(RULE_CUT 뒤) 거래는 예전 캔들 손절 비율
const RULE_CUT5 = Date.parse("2026-12-14T13:10:00+09:00");   // 이 시각 전 거래는 2차 익절 3.8
const OLD5 = { tp2: 3.8 };
const RULE_CUT4 = Date.parse("2026-12-13T14:00:00+09:00");   // 이 시각 전 거래는 예전 추매 자리·익절·손절선 올리기 값
const OLD4 = { add: [0.4, 0.8, 1.2, 1.6], tp1: 2.5, tp2: 3.5, t1Stop: 0.5 };
const RULE_CUT3 = Date.parse("2026-12-11T19:30:00+09:00");   // 이 시각 전 거래는 예전 익절 자리 (1차 2.0 / 2차 3.0)·예전 캔들 손절 비율
const TP_OLD = { tp1: 2.0, tp2: 3.0, csU: [0.5, 1.0, 1.0, 1.0, 1.0], csD: [0.5, 0.3, 0.3, 0.3, 0.3] };
const CS_OLD = { csU: [0, 0, 0.2, 0.2, 0.2], csD: [0, 0, 0.3, 0.2, 0.2] };
const RULE_OLD = { add: [0.5, 1.0, 1.5, 2.0], tp2: 2.5, tp: 3.0, t1: 1.0, t1Stop: -0.5, t5Stop: -1.0, lock2: 1.5, advTrig: 999 };   // 그 전 규칙 (역행 손절 없음)
const RULE_CUT6 = Date.parse("2026-12-15T00:00:00+09:00");   // 이 시각부터 큰 진입(1차 주문 9% 이상 = 크기 배수 3 이상) 손절 2.5%
const OLD6 = { bigSl: 0 };
const RULE_CUT8 = Date.parse("2026-12-16T19:30:00+09:00");   // 이 시각부터 캔들 손절 비율 새 값
const OLD8 = { csU: [0.85, 1.3, 1.0, 1.5, 1.0], csD: [0.85, 0.3, 0.3, 0.4, 0.3] };
const RULE_CUT7 = Date.parse("2026-12-16T15:00:00+09:00");   // 이 시각부터 추매 자리 1.2/1.6/1.8/2.2
const OLD7 = { add: [0.8, 1.0, 1.2, 1.4] };
const RULE = { add: [1.2, 1.6, 1.8, 2.2], stop: 3.0, bigSl: 2.5, bigAmt: 9, tp1: 3.5, tp2: 3.5, tp: 5.0, t1: 1.5, t1Stop: 0.6, t5N: 5, t5Stop: 0.5,
  advTrig: 1.5, advR: 0.75,
  lock: 0.5, meet: 0.1, lock2: 1.0, meet2: 1.0, csU: [0.7, 1.5, 1.0, 1.0, 1.0], csD: [0.8, 0.5, 0.5, 0.5, 0.5], agM: 0.3, ctrL: 1.5, a4Virt: true };
// 1시간봉 Trend A (하이킨아시 스타일): 진입 때 1시간 추세가 숏이면 '추세 반대 롱'
let H1: { at: number; rows: number[][] } = { at: 0, rows: [] };
async function h1Candles(since: number) {
  if (Date.now() - H1.at < 10 * 60e3 && H1.rows.length && H1.rows[0][0] <= since) return H1.rows;
  const m = new Map<number, number[]>();
  let after = 0;
  for (let k = 0; k < 12; k++) {
    const u = after ? `${OKX}/api/v5/market/history-candles?instId=${INST}&bar=1H&limit=100&after=${after}` : `${OKX}/api/v5/market/candles?instId=${INST}&bar=1H&limit=300`;
    const j: { data?: string[][] } = await (await fetch(u)).json().catch(() => ({}));
    const rows = (j.data || []).map(c => [num(c[0]), num(c[1]), num(c[2]), num(c[3]), num(c[4])]);
    if (!rows.length) break;
    rows.forEach(r => m.set(r[0], r));
    after = Math.min(...rows.map(r => r[0]));
    if (after <= since) break;
  }
  H1 = { at: Date.now(), rows: [...m.values()].sort((a, b) => a[0] - b[0]) };
  return H1.rows;
}
function taSign(rows: number[][]) {   // 봉마다 ema9(ohlc4) - ema9(하이킨아시 시가) 부호
  const out: number[] = []; let thO = NaN, prevC = NaN, eC = NaN, eO = NaN; const a = 2 / 10;
  rows.forEach((r, i) => {
    const thC = (r[1] + r[2] + r[3] + r[4]) / 4;
    thO = isNaN(thO) ? (r[1] + r[4]) / 2 : (thO + (isNaN(prevC) ? thC : prevC)) / 2;
    eC = i === 0 ? thC : a * thC + (1 - a) * eC; eO = i === 0 ? thO : a * thO + (1 - a) * eO;
    out.push(eC - eO > 0 ? 1 : -1); prevC = thC;
  });
  return out;
}
function ctrAt(rows: number[][], sg: number[], t: number) {   // 진입 시각이 든 1시간봉의 바로 앞 봉 값
  let k = -1;
  for (let i = rows.length - 1; i >= 0; i--) if (rows[i][0] <= t) { k = i; break; }
  return k >= 1 ? sg[k - 1] : 0;
}
// deno-lint-ignore no-explicit-any
function tradeSeries(tr: any, cs: number[][], barMs: number) {
  // deno-lint-ignore no-explicit-any
  const steps: any[] = (tr.steps || []).map((x: any) => ({ ...x, t: new Date(x.ts).getTime() })), dir = tr.dir === 1 ? 1 : -1;
  const ins = steps.filter(x => x.k === "in" && num(x.px) > 0);
  if (!ins.length) return [];
  let used = 0;
  ins.forEach(x => { if (x.w == null) { const pc = (1 - used) * Math.min(100, num(x.amt) || 20) / 100; x.w = pc; used += pc; } else x.w = num(x.w); });
  const tOpen = new Date(tr.open_ts).getTime(), tClose = tr.close_ts ? new Date(tr.close_ts).getTime() : Infinity;
  const R = tOpen >= RULE_CUT8 ? RULE : tOpen >= RULE_CUT7 ? { ...RULE, ...OLD8 } : tOpen >= RULE_CUT6 ? { ...RULE, ...OLD8, ...OLD7 } : tOpen >= RULE_CUT5 ? { ...RULE, ...OLD8, ...OLD7, ...OLD6 } : tOpen >= RULE_CUT4 ? { ...RULE, ...OLD8, ...OLD7, ...OLD6, ...OLD5 } : tOpen >= RULE_CUT3 ? { ...RULE, ...OLD8, ...OLD7, ...OLD6, ...OLD4 } : tOpen >= RULE_CUT2 ? { ...RULE, ...OLD8, ...OLD7, ...OLD6, ...OLD4, ...TP_OLD } : tOpen >= RULE_CUT ? { ...RULE, ...OLD8, ...OLD7, ...OLD6, ...OLD4, ...TP_OLD, ...CS_OLD } : { ...RULE, ...OLD8, ...OLD7, ...OLD6, ...OLD4, ...TP_OLD, ...RULE_OLD, ...CS_OLD };   // 새 알람 넣기 전 거래는 그때 규칙으로 그림
  // 새로 시작한 진입 찾기: 추매 없이 1번만 들어간 상태(VIDYA 등)에서 추매 자리가 아닌 곳에 또 진입하면 = 그 위에 새 라벨 진입 → 기준가·손절을 거기서 새로 시작 (TV와 같게)
  const rs: number[] = [0];
  for (let k = 1; k < ins.length; k++) {
    const b = rs[rs.length - 1], eb = num(ins[b].px), nIn = k - b, px = num(ins[k].px);
    const nearAdd = R.add.some((a: number) => Math.abs(px - eb * (1 - dir * a / 100)) / px < 0.0015);
    if (nIn === 1 && !nearAdd) rs.push(k);
  }
  const out: (number | number[])[][] = [];
  let rsCur = -1;
  let extHi: number | null = null, extLo: number | null = null, csSh = 0, csOn = false, advOn = false, advSh = 0, entBar = -1, v4 = false, pSl: number | null = null;
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i], bEnd = c[0] + barMs;
    if (bEnd <= tOpen) continue;
    if (c[0] >= tClose) break;
    const done = steps.filter(x => x.t < bEnd), fin = done.filter(x => x.k === "in" && num(x.px) > 0);
    if (!fin.length) continue;
    let rsIdx = 0;
    for (const r of rs) if (ins[r].t < bEnd) rsIdx = r;
    if (rsIdx !== rsCur) {   // 처음 진입 또는 새로 시작한 진입: 손절 계산을 처음부터
      rsCur = rsIdx; entBar = i; extHi = null; extLo = null; csSh = 0; csOn = false; advOn = false; advSh = 0; v4 = false; pSl = null;
    }
    const e0 = num(ins[rsIdx].px), fin2 = fin.filter(x => x.t >= ins[rsIdx].t);
    const W = fin.reduce((a, x) => a + x.w, 0) || 1, avg = fin.reduce((a, x) => a + num(x.px) * x.w, 0) / W;
    const nAdd = fin2.slice(1).filter(x => (num(x.px) - e0) * dir < 0).length;   // 물타기(추매)만 — 불타기는 추매 자리를 쓰지 않음
    const nTp = done.filter(x => (x.k === "tp" || x.k === "sl") && x.t >= ins[rsIdx].t).length, tp1Done = nTp >= 1, tp2Done = nTp >= 2;
    if (i > entBar) { extHi = extHi == null ? c[2] : Math.max(extHi, c[2]); extLo = extLo == null ? c[3] : Math.min(extLo, c[3]); }
    const touched = i > entBar && (dir === 1 ? (extHi ?? 0) >= avg * (1 + R.t1 / 100) : (extLo ?? Infinity) <= avg * (1 - R.t1 / 100));
    const locked = i > entBar && tp1Done;
    const bestP = dir === 1 ? ((extHi ?? avg) / avg - 1) * 100 : (1 - (extLo ?? avg) / avg) * 100;
    const lk = tp2Done ? R.lock2 : R.lock, mR = tp2Done ? R.meet2 : R.meet, lockLvl = mR > 0 ? (mR * bestP + lk) / (1 + mR) : lk;
    let sl = locked ? avg * (1 + dir * lockLvl / 100) : touched ? avg * (1 + dir * R.t1Stop / 100) : e0 * (1 - dir * (R.bigSl > 0 && num(ins[rsIdx].amt) >= R.bigAmt ? R.bigSl : R.stop) / 100);
    // 추가 4 가상: 3번 물타기 뒤 4번째 자리에 닿으면 주문 없이 1조각으로 셈
    if (R.a4Virt && !v4 && i > entBar && nAdd === 3 && fin2.length < 5) {
      const lv4 = e0 * (1 - dir * R.add[3] / 100);
      const bey4 = pSl != null && (dir === 1 ? lv4 <= pSl * (1 + R.agM / 100) : lv4 >= pSl * (1 - R.agM / 100));
      if (!bey4 && (dir === 1 ? c[3] <= lv4 : c[2] >= lv4)) v4 = true;
    }
    const pieces = fin2.length + (v4 ? 1 : 0);
    if (touched && !locked && pieces >= R.t5N) sl = avg * (1 + dir * R.t5Stop / 100);
    const ctrNow = typeof tr.ctrF === "function" ? tr.ctrF(ins[rsIdx].t) : tr.ctr;   // 추세 반대 판정은 새로 시작한 진입 시각 기준 (TV와 같게)
    if (ctrNow && dir === 1 && pieces >= 2) sl = Math.max(sl, e0 * (1 - R.ctrL / 100));   // 추세 반대 롱: 2번 체결 뒤 손절선 끌어올림
    const csK = Math.min(Math.max(pieces, 1), 5) - 1;
    const csStart = R.csU.findIndex((u: number, k: number) => u > 0 || R.csD[k] > 0) + 1 || 99;
    if (i > entBar && pieces >= csStart) {   // 진입 횟수별 비율 (1회 … 5회)
      const cu = R.csU[csK], cd = R.csD[csK];
      if (!csOn) csOn = true;
      else { const bd = (c[4] - c[1]) * dir; if (bd < 0) csSh += -bd * cu; else if (bd > 0) csSh = Math.max(0, csSh - bd * cd); }
      if ((sl - avg) * dir < 0 && csSh > 0) sl += dir * csSh;
    }
    if (i > entBar) {   // 역행 손절 당기기: 첫 진입가에서 advTrig% 불리해진 뒤, 불리한 캔들 몸통×advR만큼 손절선을 당김
      if (!advOn && (dir === 1 ? c[3] <= e0 * (1 - R.advTrig / 100) : c[2] >= e0 * (1 + R.advTrig / 100))) advOn = true;
      if (advOn) { const bd = (c[4] - c[1]) * dir; if (bd < 0) advSh += -bd * R.advR; }
      if ((sl - avg) * dir < 0 && advSh > 0) sl += dir * advSh;
    }
    pSl = sl;
    const adds: number[] = [];
    for (let k = nAdd + (v4 ? 2 : 1); k <= 4; k++) {
      const lv = e0 * (1 - dir * R.add[k - 1] / 100);
      const beyond = dir === 1 ? lv <= sl * (1 + R.agM / 100) : lv >= sl * (1 - R.agM / 100);
      adds.push(beyond ? 0 : rd(lv));
    }
    // [봉시각, 평단, 손절, 1차익절(0=없음), 2차익절(0=없음), 최종익절, [추매자리…]]
    out.push([c[0], rd(avg), rd(sl), tp1Done ? 0 : rd(avg * (1 + dir * R.tp1 / 100)), tp2Done ? 0 : rd(avg * (1 + dir * R.tp2 / 100)), rd(avg * (1 + dir * R.tp / 100)), adds]);
  }
  return out;
}
const rd = (x: number) => Math.round(x * 10000) / 10000;
// deno-lint-ignore no-explicit-any
async function opLines(b: any) {
  const BAR: Record<string, number> = { "3m": 180000, "15m": 900000, "1H": 3600000, "4H": 14400000 };
  const barMs = BAR[String(b.bar)] || 180000;
  // deno-lint-ignore no-explicit-any
  const cs: number[][] = (Array.isArray(b.candles) ? b.candles : []).slice(-2500).map((c: any) => [num(c[0]), num(c[1]), num(c[2]), num(c[3]), num(c[4])]);
  const trades = (Array.isArray(b.trades) ? b.trades : []).slice(0, 200);
  const series: Record<string, unknown> = {};
  // deno-lint-ignore no-explicit-any
  const longs = trades.filter((tr: any) => tr && tr.dir === 1 && tr.open_ts);
  let rows: number[][] = [], sg: number[] = [];
  if (longs.length) {
    // deno-lint-ignore no-explicit-any
    const first = Math.min(...longs.map((tr: any) => new Date(tr.open_ts).getTime()));
    try { rows = await h1Candles(first - 300 * 3600e3); sg = taSign(rows); } catch { /* 추세 판정 없이 */ }
  }
  // deno-lint-ignore no-explicit-any
  trades.forEach((tr: any) => {
    if (!tr || !tr.key) return;
    const ctrF = (t: number) => tr.dir === 1 && rows.length ? ctrAt(rows, sg, t) === -1 : false;
    series[String(tr.key)] = tradeSeries({ ...tr, ctrF }, cs, barMs);
  });
  return { series };
}

/* ---------------- 관리자 ---------------- */
async function adminSession(db: DB, u: U, tok: string) {
  if (!isAdminEmail(u)) throw new UserErr("개발자 계정이 아니에요", 403);
  const s = await kvGet(db, "admin_sess");
  if (!s || !tok || s.exp < Date.now() || !sameText(await sha(tok), s.h)) throw new UserErr("다시 비밀번호를 넣어 주세요", 401);
}
// deno-lint-ignore no-explicit-any
async function opAdminLogin(db: DB, u: U, b: any) {
  if (!isAdminEmail(u)) throw new UserErr("개발자 계정이 아니에요", 403);
  const lock = (await kvGet(db, "admin_lock")) || { fails: 0, until: 0 };
  if (lock.until > Date.now()) throw new UserErr(`잠겨 있어요. ${Math.ceil((lock.until - Date.now()) / 60000)}분 뒤에 다시 해 주세요`, 429);
  if (!sameText(String(b.pin || ""), env("ADMIN_PIN"))) {
    const fails = lock.fails + 1;
    await kvSet(db, "admin_lock", fails >= 5 ? { fails: 0, until: Date.now() + 30 * 60e3 } : { fails, until: 0 });
    throw new UserErr(fails >= 5 ? "5번 틀려서 30분 동안 잠겼어요" : `비밀번호가 맞지 않아요 (${fails}/5)`, 401);
  }
  const tok = hex(crypto.getRandomValues(new Uint8Array(24)));
  await kvSet(db, "admin_lock", { fails: 0, until: 0 });
  await kvSet(db, "admin_sess", { h: await sha(tok), exp: Date.now() + 30 * 60e3 });
  return { tok };
}
// deno-lint-ignore no-explicit-any
async function opAdminDecide(db: DB, b: any) {
  const { data: m } = await db.from("members").select("*").eq("id", String(b.id || "")).maybeSingle();
  if (!m) throw new UserErr("회원을 찾을 수 없어요", 404);
  if (b.decision === "approve") {
    if (!m.auto_req_at) throw new UserErr("신청이 없거나 이미 처리됐어요");
    if ((await duesOf(db, m.id)).length) throw new UserErr("이 회원은 후원 확인 전이라 켤 수 없어요");
    const connected = !!(m.okx_token_enc && m.okx_key_enc && m.okx_algo_id && m.auto_agreed_at);
    await db.from("members").update({ auto_ok: true, auto_req_at: null, ...(connected ? { mode: "auto", status: "ok", block_reason: null } : {}) }).eq("id", m.id);
    if (connected) await pushAll(db, "자동매매가 승인됐어요", "다음 진입 신호부터 내 OKX 시그널봇으로 주문이 나갑니다", m.id).catch(() => {});
    else await pushAll(db, "자동매매 이용이 승인됐어요", "내 정보에서 OKX 키 4가지를 넣고 연결한 뒤 자동매매를 켜 주세요", m.id).catch(() => {});
    return { ok: true, mode: connected ? "auto" : m.mode };
  }
  if (b.decision === "reject") {
    await db.from("members").update({ auto_req_at: null, auto_ok: false }).eq("id", m.id);
    await pushAll(db, "자동매매 신청이 보류됐어요", "개발자에게 문의해 주세요", m.id).catch(() => {});
    return { ok: true };
  }
  if (b.decision === "stop") {             // 개발자가 강제로 자동매매 끄기 (정산금 계산 포함)
    const r = await opAutoOff(db, m);
    await pushAll(db, "자동매매가 꺼졌어요", "개발자가 자동매매를 멈췄습니다. 들고 있는 포지션은 청산 신호가 오면 닫힙니다", m.id).catch(() => {});
    return r;
  }
  throw new UserErr("알 수 없는 처리예요");
}
async function opAdminData(db: DB) {
  const { data: ms } = await db.from("members").select("id,email,name,phone,phone_ok,mode,status,block_reason,created_at,last_seen,auto_req_at").order("created_at");
  const { data: dues } = await db.from("settlements").select("member_id,fee,created_at,label").eq("status", "due");
  const since = kstMonth() + "-01T00:00:00+09:00";
  const { data: paid } = await db.from("settlements").select("member_id,paid_amount,paid_at,txid,label").eq("status", "paid").gte("paid_at", new Date(Date.now() - 60 * 86400e3).toISOString()).order("paid_at", { ascending: false });
  const byId = new Map((ms || []).map((m: { id: string }) => [m.id, m]));
  // deno-lint-ignore no-explicit-any
  const waiting = new Map<string, any>();
  for (const d of dues || []) {
    const w = waiting.get(d.member_id) || { fee: 0, since: d.created_at, labels: [] as string[] };
    w.fee += num(d.fee); w.labels.push(d.label); if (d.created_at < w.since) w.since = d.created_at;
    waiting.set(d.member_id, w);
  }
  // deno-lint-ignore no-explicit-any
  const wlist = [...waiting.entries()].map(([id, w]) => { const m: any = byId.get(id) || {}; return {
    name: m.name || m.email, phone: m.phone || "", fee: r2(w.fee), days: Math.floor((Date.now() - new Date(w.since).getTime()) / 86400e3),
    reason: m.block_reason, labels: w.labels }; }).sort((a, b) => b.days - a.days);
  // deno-lint-ignore no-explicit-any
  const plist = (paid || []).map((p: any) => { const m: any = byId.get(p.member_id) || {}; return { name: m.name || m.email, amount: r2(num(p.paid_amount)), at: p.paid_at, txid: p.txid, label: p.label }; });
  // 같은 거래 번호로 여러 구간을 낸 경우 한 번만
  const seen = new Set<string>(); const plist1 = plist.filter((p: { txid: string }) => (seen.has(p.txid) ? false : (seen.add(p.txid), true)));
  return {
    stats: {
      members: (ms || []).length, auto: (ms || []).filter((m: { mode: string }) => m.mode === "auto").length,
      waiting: wlist.length, requests: (ms || []).filter((m: { auto_req_at: string | null; mode: string }) => m.auto_req_at && m.mode !== "auto").length, month_paid: r2(plist1.filter((p: { at: string }) => p.at >= new Date(since).toISOString()).reduce((a: number, p: { amount: number }) => a + p.amount, 0)),
    },
    waiting: wlist, paid: plist1,
    // deno-lint-ignore no-explicit-any
    requests: (ms || []).filter((m: any) => m.auto_req_at && m.mode !== "auto").map((m: any) => ({ id: m.id, name: m.name || m.email, email: m.email, phone: m.phone || "", at: m.auto_req_at, status: m.status })),
    // deno-lint-ignore no-explicit-any
    members: (ms || []).map((m: any) => ({ id: m.id, name: m.name || m.email, email: m.email, phone: m.phone || "", mode: m.mode, status: m.status, last_seen: m.last_seen })),
  };
}

/* ---------------- 입구 ---------------- */
Deno.serve(async (req) => {
  // 브라우저에서 온 요청은 공식 주소에서 온 것만 받음 (트뷰 알람·매일 실행은 브라우저가 아니라 출처 표시가 없어 그대로 통과)
  const origin = (req.headers.get("origin") || "").replace(/\/+$/, "");
  const badOrigin = origin !== "" && origin !== APP_ORIGIN;
  if (req.method === "OPTIONS") return new Response(badOrigin ? "no" : "ok", { status: badOrigin ? 403 : 200, headers: CORS });
  const url = new URL(req.url);
  if (badOrigin && !url.searchParams.has("hook") && !url.searchParams.has("cron")) return json({ error: "공식 앱 주소에서만 쓸 수 있어요" }, 403);
  try {
    if (url.searchParams.has("hook")) {
      if (!sameText(url.searchParams.get("hook") || "", env("HOOK_KEY"))) return json({ error: "no" }, 403);
      return await onHook(req);
    }
    if (url.searchParams.has("cron")) {
      if (!sameText(url.searchParams.get("cron") || "", env("CRON_KEY"))) return json({ error: "no" }, 403);
      return await onCron();
    }
    if (req.method !== "POST") return json({ ok: true, app: "tsi" });
    const b = await req.json().catch(() => ({}));
    const db = SB();
    if (b.op === "candles") {
      // bar: 3m/15m/1H/4H, after: 이 시각(ms)보다 오래된 봉 (차트 왼쪽으로 끌 때)
      const bar = ["3m", "15m", "1H", "4H"].includes(String(b.bar)) ? String(b.bar) : "3m";
      const after = num(b.after);
      const lim = Math.min(300, num(b.limit) || 150);
      const q = `instId=${INST}&bar=${bar}&limit=${lim}` + (after ? `&after=${after}` : "");
      let j: any = await (await fetch(`${OKX}/api/v5/market/candles?${q}`)).json().catch(() => ({}));
      if (after && !(j.data || []).length) j = await (await fetch(`${OKX}/api/v5/market/history-candles?instId=${INST}&bar=${bar}&limit=100&after=${after}`)).json().catch(() => ({}));
      return json({ candles: (j.data || []).map((c: string[]) => [num(c[0]), num(c[1]), num(c[2]), num(c[3]), num(c[4])]).reverse() });
    }
    const u = await getUser(req);
    if (!u) return json({ error: "구글로 로그인해 주세요" }, 401);
    const m = await ensureMember(db, u);
    switch (b.op) {
      case "me": return json(await opMe(db, u, m));
      case "history": return json(await opHistory(db));
      case "lines": return json(await opLines(b));
      case "agree":
        if (Number(b.ver) !== TERMS_VER || !b.all) throw new UserErr("모든 항목에 동의해 주세요");
        await db.from("members").update({ agree_ver: TERMS_VER, agreed_at: new Date().toISOString() }).eq("id", m.id);
        return json({ ok: true });
      case "sms_send":
        if (b.purpose === "join") return json(await smsSend(db, m.id, b.phone, "join"));
        if (!m.phone_ok) throw new UserErr("먼저 휴대폰 인증을 해 주세요");
        if (!["settle", "okx"].includes(b.purpose)) throw new UserErr("알 수 없는 인증이에요");
        return json(await smsSend(db, m.id, m.phone, b.purpose));
      case "sms_check": {
        const phone = await smsCheck(db, m.id, "join", b.code);
        await db.from("members").update({ phone, phone_ok: true }).eq("id", m.id);
        return json({ ok: true });
      }
      case "set_okx": return json(await opSetOkx(db, u, m, b));
      case "auto_on": return json(await opAutoOn(db, u, m, b));
      case "use_req": return json(await opUseReq(db, u, m));
      case "auto_off": return json(await opAutoOff(db, m));
      case "settle": return json(await opSettle(db, m, b));
      case "push_sub": {
        const s = b.sub || {};
        if (!s.endpoint || !s.keys?.p256dh || !s.keys?.auth) throw new UserErr("알림 등록 정보가 없어요");
        await db.from("push_subs").upsert({ endpoint: s.endpoint, member_id: m.id, p256dh: s.keys.p256dh, auth: s.keys.auth });
        return json({ ok: true });
      }
      case "push_test": await pushAll(db, "알림 시험", "이렇게 진입·청산 알람이 옵니다", m.id); return json({ ok: true });
      case "admin_login": return json(await opAdminLogin(db, u, b));
      case "admin_data": await adminSession(db, u, b.tok); return json(await opAdminData(db));
      case "admin_decide": await adminSession(db, u, b.tok); return json(await opAdminDecide(db, b));
      default: return json({ error: "알 수 없는 요청이에요" }, 400);
    }
  } catch (e) {
    if (e instanceof UserErr) return json({ error: e.message }, e.status);
    return json({ error: (e as Error).message || "문제가 생겼어요" }, 500);
  }
});
