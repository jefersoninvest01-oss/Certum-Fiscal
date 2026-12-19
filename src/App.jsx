import { useState, useEffect, useRef } from "react";
import {
  ShieldCheck,
  Upload,
  AlertCircle,
  Check,
  ArrowRight,
  Sliders,
  Building2,
  LogOut,
  Sparkles,
  X,
  CreditCard,
  Lock,
  CheckCircle2,
  Loader2,
  Files,
  FileText,
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
  CartesianGrid,
} from "recharts";

import {
  parseNFeXML,
  formatBRLFromCents,
  SAMPLE_XMLS,
} from "./engine/xmlParser";
import { calculateReformTaxes } from "./engine/taxEngine";
import { simulatePricingAndCashflow } from "./engine/pricingAndCashflow";
import { runZeroErrorGatekeeper } from "./engine/auditValidator";

import MultiCnpjWorkspace from "./components/MultiCnpjWorkspace";
import { iniciarCheckoutAutomatico } from "./checkout";
import CertumAIAuditor from "./components/CertumAIAuditor";
import ExecutiveReport from "./components/ExecutiveReport";
import AuthScreen from "./components/AuthScreen";
import FloatingAIAssistant from "./components/FloatingAIAssistant";
import DashboardScreen from "./components/DashboardScreen";
import { supabase, isSupabaseConfigured } from "./supabaseClient";
import { normalizeOrganization, normalizeAuditEvent } from "./supabaseMapping";
import { cleanText, isValidCnpjFormat, validateXmlFile, MAX_BATCH_XML_FILES, MAX_BATCH_XML_BYTES } from "./security";

const navLinkStyle = {
  color: "var(--text-secondary)",
  textDecoration: "none",
  fontSize: "0.88rem",
  fontWeight: 600,
  transition: "color 0.15s ease",
};

const sliderHeaderStyle = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "baseline",
  fontSize: "0.83rem",
  fontWeight: 600,
  marginBottom: "0.35rem",
  color: "var(--text-main)",
};

const sliderHintStyle = {
  fontSize: "0.74rem",
  color: "var(--text-muted)",
  marginTop: "0.25rem",
  lineHeight: 1.35,
};

const PLANS = [
  {
    id: "EMPRESA_PRO",
    name: "Empresa Pro",
    price: "R$ 297",
    period: "/mês",
    subtitle: "Ideal para indústrias, distribuidoras, clínicas e comércios.",
    highlight: false,
    features: [
      "Até 5 CNPJs (matriz e filiais)",
      "Auditoria ilimitada de NF-e (.xml)",
      "Projeção 2026 × Virada 2027 × IVA Pleno",
      "Selo Gatekeeper 14/14 Regras + Hash SHA-256",
      "Oráculo IA Tributário (LC 214/2025 & LC 227/2026)",
      "Exportação CSV Auditável para ERP",
    ],
  },
  {
    id: "ESCRITORIO_CONTABIL",
    name: "Escritório Contábil",
    price: "R$ 797",
    period: "/mês",
    subtitle: "Canal multiplicador para auditar toda a carteira de clientes.",
    highlight: true,
    badge: "Para escritórios contábeis",
    features: [
      "Até 80 CNPJs de clientes no Workspace",
      "Histórico de auditorias + isolamento por conta (RLS)",
      "Laudos Executivos com parecer técnico e SHA-256",
      "Diagnóstico Simples Nacional (Por Dentro vs. Por Fora)",
      "Assistente tributário com base normativa",
      "Acesso ao Programa Parceiro (30% comissão recorrente)",
    ],
  },
  {
    id: "ENTERPRISE",
    name: "Enterprise",
    price: "R$ 1.897",
    period: "/mês",
    subtitle: "Para grandes grupos empresariais e redes contábeis.",
    highlight: false,
    features: [
      "CNPJs ilimitados no Workspace",
      "Auditoria em lote de alto volume",
      "Parâmetros customizados por filial e NCM",
      "Histórico permanente ilimitado no banco",
      "Onboarding dedicado para equipe fiscal",
      "Suporte prioritário especializado",
    ],
  },
];

