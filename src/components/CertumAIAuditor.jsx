import { useState, useRef, useEffect } from 'react';
import {
  Bot,
  Send,
  BookOpen,
  ShieldCheck,
  Sparkles,
  Scale,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../supabaseClient';
import { formatBRLFromCents } from '../engine/xmlParser';

const LOCAL_LEGAL_BASE = [
  {
    keywords: ['2027', 'cbs', 'virada'],
    title: 'Virada de 2027: CBS cheia e fim de PIS/Cofins',
    citation: 'EC 132/2023, Art. 126 do ADCT e LC 214/2025',
    rule: 'Em 2027, PIS e Cofins são extintos e a CBS passa a ser cobrada pela alíquota de referência estimada de 8,8%, com IBS inicial de 0,1% nesta simulação. O valor exibido no Certum já é líquido dos créditos estimados informados nos parâmetros; para Lucro Real, mapear créditos de insumos, energia, frete e serviços é decisivo para não superestimar a carga.',
  },
  {
    keywords: ['split', 'caixa', 'pix', 'cartao', 'retencao', 'giro', 'pagamento'],
    title: 'Split Payment & Liquidação Financeira',
    citation: 'LC 214/2025, Arts. 31 a 35 (Recolhimento na Liquidação Financeira)',
    rule: 'Na liquidação eletrônica (Pix, Cartão, Boleto/TED), a instituição financeira segrega e recolhe automaticamente o IBS e a CBS devidos, descontando os créditos já escriturados pelo contribuinte.',
  },
  {
    keywords: ['cesta', 'basica', 'arroz', 'feijao', 'zero', 'alimento', 'leite', 'carne'],
    title: 'Cesta Básica Nacional de Alimentos',
    citation: 'LC 214/2025, Art. 125 e Anexo I (Alíquota Zero de IBS e CBS)',
    rule: 'Os produtos integrantes da Cesta Básica Nacional possuem redução de 100% das alíquotas de IBS e CBS (alíquota zero), mantendo a apropriação de créditos nas etapas anteriores.',
  },
  {
    keywords: ['saude', 'medicamento', 'hospital', 'clinica', 'agro', 'insumo', '60'],
    title: 'Redução de 60% na Alíquota Padrão',
    citation: 'LC 214/2025, Arts. 129 a 138 e Anexos IV, V e IX',
    rule: 'Medicamentos, dispositivos médicos, serviços de saúde, educação e insumos agropecuários contam com redução de 60% sobre a alíquota de referência (resultando em ~10,60% efetivos).',
  },
  {
    keywords: ['simples', 'das', 'fora', 'credito', 'b2b', 'fornecedor'],
    title: 'Simples Nacional: Recolhimento por Dentro vs. Por Fora',
    citation: 'LC 214/2025, Art. 41 (Opção pelo Regime Regular de IBS/CBS)',
    rule: 'Empresas do Simples Nacional podem optar por apurar IBS/CBS pelo regime regular ("por fora" do DAS) para transferir 100% do crédito financeiro integral aos seus clientes B2B.',
  },
  {
    keywords: ['seletivo', 'pecado', 'refrigerante', 'bebida', 'cigarro', '2202'],
    title: 'Imposto Seletivo (IS) e Vedação de Crédito',
    citation: 'EC 132/2023, Art. 153, VIII e LC 214/2025, Arts. 409 a 412',
    rule: 'Incide sobre bens prejudiciais à saúde ou ao meio ambiente (como bebidas açucaradas e alcoólicas). Conforme o Art. 412, o Imposto Seletivo não gera crédito financeiro na cadeia.',
  },
  {
    keywords: ['transicao', '2026', 'teste', '0,9', '0,1', 'aliquota'],
    title: 'Fase de Teste da Transição Tributária',
    citation: 'EC 132/2023, Art. 125 do ADCT e LC 214/2025, Arts. 343 a 346',
    rule: 'A transição inicia com alíquota de teste de 0,90% de CBS e 0,10% de IBS (total 1,00%), valor integralmente compensável com PIS/COFINS devidos no mesmo período.',
  },
];

const FALLBACK_LEGAL = {
  title: 'Regra Geral da Não-Cumulatividade Plena (IVA Dual)',
  citation: 'EC 132/2023 e LC 214/2025, Arts. 14 e 28 a 30',
  rule: 'O sistema substitui PIS, COFINS, IPI, ICMS e ISS por CBS (Federal) e IBS (Estados/Municípios), com alíquota de referência projetada de 26,50% e crédito financeiro amplo sobre insumos e despesas operacionais.',
};

const QUICK_PROMPTS = [
  'Como blindar minha margem líquida nesta NF-e?',
  'Qual o impacto real do Split Payment no meu caixa?',
  'Quais itens desta nota têm benefício fiscal na LC 214/2025?',
  'Vale a pena optar pelo recolhimento por fora no Simples Nacional?',
];

/** Normaliza texto para matching determinístico (sem acento, minúsculo). */
function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/** Formata centavos com segurança, aceitando null/undefined. */
function safeBRL(cents) {
  const n = Number(cents);
  return Number.isFinite(n) ? formatBRLFromCents(n) : '—';
}

let messageSeq = 1;
function nextMessageId() {
  return `msg-${messageSeq++}`;
}

export default function CertumAIAuditor({
  parsedNFe,
  taxAnalysis,
  financialSimulation,
  gatekeeperReport,
  organizationId,
}) {
  const [question, setQuestion] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [messages, setMessages] = useState(() => [
    {
      id: nextMessageId(),
      role: 'assistant',
      text: 'Olá! Sou o Assistente Tributário do Certum Fiscal. Estou conectado aos números estimados nesta simulação desta NF-e e à base normativa da EC 132/2023 e LC 214/2025. O que você deseja analisar?',
      citation: 'Base Normativa Auditada • LC 214/2025 & EC 132/2023',
    },
  ]);

  const messagesEndRef = useRef(null);
  const hasMountedRef = useRef(false);

  // Só rola após o primeiro render, e sem "puxar" a página inteira.
  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages, isThinking]);

  async function fetchDbKnowledge(qLower) {
    if (!isSupabaseConfigured || !supabase) return null;

    try {
      const { data, error } = await supabase
        .from('tax_knowledge_base')
        .select('topic, legal_citation, summary')
        .limit(20);

      if (error || !Array.isArray(data) || data.length === 0) return null;

      return (
        data.find((row) => {
          const topic = normalize(row.topic);
          if (topic.length < 4) return false;
          if (qLower.includes(topic)) return true;
          const topicWords = topic.split(/\s+/).filter((w) => w.length > 4);
          return topicWords.some((w) => qLower.includes(w));
        }) || null
      );
    } catch (err) {
      console.warn('[CertumAIAuditor] Falha ao consultar Supabase:', err);
      return null;
    }
  }

  function buildContextualAnalysis(qLower) {
    const nfNumber = parsedNFe?.ide?.nNF;
    const hasFullContext =
      nfNumber &&
      taxAnalysis?.summary &&
      financialSimulation?.cashflow &&
      financialSimulation?.pricing &&
      gatekeeperReport?.isCertified;

    if (!hasFullContext) return null;

    const totalBase = safeBRL(taxAnalysis.summary.totalNetBaseCents);
    const currentTax = safeBRL(taxAnalysis.summary.totalCurrentTaxCents);
    const fullNetTax = safeBRL(taxAnalysis.summary.totalFullNetTaxCents);
    const splitRetained = safeBRL(financialSimulation.cashflow.splitRetentionCents);
    const netCash = safeBRL(financialSimulation.cashflow.netCashInHandCents);
    const suggestedPrice = safeBRL(financialSimulation.pricing.suggestedTotalPriceCents);
    const adjPercent = Number(
      financialSimulation.pricing.priceAdjustmentPercent ?? 0
    ).toFixed(2);
    const deltaCents = Number(taxAnalysis.summary.totalNetDeltaCents ?? 0);
    const digitalShare = Math.round(
      Number(financialSimulation.cashflow.digitalPaymentShare ?? 0) * 100
    );

    const itemsSummary = (taxAnalysis.items || [])
      .map(
        (it) =>
          `• Item ${it.nItem} (${it.xProd} | NCM ${it.ncm}): ${
            it.classification?.category ?? '—'
          } — Alíquota efetiva ${(
            Number(it.classification?.totalEffectiveRate ?? 0) * 100
          ).toFixed(2)}% (${it.classification?.legalBasis ?? '—'}).`
      )
      .join('\n');

    if (qLower.includes('2027') || qLower.includes('cbs') || qLower.includes('virada')) {
      return `Na NF-e #${nfNumber}, a Virada de 2027 estimada é ${safeBRL(taxAnalysis.summary.total2027NetTaxCents)} (CBS 8,8% + IBS 0,1%, líquida dos créditos estimados), contra ${currentTax} hoje e ${fullNetTax} no regime pleno.`;
    }
    if (qLower.includes('split') || qLower.includes('caixa') || qLower.includes('giro')) {
      return `Na NF-e #${nfNumber} (valor base ${totalBase}), com ${digitalShare}% de liquidação eletrônica, o Split Payment reterá automaticamente ${splitRetained} no ato do pagamento, liberando ${netCash} líquidos no seu caixa imediato.`;
    }

    if (qLower.includes('margem') || qLower.includes('preco') || qLower.includes('preço')) {
      return deltaCents > 0
        ? `Na NF-e #${nfNumber}, a carga líquida sobe de ${currentTax} para ${fullNetTax}. Para preservar 100% da sua margem líquida atual sem absorver prejuízo, o faturamento desta nota deve ser reajustado de ${totalBase} para ${suggestedPrice} (+${adjPercent}%).`
        : `Na NF-e #${nfNumber}, sua carga tributária líquida cai de ${currentTax} para ${fullNetTax}. Você mantém sua margem intacta preservando o preço de ${totalBase} ou ganha margem extra.`;
    }

    if (qLower.includes('item') || qLower.includes('beneficio') || qLower.includes('ncm')) {
      return itemsSummary
        ? `Auditoria item a item da NF-e #${nfNumber}:\n${itemsSummary}`
        : `A NF-e #${nfNumber} não possui itens detalhados para auditoria.`;
    }

    const sign = deltaCents > 0 ? '+' : '';
    return `Diagnóstico estimado da NF-e #${nfNumber} (Selo ${gatekeeperReport.badgeText ?? 'Estimativa'}):\n• Carga Atual: ${currentTax} → IVA Pleno Líquido: ${fullNetTax}\n• Retenção Split Payment: ${splitRetained}\n• Preço Sugerido para Blindar Margem: ${suggestedPrice} (${sign}${adjPercent}%)`;
  }

  async function buildDeterministicAuditAnswer(userQuestion) {
    const qLower = normalize(userQuestion);
    const dbKnowledge = await fetchDbKnowledge(qLower);

    const matchedLegal =
      LOCAL_LEGAL_BASE.find((entry) =>
        entry.keywords.some((kw) => qLower.includes(normalize(kw)))
      ) || FALLBACK_LEGAL;

    const citation = dbKnowledge?.legal_citation || matchedLegal.citation;
    const legalRule = dbKnowledge?.summary || matchedLegal.rule;

    const contextual = buildContextualAnalysis(qLower);

    if (contextual) {
      return {
        text: `${contextual}\n\nFundamentação Normativa (${matchedLegal.title}): ${legalRule}`,
        citation,
      };
    }

    return {
      text: `Fundamentação Normativa (${matchedLegal.title}): ${legalRule}\n\nDica: Selecione uma NF-e de exemplo ou carregue um arquivo .xml acima para eu calcular os valores estimados desta simulação.`,
      citation,
    };
  }

  async function persistLearningLog(payload) {
    if (!isSupabaseConfigured || !supabase) return;
    try {
      await supabase.from('ai_learning_logs').insert([payload]);
    } catch (err) {
      console.warn('[CertumAIAuditor] Falha ao registrar log de aprendizado:', err);
    }
  }

  async function handleAsk(customQuestion) {
    const finalQuestion = (customQuestion || question).trim();
    if (!finalQuestion || isThinking) return;

    setMessages((prev) => [
      ...prev,
      { id: nextMessageId(), role: 'user', text: finalQuestion },
    ]);
    if (!customQuestion) setQuestion('');
    setIsThinking(true);

    try {
      const response = await buildDeterministicAuditAnswer(finalQuestion);

      setMessages((prev) => [
        ...prev,
        {
          id: nextMessageId(),
          role: 'assistant',
          text: response.text,
          citation: response.citation,
        },
      ]);

      await persistLearningLog({
        organization_id: organizationId || null,
        user_question: finalQuestion,
        ai_response: response.text,
        legal_reference: response.citation,
        audit_hash: gatekeeperReport?.signatureHash || null,
      });
    } catch (err) {
      console.error('[CertumAIAuditor] Erro ao gerar resposta:', err);
      setMessages((prev) => [
        ...prev,
        {
          id: nextMessageId(),
          role: 'assistant',
          text: 'Não foi possível auditar a resposta agora. Tente novamente em instantes.',
          citation: 'Erro interno • tente novamente',
        },
      ]);
    } finally {
      setIsThinking(false);
    }
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleAsk();
    }
  }

  return (
    <div className="card" style={{ marginTop: '1.5rem' }}>
      {/* Cabeçalho */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '0.75rem',
          paddingBottom: '1rem',
          borderBottom: '1px solid var(--border-light)',
          marginBottom: '1rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
          <ShieldCheck size={20} aria-hidden="true" />
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Assistente Tributário</h2>
          {gatekeeperReport?.isCertified && (
            <span
              style={{
                fontSize: '0.72rem',
                padding: '0.15rem 0.5rem',
                borderRadius: '999px',
                background: 'rgba(22, 163, 74, 0.12)',
                color: '#16a34a',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <Sparkles size={12} aria-hidden="true" />
              Estimativa
            </span>
          )}
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.4rem',
            fontSize: '0.8rem',
            opacity: 0.75,
          }}
        >
          <Scale size={14} aria-hidden="true" />
          <span>LC 214/2025 &amp; EC 132/2023</span>
        </div>
      </div>

      {/* Histórico de mensagens */}
      <div
        style={{
          maxHeight: '380px',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.85rem',
          paddingRight: '0.25rem',
          marginBottom: '1rem',
        }}
        role="log"
        aria-live="polite"
      >
        {messages.map((msg) => (
          <div
            key={msg.id}
            style={{
              display: 'flex',
              gap: '0.6rem',
              alignItems: 'flex-start',
              flexDirection: msg.role === 'user' ? 'row-reverse' : 'row',
            }}
          >
            <div
              aria-hidden="true"
              style={{
                flexShrink: 0,
                width: 30,
                height: 30,
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background:
                  msg.role === 'user'
                    ? 'rgba(37, 99, 235, 0.15)'
                    : 'rgba(22, 163, 74, 0.15)',
                color: msg.role === 'user' ? '#2563eb' : '#16a34a',
              }}
            >
              {msg.role === 'user' ? <Bot size={16} /> : <ShieldCheck size={16} />}
            </div>
            <div
              style={{
                maxWidth: '82%',
                padding: '0.65rem 0.85rem',
                borderRadius: '0.6rem',
                background:
                  msg.role === 'user'
                    ? 'rgba(37, 99, 235, 0.08)'
                    : 'var(--surface-soft, rgba(0,0,0,0.03))',
                border: '1px solid var(--border-light)',
                whiteSpace: 'pre-wrap',
                fontSize: '0.875rem',
                lineHeight: 1.45,
              }}
            >
              {msg.text}
              {msg.citation && (
                <div
                  style={{
                    marginTop: '0.5rem',
                    paddingTop: '0.4rem',
                    borderTop: '1px dashed var(--border-light)',
                    fontSize: '0.72rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    opacity: 0.75,
                  }}
                >
                  <BookOpen size={12} aria-hidden="true" />
                  <span>{msg.citation}</span>
                </div>
              )}
            </div>
          </div>
        ))}

        {isThinking && (
          <div
            style={{
              display: 'flex',
              gap: '0.6rem',
              alignItems: 'center',
              opacity: 0.7,
              fontSize: '0.85rem',
            }}
          >
            <ShieldCheck size={16} aria-hidden="true" />
            <span>Auditando resposta na base normativa…</span>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Prompts rápidos */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '0.4rem',
          marginBottom: '0.75rem',
        }}
      >
        {QUICK_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            onClick={() => handleAsk(prompt)}
            disabled={isThinking}
            aria-label={`Perguntar: ${prompt}`}
            style={{
              fontSize: '0.75rem',
              padding: '0.35rem 0.65rem',
              borderRadius: '999px',
              border: '1px solid var(--border-light)',
              background: 'transparent',
              cursor: isThinking ? 'not-allowed' : 'pointer',
              opacity: isThinking ? 0.5 : 1,
            }}
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Input */}
      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-end' }}>
        <textarea
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Pergunte sobre split payment, margem, NCM, Simples Nacional…"
          rows={2}
          disabled={isThinking}
          aria-label="Pergunta para o Oráculo Tributário"
          style={{
            flex: 1,
            resize: 'none',
            padding: '0.55rem 0.75rem',
            borderRadius: '0.5rem',
            border: '1px solid var(--border-light)',
            fontFamily: 'inherit',
            fontSize: '0.875rem',
            outline: 'none',
          }}
        />
        <button
          type="button"
          onClick={() => handleAsk()}
          disabled={isThinking || !question.trim()}
          aria-label="Enviar pergunta"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.35rem',
            padding: '0.6rem 0.9rem',
            borderRadius: '0.5rem',
            border: 'none',
            cursor: isThinking || !question.trim() ? 'not-allowed' : 'pointer',
            opacity: isThinking || !question.trim() ? 0.5 : 1,
            background: '#2563eb',
            color: '#fff',
            fontSize: '0.85rem',
            fontWeight: 600,
          }}
        >
          <Send size={14} aria-hidden="true" />
          Enviar
        </button>
      </div>
    </div>
  );
}