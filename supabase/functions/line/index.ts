// Edge Function "line": รับ webhook จาก LINE (เชื่อมบัญชี) และส่งข้อความในคิว notify_queue
// Secrets ที่ต้องตั้งใน Supabase → Edge Functions → Secrets:
//   LINE_CHANNEL_SECRET, LINE_CHANNEL_ACCESS_TOKEN
import { createClient } from "npm:@supabase/supabase-js@2.110.0";

const SECRET = Deno.env.get("LINE_CHANNEL_SECRET") ?? "";
const TOKEN = Deno.env.get("LINE_CHANNEL_ACCESS_TOKEN") ?? "";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });

async function validSignature(body: string, sig: string | null) {
  if (!SECRET || !sig) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
  const b64 = btoa(String.fromCharCode(...mac));
  if (b64.length !== sig.length) return false;
  let d = 0; for (let i = 0; i < b64.length; i++) d |= b64.charCodeAt(i) ^ sig.charCodeAt(i);
  return d === 0;
}
async function line(path: string, payload: unknown) {
  const r = await fetch("https://api.line.me/v2/bot/message/" + path, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + TOKEN }, body: JSON.stringify(payload),
  });
  return r.ok ? "" : (r.status + " " + (await r.text()).slice(0, 300));
}
const reply = (replyToken: string, text: string) => line("reply", { replyToken, messages: [{ type: "text", text }] });

async function profileName(userId: string) {
  try {
    const r = await fetch("https://api.line.me/v2/bot/profile/" + userId, { headers: { Authorization: "Bearer " + TOKEN } });
    return r.ok ? ((await r.json()).displayName ?? "") : "";
  } catch { return ""; }
}

async function handleWebhook(body: string) {
  const { events = [] } = JSON.parse(body || "{}");
  for (const ev of events) {
    const uid = ev?.source?.userId;
    if (!uid || !ev.replyToken) continue;
    if (ev.type === "follow") {
      await reply(ev.replyToken, "สวัสดีครับ 👋\nเปิดลิงก์คิวงานของคุณ (หรือแอป) แล้วกด \"เชื่อม LINE\" เพื่อรับแจ้งเตือนส่วนตัว");
    } else if (ev.type === "message" && ev.message?.type === "text") {
      const m = String(ev.message.text).match(/(\d{6})/);
      if (!m) continue; // ข้อความทั่วไป ไม่ตอบ
      const { data: name } = await db.rpc("line_consume", { p_code: m[1], p_line_user: uid, p_display: await profileName(uid) });
      await reply(ev.replyToken, name !== null && name !== undefined
        ? `เชื่อมแล้ว ✅ ${name}\nจากนี้คุณจะได้รับแจ้งเตือนงานทาง LINE นี้`
        : "รหัสไม่ถูกต้องหรือหมดอายุ ลองกด \"เชื่อม LINE\" ใหม่อีกครั้ง");
    }
  }
}

async function drain() {
  if (!TOKEN) return { sent: 0, note: "no token" };
  const { data: st } = await db.from("settings").select("data").eq("id", 1).maybeSingle();
  const cap = Number(st?.data?.lineCap ?? 280);
  const m0 = new Date(); m0.setUTCDate(1); m0.setUTCHours(-7, 0, 0, 0); // ต้นเดือนเวลาไทยโดยประมาณ
  const { count } = await db.from("notify_queue").select("id", { count: "exact", head: true }).gte("sent_at", m0.toISOString());
  let left = Math.max(0, cap - (count ?? 0));
  const { data: rows } = await db.from("notify_queue").select("*").is("sent_at", null).is("err", null).lt("tries", 5).order("id").limit(50);
  let sent = 0;
  for (const r of rows ?? []) {
    if (left <= 0) { await db.from("notify_queue").update({ err: "quota" }).eq("id", r.id); continue; }
    const e = await line("push", { to: r.line_user_id, messages: [{ type: "text", text: r.body }] });
    if (!e) { await db.from("notify_queue").update({ sent_at: new Date().toISOString(), tries: r.tries + 1 }).eq("id", r.id); sent++; left--; }
    else await db.from("notify_queue").update({ tries: r.tries + 1, err: r.tries + 1 >= 5 || e.startsWith("400") ? e : null }).eq("id", r.id);
  }
  return { sent };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: true });
  const body = await req.text();
  const sig = req.headers.get("x-line-signature");
  if (sig) {
    if (!(await validSignature(body, sig))) return json({ error: "bad signature" }, 401);
    await handleWebhook(body);
    return json({ ok: true });
  }
  return json(await drain()); // เรียกจาก pg_cron: ส่งข้อความในคิว (ไม่มีข้อมูลรั่ว ส่งเฉพาะที่อยู่ในคิวแล้ว)
});
