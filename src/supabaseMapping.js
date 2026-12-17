export function normalizeOrganization(row) {
  if (!row) return null;
  return { ...row, name: row.nome_fantasia || row.name || 'Minha Organização', account_type: row.tipo_perfil || row.account_type, plan_tier: row.plano_atual || row.plan_tier, subscription_status: row.subscription_status };
}
export function normalizeCompany(row) {
  if (!row) return row;
  return { ...row, organization_id: row.org_id || row.organization_id, corporate_name: row.razao_social || row.corporate_name, tax_regime: String(row.regime_tributario || row.tax_regime || 'LUCRO_REAL').toUpperCase(), default_credit_ratio: Number(row.credito_padrao ?? row.default_credit_ratio ?? 0.35) };
}
export function normalizeAuditEvent(row) {
  if (!row) return row;
  return { ...row, tipo_evento: row.action || row.tipo_evento, hash_sha256: row.integrity_hash || row.hash_sha256, metadados: row.details || row.metadados || {}, criado_em: row.created_at || row.criado_em };
}
