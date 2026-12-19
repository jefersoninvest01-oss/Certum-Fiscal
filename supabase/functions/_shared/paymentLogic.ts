export const PLANS = {
  empresa_pro: { name: "Empresa Pro", amount: 297, orgPlan: "EMPRESA_PRO" },
  escritorio_contabil: { name: "Escritório Contábil", amount: 797, orgPlan: "ESCRITORIO_CONTABIL" },
  enterprise: { name: "Enterprise", amount: 1897, orgPlan: "ENTERPRISE" },
} as const;
export type PlanId = keyof typeof PLANS;
export function makeExternalReference(userId: string, orgId: string, plan: PlanId) {
  return `certum:${userId}:${orgId}:${plan}`;
}
export function parseExternalReference(ref: unknown): { userId: string; orgId: string; plan: PlanId } | null {
  if (typeof ref !== "string") return null;
  const m = ref.match(/^certum:([0-9a-f-]{36}):([0-9a-f-]{36}):(empresa_pro|escritorio_contabil|enterprise)$/i);
  return m ? { userId: m[1], orgId: m[2], plan: m[3] as PlanId } : null;
}
export function paymentDecision(payment: any) {
  const parsed = parseExternalReference(payment?.external_reference);
  if (!parsed) return { activate: false, reason: "invalid_external_reference" };
  if (payment.status !== "approved") return { activate: false, reason: `status_${payment.status || "unknown"}` };
  if (payment.currency_id !== "BRL") return { activate: false, reason: "invalid_currency" };
  if (Number(payment.transaction_amount) !== PLANS[parsed.plan].amount)
    return { activate: false, reason: "amount_mismatch" };
  return { activate: true, ...parsed };
}
export function nextExpiry(currentExpiry: string | null, now = new Date()) {
  const base = currentExpiry && new Date(currentExpiry) > now ? new Date(currentExpiry) : now;
  return new Date(base.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
}
export function buildManifest(dataId: string | null, requestId: string | null, ts: string) {
  let s = "";
  if (dataId) s += `id:${dataId.toLowerCase()};`;
  if (requestId) s += `request-id:${requestId};`;
  s += `ts:${ts};`;
  return s;
}
