import { createClient } from "jsr:@supabase/supabase-js@2";
import { PLANS, PlanId, makeExternalReference } from "../_shared/paymentLogic.ts";
const cors = { "Access-Control-Allow-Origin": "https://certum-fiscal.vercel.app", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const token = Deno.env.get("MP_ACCESS_TOKEN");
  if (!token) return json({ error: "checkout_not_configured" }, 503);
  const auth = req.headers.get("Authorization") || "";
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user?.email) return json({ error: "login_required" }, 401);
  const body = await req.json().catch(() => ({}));
  const plan = body.plan as PlanId;
  if (!(plan in PLANS)) return json({ error: "invalid_plan" }, 400);
  // Organização precisa ser do próprio usuário logado (preço nunca vem do navegador).
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: org } = await admin.from("tax_organizations")
    .select("id, owner_id").eq("owner_id", user.id).limit(1).maybeSingle();
  if (!org?.id) return json({ error: "organization_not_found" }, 400);
  const site = "https://certum-fiscal.vercel.app";
  const pref = {
    items: [{ title: `Certum Fiscal — ${PLANS[plan].name}`, quantity: 1, currency_id: "BRL", unit_price: PLANS[plan].amount }],
    payer: { email: user.email },
    external_reference: makeExternalReference(user.id, org.id, plan),
    notification_url: `${Deno.env.get("SUPABASE_URL")}/functions/v1/mercadopago-webhook`,
    back_urls: { success: `${site}/?pagamento=aprovado`, pending: `${site}/?pagamento=pendente`, failure: `${site}/?pagamento=recusado` },
    auto_return: "approved",
    statement_descriptor: "CERTUM FISCAL",
  };
  const r = await fetch("https://api.mercadopago.com/checkout/preferences", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(pref) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.init_point) return json({ error: "mercadopago_error" }, 502);
  return json({ init_point: data.init_point, plan, amount: PLANS[plan].amount });
});
