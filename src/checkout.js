import { supabase, isSupabaseConfigured } from "./supabaseClient";
export const PLAN_IDS = {
  EMPRESA_PRO: "empresa_pro",
  ESCRITORIO_CONTABIL: "escritorio_contabil",
  ENTERPRISE: "enterprise",
};
// Checkout identificado: preço e plano são definidos no servidor
// (create-certum-checkout), nunca pelo navegador.
// Retorna "redirected" | "login" | "fallback"
export async function iniciarCheckoutAutomatico(planId) {
  const plan = PLAN_IDS[planId];
  if (!plan || !isSupabaseConfigured || !supabase) return "fallback";
  const { data } = await supabase.auth.getSession();
  if (!data?.session?.user) return "login";
  const { data: resp, error } = await supabase.functions.invoke(
    "create-certum-checkout",
    { body: { plan } },
  );
  if (error || !resp?.init_point) return "fallback";
  window.location.href = resp.init_point;
  return "redirected";
}
