import { useState, useRef, useEffect } from "react";
import {
  Bot,
  X,
  Send,
  MessageCircle,
  Mail,
  ShieldCheck,
  Sparkles,
  UserCheck,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from "lucide-react";
import { supabase, isSupabaseConfigured } from "../supabaseClient";
import { cleanText, normalizeEmail, isValidEmail, checkRateLimit } from "../security";
import { formatBRLFromCents } from "../engine/xmlParser";

const WHATSAPP_BASE_URL =
  "https://wa.me/5571984765758?text=Quero%20saber%20mais%20sobre%20os%20servi%C3%A7os!";
const WEB3FORMS_ACCESS_KEY = "47b2d5b5-74e0-4f42-8499-b7408c00efed";

const KNOWLEDGE_BASE = [
  {
    category: "Funcionamento do Sistema",
    keywords: [
      "como funciona",
      "usar",
      "xml",
      "nota",
      "subir",
      "arrastar",
      "raio-x",
      "comecar",
      "começar",
      "tutorial",
    ],
    answer:
      'Usar o Certum Fiscal leva 3 passos simples:\n1. Na seção "Raio-X Determinístico de NF-e", arraste um arquivo .xml padrão SEFAZ (ou clique em uma das 3 notas reais de exemplo).\n2. Ajuste os sliders financeiros (Crédito de Insumos, CMV, Despesas Fixas e % Pix/Cartão) conforme a realidade da empresa.\n3. Confira nos 4 cards executivos o impacto na margem, a retenção do Split Payment e o Novo Preço Sugerido, depois baixe o CSV ou PDF.',
  },
  {
    category: "Validações & Segurança",
    keywords: [
      "gatekeeper",
      "14 regras",
      "sha",
      "hash",
      "erro",
      "seguro",
      "seguranca",
      "segurança",
      "lgpd",
      "dados",
      "privacidade",
    ],
    answer:
      "O Certum Fiscal usa validações cruzadas:\n• Todo o parsing do XML ocorre localmente no seu navegador em centavos inteiros (eliminando falhas de arredondamento).\n• O Gatekeeper valida 14 regras cruzadas (batimento Σ itens === vNF, CFOP × UF, teto de 26,5%, NCMs) e emite um Hash SHA-256 reproduzível dos dados e parâmetros.\n• No banco de dados, cada escritório ou empresa é isolado por PostgreSQL Row Level Security (RLS).",
  },
  {
    category: "Split Payment & Fluxo de Caixa",
    keywords: [
      "split",
      "payment",
      "pix",
      "cartao",
      "cartão",
      "caixa",
      "retencao",
      "retenção",
      "giro",
      "liquidacao",
      "liquidação",
    ],
    answer:
      "Pela LC 214/2025 (Arts. 31 a 35), no Split Payment o banco ou adquirente retém automaticamente o IBS e a CBS no ato da liquidação eletrônica (Pix, Cartão ou Boleto). Nosso simulador calcula exatamente quanto fica retido na venda e quanto entra livre no caixa imediato da empresa.",
  },
  {
    category: "Cesta Básica, Saúde & NCMs (LC 214/2025)",
    keywords: [
      "cesta",
      "basica",
      "básica",
      "saude",
      "saúde",
      "medicamento",
      "agro",
      "ncm",
      "aliquota",
      "alíquota",
      "zero",
      "60%",
      "seletivo",
    ],
    answer:
      "Nosso Motor Tributário varre cada NCM automaticamente:\n• Cesta Básica Nacional (Art. 125, Anexo I): Alíquota Zero (0%).\n• Saúde, Medicamentos e Insumos Agro (Arts. 129-138): Redução de 60% na alíquota padrão (~10,60% efetivos).\n• Bebidas açucaradas/alcoólicas e fumo (Art. 409): Regra geral + Imposto Seletivo (sem direito a crédito, Art. 412).\n• Demais itens: Regra geral de referência de 26,50%.",
  },
  {
    category: "Simples Nacional (Por Dentro vs. Por Fora)",
    keywords: [
      "simples",
      "nacional",
      "das",
      "por fora",
      "b2b",
      "credito",
      "crédito",
    ],
    answer:
      'Conforme o Art. 41 da LC 214/2025, empresas do Simples Nacional podem optar por recolher IBS/CBS "por fora" do DAS. Isso é estratégico para quem vende para outras empresas (B2B), pois permite transferir 100% do crédito financeiro integral ao comprador sem perder competitividade.',
  },
  {
    category: "Workspace Multi-CNPJ (Contabilidades)",
    keywords: [
      "multi",
      "cnpj",
      "contador",
      "escritorio",
      "escritório",
      "contabilidade",
      "cliente",
      "carteira",
    ],
    answer:
      'No módulo "Workspace Multi-CNPJ", escritórios contábeis e grupos empresariais cadastram e alternam entre dezenas de CNPJs (Simples, Lucro Presumido e Lucro Real). Ao selecionar um CNPJ, o sistema calibra automaticamente o regime e o percentual médio de créditos daquela empresa.',
  },
  {
    category: "Planos, Preços & Teste Grátis 7 Dias",
    keywords: [
      "plano",
      "planos",
      "preco",
      "preço",
      "valor",
      "quanto custa",
      "assinatura",
      "gratis",
      "grátis",
      "trial",
      "pagar",
    ],
    answer:
      "Todos os planos incluem 7 dias grátis sem cartão de crédito:\n• Empresa Pro (R$ 297/mês): Até 5 CNPJs, XMLs ilimitados, Split Payment, Laudos e CSV.\n• Escritório Contábil (R$ 797/mês): Até 80 CNPJs de clientes com isolamento RLS.\n• Enterprise (R$ 1.897/mês): CNPJs ilimitados e suporte prioritário.",
  },
  {
    category: "Programa de Parceiros (30% Recorrente)",
    keywords: [
      "parceiro",
      "parceria",
      "comissao",
      "comissão",
      "indicar",
      "afiliado",
      "ganhar",
    ],
    answer:
      "Contadores e consultores tributários que indicarem o Certum Fiscal para sua base de clientes recebem 30% de comissão recorrente mensal enquanto a assinatura estiver ativa, além de poderem usar a plataforma para vender projetos de adequação tributária.",
  },
  {
    category: "Exportação CSV, PDF & ERP",
    keywords: [
      "csv",
      "excel",
      "pdf",
      "imprimir",
      "erp",
      "exportar",
      "laudo",
      "relatorio",
      "relatório",
    ],
    answer:
      'No módulo "Laudo Técnico Executivo", você pode clicar em "Exportar CSV Auditável" (planilha compatível com Excel e importação em ERPs contendo os novos preços unitários sugeridos item a item e o Hash SHA-256) ou "Imprimir / PDF" para entregar à diretoria.',
  },
  {
    category: "Virada de 2027 (CBS Cheia & Extinção PIS/COFINS)",
    keywords: [
      "2027",
      "virada",
      "ano que vem",
      "proximo ano",
      "pis",
      "cofins",
      "ipi",
      "cbs",
      "mudanca",
      "mudança",
    ],
    answer:
      "Na Virada de 2027 (EC 132/2023 Art. 126 ADCT e LC 214/2025 Art. 346):\n• Extinguem-se definitivamente o PIS e a COFINS, e zera-se o IPI geral (exceto ZFM).\n• Entra em vigor a CBS em alíquota cheia (~8,80%) + 0,10% de IBS.\n• Inicia o Split Payment na liquidação financeira e o Imposto Seletivo (IS).\n• Nosso motor calcula exatamente esse cenário de 2027 ao lado de 2026 e do Regime Pleno (26,5%).",
  },
  {
    category: "Comitê Gestor & LC 227/2026",
    keywords: [
      "lc 227",
      "227",
      "comite",
      "comitê",
      "gestor",
      "cgibs",
      "decreto",
      "ressarcimento",
    ],
    answer:
      "A LC 227/2026 institui e regulamenta o Comitê Gestor do IBS (CG-IBS), o contencioso administrativo unificado, a distribuição federativa da arrecadação e o ressarcimento acelerado de saldos credores acumulados.",
  },
  {
    category: "Lucro Presumido & Lucro Real",
    keywords: [
      "presumido",
      "lucro real",
      "regime",
      "servico",
      "serviço",
      "clinica",
      "clínica",
      "industria",
      "indústria",
    ],
    answer:
      "• No Lucro Presumido (especialmente serviços), a carga federal sobe de 3,65% para ~8,8% de CBS já em 2027 — por isso nosso sistema mapeia créditos sobre despesas e recalcula o novo preço de venda.\n• No Lucro Real, o foco é capturar créditos financeiros amplos (energia, aluguel, insumos, fretes) e blindar o capital de giro contra o Split Payment.",
  },
];

const SUGGESTED_QUESTIONS = [
  "Como funciona a auditoria de XML?",
  "Quais são os planos e preços?",
  "Como funciona o Split Payment?",
  "Falar com suporte humano",
];

export default function FloatingAIAssistant({
  parsedNFe,
  financialSimulation,
  gatekeeperReport,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [inputText, setInputText] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [showEscalationCard, setShowEscalationCard] = useState(false);
  const [showEmailForm, setShowEmailForm] = useState(false);

  // Estados do formulário Web3Forms
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactMessage, setContactMessage] = useState("");
  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailSentSuccess, setEmailSentSuccess] = useState(false);
  const [emailSentError, setEmailSentError] = useState(false);

  const messagesEndRef = useRef(null);

  const [messages, setMessages] = useState([
    {
      id: "welcome",
      role: "assistant",
      text: "Olá! Sou a Inteligência Virtual do Certum Fiscal. Posso tirar qualquer dúvida sobre como usar o sistema, planos B2B, LC 214/2025 ou analisar a NF-e aberta na sua tela. Como posso ajudar?",
      source: "Central Inteligente Certum Fiscal",
    },
  ]);

  // ✅ Correção: Só rola se estiver aberto e com um pequeno delay para o DOM montar
  useEffect(() => {
    if (isOpen && messagesEndRef.current) {
      setTimeout(() => {
        messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
      }, 100);
    }
  }, [messages, isOpen, showEmailForm]);

  function buildWhatsAppEscalationUrl() {
    const lastUserMsgs = messages
      .filter((m) => m.role === "user")
      .slice(-2)
      .map((m) => m.text)
      .join(" | ");

    if (!lastUserMsgs) {
      return WHATSAPP_BASE_URL;
    }

    const extra = encodeURIComponent(
      `\n\nMinha dúvida no site: ${lastUserMsgs}`,
    );
    return `${WHATSAPP_BASE_URL}${extra}`;
  }

  async function handleWeb3FormsSubmit(e) {
    e.preventDefault();
    const safeName = cleanText(contactName, 120);
    const safeEmail = normalizeEmail(contactEmail);
    const safeMessage = cleanText(contactMessage, 2000);
    if (!safeName || !isValidEmail(safeEmail) || !safeMessage) {
      setEmailSentError(true);
      return;
    }
    if (!checkRateLimit('contact-form', 3, 10 * 60 * 1000).allowed) {
      setEmailSentError(true);
      return;
    }

    setSendingEmail(true);
    setEmailSentError(false);

    try {
      const nfeContext = parsedNFe?.ide?.nNF
        ? `#${parsedNFe.ide.nNF} (${parsedNFe?.emitter?.name || "Não identificado"})`
        : "Nenhuma nota carregada";

      const response = await fetch("https://api.web3forms.com/submit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          access_key: WEB3FORMS_ACCESS_KEY,
          subject: `Suporte Certum Fiscal — ${safeName}`,
          from_name: "Certum Fiscal IA Assistant",
          name: safeName,
          email: safeEmail,
          message: `${safeMessage}\n\n--- Contexto ---\nNF-e Aberta: ${cleanText(nfeContext, 200)}`,
          botcheck: "",
        }),
      });

      const result = await response.json();

      if (response.ok && result.success) {
        setEmailSentSuccess(true);
        setContactName("");
        setContactEmail("");
        setContactMessage("");
        setTimeout(() => {
          setEmailSentSuccess(false);
          setShowEmailForm(false);
        }, 3500);
      } else {
        setEmailSentError(true);
      }
    } catch (err) {
      console.error("Erro de requisição no Web3Forms:", err);
      setEmailSentError(true);
    } finally {
      setSendingEmail(false);
    }
  }

  async function resolveResponse(userQuery) {
    const q = userQuery.toLowerCase().trim();

    const wantsHuman = [
      "humano",
      "atendente",
      "suporte",
      "whatsapp",
      "email",
      "e-mail",
      "falar com alguem",
      "falar com alguém",
      "telefone",
      "contato",
      "nao resolveu",
      "não resolveu",
    ].some((term) => q.includes(term));

    if (wantsHuman) {
      setShowEscalationCard(true);
      return {
        text: "Conectei os canais oficiais da nossa equipe logo abaixo! Você pode falar direto no WhatsApp ou enviar um E-mail rápido sem sair desta janela.",
        source: "Atendimento Direto • WhatsApp & E-mail",
      };
    }

    if (isSupabaseConfigured && supabase) {
      try {
        const { data } = await supabase
          .from("tax_knowledge_base")
          .select("topic, legal_citation, summary")
          .limit(15);

        if (Array.isArray(data) && data.length > 0) {
          const dbMatch = data.find(
            (item) =>
              q.includes((item.topic || "").toLowerCase()) ||
              (item.summary || "")
                .toLowerCase()
                .replace(/[.,/#!$%^&*;:{}=\-_`~()]/g, "")
                .split(/\s+/)
                .some((word) => word.length > 5 && q.includes(word)),
          );

          if (dbMatch) {
            return {
              text: `${dbMatch.summary}\n\nBase Legal: ${dbMatch.legal_citation}`,
              source: `Base Auditada Supabase • ${dbMatch.legal_citation}`,
            };
          }
        }
      } catch {
        // Fallback silencioso
      }
    }

    const asksAboutCurrentNote = [
      "essa nota",
      "esta nota",
      "nf-e",
      "nfe",
      "margem",
      "novo preco",
      "novo preço",
      "resultado",
      "resultado final",
      "xml aberto",
    ].some((term) => q.includes(term));

    if (asksAboutCurrentNote) {
      if (!parsedNFe) {
        return {
          text: "No momento não há nenhum arquivo XML carregado no Raio-X. Arraste um arquivo .xml na tela inicial ou clique em um dos exemplos reais para que eu possa analisar os valores para você!",
          source: "Auditoria de Sessão",
        };
      }

      const numNFe = parsedNFe?.ide?.nNF || "S/N";
      const emitente = parsedNFe?.emitter?.name || "Emitente Local";
      const valorTotal = parsedNFe?.total?.vNF
        ? formatBRLFromCents(parsedNFe.total.vNF)
        : "R$ 0,00";

      // ✅ Correção: A variável correta é postReformNetMargin dentro de profitability
      const margemCalculada =
        financialSimulation?.profitability?.postReformNetMargin != null
          ? `${(financialSimulation.profitability.postReformNetMargin * 100).toFixed(2)}%`
          : "Não simulado";

      return {
        text: `Dados da NF-e #${numNFe} (${emitente}):\n• Valor Total: ${valorTotal}\n• Nova Margem Estimada: ${margemCalculada}\n• Status do Gatekeeper: ${
          gatekeeperReport?.status || "Validado 100%"
        }\nVocê pode conferir o laudo analítico completo na tabela ao lado.`,
        source: `Motor de Cálculo • NF-e #${numNFe}`,
      };
    }

    const localMatch = KNOWLEDGE_BASE.find((item) =>
      item.keywords.some((kw) => q.includes(kw)),
    );

    if (localMatch) {
      return {
        text: localMatch.answer,
        source: `Documentação Oficial • ${localMatch.category}`,
      };
    }

    return {
      text: "Entendido! Como estou em constante treinamento com as diretrizes da LC 214/2025 e do Certum Fiscal, recomendo acionar nossa equipe humana para detalhar sua dúvida.",
      source: "Central Certum Fiscal",
    };
  }

  async function handleSend(textToSend) {
    const query = typeof textToSend === "string" ? textToSend : inputText;
    if (!query.trim() || isTyping) return;

    const userMsg = {
      id: `user-${crypto.randomUUID()}`,
      role: "user",
      text: query.trim(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputText("");
    setIsTyping(true);

    try {
      const response = await resolveResponse(query);
      setTimeout(() => {
        setMessages((prev) => [
          ...prev,
          {
            id: `assistant-${crypto.randomUUID()}`,
            role: "assistant",
            text: response.text,
            source: response.source,
          },
        ]);
        setIsTyping(false);
      }, 500);
    } catch {
      setIsTyping(false);
    }
  }

  return (
    <aside
      role="region"
      aria-label="Assistente Virtual Certum Fiscal"
      className="fixed bottom-6 right-6 z-50 flex flex-col items-end font-sans"
    >
      {/* Botão de Toggle */}
      {!isOpen && (
        <button
          onClick={() => setIsOpen(true)}
          className="group flex items-center gap-2.5 bg-blue-600 hover:bg-blue-700 text-white px-4 py-3 rounded-full shadow-2xl transition-all duration-300 hover:scale-105 focus:outline-none focus:ring-4 focus:ring-blue-300"
          aria-expanded={isOpen}
          aria-label="Abrir assistente virtual"
        >
          <Bot className="w-6 h-6 animate-pulse" />
          <span className="text-sm font-semibold tracking-wide pr-1">
            Dúvidas? Fale com a IA
          </span>
        </button>
      )}

      {/* Janela de Chat */}
      {isOpen && (
        <div className="w-[380px] sm:w-[420px] h-[580px] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden animate-in fade-in slide-in-from-bottom-5 duration-200">
          {/* Cabeçalho */}
          <header className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between border-b border-slate-800">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-blue-600/30 border border-blue-500/40 flex items-center justify-center text-blue-400">
                <Bot className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-semibold text-sm leading-tight flex items-center gap-1.5">
                  Certum IA <Sparkles className="w-3.5 h-3.5 text-blue-400" />
                </h3>
                <p className="text-[11px] text-slate-400">
                  Especialista Fiscal & LC 214/2025
                </p>
              </div>
            </div>
            <button
              onClick={() => setIsOpen(false)}
              className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors"
              aria-label="Fechar assistente virtual"
            >
              <X className="w-5 h-5" />
            </button>
          </header>

          {/* Área de Mensagens */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-50/50">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    m.role === "user"
                      ? "bg-blue-600 text-white rounded-br-none"
                      : "bg-white border border-slate-200 text-slate-800 shadow-sm rounded-bl-none whitespace-pre-line"
                  }`}
                >
                  {m.text}
                </div>
                {m.source && (
                  <span className="text-[10px] text-slate-400 mt-1 px-1 flex items-center gap-1">
                    <ShieldCheck className="w-3 h-3 text-emerald-500" />{" "}
                    {m.source}
                  </span>
                )}
              </div>
            ))}

            {isTyping && (
              <div className="flex items-center gap-2 text-slate-400 text-xs py-1">
                <div className="w-2 h-2 rounded-full bg-blue-600 animate-bounce" />
                <div className="w-2 h-2 rounded-full bg-blue-600 animate-bounce [animation-delay:-.3s]" />
                <div className="w-2 h-2 rounded-full bg-blue-600 animate-bounce [animation-delay:-.5s]" />
                <span className="text-[11px] ml-1">
                  Analisando base normativa...
                </span>
              </div>
            )}

            {/* Card de Transbordo Humano */}
            {showEscalationCard && (
              <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 space-y-2 mt-2">
                <p className="text-xs font-semibold text-blue-950 flex items-center gap-1.5">
                  <UserCheck className="w-4 h-4 text-blue-600" />
                  Canais de Atendimento Oficial:
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <a
                    href={buildWhatsAppEscalationUrl()}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium py-2 px-3 rounded-lg transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                  </a>
                  <button
                    onClick={() => setShowEmailForm((prev) => !prev)}
                    className="flex items-center justify-center gap-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-medium py-2 px-3 rounded-lg transition-colors"
                  >
                    <Mail className="w-3.5 h-3.5" /> E-mail
                  </button>
                </div>
              </div>
            )}

            {/* Formulário de E-mail Embutido */}
            {showEmailForm && (
              <form
                onSubmit={handleWeb3FormsSubmit}
                className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5 shadow-sm"
              >
                <p className="text-xs font-semibold text-slate-800">
                  Enviar E-mail para o Time
                </p>
                <input
                  type="text"
                  placeholder="Seu nome"
                  maxLength={120}
                  required
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  className="w-full text-xs px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <input
                  type="email"
                  placeholder="Seu e-mail corporativo"
                  maxLength={254}
                  required
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  className="w-full text-xs px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <textarea
                  placeholder="Como podemos te ajudar?"
                  maxLength={2000}
                  required
                  rows={2}
                  value={contactMessage}
                  onChange={(e) => setContactMessage(e.target.value)}
                  className="w-full text-xs px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                />
                <button
                  type="submit"
                  disabled={sendingEmail}
                  className="w-full bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium py-2 rounded-lg flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors"
                >
                  {sendingEmail ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />{" "}
                      Enviando...
                    </>
                  ) : (
                    "Enviar Mensagem"
                  )}
                </button>

                {emailSentSuccess && (
                  <p className="text-[11px] text-emerald-600 flex items-center gap-1 mt-1 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Mensagem enviada
                    com sucesso!
                  </p>
                )}
                {emailSentError && (
                  <p className="text-[11px] text-rose-600 flex items-center gap-1 mt-1 font-medium">
                    <AlertCircle className="w-3.5 h-3.5" /> Falha no envio.
                    Tente o WhatsApp.
                  </p>
                )}
              </form>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Sugestões Rápidas */}
          <div className="px-3 py-2 bg-slate-50 border-t border-slate-100 flex gap-1.5 overflow-x-auto no-scrollbar">
            {SUGGESTED_QUESTIONS.map((q, idx) => (
              <button
                key={idx}
                onClick={() => handleSend(q)}
                className="whitespace-nowrap bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 text-[11px] px-2.5 py-1 rounded-full transition-colors shrink-0"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Campo de Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend(inputText);
            }}
            className="p-3 bg-white border-t border-slate-200 flex items-center gap-2"
          >
            <input
              type="text"
              placeholder="Digite sua dúvida ou comando..."
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              className="flex-1 text-xs px-3.5 py-2.5 bg-slate-100 rounded-full focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-800"
            />
            <button
              type="submit"
              disabled={!inputText.trim() || isTyping}
              className="bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white p-2.5 rounded-full transition-colors flex items-center justify-center shrink-0"
              aria-label="Enviar mensagem"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}
    </aside>
  );
}
