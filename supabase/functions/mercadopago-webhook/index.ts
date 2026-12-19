import { createClient } from "jsr:@supabase/supabase-js@2";
import { PLANS, paymentDecision, nextExpiry, buildManifest } from "../_shared/paymentLogic.ts";
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
async function hmacHex(secret: string, msg: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false; let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const secret = Deno.env.get("MP_WEBHOOK_SECRET");
  const token = Deno.env.get("MP_ACCESS_TOKEN");
  if (!secret || !token) return json({ error: "webhook_not_configured" }, 503);
  const url = new URL(req.url);
  const body = await req.json().catch(() => ({}));
  const dataId = url.searchParams.get("data.id") || body?.data?.id?.toString() || null;
  const type = url.searchParams.get("type") || body?.type;
  const sig = req.headers.get("x-signature") || "";
  const parts = Object.fromEntries(sig.split(",").map((p) => p.trim().split("=").map((x) => x.trim())));
  if (!parts.ts || !parts.v1 || !dataId) return json({ error: "invalid_signature" }, 401);
  const expected = await hmacHex(secret, buildManifest(dataId, req.headers.get("x-request-id"), parts.ts));
  if (!timingSafeEqual(expected, parts.v1.toLowerCase())) return json({ error: "invalid_signature" }, 401);
  if (type !== "payment") return json({ ignored: true });
  const pr = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(dataId)}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!pr.ok) return json({ error: "payment_lookup_failed" }, 502);
  const payment = await pr.json();
  const decision = paymentDecision(payment);
  if (!decision.activate) return json({ ignored: true, reason: decision.reason });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  // Organização da referência precisa pertencer ao usuário da referência.
  const { data: org } = await admin.from("tax_organizations")
    .select("id, owner_id, subscription_expires_at").eq("id", decision.orgId).maybeSingle();
  if (!org || org.owner_id !== decision.userId) return json({ ignored: true, reason: "org_owner_mismatch" });
  const paymentId = String(payment.id);
  const { error: insErr } = await admin.from("certum_payment_events").insert({
    payment_id: paymentId, user_id: decision.userId, org_id: decision.orgId, plan: decision.plan,
    amount: PLANS[decision.plan].amount, status: payment.status,
  });
  if (insErr) {
    if (insErr.code === "23505") return json({ duplicate: true });
    return json({ error: "event_insert_failed" }, 500);
  }
  const { data: current } = await admin.from("certum_subscriptions")
    .select("current_period_end").eq("org_id", decision.orgId).maybeSingle();
  const expiry = nextExpiry(current?.current_period_end || org.subscription_expires_at || null);
  const { error: upErr } = await admin.from("certum_subscriptions").upsert({
    org_id: decision.orgId, user_id: decision.userId, plan: decision.plan, status: "active",
    current_period_end: expiry, last_payment_id: paymentId, updated_at: new Date().toISOString(),
  });
  if (upErr) return json({ error: "subscription_update_failed" }, 500);
  const { error: orgErr } = await admin.from("tax_organizations").update({
    plano_atual: PLANS[decision.plan].orgPlan, subscription_status: "ACTIVE",
    mercadopago_payment_id: paymentId, subscription_expires_at: expiry,
  }).eq("id", decision.orgId);
  if (orgErr) return json({ error: "organization_update_failed" }, 500);
  return json({ activated: true, plan: decision.plan, current_period_end: expiry });
});
