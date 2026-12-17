import { useState, useEffect } from "react";
import { AlertTriangle, FileText, Plus, Loader2 } from "lucide-react";
import { supabase, isSupabaseConfigured } from "../supabaseClient";
import { formatBRLFromCents } from "../engine/xmlParser";

export default function DashboardScreen({ organizationId, onNewAudit }) {
  // Guarda os dados junto com o organizationId que os originou.
  // Assim o "loading" é derivado no render, sem setState síncrono no effect.
  const [resultado, setResultado] = useState({
    orgId: null,
    companies: [],
    auditHistory: [],
  });

  const podeBuscar =
    isSupabaseConfigured && Boolean(supabase) && Boolean(organizationId);

  const loading = podeBuscar && resultado.orgId !== organizationId;

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase || !organizationId) return;

    let ignore = false;

    async function load() {
      let companiesData = [];
      let historyData = [];

      try {
        const [companiesRes, historyRes] = await Promise.all([
          supabase
            .from("company_cnpjs")
            .select("*")
            .eq("org_id", organizationId)
            .order("created_at", { ascending: false }),
          supabase
            .from("audit_trail_events")
            .select("*")
            .eq("org_id", organizationId)
            .order("created_at", { ascending: false })
            .limit(50),
        ]);

        if (companiesRes.data) companiesData = companiesRes.data;
        if (historyRes.data) historyData = historyRes.data;
      } catch (err) {
        console.error("Erro ao carregar dashboard:", err);
      }

      if (ignore) return;

      // único setState, e só DEPOIS do await
      setResultado({
        orgId: organizationId,
        companies: companiesData,
        auditHistory: historyData,
      });
    }

    load();
    return () => {
      ignore = true;
    };
  }, [organizationId]);

  if (loading) {
    return (
      <div
        role="status"
        aria-label="Carregando"
        style={{ display: "flex", justifyContent: "center", padding: "3rem" }}
      >
        <Loader2 size={32} className="animate-spin" color="var(--accent)" />
      </div>
    );
  }

  // Ignora dados de uma organização antiga se o organizationId mudou
  const dadosAtuais = resultado.orgId === organizationId;
  const companies = dadosAtuais ? resultado.companies : [];
  const auditHistory = dadosAtuais ? resultado.auditHistory : [];

  const totalFaturamento = auditHistory.reduce(
    (acc, ev) => acc + ((ev.details || ev.metadados)?.preco_sugerido || 0),
    0
  );
  const totalCargaAtual = auditHistory.reduce(
    (acc, ev) => acc + ((ev.details || ev.metadados)?.carga_atual || 0),
    0
  );
  const totalCargaFutura = auditHistory.reduce(
    (acc, ev) => acc + ((ev.details || ev.metadados)?.carga_futura || 0),
    0
  );
  const exposicaoAdicional = totalCargaFutura - totalCargaAtual;

  const porCnpj = {};
  auditHistory.forEach((ev) => {
    const cnpj = (ev.details || ev.metadados)?.company_cnpj;
    if (!cnpj) return;
    if (!porCnpj[cnpj]) {
      porCnpj[cnpj] = {
        cnpj,
        exposicao: 0,
        emitente: (ev.details || ev.metadados)?.emitente || "Desconhecido",
      };
    }
    porCnpj[cnpj].exposicao +=
      ((ev.details || ev.metadados)?.carga_futura || 0) - ((ev.details || ev.metadados)?.carga_atual || 0);
  });

  const topClientesRisco = Object.values(porCnpj)
    .sort((a, b) => b.exposicao - a.exposicao)
    .slice(0, 3);

  const ultimasAuditorias = auditHistory.slice(0, 5);

  const percentualErosao =
    totalCargaAtual > 0 ? (exposicaoAdicional / totalCargaAtual) * 100 : 0;

  return (
    <div>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "1rem",
          marginBottom: "1.5rem",
        }}
      >
        <div>
          <h1 style={{ fontSize: "1.5rem", fontWeight: 800, marginBottom: "0.25rem" }}>
            Painel da Carteira
          </h1>
          <p style={{ fontSize: "0.9rem", color: "var(--text-secondary)" }}>
            Visão consolidada de {companies.length} CNPJ{companies.length !== 1 ? "s" : ""} e{" "}
            {auditHistory.length} auditoria{auditHistory.length !== 1 ? "s" : ""}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={onNewAudit}
          style={{
            padding: "0.7rem 1.2rem",
            display: "flex",
            alignItems: "center",
            gap: "0.4rem",
          }}
        >
          <Plus size={16} /> Novo Raio-X de XML
        </button>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
          gap: "1rem",
          marginBottom: "1.5rem",
        }}
      >
        <div className="card">
          <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase" }}>
            Faturamento Auditado
          </div>
          <div style={{ fontSize: "1.75rem", fontWeight: 800, color: "var(--text-main)", marginTop: "0.35rem" }}>
            {formatBRLFromCents(totalFaturamento)}
          </div>
          <div style={{ fontSize: "0.8rem", color: "var(--text-secondary)", marginTop: "0.2rem" }}>
            Total das últimas {auditHistory.length} auditorias
          </div>
        </div>

        <div className="card" style={{ border: "2px solid var(--danger)" }}>
          <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "var(--danger)", textTransform: "uppercase" }}>
            Exposição Adicional à Reforma
          </div>
          <div style={{ fontSize: "1.75rem", fontWeight: 800, color: "var(--danger)", marginTop: "0.35rem" }}>
            {formatBRLFromCents(exposicaoAdicional)}
          </div>
          <div style={{ fontSize: "0.8rem", color: "var(--text-secondary)", marginTop: "0.2rem" }}>
            Carga extra sem reajuste de preços
          </div>
        </div>

        <div className="card">
          <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase" }}>
            Erosão Média de Margem
          </div>
          <div style={{ fontSize: "1.75rem", fontWeight: 800, color: percentualErosao > 10 ? "var(--danger)" : "var(--warning)", marginTop: "0.35rem" }}>
            +{percentualErosao.toFixed(1)}%
          </div>
          <div style={{ fontSize: "0.8rem", color: "var(--text-secondary)", marginTop: "0.2rem" }}>
            Aumento de carga sobre atual
          </div>
        </div>

        <div className="card">
          <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase" }}>
            Clientes Cadastrados
          </div>
          <div style={{ fontSize: "1.75rem", fontWeight: 800, color: "var(--text-main)", marginTop: "0.35rem" }}>
            {companies.length}
          </div>
          <div style={{ fontSize: "0.8rem", color: "var(--text-secondary)", marginTop: "0.2rem" }}>
            CNPJs ativos no Workspace
          </div>
        </div>
      </div>

      {topClientesRisco.length > 0 && (
        <div className="card" style={{ marginBottom: "1.5rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "1rem" }}>
            <AlertTriangle size={18} color="var(--danger)" />
            <h3 style={{ fontSize: "1.05rem", fontWeight: 700 }}>
              Top 3 Clientes em Risco
            </h3>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            {topClientesRisco.map((c, idx) => (
              <div
                key={c.cnpj}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "0.75rem 1rem",
                  background: "#f8fafc",
                  borderRadius: "8px",
                  border: "1px solid var(--border-light)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                  <span
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: "50%",
                      background: idx === 0 ? "var(--danger)" : idx === 1 ? "var(--warning)" : "var(--text-muted)",
                      color: "#fff",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontWeight: 800,
                      fontSize: "0.85rem",
                    }}
                  >
                    {idx + 1}
                  </span>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: "0.9rem" }}>{c.emitente}</div>
                    <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>{c.cnpj}</div>
                  </div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontWeight: 800, color: "var(--danger)", fontSize: "1rem" }}>
                    {formatBRLFromCents(c.exposicao)}
                  </div>
                  <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>
                    exposição adicional
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card">
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "1rem" }}>
          <FileText size={18} color="var(--accent)" />
          <h3 style={{ fontSize: "1.05rem", fontWeight: 700 }}>
            Últimas Auditorias Registradas
          </h3>
        </div>

        {ultimasAuditorias.length === 0 ? (
          <p style={{ fontSize: "0.85rem", color: "var(--text-secondary)", textAlign: "center", padding: "1.5rem" }}>
            Nenhuma auditoria registrada ainda. Clique em "Novo Raio-X" para começar.
          </p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
              <thead>
                <tr style={{ borderBottom: "1px solid var(--border-light)", textAlign: "left", color: "var(--text-secondary)" }}>
                  <th style={{ padding: "0.75rem 0.5rem", fontWeight: 600 }}>Data</th>
                  <th style={{ padding: "0.75rem 0.5rem", fontWeight: 600 }}>NF-e</th>
                  <th style={{ padding: "0.75rem 0.5rem", fontWeight: 600 }}>Emitente</th>
                  <th style={{ padding: "0.75rem 0.5rem", fontWeight: 600 }}>Exposição</th>
                </tr>
              </thead>
              <tbody>
                {ultimasAuditorias.map((ev) => {
                  const exposicao =
                    ((ev.details || ev.metadados)?.carga_futura || 0) - ((ev.details || ev.metadados)?.carga_atual || 0);
                  return (
                    <tr key={ev.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                      <td style={{ padding: "0.75rem 0.5rem", color: "var(--text-secondary)" }}>
                        {new Date((ev.created_at || ev.criado_em)).toLocaleString("pt-BR")}
                      </td>
                      <td style={{ padding: "0.75rem 0.5rem", fontWeight: 600 }}>
                        #{(ev.details || ev.metadados)?.nfe_number || "S/N"}
                      </td>
                      <td style={{ padding: "0.75rem 0.5rem" }}>
                        {(ev.details || ev.metadados)?.emitente || "Desconhecido"}
                      </td>
                      <td style={{ padding: "0.75rem 0.5rem", fontWeight: 700, color: "var(--danger)" }}>
                        {formatBRLFromCents(exposicao)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}