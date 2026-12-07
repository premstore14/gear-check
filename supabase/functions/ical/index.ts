// Edge Function "ical": ลิงก์ซิงก์ปฏิทิน  ?c=<crew token>  หรือ  ?u=<calendar token ของแอดมิน/สตาฟ>
import { createClient } from "npm:@supabase/supabase-js@2.110.0";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
Deno.serve(async (req) => {
  const q = new URL(req.url).searchParams;
  const c = (q.get("c") || "").replace(/\.ics$/, ""), u = (q.get("u") || "").replace(/\.ics$/, "");
  const tok = c || u;
  if (!UUID.test(tok)) return new Response("not found", { status: 404 });
  const { data, error } = await db.rpc(c ? "ics_crew" : "ics_user", { p_token: tok });
  if (error || !data) return new Response("not found", { status: 404 });
  return new Response(data, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "no-cache, max-age=0", "Content-Disposition": 'inline; filename="gear-check.ics"' } });
});