export default function App() {
  const [sessionData, setSessionData] = useState(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [preselectedPlan, setPreselectedPlan] = useState("ESCRITORIO_CONTABIL");
  const [selectedCompany, setSelectedCompany] = useState(null);

  const [activeXmlText, setActiveXmlText] = useState(SAMPLE_XMLS[0].xml);
  const [activeSampleId, setActiveSampleId] = useState(SAMPLE_XMLS[0].id);
  const [sourceLabel, setSourceLabel] = useState(SAMPLE_XMLS[0].title);
  const [dragActive, setDragActive] = useState(false);
  const [parseError, setParseError] = useState("");
  const [roiClients, setRoiClients] = useState(50);
  const [roiPrice, setRoiPrice] = useState(1500);
  const [creditRatioPct, setCreditRatioPct] = useState(35);
  const [cmvRatioPct, setCmvRatioPct] = useState(52);
  const [opExRatioPct, setOpExRatioPct] = useState(20);
  const [digitalSharePct, setDigitalSharePct] = useState(85);

  const [auditBundle, setAuditBundle] = useState(null);

  // Estados do Passo 1 (Histórico)
  const [auditHistory, setAuditHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Estados do Checkout (Passo 2)
  const [checkoutPlan, setCheckoutPlan] = useState(null);
  const [pendingCheckoutPlan, setPendingCheckoutPlan] = useState(null);
  const [checkoutCnpj, setCheckoutCnpj] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("PIX");
  const [isProcessing, setIsProcessing] = useState(false);

  // ✅ Estados do Passo 3 (Upload em Lote)
  const [batchResults, setBatchResults] = useState([]);
  const [isProcessingBatch, setIsProcessingBatch] = useState(false);

  // ✅ Estados do Passo 3.5 (Dashboard Multi-Tenant)
  const [viewMode, setViewMode] = useState("simulator");

  const pipelineRequestIdRef = useRef(0);

  // Derivados
  const currentOrgId = sessionData?.organization?.id || null;
  const currentUserId = sessionData?.user?.id || null;
  const selectedCnpj = selectedCompany?.cnpj || null;

  // Pipeline de Auditoria (Individual)
  useEffect(() => {
    let active = true;
    const requestId = ++pipelineRequestIdRef.current;

    async function run() {
      try {
        const parsed = parseNFeXML(activeXmlText, sourceLabel);

        const regimeForEngine =
          selectedCompany?.tax_regime === "SIMPLES" ||
          parsed.emitter?.crt === "1"
            ? "SIMPLES"
            : "NORMAL";

        const taxes = calculateReformTaxes(parsed, {
          inputCreditRatio: creditRatioPct / 100,
          companyRegime: regimeForEngine,
        });

        const finance = simulatePricingAndCashflow(parsed, taxes, {
          cmvRatio: cmvRatioPct / 100,
          operatingExpenseRatio: opExRatioPct / 100,
          digitalPaymentShare: digitalSharePct / 100,
          companyRegime: regimeForEngine,
        });

        const gatekeeper = await runZeroErrorGatekeeper(parsed, taxes, finance);

        if (!active || requestId !== pipelineRequestIdRef.current) return;
        setAuditBundle({ parsed, taxes, finance, gatekeeper });

        if (
          currentUserId &&
          currentOrgId &&
          gatekeeper.isCertified &&
          selectedCnpj &&
          supabase
        ) {
          const newEvent = {
            id: crypto.randomUUID ? crypto.randomUUID() : `temp-${Date.now()}`,
            user_id: currentUserId,
            org_id: currentOrgId,
            action: "AUDITORIA_NFE",
            integrity_hash: gatekeeper.signatureHash,
            user_email: sessionData?.user?.email || null,
            details: {
              chave_nfe: parsed.accessKey,
              regras_validadas: gatekeeper.passedCount || 14,
              nfe_number: parsed.ide?.nNF,
              emitente: parsed.emitter.name,
              carga_atual: taxes.summary.totalCurrentTaxCents,
              carga_futura: taxes.summary.totalFullNetTaxCents,
              preco_sugerido: finance.pricing.suggestedTotalPriceCents,
              company_cnpj: selectedCnpj,
            },
          };

          setAuditHistory((prev) => [normalizeAuditEvent(newEvent), ...prev]);

          try {
            await supabase.from("audit_trail_events").insert([newEvent]);
          } catch (dbErr) {
            console.warn("Erro ao registrar na trilha imutável:", dbErr);
            setAuditHistory((prev) =>
              prev.filter((item) => item.id !== newEvent.id),
            );
          }
        }
      } catch (err) {
        if (!active || requestId !== pipelineRequestIdRef.current) return;
        setParseError(err.message || "Erro ao processar arquivo XML.");
      }
    }

    run();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeXmlText,
    sourceLabel,
    selectedCompany,
    creditRatioPct,
    cmvRatioPct,
    opExRatioPct,
    digitalSharePct,
    currentUserId,
    currentOrgId,
  ]);

  // Auth Supabase
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    let active = true;

    (async () => {
      const { data } = await supabase.auth.getSession();
      if (!active) return;
      if (data?.session?.user) {
        const user = data.session.user;
        const { data: org } = await supabase
          .from("tax_organizations")
          .select("*")
          .eq("owner_id", user.id)
          .limit(1)
          .single();
        if (active)
          setSessionData({
            user,
            organization: normalizeOrganization(org) || { id: null, name: user.email },
          });
      }
    })();

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      if (!session?.user) {
        setSessionData(null);
        setViewMode("simulator");
        return;
      }
      supabase
        .from("tax_organizations")
        .select("*")
        .eq("owner_id", session.user.id)
        .limit(1)
        .maybeSingle()
        .then(({ data: org }) => {
          if (active)
            setSessionData({
              user: session.user,
              organization: normalizeOrganization(org) || { id: null, name: session.user.email },
            });
        });
    });

    return () => {
      active = false;
      sub?.subscription?.unsubscribe?.();
    };
  }, []);

  // ✅ Auto-switch para Dashboard quando o usuário tem CNPJs cadastrados
  useEffect(() => {
    const orgId = sessionData?.organization?.id;
    if (!orgId || !isSupabaseConfigured || !supabase) return;

    let active = true;

    (async () => {
      try {
        const { data } = await supabase
          .from("company_cnpjs")
          .select("id")
          .eq("org_id", orgId)
          .limit(1);

        if (active && Array.isArray(data) && data.length > 0) {
          setViewMode("dashboard");
        }
      } catch (err) {
        console.warn("Erro ao verificar CNPJs:", err);
      }
    })();

    return () => {
      active = false;
    };
  }, [sessionData]);

  // Função de busca de histórico
  async function loadHistoryForCompany(cnpjToLoad) {
    if (!isSupabaseConfigured || !supabase || !currentUserId || !cnpjToLoad) {
      setAuditHistory([]);
      return;
    }
    setLoadingHistory(true);
    try {
      const { data, error } = await supabase
        .from("audit_trail_events")
        .select("*")
        .eq("user_id", currentUserId)
        .order("created_at", { ascending: false })
        .limit(20);

      if (!error && data) {
        const filtered = data.map(normalizeAuditEvent).filter(
          (event) =>
            event.metadados && event.metadados.company_cnpj === cnpjToLoad,
        );
        setAuditHistory(filtered);
      }
    } catch (err) {
      console.warn("Erro ao buscar histórico:", err);
    } finally {
      setLoadingHistory(false);
    }
  }

  function handleCompanyChange(company) {
    setSelectedCompany(company);
    if (company && typeof company.default_credit_ratio === "number") {
      setCreditRatioPct(Math.round(company.default_credit_ratio * 100));
    }
    loadHistoryForCompany(company?.cnpj);
  }

  function handleSelectSample(sample) {
    setParseError("");
    setActiveSampleId(sample.id);
    setSourceLabel(sample.title);
    setActiveXmlText(sample.xml);
  }

  function handleFileUpload(file) {
    if (!file) return;
    setParseError("");
    const fileError = validateXmlFile(file);
    if (fileError) {
      setParseError(fileError);
      return;
    }
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result;
      if (typeof content === "string") {
        setActiveSampleId("custom-upload");
        setSourceLabel(`Arquivo Real: ${cleanText(file.name, 160)}`);
        setActiveXmlText(content);
      } else {
        setParseError("Não foi possível ler o conteúdo do arquivo.");
      }
    };
    reader.onerror = () =>
      setParseError("Falha ao ler o arquivo. Tente novamente.");
    reader.readAsText(file, "UTF-8");
  }

  // ✅ PASSO 3: UPLOAD EM LOTE
  async function handleBatchUpload(files) {
    if (!files || files.length === 0) return;
    setIsProcessingBatch(true);
    setParseError("");

    const results = [];
    const filesArray = Array.from(files).slice(0, MAX_BATCH_XML_FILES);
    let totalBytes = 0;

    for (const file of filesArray) {
      const fileError = validateXmlFile(file);
      if (fileError) {
        results.push({ fileName: cleanText(file.name, 160), error: fileError, status: "ERRO" });
        continue;
      }
      totalBytes += file.size;
      if (totalBytes > MAX_BATCH_XML_BYTES) {
        results.push({ fileName: cleanText(file.name, 160), error: "Lote muito grande. O limite é 50 MB por envio.", status: "ERRO" });
        continue;
      }

      try {
        const text = await file.text();
        const parsed = parseNFeXML(text, cleanText(file.name, 160));

        const regimeForEngine =
          selectedCompany?.tax_regime === "SIMPLES" ||
          parsed.emitter?.crt === "1"
            ? "SIMPLES"
            : "NORMAL";

        const taxes = calculateReformTaxes(parsed, {
          inputCreditRatio: creditRatioPct / 100,
          companyRegime: regimeForEngine,
        });

        const finance = simulatePricingAndCashflow(parsed, taxes, {
          cmvRatio: cmvRatioPct / 100,
          operatingExpenseRatio: opExRatioPct / 100,
          digitalPaymentShare: digitalSharePct / 100,
          companyRegime: regimeForEngine,
        });

        results.push({
          fileName: cleanText(file.name, 160),
          parsed,
          taxes,
          finance,
          rawXml: text,
          status: "OK",
        });
      } catch (err) {
        results.push({
          fileName: cleanText(file.name, 160),
          error: cleanText(err.message, 300),
          status: "ERRO",
        });
      }
    }

    setBatchResults(results);
    setIsProcessingBatch(false);
  }

  function openTrialModal(planId = "ESCRITORIO_CONTABIL") {
    setPreselectedPlan(planId);
    setAuthModalOpen(true);
  }

  // ==========================================
  // PASSO 2: CHECKOUT MERCADO PAGO
  // ==========================================

  function openCheckout(plan) {
    if (!sessionData) {
      setPendingCheckoutPlan(plan);
      setPreselectedPlan(plan.id);
      setAuthModalOpen(true);
      return;
    }
    setCheckoutPlan(plan);
    setCheckoutCnpj(selectedCompany && !String(selectedCompany.id).startsWith("demo-") && !String(selectedCompany.id).startsWith("local-") ? selectedCompany.cnpj : "");
    setPaymentMethod("PIX");
    setIsProcessing(false);
  }

  const formatCnpjMask = (value) => {
    const digits = value.replace(/\D/g, "").slice(0, 14);
    return digits
      .replace(/^(\d{2})(\d)/, "$1.$2")
      .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
      .replace(/\.(\d{3})(\d)/, ".$1/$2")
      .replace(/(\d{4})(\d)/, "$1-$2");
  };

  async function processPayment(e) {
    e.preventDefault();
    if (!isValidCnpjFormat(checkoutCnpj)) {
      alert("Por favor, insira um CNPJ válido com 14 dígitos.");
      return;
    }

    setIsProcessing(true);

    try {
      const r = await iniciarCheckoutAutomatico(checkoutPlan.id);
      if (r === "fallback") throw new Error("Checkout ainda não configurado. Fale com a equipe para ativar o plano.");
      if (r === "login") throw new Error("Faça login para assinar o plano.");
    } catch (err) {
      console.error(err);
      alert("Erro ao iniciar o pagamento: " + err.message);
    } finally {
      setIsProcessing(false);
    }
  }

  async function handleLogout() {
    try {
      if (isSupabaseConfigured && supabase) await supabase.auth.signOut();
    } catch (err) {
      console.warn("[App] Falha ao encerrar sessão:", err);
    } finally {
      setSessionData(null);
      setPendingCheckoutPlan(null);
      setBatchResults([]);
      setViewMode("simulator");
    }
  }

  const summary = auditBundle?.taxes?.summary;
  const profit = auditBundle?.finance?.profitability;
  const cashflow = auditBundle?.finance?.cashflow;
  const pricing = auditBundle?.finance?.pricing;
  const gatekeeper = auditBundle?.gatekeeper;

  // ✅ Cálculos do Lote
  const batchTotalFaturamento = batchResults.reduce(
    (acc, curr) => acc + (curr.parsed?.totals?.vNFDeclaredCents || 0),
    0,
  );
  const batchTotalTaxAtual = batchResults.reduce(
    (acc, curr) => acc + (curr.taxes?.summary?.totalCurrentTaxCents || 0),
    0,
  );
  const batchTotalTaxFuturo = batchResults.reduce(
    (acc, curr) => acc + (curr.taxes?.summary?.totalFullNetTaxCents || 0),
    0,
  );

  return (
    <div
      style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}
    >
      {/* HEADER */}
      <header
        style={{
          background: "rgba(255, 255, 255, 0.94)",
          backdropFilter: "blur(8px)",
          borderBottom: "1px solid var(--border-light)",
          position: "sticky",
          top: 0,
          zIndex: 100,
        }}
      >
        <div
          className="container"
          style={{
            minHeight: "68px",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "1rem",
            paddingTop: "0.5rem",
            paddingBottom: "0.5rem",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
            <div
              style={{
                width: "36px",
                height: "36px",
                borderRadius: "8px",
                background: "var(--bg-dark)",
                color: "#38bdf8",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <ShieldCheck size={22} aria-hidden="true" />
            </div>
            <div>
              <span
                style={{
                  fontWeight: 800,
                  fontSize: "1.15rem",
                  letterSpacing: "-0.02em",
                }}
              >
                CERTUM <span style={{ color: "var(--accent)" }}>FISCAL</span>
              </span>
              <div
                style={{
                  fontSize: "0.7rem",
                  color: "var(--text-muted)",
                  fontWeight: 600,
                }}
              >
                EC 132/2023 • LC 214/2025 • LC 227/2026
              </div>
            </div>
          </div>

          <nav
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: "1.25rem",
            }}
          >
            <a href="#auditor-xml" style={navLinkStyle}>
              Raio-X XML
            </a>
            <a href="#auditoria-lote" style={navLinkStyle}>
              Auditoria em Lote
            </a>
            <a href="#workspace-cnpj" style={navLinkStyle}>
              Multi-CNPJ
            </a>
            <a href="#oraculo-ia" style={navLinkStyle}>
              Oráculo IA
            </a>
            <a href="#planos" style={navLinkStyle}>
              Planos B2B
            </a>

            {sessionData ? (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.65rem",
                }}
              >
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() =>
                    setViewMode(
                      viewMode === "dashboard" ? "simulator" : "dashboard",
                    )
                  }
                  style={{ padding: "0.45rem 0.85rem" }}
                >
                  {viewMode === "dashboard" ? "Simulador" : "Dashboard"}
                </button>
                <span className="badge badge-success">
                  <Building2 size={13} aria-hidden="true" />{" "}
                  {sessionData.organization?.corporate_name ||
                    sessionData.organization?.name ||
                    sessionData.user?.email}
                  {sessionData.organization?.plan_tier ? ` • ${sessionData.organization.plan_tier}` : ""}
                  {sessionData.organization?.subscription_status ? ` • ${sessionData.organization.subscription_status}` : " • Trial 7 dias"}
                </span>
                <button type="button" className="btn btn-outline" onClick={() => openCheckout(PLANS[0])} style={{ padding: "0.45rem 0.85rem" }}>Assinar Empresa Pro — R$ 297/mês</button>
                <button type="button" className="btn btn-primary" onClick={() => openCheckout(PLANS[1])} style={{ padding: "0.45rem 0.85rem" }}>Assinar Escritório Contábil — R$ 797/mês</button>
                <button type="button" className="btn btn-outline" onClick={() => openCheckout(PLANS[2])} style={{ padding: "0.45rem 0.85rem" }}>Assinar Enterprise — R$ 1.897/mês</button>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={handleLogout}
                  style={{ padding: "0.45rem 0.85rem" }}
                >
                  <LogOut size={15} aria-hidden="true" /> Sair
                </button>
              </div>
            ) : (
              <div
                style={{ display: "flex", alignItems: "center", gap: "1rem" }}
              >
                <div
                  style={{
                    display: "flex",
                    gap: "0.5rem",
                    alignItems: "center",
                    fontSize: "0.75rem",
                    fontWeight: 600,
                    color: "var(--text-muted)",
                  }}
                >
                  <ShieldCheck size={14} /> LGPD
                  <Building2 size={14} /> Simulação orientativa
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => openTrialModal("ESCRITORIO_CONTABIL")}
                >
                  Testar 7 Dias Grátis{" "}
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              </div>
            )}
          </nav>
        </div>
      </header>

      {/* HERO */}
      <section
        style={{
          background: "linear-gradient(180deg, #0f172a 0%, #1e293b 100%)",
          color: "#ffffff",
          padding: "3.5rem 0 4rem",
        }}
      >
        <div className="container">
          <div style={{ maxWidth: "840px" }}>
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "0.5rem",
                marginBottom: "1rem",
              }}
            >
              <span
                style={{
                  background: "rgba(56, 189, 248, 0.16)",
                  color: "#38bdf8",
                  padding: "0.3rem 0.75rem",
                  borderRadius: "999px",
                  fontSize: "0.78rem",
                  fontWeight: 700,
                }}
              >
                AUDITORIA INSTITUCIONAL • HOJE (2026) × VIRADA DE 2027 × PLENO
              </span>
              <span
                style={{
                  background: "rgba(16, 185, 129, 0.16)",
                  color: "#34d399",
                  padding: "0.3rem 0.75rem",
                  borderRadius: "999px",
                  fontSize: "0.78rem",
                  fontWeight: 700,
                }}
              >
                GATEKEEPER 14/14 REGRAS + SHA-256
              </span>
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.5rem",
                marginBottom: "1.5rem",
                color: "#34d399",
                fontWeight: 600,
                fontSize: "0.9rem",
              }}
            >
              <span
                style={{
                  display: "inline-block",
                  width: 8,
                  height: 8,
                  borderRadius: "50%",
                  background: "#34d399",
                  animation: "pulse 1.5s infinite",
                }}
              />
              Demonstração com NF-e de exemplo ou XML da sua empresa
            </div>

            <h1
              style={{
                fontSize: "clamp(1.85rem, 4vw, 2.85rem)",
                fontWeight: 800,
                lineHeight: 1.15,
                letterSpacing: "-0.025em",
                marginBottom: "1.1rem",
              }}
            >
              Descubra em 3 segundos o impacto da Reforma Tributária em 2026, na
              Virada de 2027 e no Regime Pleno.
            </h1>
            <p
              style={{
                fontSize: "1.02rem",
                color: "rgba(255,255,255,0.82)",
                lineHeight: 1.6,
                marginBottom: "1.5rem",
              }}
            >
              Arraste uma NF-e real (.xml) e receba uma simulação detalhada
              em centavos inteiros: extinção de PIS/COFINS e entrada da CBS
              cheia (8,8%) em 2027, retenção do Split Payment e o Novo Preço de
              Venda Sugerido item a item.
            </p>
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "0.85rem",
                alignItems: "center",
              }}
            >
              <a
                href="#auditor-xml"
                className="btn btn-primary"
                style={{ padding: "0.85rem 1.5rem", fontSize: "0.98rem" }}
              >
                Fazer Raio-X Gratuito de XML Agora{" "}
                <ArrowRight size={16} aria-hidden="true" />
              </a>
              <button
                type="button"
                className="btn btn-outline"
                style={{
                  background: "rgba(255, 255, 255, 0.08)",
                  color: "#ffffff",
                  borderColor: "rgba(255,255,255,0.22)",
                  padding: "0.85rem 1.5rem",
                }}
                onClick={() => openTrialModal("ESCRITORIO_CONTABIL")}
              >
                Sou Escritório Contábil (Até 80 CNPJs)
              </button>
              <span
                style={{
                  fontSize: "0.75rem",
                  color: "#64748b",
                  fontWeight: 600,
                  display: "flex",
                  alignItems: "center",
                  gap: "0.3rem",
                  marginLeft: "0.5rem",
                }}
              >
                <ShieldCheck size={14} /> Conformidade LC 214/2025
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* MAIN */}
      <main
        className="container"
        style={{ paddingTop: "2.25rem", paddingBottom: "4rem", flex: 1 }}
      >
        {viewMode === "dashboard" && sessionData ? (
          <DashboardScreen
            sessionData={sessionData}
            organizationId={currentOrgId}
            onNewAudit={() => setViewMode("simulator")}
          />
        ) : (
          <>
            {/* 1. RAIO-X XML */}
            <section id="auditor-xml">
              <div className="card" style={{ marginBottom: "1.5rem" }}>
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "1rem",
                    marginBottom: "1.25rem",
                  }}
                >
                  <div>
                    <h2 style={{ fontSize: "1.25rem", fontWeight: 800 }}>
                      1. Raio-X Determinístico de NF-e (.xml)
                    </h2>
                    <p
                      style={{
                        fontSize: "0.85rem",
                        color: "var(--text-secondary)",
                        marginTop: "0.25rem",
                      }}
                    >
                      Cálculo em centavos inteiros no navegador nesta simulação. Valide o resultado com seu contador antes de decidir.
                    </p>
                  </div>
                  {gatekeeper && (
                    <span
                      className={
                        gatekeeper.isCertified
                          ? "badge badge-success"
                          : "badge badge-warning"
                      }
                    >
                      <Check size={12} aria-hidden="true" /> Gatekeeper:{" "}
                      {gatekeeper.badgeText}
                    </span>
                  )}
                </div>

                <label
                  htmlFor="xml-upload"
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    const file = e.dataTransfer.files?.[0];
                    handleFileUpload(file);
                  }}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    textAlign: "center",
                    padding: "1.75rem 1rem",
                    borderRadius: "var(--radius-md)",
                    border: dragActive
                      ? "2px dashed var(--accent)"
                      : "2px dashed var(--border-medium)",
                    background: dragActive
                      ? "var(--accent-soft)"
                      : "var(--bg-subtle)",
                    cursor: "pointer",
                    transition: "var(--transition)",
                    marginBottom: "1.25rem",
                  }}
                >
                  <Upload size={28} color="var(--accent)" aria-hidden="true" />
                  <div
                    style={{
                      fontSize: "0.95rem",
                      fontWeight: 700,
                      color: "var(--text-main)",
                      marginTop: "0.5rem",
                    }}
                  >
                    Arraste seu arquivo .xml aqui ou clique para selecionar
                  </div>
                  <div
                    style={{
                      fontSize: "0.8rem",
                      color: "var(--text-secondary)",
                      marginTop: "0.25rem",
                    }}
                  >
                    Nota Fiscal Eletrônica (NF-e) — SEFAZ
                  </div>
                  <input
                    id="xml-upload"
                    name="xml-upload"
                    type="file"
                    accept=".xml,application/xml,text/xml"
                    style={{ display: "none" }}
                    onChange={(e) => handleFileUpload(e.target.files?.[0])}
                  />
                </label>

                <div
                  style={{
                    fontSize: "0.8rem",
                    fontWeight: 700,
                    color: "var(--text-secondary)",
                    marginBottom: "0.55rem",
                  }}
                >
                  OU TESTE INSTANTANEAMENTE COM UMA NF-e REAL DE DEMONSTRAÇÃO:
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                    gap: "0.75rem",
                  }}
                >
                  {SAMPLE_XMLS.map((sample) => {
                    const isCurrent = activeSampleId === sample.id;
                    return (
                      <button
                        key={sample.id}
                        type="button"
                        onClick={() => handleSelectSample(sample)}
                        style={{
                          textAlign: "left",
                          padding: "0.85rem 1rem",
                          borderRadius: "var(--radius-sm)",
                          border: isCurrent
                            ? "2px solid var(--accent)"
                            : "1px solid var(--border-light)",
                          background: isCurrent
                            ? "var(--accent-soft)"
                            : "#ffffff",
                          cursor: "pointer",
                          transition: "var(--transition)",
                          fontFamily: "inherit",
                        }}
                      >
                        <span
                          className="badge badge-info"
                          style={{ marginBottom: "0.4rem" }}
                        >
                          {sample.badge}
                        </span>
                        <div
                          style={{
                            fontWeight: 700,
                            fontSize: "0.86rem",
                            color: "var(--text-main)",
                          }}
                        >
                          {sample.title}
                        </div>
                        <div
                          style={{
                            fontSize: "0.78rem",
                            color: "var(--text-secondary)",
                            marginTop: "0.2rem",
                          }}
                        >
                          {sample.description}
                        </div>
                      </button>
                    );
                  })}
                </div>
                {parseError && (
                  <div
                    role="alert"
                    style={{
                      marginTop: "1rem",
                      padding: "0.85rem 1rem",
                      borderRadius: "var(--radius-sm)",
                      background: "var(--danger-soft)",
                      color: "var(--danger)",
                      display: "flex",
                      alignItems: "center",
                      gap: "0.5rem",
                      fontSize: "0.88rem",
                      fontWeight: 600,
                    }}
                  >
                    <AlertCircle size={16} aria-hidden="true" /> {parseError}
                  </div>
                )}
              </div>
            </section>

            {/* ✅ 1.5. AUDITORIA EM LOTE (PASSO 3) */}
            <section id="auditoria-lote">
              <div
                className="card"
                style={{
                  marginBottom: "1.5rem",
                  border: "1px solid var(--accent)",
                  background: "rgba(37, 99, 235, 0.02)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "1rem",
                    marginBottom: "1.25rem",
                  }}
                >
                  <div>
                    <h2
                      style={{
                        fontSize: "1.25rem",
                        fontWeight: 800,
                        color: "var(--accent)",
                        display: "flex",
                        alignItems: "center",
                        gap: "0.5rem",
                      }}
                    >
                      <Files size={20} /> 2. Auditoria em Lote (Enterprise)
                    </h2>
                    <p
                      style={{
                        fontSize: "0.85rem",
                        color: "var(--text-secondary)",
                        marginTop: "0.25rem",
                      }}
                    >
                      Arraste dezenas de arquivos .xml de uma vez para calcular
                      o impacto total da carteira.
                    </p>
                  </div>
                  <span className="badge badge-warning">
                    Diferencial Plano Enterprise
                  </span>
                </div>

                <label
                  htmlFor="batch-upload"
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    textAlign: "center",
                    padding: "2rem 1rem",
                    borderRadius: "var(--radius-md)",
                    border: "2px dashed var(--accent)",
                    background: "#ffffff",
                    cursor: "pointer",
                    transition: "var(--transition)",
                    marginBottom: "1.25rem",
                  }}
                >
                  {isProcessingBatch ? (
                    <Loader2
                      size={32}
                      className="animate-spin"
                      color="var(--accent)"
                    />
                  ) : (
                    <Files size={32} color="var(--accent)" aria-hidden="true" />
                  )}
                  <div
                    style={{
                      fontSize: "1rem",
                      fontWeight: 700,
                      color: "var(--text-main)",
                      marginTop: "0.5rem",
                    }}
                  >
                    {isProcessingBatch
                      ? "Processando múltiplos arquivos..."
                      : "Arraste uma pasta ou selecione vários arquivos .xml"}
                  </div>
                  <div
                    style={{
                      fontSize: "0.8rem",
                      color: "var(--text-secondary)",
                      marginTop: "0.25rem",
                    }}
                  >
                    O sistema vai somar o faturamento e os impostos de toda a
                    carteira de clientes.
                  </div>
                  <input
                    id="batch-upload"
                    name="batch-upload"
                    type="file"
                    multiple
                    accept=".xml,application/xml,text/xml"
                    style={{ display: "none" }}
                    onChange={(e) => handleBatchUpload(e.target.files)}
                  />
                </label>

                {batchResults.length > 0 && (
                  <div style={{ marginTop: "2rem" }}>
                    <h3
                      style={{
                        fontSize: "1.1rem",
                        fontWeight: 800,
                        marginBottom: "1rem",
                      }}
                    >
                      Resumo da Carteira ({batchResults.length} arquivos)
                    </h3>

                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns:
                          "repeat(auto-fit, minmax(200px, 1fr))",
                        gap: "1rem",
                        marginBottom: "1.5rem",
                      }}
                    >
                      <div
                        style={{
                          background: "#f8fafc",
                          padding: "1rem",
                          borderRadius: "8px",
                          border: "1px solid #e2e8f0",
                        }}
                      >
                        <div
                          style={{
                            fontSize: "0.75rem",
                            fontWeight: 700,
                            color: "var(--text-muted)",
                            textTransform: "uppercase",
                          }}
                        >
                          Faturamento Total
                        </div>
                        <div
                          style={{
                            fontSize: "1.25rem",
                            fontWeight: 800,
                            color: "var(--text-main)",
                            marginTop: "0.25rem",
                          }}
                        >
                          {formatBRLFromCents(batchTotalFaturamento)}
                        </div>
                      </div>
                      <div
                        style={{
                          background: "#f8fafc",
                          padding: "1rem",
                          borderRadius: "8px",
                          border: "1px solid #e2e8f0",
                        }}
                      >
                        <div
                          style={{
                            fontSize: "0.75rem",
                            fontWeight: 700,
                            color: "var(--text-muted)",
                            textTransform: "uppercase",
                          }}
                        >
                          Imposto Atual (Hoje)
                        </div>
                        <div
                          style={{
                            fontSize: "1.25rem",
                            fontWeight: 800,
                            color: "var(--warning)",
                            marginTop: "0.25rem",
                          }}
                        >
                          {formatBRLFromCents(batchTotalTaxAtual)}
                        </div>
                      </div>
                      <div
                        style={{
                          background: "#f8fafc",
                          padding: "1rem",
                          borderRadius: "8px",
                          border: "1px solid #e2e8f0",
                        }}
                      >
                        <div
                          style={{
                            fontSize: "0.75rem",
                            fontWeight: 700,
                            color: "var(--text-muted)",
                            textTransform: "uppercase",
                          }}
                        >
                          Projeção Futura (Reforma)
                        </div>
                        <div
                          style={{
                            fontSize: "1.25rem",
                            fontWeight: 800,
                            color: "var(--danger)",
                            marginTop: "0.25rem",
                          }}
                        >
                          {formatBRLFromCents(batchTotalTaxFuturo)}
                        </div>
                      </div>
                    </div>

                    <div
                      style={{
                        overflowX: "auto",
                        borderRadius: "8px",
                        border: "1px solid var(--border-light)",
                      }}
                    >
                      <table
                        style={{
                          width: "100%",
                          borderCollapse: "collapse",
                          fontSize: "0.85rem",
                          background: "#fff",
                        }}
                      >
                        <thead>
                          <tr
                            style={{
                              borderBottom: "1px solid var(--border-light)",
                              textAlign: "left",
                              color: "var(--text-secondary)",
                              background: "#f8fafc",
                            }}
                          >
                            <th
                              style={{
                                padding: "0.75rem 1rem",
                                fontWeight: 600,
                              }}
                            >
                              Arquivo / NF-e
                            </th>
                            <th
                              style={{
                                padding: "0.75rem 1rem",
                                fontWeight: 600,
                              }}
                            >
                              Emitente
                            </th>
                            <th
                              style={{
                                padding: "0.75rem 1rem",
                                fontWeight: 600,
                              }}
                            >
                              Valor (R$)
                            </th>
                            <th
                              style={{
                                padding: "0.75rem 1rem",
                                fontWeight: 600,
                              }}
                            >
                              Carga Atual
                            </th>
                            <th
                              style={{
                                padding: "0.75rem 1rem",
                                fontWeight: 600,
                              }}
                            >
                              Ação
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {batchResults.map((res, index) => (
                            <tr
                              key={index}
                              style={{ borderBottom: "1px solid #f1f5f9" }}
                            >
                              <td style={{ padding: "0.75rem 1rem" }}>
                                <div
                                  style={{
                                    fontWeight: 600,
                                    color: "var(--text-main)",
                                  }}
                                >
                                  {res.fileName}
                                </div>
                                {res.parsed && (
                                  <div
                                    style={{
                                      fontSize: "0.75rem",
                                      color: "var(--text-muted)",
                                    }}
                                  >
                                    NF-e #{res.parsed.ide.nNF}
                                  </div>
                                )}
                              </td>
                              <td style={{ padding: "0.75rem 1rem" }}>
                                {res.parsed ? (
                                  res.parsed.emitter.name
                                ) : (
                                  <span style={{ color: "var(--danger)" }}>
                                    {res.error}
                                  </span>
                                )}
                              </td>
                              <td
                                style={{
                                  padding: "0.75rem 1rem",
                                  fontWeight: 600,
                                }}
                              >
                                {res.parsed
                                  ? formatBRLFromCents(
                                      res.parsed.totals.vNFDeclaredCents,
                                    )
                                  : "-"}
                              </td>
                              <td
                                style={{
                                  padding: "0.75rem 1rem",
                                  color: "var(--warning)",
                                  fontWeight: 600,
                                }}
                              >
                                {res.taxes
                                  ? formatBRLFromCents(
                                      res.taxes.summary.totalCurrentTaxCents,
                                    )
                                  : "-"}
                              </td>
                              <td style={{ padding: "0.75rem 1rem" }}>
                                {res.parsed && (
                                  <button
                                    onClick={() => {
                                      if (res.rawXml) {
                                        setActiveXmlText(res.rawXml);
                                      }
                                      setSourceLabel(`Lote: ${res.fileName}`);
                                      setActiveSampleId("batch-upload");
                                      window.scrollTo({
                                        top: 0,
                                        behavior: "smooth",
                                      });
                                    }}
                                    style={{
                                      background: "transparent",
                                      border: "none",
                                      color: "var(--accent)",
                                      fontWeight: 600,
                                      cursor: "pointer",
                                      display: "flex",
                                      alignItems: "center",
                                      gap: "0.25rem",
                                    }}
                                  >
                                    <FileText size={14} /> Ver
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* 2. SLIDERS */}
            <section>
              <div className="card" style={{ marginBottom: "1.5rem" }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.5rem",
                    marginBottom: "1rem",
                  }}
                >
                  <Sliders size={18} color="var(--accent)" aria-hidden="true" />
                  <h3 style={{ fontSize: "1.02rem", fontWeight: 700 }}>
                    Parâmetros Financeiros & Operacionais (Calibragem em Tempo
                    Real)
                  </h3>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                    gap: "1.25rem",
                  }}
                >
                  <div>
                    <div style={sliderHeaderStyle}>
                      <span>Crédito Financeiro Insumos</span>
                      <span>{creditRatioPct}%</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="80"
                      value={creditRatioPct}
                      onChange={(e) =>
                        setCreditRatioPct(Number(e.target.value))
                      }
                      style={{ width: "100%" }}
                    />
                    <div style={sliderHintStyle}>
                      % de compras/despesas com crédito IBS/CBS
                    </div>
                  </div>
                  <div>
                    <div style={sliderHeaderStyle}>
                      <span>Custo Mercadoria / Insumo (CMV)</span>
                      <span>{cmvRatioPct}%</span>
                    </div>
                    <input
                      type="range"
                      min="15"
                      max="85"
                      value={cmvRatioPct}
                      onChange={(e) => setCmvRatioPct(Number(e.target.value))}
                      style={{ width: "100%" }}
                    />
                    <div style={sliderHintStyle}>
                      Custo direto sobre o faturamento
                    </div>
                  </div>
                  <div>
                    <div style={sliderHeaderStyle}>
                      <span>Despesas Fixas & Folha</span>
                      <span>{opExRatioPct}%</span>
                    </div>
                    <input
                      type="range"
                      min="5"
                      max="50"
                      value={opExRatioPct}
                      onChange={(e) => setOpExRatioPct(Number(e.target.value))}
                      style={{ width: "100%" }}
                    />
                    <div style={sliderHintStyle}>
                      Estrutura operacional da empresa
                    </div>
                  </div>
                  <div>
                    <div style={sliderHeaderStyle}>
                      <span>Vendas via Pix / Cartão / Boleto</span>
                      <span>{digitalSharePct}%</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={digitalSharePct}
                      onChange={(e) =>
                        setDigitalSharePct(Number(e.target.value))
                      }
                      style={{ width: "100%" }}
                    />
                    <div style={sliderHintStyle}>
                      Parcela retida no Split Payment
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* 3. CARDS EXECUTIVOS */}
            {summary && profit && cashflow && pricing && (
              <section>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))",
                    gap: "1rem",
                    marginBottom: "1.5rem",
                  }}
                >
                  <div className="card">
                    <div
                      style={{
                        fontSize: "0.78rem",
                        fontWeight: 700,
                        color: "var(--text-muted)",
                        textTransform: "uppercase",
                      }}
                    >
                      Carga Tributária (Cronograma)
                    </div>
                    <div
                      style={{
                        fontSize: "1.45rem",
                        fontWeight: 800,
                        marginTop: "0.35rem",
                        color: "var(--text-main)",
                      }}
                    >
                      {formatBRLFromCents(summary.totalFullNetTaxCents)}{" "}
                      <span style={{ fontSize: "0.78rem", fontWeight: 600 }}>
                        (Pleno)
                      </span>
                    </div>
                    <div
                      style={{
                        fontSize: "0.82rem",
                        color: "var(--warning)",
                        fontWeight: 700,
                        marginTop: "0.3rem",
                      }}
                    >
                      Virada 2027 estimada (CBS 8,8% + IBS 0,1%, líquida de créditos):{" "}
                      {formatBRLFromCents(summary.total2027NetTaxCents)}
                    </div>
                    <div
                      style={{
                        fontSize: "0.8rem",
                        color: "var(--text-secondary)",
                        marginTop: "0.2rem",
                      }}
                    >
                      Hoje (2026):{" "}
                      {formatBRLFromCents(summary.totalCurrentTaxCents)} (
                      {(summary.currentOverallRate * 100).toFixed(2)}%)
                    </div>
                  </div>
                  <div className="card">
                    <div
                      style={{
                        fontSize: "0.78rem",
                        fontWeight: 700,
                        color: "var(--text-muted)",
                        textTransform: "uppercase",
                      }}
                    >
                      Margem Líquida (Sem Reajuste)
                    </div>
                    <div
                      style={{
                        fontSize: "1.55rem",
                        fontWeight: 800,
                        marginTop: "0.35rem",
                        color:
                          profit.marginErosionPoints < 0
                            ? "var(--danger)"
                            : "var(--success)",
                      }}
                    >
                      {(profit.postReformNetMargin * 100).toFixed(2)}%
                    </div>
                    <div
                      style={{
                        fontSize: "0.82rem",
                        color: "var(--text-secondary)",
                        marginTop: "0.35rem",
                      }}
                    >
                      Margem Atual: {(profit.currentNetMargin * 100).toFixed(2)}
                      %
                    </div>
                    <div
                      style={{
                        fontSize: "0.8rem",
                        fontWeight: 600,
                        marginTop: "0.2rem",
                        color:
                          profit.marginErosionPoints < 0
                            ? "var(--danger)"
                            : "var(--success)",
                      }}
                    >
                      Variação:{" "}
                      {profit.marginErosionPoints >= 0
                        ? `+${profit.marginErosionPoints.toFixed(2)}`
                        : profit.marginErosionPoints.toFixed(2)}{" "}
                      p.p.
                    </div>
                  </div>
                  <div className="card">
                    <div
                      style={{
                        fontSize: "0.78rem",
                        fontWeight: 700,
                        color: "var(--text-muted)",
                        textTransform: "uppercase",
                      }}
                    >
                      Retenção Split Payment
                    </div>
                    <div
                      style={{
                        fontSize: "1.55rem",
                        fontWeight: 800,
                        marginTop: "0.35rem",
                        color: "var(--warning)",
                      }}
                    >
                      {formatBRLFromCents(cashflow.splitRetentionCents)}
                    </div>
                    <div
                      style={{
                        fontSize: "0.82rem",
                        color: "var(--text-secondary)",
                        marginTop: "0.35rem",
                      }}
                    >
                      Caixa livre imediato:{" "}
                      {formatBRLFromCents(cashflow.netCashInHandCents)}
                    </div>
                    <div
                      style={{
                        fontSize: "0.78rem",
                        color: "var(--text-muted)",
                        marginTop: "0.2rem",
                      }}
                    >
                      Bloqueado na liquidação Pix/Cartão
                    </div>
                  </div>
                  <div
                    className="card"
                    style={{ border: "2px solid var(--accent)" }}
                  >
                    <div
                      style={{
                        fontSize: "0.78rem",
                        fontWeight: 700,
                        color: "var(--accent)",
                        textTransform: "uppercase",
                      }}
                    >
                      Novo Preço Sugerido
                    </div>
                    <div
                      style={{
                        fontSize: "1.55rem",
                        fontWeight: 800,
                        marginTop: "0.35rem",
                        color: "var(--text-main)",
                      }}
                    >
                      {formatBRLFromCents(pricing.suggestedTotalPriceCents)}
                    </div>
                    <div
                      style={{
                        fontSize: "0.82rem",
                        color: "var(--text-secondary)",
                        marginTop: "0.35rem",
                      }}
                    >
                      Faturamento atual:{" "}
                      {formatBRLFromCents(pricing.currentTotalPriceCents)}
                    </div>
                    <div
                      style={{
                        fontSize: "0.8rem",
                        color: "var(--accent)",
                        fontWeight: 700,
                        marginTop: "0.2rem",
                      }}
                    >
                      Ajuste para blindar margem:{" "}
                      {pricing.priceAdjustmentPercent >= 0
                        ? `+${pricing.priceAdjustmentPercent.toFixed(2)}%`
                        : `${pricing.priceAdjustmentPercent.toFixed(2)}%`}
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* 3.5 GRÁFICO DE EROSÃO DE LUCRO PREMIUM */}
            {summary && profit && (
              <section>
                <div
                  className="card"
                  style={{
                    marginBottom: "1.5rem",
                    padding: "2rem",
                    background: "#ffffff",
                    boxShadow: "0 10px 30px -10px rgba(0,0,0,0.08)",
                    borderRadius: "16px",
                    border: "1px solid var(--border-light)",
                  }}
                >
                  <div
                    style={{
                      marginBottom: "2rem",
                      display: "flex",
                      flexWrap: "wrap",
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                      gap: "1rem",
                    }}
                  >
                    <div>
                      <h3
                        style={{
                          fontSize: "1.25rem",
                          fontWeight: 800,
                          color: "var(--text-main)",
                          display: "flex",
                          alignItems: "center",
                          gap: "0.5rem",
                        }}
                      >
                        Impacto Visual na Margem Líquida
                      </h3>
                      <p
                        style={{
                          fontSize: "0.9rem",
                          color: "var(--text-secondary)",
                          marginTop: "0.25rem",
                        }}
                      >
                        O impacto real da Reforma Tributária no seu bolso, e
                        como o Novo Preço blinda sua operação.
                      </p>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: "1rem",
                        fontSize: "0.8rem",
                        fontWeight: 600,
                      }}
                    >
                      <span
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "0.3rem",
                          color: "#3b82f6",
                        }}
                      >
                        <span
                          style={{
                            width: 10,
                            height: 10,
                            borderRadius: "50%",
                            background: "#3b82f6",
                          }}
                        ></span>{" "}
                        Cenário Atual
                      </span>
                      <span
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "0.3rem",
                          color: "#ef4444",
                        }}
                      >
                        <span
                          style={{
                            width: 10,
                            height: 10,
                            borderRadius: "50%",
                            background: "#ef4444",
                          }}
                        ></span>{" "}
                        Risco de Erosão
                      </span>
                      <span
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "0.3rem",
                          color: "#10b981",
                        }}
                      >
                        <span
                          style={{
                            width: 10,
                            height: 10,
                            borderRadius: "50%",
                            background: "#10b981",
                          }}
                        ></span>{" "}
                        Margem Blindada
                      </span>
                    </div>
                  </div>

                  <div style={{ width: "100%", height: 320 }}>
                    <ResponsiveContainer>
                      <BarChart
                        data={[
                          {
                            name: "Margem Atual",
                            valor: profit.currentNetMargin * 100,
                          },
                          {
                            name: "Na Reforma (Sem Reajuste)",
                            valor: profit.postReformNetMargin * 100,
                          },
                          {
                            name: "Com Novo Preço Sugerido",
                            valor: profit.currentNetMargin * 100,
                          },
                        ]}
                        margin={{ top: 20, right: 30, left: 0, bottom: 20 }}
                      >
                        <defs>
                          <linearGradient
                            id="gradienteAzul"
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="1"
                          >
                            <stop
                              offset="5%"
                              stopColor="#60a5fa"
                              stopOpacity={1}
                            />
                            <stop
                              offset="95%"
                              stopColor="#2563eb"
                              stopOpacity={1}
                            />
                          </linearGradient>
                          <linearGradient
                            id="gradienteVermelho"
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="1"
                          >
                            <stop
                              offset="5%"
                              stopColor="#f87171"
                              stopOpacity={1}
                            />
                            <stop
                              offset="95%"
                              stopColor="#dc2626"
                              stopOpacity={1}
                            />
                          </linearGradient>
                          <linearGradient
                            id="gradienteVerde"
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="1"
                          >
                            <stop
                              offset="5%"
                              stopColor="#34d399"
                              stopOpacity={1}
                            />
                            <stop
                              offset="95%"
                              stopColor="#059669"
                              stopOpacity={1}
                            />
                          </linearGradient>
                        </defs>

                        <CartesianGrid
                          strokeDasharray="3 3"
                          vertical={false}
                          stroke="#e2e8f0"
                        />
                        <XAxis
                          dataKey="name"
                          tick={{
                            fontSize: 12,
                            fill: "#475569",
                            fontWeight: 600,
                          }}
                          axisLine={false}
                          tickLine={false}
                          dy={10}
                        />
                        <YAxis
                          unit="%"
                          tick={{ fontSize: 12, fill: "#94a3b8" }}
                          axisLine={false}
                          tickLine={false}
                          dx={-10}
                        />
                        <Tooltip
                          cursor={{ fill: "rgba(241, 245, 249, 0.5)" }}
                          contentStyle={{
                            borderRadius: "8px",
                            border: "none",
                            boxShadow: "0 4px 12px rgba(0,0,0,0.1)",
                          }}
                          formatter={(value) => [
                            `${value.toFixed(2)}%`,
                            "Margem",
                          ]}
                        />

                        <Bar
                          dataKey="valor"
                          radius={[8, 8, 0, 0]}
                          maxBarSize={90}
                          animationDuration={1500}
                          animationEasing="ease-out"
                        >
                          <Cell fill="url(#gradienteAzul)" />
                          <Cell fill="url(#gradienteVermelho)" />
                          <Cell fill="url(#gradienteVerde)" />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  <div
                    style={{
                      marginTop: "1.5rem",
                      paddingTop: "1rem",
                      borderTop: "1px dashed var(--border-light)",
                      display: "flex",
                      alignItems: "center",
                      gap: "0.5rem",
                      fontSize: "0.82rem",
                      color: "var(--text-secondary)",
                    }}
                  >
                    <AlertCircle
                      size={16}
                      color={
                        profit.marginErosionPoints < 0
                          ? "var(--danger)"
                          : "var(--success)"
                      }
                    />
                    <span>
                      {profit.marginErosionPoints < 0
                        ? `Atenção: Sem o reajuste de preço, sua margem sofrerá uma erosão de ${Math.abs(profit.marginErosionPoints).toFixed(2)} pontos percentuais.`
                        : `Nesta simulação, a carga estimada do regime pleno não exige reajuste de preço para preservar a margem atual.`}
                    </span>
                  </div>
                </div>
              </section>
            )}

            {/* 4. MULTI-CNPJ */}
            <section id="workspace-cnpj">
              <MultiCnpjWorkspace
                organizationId={currentOrgId}
                userId={currentUserId}
                selectedCompany={selectedCompany}
                onSelectCompany={handleCompanyChange}
              />
            </section>

            {/* 4.5 TRILHA IMUTÁVEL (HISTÓRICO) */}
            {selectedCompany && sessionData && (
              <section>
                <div
                  className="card"
                  style={{
                    marginBottom: "1.5rem",
                    background: "#f8fafc",
                    border: "1px solid #e2e8f0",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "1rem",
                      marginBottom: "1rem",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "0.5rem",
                      }}
                    >
                      <ShieldCheck size={18} color="var(--accent)" />
                      <h3 style={{ fontSize: "1.02rem", fontWeight: 700 }}>
                        Histórico de auditorias: {selectedCompany.corporate_name}
                      </h3>
                    </div>
                    <span
                      className="badge badge-success"
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "4px",
                      }}
                    >
                      <Check size={12} /> Append-Only (Anti-Fraude)
                    </span>
                  </div>

                  <div style={{ overflowX: "auto" }}>
                    <table
                      style={{
                        width: "100%",
                        borderCollapse: "collapse",
                        fontSize: "0.85rem",
                        background: "#fff",
                        borderRadius: "8px",
                        overflow: "hidden",
                      }}
                    >
                      <thead>
                        <tr
                          style={{
                            borderBottom: "1px solid #e2e8f0",
                            textAlign: "left",
                            color: "var(--text-secondary)",
                            background: "#f8fafc",
                          }}
                        >
                          <th
                            style={{
                              padding: "0.75rem 1rem",
                              fontWeight: 600,
                            }}
                          >
                            Data
                          </th>
                          <th
                            style={{
                              padding: "0.75rem 1rem",
                              fontWeight: 600,
                            }}
                          >
                            NF-e
                          </th>
                          <th
                            style={{
                              padding: "0.75rem 1rem",
                              fontWeight: 600,
                            }}
                          >
                            Emitente
                          </th>
                          <th
                            style={{
                              padding: "0.75rem 1rem",
                              fontWeight: 600,
                            }}
                          >
                            Hash SHA-256
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {loadingHistory ? (
                          <tr>
                            <td
                              colSpan="4"
                              style={{
                                textAlign: "center",
                                padding: "2rem",
                                color: "var(--text-muted)",
                              }}
                            >
                              Buscando registros no cofre...
                            </td>
                          </tr>
                        ) : auditHistory.length === 0 ? (
                          <tr>
                            <td
                              colSpan="4"
                              style={{
                                textAlign: "center",
                                padding: "2rem",
                                color: "var(--text-muted)",
                              }}
                            >
                              Nenhuma auditoria registrada para este CNPJ.
                            </td>
                          </tr>
                        ) : (
                          auditHistory.map((event) => (
                            <tr
                              key={event.id}
                              style={{ borderBottom: "1px solid #f1f5f9" }}
                            >
                              <td
                                style={{
                                  padding: "0.75rem 1rem",
                                  color: "var(--text-secondary)",
                                }}
                              >
                                {new Date(event.criado_em).toLocaleString(
                                  "pt-BR",
                                )}
                              </td>
                              <td
                                style={{
                                  padding: "0.75rem 1rem",
                                  fontWeight: 600,
                                }}
                              >
                                #{event.metadados?.nfe_number || "S/N"}
                              </td>
                              <td style={{ padding: "0.75rem 1rem" }}>
                                {event.metadados?.emitente || "Desconhecido"}
                              </td>
                              <td
                                style={{
                                  padding: "0.75rem 1rem",
                                  fontSize: "0.72rem",
                                  color: "var(--text-muted)",
                                  fontFamily: "monospace",
                                }}
                              >
                                {event.hash_sha256
                                  ? `${event.hash_sha256.substring(0, 16)}...`
                                  : "N/A"}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            )}

            {/* 5. LAUDO EXECUTIVO */}
            {auditBundle && (
              <section>
                <ExecutiveReport
                  parsedNFe={auditBundle.parsed}
                  taxAnalysis={auditBundle.taxes}
                  financialSimulation={auditBundle.finance}
                  gatekeeperReport={auditBundle.gatekeeper}
                  selectedCompany={selectedCompany}
                  isDemo={!sessionData}
                  isPaid={
                    sessionData?.organization?.subscription_status === "PRO"
                  }
                />
              </section>
            )}

            {/* 6. ORÁCULO IA */}
            <section id="oraculo-ia">
              <CertumAIAuditor
                parsedNFe={auditBundle?.parsed}
                taxAnalysis={auditBundle?.taxes}
                financialSimulation={auditBundle?.finance}
                gatekeeperReport={auditBundle?.gatekeeper}
                organizationId={currentOrgId}
              />
            </section>

            {/* 6.5 CALCULADORA DE ROI */}
            <section style={{ marginTop: "2.5rem", marginBottom: "2rem" }}>
              <div
                className="card"
                style={{
                  background: "linear-gradient(135deg, #1e293b, #0f172a)",
                  color: "#fff",
                  border: "none",
                }}
              >
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
                    gap: "2rem",
                    alignItems: "center",
                  }}
                >
                  <div>
                    <span
                      className="badge badge-success"
                      style={{ marginBottom: "0.5rem" }}
                    >
                      Calculadora de ROI para Escritórios
                    </span>
                    <h2
                      style={{
                        fontSize: "1.5rem",
                        fontWeight: 800,
                        marginBottom: "0.5rem",
                      }}
                    >
                      Quanto você deixa de ganhar hoje?
                    </h2>
                    <p
                      style={{
                        fontSize: "0.9rem",
                        color: "rgba(255,255,255,0.7)",
                      }}
                    >
                      Contadores usam o Certum para auditar a carteira e vender
                      projetos de adequação. Ajuste os sliders e veja seu lucro
                      potencial.
                    </p>
                    <div style={{ marginTop: "1.5rem" }}>
                      <label
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          fontSize: "0.85rem",
                          fontWeight: 600,
                        }}
                      >
                        <span>Clientes na sua carteira</span>
                        <span>{roiClients}</span>
                      </label>
                      <input
                        type="range"
                        min="10"
                        max="200"
                        value={roiClients}
                        onChange={(e) => setRoiClients(Number(e.target.value))}
                        style={{ width: "100%", marginTop: "0.5rem" }}
                      />
                    </div>
                    <div style={{ marginTop: "1rem" }}>
                      <label
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          fontSize: "0.85rem",
                          fontWeight: 600,
                        }}
                      >
                        <span>Valor médio do projeto de adequação</span>
                        <span>R$ {roiPrice.toLocaleString("pt-BR")}</span>
                      </label>
                      <input
                        type="range"
                        min="500"
                        max="5000"
                        step="100"
                        value={roiPrice}
                        onChange={(e) => setRoiPrice(Number(e.target.value))}
                        style={{ width: "100%", marginTop: "0.5rem" }}
                      />
                    </div>
                  </div>
                  <div
                    style={{
                      background: "rgba(255,255,255,0.05)",
                      padding: "1.5rem",
                      borderRadius: "var(--radius-lg)",
                      border: "1px solid rgba(255,255,255,0.1)",
                    }}
                  >
                    <div
                      style={{
                        fontSize: "0.85rem",
                        color: "#38bdf8",
                        fontWeight: 700,
                        marginBottom: "0.25rem",
                      }}
                    >
                      PROJEÇÃO MENSAL (10% da carteira)
                    </div>
                    <div
                      style={{
                        fontSize: "2.5rem",
                        fontWeight: 800,
                        marginBottom: "0.25rem",
                      }}
                    >
                      R${" "}
                      {Math.round(roiClients * 0.1 * roiPrice).toLocaleString(
                        "pt-BR",
                      )}
                    </div>
                    <div
                      style={{
                        fontSize: "0.85rem",
                        color: "rgba(255,255,255,0.6)",
                      }}
                    >
                      Custo do Certum: R$ 797
                    </div>
                    <div
                      style={{
                        marginTop: "1rem",
                        padding: "0.75rem",
                        background: "rgba(16, 185, 129, 0.2)",
                        borderRadius: "var(--radius-sm)",
                        border: "1px solid rgba(16, 185, 129, 0.3)",
                      }}
                    >
                      <div
                        style={{
                          fontSize: "0.8rem",
                          color: "#34d399",
                          fontWeight: 700,
                        }}
                      >
                        RETORNO SOBRE O INVESTIMENTO (ROI)
                      </div>
                      <div
                        style={{
                          fontSize: "1.5rem",
                          fontWeight: 800,
                          color: "#34d399",
                        }}
                      >
                        {Math.round(
                          (((roiClients * 0.1 * roiPrice) - 797) / 797) * 100,
                        )}
                        %
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* 7. PLANOS B2B */}
            <section id="planos" style={{ marginTop: "2.5rem" }}>
              <div
                style={{
                  textAlign: "center",
                  maxWidth: "720px",
                  margin: "0 auto 2.25rem",
                }}
              >
                <span
                  className="badge badge-info"
                  style={{ marginBottom: "0.5rem" }}
                >
                  ESCADA DE PLANOS B2B • 7 DIAS GRÁTIS
                </span>
                <h2
                  style={{
                    fontSize: "1.85rem",
                    fontWeight: 800,
                    marginBottom: "0.6rem",
                  }}
                >
                  Proteja a margem de cada operação com simulação auditável
                </h2>
                <p
                  style={{
                    fontSize: "0.95rem",
                    color: "var(--text-secondary)",
                  }}
                >
                  Comece gratuitamente por 7 dias sem cartão de crédito. Escale
                  sua consultoria tributária ou blindagem financeira com
                  previsibilidade.
                </p>
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))",
                  gap: "1.25rem",
                  alignItems: "stretch",
                }}
              >
                {PLANS.map((plan) => (
                  <div
                    key={plan.id}
                    className="card"
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "space-between",
                      border: plan.highlight
                        ? "2px solid var(--accent)"
                        : "1px solid var(--border-light)",
                      boxShadow: plan.highlight
                        ? "var(--shadow-lg)"
                        : "var(--shadow-sm)",
                    }}
                  >
                    <div>
                      {plan.badge && (
                        <span
                          className="badge badge-info"
                          style={{ marginBottom: "0.75rem" }}
                        >
                          {plan.badge}
                        </span>
                      )}
                      <h3 style={{ fontSize: "1.25rem", fontWeight: 800 }}>
                        {plan.name}
                      </h3>
                      <p
                        style={{
                          fontSize: "0.85rem",
                          color: "var(--text-secondary)",
                          marginTop: "0.25rem",
                        }}
                      >
                        {plan.subtitle}
                      </p>
                      <div
                        style={{
                          margin: "1.25rem 0",
                          paddingBottom: "1.1rem",
                          borderBottom: "1px solid var(--border-light)",
                        }}
                      >
                        <span style={{ fontSize: "2.15rem", fontWeight: 800 }}>
                          {plan.price}
                        </span>
                        <span
                          style={{
                            fontSize: "0.9rem",
                            color: "var(--text-muted)",
                            fontWeight: 600,
                          }}
                        >
                          {plan.period}
                        </span>
                      </div>
                      <ul
                        style={{
                          listStyle: "none",
                          padding: 0,
                          margin: 0,
                          display: "flex",
                          flexDirection: "column",
                          gap: "0.55rem",
                        }}
                      >
                        {plan.features.map((feat) => (
                          <li
                            key={feat}
                            style={{
                              display: "flex",
                              alignItems: "flex-start",
                              gap: "0.5rem",
                              fontSize: "0.85rem",
                              color: "var(--text-secondary)",
                              lineHeight: 1.4,
                            }}
                          >
                            <Check
                              size={15}
                              color="var(--success)"
                              aria-hidden="true"
                              style={{ flexShrink: 0, marginTop: 2 }}
                            />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <button
                      type="button"
                      className={
                        plan.highlight ? "btn btn-primary" : "btn btn-dark"
                      }
                      style={{
                        width: "100%",
                        padding: "0.8rem",
                        marginTop: "1.25rem",
                      }}
                      onClick={() => openCheckout(plan)}
                    >
                      Iniciar 7 Dias Grátis{" "}
                      <ArrowRight size={16} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            </section>

            {/* PARA O CONTADOR */}
            <section aria-labelledby="para-contador" style={{ marginTop: "2rem", background: "#ffffff", border: "1px solid var(--border-light)", borderRadius: "var(--radius-lg)", padding: "1.75rem" }}>
              <span style={{ color: "var(--accent)", fontSize: "0.78rem", fontWeight: 700, letterSpacing: "0.04em", textTransform: "uppercase" }}>Feito para o escritório contábil</span>
              <h3 id="para-contador" style={{ fontSize: "1.45rem", fontWeight: 800, marginTop: "0.35rem" }}>Contador, veja sua carteira inteira antes da Reforma bater na porta</h3>
              <p style={{ color: "var(--text-secondary)", marginTop: "0.5rem", maxWidth: "760px" }}>Em minutos você organiza os clientes, roda o raio-X da Reforma e chega na reunião com número, laudo e próximo passo — sem planilha solta e sem prometer o que a lei ainda vai regulamentar.</p>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: "1rem", marginTop: "1.25rem" }}>
                {[
                  ["Carteira Multi-CNPJ", "Todos os clientes num workspace só, com regime, UF e crédito padrão por empresa."],
                  ["Raio-X da Reforma", "Simulação estimada de hoje contra a virada, para priorizar quem precisa de atenção primeiro."],
                  ["Laudo para o cliente", "Relatório apresentável com hash reproduzível, para você explicar impacto e vender adequação."],
                  ["IA dentro do sistema", "Assistente para tirar dúvida do cliente e da equipe sem sair da tela."],
                  ["Segurança em camadas", "Dados separados por conta, validação de XML e checkout oficial Mercado Pago."],
                  ["Ativação automática", "Pagou, o plano libera sozinho por 30 dias. Termos e privacidade claros no rodapé."],
                ].map(([titulo, texto]) => (
                  <article key={titulo} style={{ border: "1px solid var(--border-light)", borderRadius: "12px", padding: "1rem" }}>
                    <h4 style={{ fontWeight: 800, marginBottom: "0.35rem" }}>{titulo}</h4>
                    <p style={{ color: "var(--text-secondary)", fontSize: "0.9rem" }}>{texto}</p>
                  </article>
                ))}
              </div>
              <p style={{ color: "var(--text-muted)", fontSize: "0.82rem", marginTop: "1rem" }}>Simulação estimada para planejamento. A palavra final continua sendo a sua, contador: valide com a NF-e real do cliente.</p>
            </section>

            {/* 8. PARCERIA ESTRATÉGICA */}
            <div
              style={{
                marginTop: "2rem",
                background: "var(--bg-dark)",
                color: "#ffffff",
                borderRadius: "var(--radius-lg)",
                padding: "1.75rem 2rem",
                display: "flex",
                flexWrap: "wrap",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "1.25rem",
              }}
            >
              <div style={{ maxWidth: "680px" }}>
                <span
                  style={{
                    color: "#38bdf8",
                    fontSize: "0.78rem",
                    fontWeight: 700,
                    letterSpacing: "0.04em",
                    textTransform: "uppercase",
                  }}
                >
                  Programa de Parceria Estratégica
                </span>
                <h3
                  style={{
                    fontSize: "1.25rem",
                    fontWeight: 800,
                    marginTop: "0.25rem",
                  }}
                >
                  Contador ou Consultor Tributário? Ganhe 30% de comissão
                  recorrente.
                </h3>
                <p
                  style={{
                    fontSize: "0.88rem",
                    color: "rgba(255,255,255,0.75)",
                    marginTop: "0.35rem",
                  }}
                >
                  Indique o Certum Fiscal para sua base de clientes empresariais
                  ou utilize o Workspace Multi-CNPJ para vender projetos de
                  adequação à Reforma Tributária.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                style={{ padding: "0.85rem 1.4rem" }}
                onClick={() => openTrialModal("ESCRITORIO_CONTABIL")}
              >
                Ativar Conta Parceira <Sparkles size={15} aria-hidden="true" />
              </button>
            </div>
          </>
        )}
      </main>

      {/* FOOTER */}
      <footer
        style={{
          background: "#ffffff",
          borderTop: "1px solid var(--border-light)",
          padding: "2rem 0",
          fontSize: "0.84rem",
          color: "var(--text-secondary)",
        }}
      >
        <div
          className="container"
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "1rem",
          }}
        >
          <span>
            CERTUM FISCAL — Plataforma SaaS B2B de Auditoria Institucional (EC
            132/2023, LC 214/2025 e LC 227/2026).
          </span>
          <span
            className="mono"
            style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}
          >
            Estimativas para planejamento tributário • Valide com seu contador • Hash SHA-256 reproduzível
          </span>
          <nav aria-label="Documentos legais" style={{ display: "flex", flexWrap: "wrap", gap: "1rem" }}>
            <a href="/termos.html">Termos de Uso</a>
            <a href="/privacidade.html">Privacidade e LGPD</a>
          </nav>
        </div>
      </footer>

      {/* ASSISTENTE IA FLUTUANTE */}
      <FloatingAIAssistant
        parsedNFe={auditBundle?.parsed}
        taxAnalysis={auditBundle?.taxes}
        financialSimulation={auditBundle?.finance}
        gatekeeperReport={auditBundle?.gatekeeper}
        organizationId={currentOrgId}
      />

      {/* MODAL DE LOGIN / CADASTRO */}
      {authModalOpen && (
        <AuthScreen
          initialPlan={preselectedPlan}
          onClose={() => {
            setAuthModalOpen(false);
            setPendingCheckoutPlan(null);
          }}
          onAuthSuccess={(data) => {
            setSessionData(data);
            setAuthModalOpen(false);

            if (pendingCheckoutPlan) {
              setTimeout(() => {
                setCheckoutPlan(pendingCheckoutPlan);
                setCheckoutCnpj(data.organization?.cnpj || "");
                setPaymentMethod("PIX");
                setIsProcessing(false);
                setPendingCheckoutPlan(null);
              }, 300);
            }
          }}
        />
      )}

      {/* MODAL DE CHECKOUT MERCADO PAGO */}
      {checkoutPlan && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.75)",
            backdropFilter: "blur(8px)",
            zIndex: 9999,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "1rem",
          }}
        >
          <div
            style={{
              background: "#ffffff",
              borderRadius: "16px",
              width: "100%",
              maxWidth: "850px",
              display: "flex",
              flexWrap: "wrap",
              overflow: "hidden",
              boxShadow: "0 25px 50px -12px rgba(0,0,0,0.25)",
              position: "relative",
            }}
          >
            <button
              onClick={() => setCheckoutPlan(null)}
              style={{
                position: "absolute",
                top: "1rem",
                right: "1rem",
                background: "transparent",
                border: "none",
                cursor: "pointer",
                zIndex: 10,
                color: "var(--text-muted)",
              }}
            >
              <X size={24} />
            </button>

            {/* Lado Esquerdo: Resumo do Plano */}
            <div
              style={{
                flex: "1 1 300px",
                background: "#0f172a",
                color: "#fff",
                padding: "2.5rem 2rem",
              }}
            >
              <span
                className="badge badge-success"
                style={{ marginBottom: "1rem" }}
              >
                Resumo do Pedido
              </span>
              <h2
                style={{
                  fontSize: "1.5rem",
                  fontWeight: 800,
                  marginBottom: "0.5rem",
                }}
              >
                {checkoutPlan.name}
              </h2>
              <p
                style={{
                  fontSize: "0.85rem",
                  color: "rgba(255,255,255,0.7)",
                  marginBottom: "2rem",
                }}
              >
                {checkoutPlan.subtitle}
              </p>

              <div
                style={{
                  display: "flex",
                  alignItems: "baseline",
                  gap: "0.5rem",
                  marginBottom: "1.5rem",
                }}
              >
                <span style={{ fontSize: "2.5rem", fontWeight: 800 }}>
                  {checkoutPlan.price}
                </span>
                <span style={{ color: "rgba(255,255,255,0.6)" }}>
                  {checkoutPlan.period}
                </span>
              </div>

              <ul
                style={{
                  listStyle: "none",
                  padding: 0,
                  margin: 0,
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.75rem",
                  fontSize: "0.85rem",
                  color: "rgba(255,255,255,0.8)",
                }}
              >
                {checkoutPlan.features.slice(0, 4).map((feat, i) => (
                  <li
                    key={i}
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      gap: "0.5rem",
                    }}
                  >
                    <Check
                      size={16}
                      color="#34d399"
                      style={{ flexShrink: 0, marginTop: 2 }}
                    />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Lado Direito: Pagamento */}
            <div
              style={{
                flex: "1 1 400px",
                padding: "2.5rem 2rem",
                background: "#ffffff",
              }}
            >
              <form onSubmit={processPayment}>
                <h3
                  style={{
                    fontSize: "1.25rem",
                    fontWeight: 800,
                    color: "#0f172a",
                    marginBottom: "1.5rem",
                  }}
                >
                  Dados de Faturamento
                </h3>

                <div style={{ marginBottom: "1.5rem" }}>
                  <label
                    htmlFor="checkoutCnpj"
                    style={{
                      display: "block",
                      fontSize: "0.85rem",
                      fontWeight: 600,
                      color: "#475569",
                      marginBottom: "0.5rem",
                    }}
                  >
                    CNPJ da Empresa
                  </label>
                  <div style={{ position: "relative" }}>
                    <Building2
                      size={18}
                      style={{
                        position: "absolute",
                        left: "1rem",
                        top: "50%",
                        transform: "translateY(-50%)",
                        color: "#94a3b8",
                      }}
                    />
                    <input
                      id="checkoutCnpj"
                      name="checkoutCnpj"
                      type="text"
                      value={checkoutCnpj}
                      onChange={(e) =>
                        setCheckoutCnpj(formatCnpjMask(e.target.value))
                      }
                      placeholder="00.000.000/0000-00"
                      required
                      style={{
                        width: "100%",
                        padding: "0.85rem 1rem 0.85rem 2.75rem",
                        borderRadius: "8px",
                        border: "1px solid #cbd5e1",
                        fontSize: "0.95rem",
                        outline: "none",
                      }}
                    />
                  </div>
                </div>

                <div style={{ marginBottom: "2rem" }}>
                  <label
                    style={{
                      display: "block",
                      fontSize: "0.85rem",
                      fontWeight: 600,
                      color: "#475569",
                      marginBottom: "0.5rem",
                    }}
                  >
                    Forma de Pagamento
                  </label>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: "1rem",
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setPaymentMethod("PIX")}
                      style={{
                        padding: "1rem",
                        borderRadius: "8px",
                        border:
                          paymentMethod === "PIX"
                            ? "2px solid var(--accent)"
                            : "1px solid #cbd5e1",
                        background:
                          paymentMethod === "PIX"
                            ? "rgba(37,99,235,0.05)"
                            : "#fff",
                        cursor: "pointer",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: "0.5rem",
                        fontWeight: 600,
                        color:
                          paymentMethod === "PIX" ? "var(--accent)" : "#475569",
                      }}
                    >
                      <CheckCircle2 size={20} />
                      Pix (Instantâneo)
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentMethod("CARTAO")}
                      style={{
                        padding: "1rem",
                        borderRadius: "8px",
                        border:
                          paymentMethod === "CARTAO"
                            ? "2px solid var(--accent)"
                            : "1px solid #cbd5e1",
                        background:
                          paymentMethod === "CARTAO"
                            ? "rgba(37,99,235,0.05)"
                            : "#fff",
                        cursor: "pointer",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: "0.5rem",
                        fontWeight: 600,
                        color:
                          paymentMethod === "CARTAO"
                            ? "var(--accent)"
                            : "#475569",
                      }}
                    >
                      <CreditCard size={20} />
                      Cartão de Crédito
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={
                    isProcessing ||
                    checkoutCnpj.replace(/\D/g, "").length !== 14
                  }
                  style={{
                    width: "100%",
                    padding: "1rem",
                    borderRadius: "8px",
                    background: "var(--accent)",
                    color: "#fff",
                    fontSize: "1rem",
                    fontWeight: 700,
                    border: "none",
                    cursor:
                      isProcessing ||
                      checkoutCnpj.replace(/\D/g, "").length !== 14
                        ? "not-allowed"
                        : "pointer",
                    opacity:
                      isProcessing ||
                      checkoutCnpj.replace(/\D/g, "").length !== 14
                        ? 0.7
                        : 1,
                    display: "flex",
                    justifyContent: "center",
                    alignItems: "center",
                    gap: "0.5rem",
                  }}
                >
                  {isProcessing ? (
                    <>
                      <Loader2 size={18} className="animate-spin" />{" "}
                      Redirecionando...
                    </>
                  ) : (
                    <>
                      <Lock size={18} /> Ir para o Checkout Seguro
                    </>
                  )}
                </button>
                <p
                  style={{
                    textAlign: "center",
                    fontSize: "0.75rem",
                    color: "#94a3b8",
                    marginTop: "1rem",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "0.3rem",
                  }}
                >
                  <ShieldCheck size={14} /> Ambiente criptografado e seguro
                </p>
                <p style={{ textAlign: "center", fontSize: "0.78rem", color: "#64748b", marginTop: "0.75rem" }}>
                  Ao continuar, você aceita os <a href="/termos.html" target="_blank" rel="noreferrer">Termos de Uso</a> e a <a href="/privacidade.html" target="_blank" rel="noreferrer">Política de Privacidade</a>. Simulações são estimadas e devem ser validadas com seu contador.
                </p>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
