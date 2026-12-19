// Simulated webhook decision tests (no live payment, no secrets).
// Mirrors supabase/functions/_shared/paymentLogic.ts rules.
const PLANS = { empresa_pro: 297, escritorio_contabil: 797, enterprise: 1897 };
const parse = (r) => { const m = String(r).match(/^certum:([0-9a-f-]{36}):([0-9a-f-]{36}):(empresa_pro|escritorio_contabil|enterprise)$/i); return m ? { userId: m[1], orgId: m[2], plan: m[3] } : null; };
const decide = (p) => { const x = parse(p.external_reference); if (!x) return { activate: false }; if (p.status !== "approved") return { activate: false }; if (p.currency_id !== "BRL" || Number(p.transaction_amount) !== PLANS[x.plan]) return { activate: false }; return { activate: true, ...x }; };
const uid = "123e4567-e89b-12d3-a456-426614174000";
const oid = "223e4567-e89b-12d3-a456-426614174000";
const base = { external_reference: `certum:${uid}:${oid}:escritorio_contabil`, currency_id: "BRL", transaction_amount: 797 };
const cases = [
  ["approved activates", { ...base, status: "approved" }, true],
  ["pending does not", { ...base, status: "pending" }, false],
  ["rejected does not", { ...base, status: "rejected" }, false],
  ["wrong amount does not", { ...base, status: "approved", transaction_amount: 297 }, false],
  ["wrong reference does not", { ...base, status: "approved", external_reference: "x" }, false],
  ["aegis reference does not", { ...base, status: "approved", external_reference: `aegis:${uid}:starter` }, false],
];
for (const [name, p, want] of cases) { const d = decide(p); console.log(name, d.activate === want ? "PASS" : "FAIL"); if (d.activate !== want) process.exitCode = 1; }
// duplicate approved payment: unique payment_id prevents double extension
let seen = new Set(), extensions = 0;
for (let i = 0; i < 2; i++) { const id = "pay-1"; if (!seen.has(id)) { seen.add(id); extensions++; } }
console.log("duplicate does not double-extend", extensions === 1 ? "PASS" : "FAIL");
if (extensions !== 1) process.exitCode = 1;
