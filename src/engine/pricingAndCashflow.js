/**
 * MÓDULO 3: SIMULADOR DE MARGEM, ENGENHARIA DE PREÇO & SPLIT PAYMENT
 * Atende empresas de todos os portes e regimes (Simples Nacional, Lucro Presumido e Lucro Real).
 * Calcula:
 * 1) Impacto no Caixa pelo Split Payment (LC 214/2025, Arts. 31-35)
 * 2) Erosão da Margem Líquida se o preço atual for mantido
 * 3) Novo Preço de Venda Sugerido (Global e Item a Item) para preservar a margem
 * 4) Plano de Ação Prescritivo ("O que fazer e como fazer")
 */

/**
 * Executa a modelagem financeira, de fluxo de caixa e precificação
 * @param {Object} parsedNFe - Retorno do Módulo 1 (parseNFeXML)
 * @param {Object} taxAnalysis - Retorno do Módulo 2 (calculateReformTaxes)
 * @param {Object} financialParams - Parâmetros financeiros da empresa
 */
export function simulatePricingAndCashflow(parsedNFe, taxAnalysis, financialParams = {}) {
  if (!parsedNFe || !taxAnalysis) {
    throw new Error('Dados fiscais insuficientes para a simulação financeira.');
  }

  // Parâmetros configuráveis pela empresa (com padrões realistas de mercado)
  const cmvRatio =
    typeof financialParams.cmvRatio === 'number'
      ? Math.max(0.1, Math.min(0.9, financialParams.cmvRatio))
      : 0.52; // Custo da Mercadoria Vendida / Insumos (padrão 52%)

  const operatingExpenseRatio =
    typeof financialParams.operatingExpenseRatio === 'number'
      ? Math.max(0.05, Math.min(0.6, financialParams.operatingExpenseRatio))
      : 0.20; // Despesas Fixas, Folha e Operacionais (padrão 20%)

  const digitalPaymentShare =
    typeof financialParams.digitalPaymentShare === 'number'
      ? Math.max(0, Math.min(1, financialParams.digitalPaymentShare))
      : 0.85; // % das vendas liquidadas via Pix, Cartão ou Boleto sujeitos a Split Payment

  const companyRegime = financialParams.companyRegime || (parsedNFe.emitter.crt === '1' ? 'SIMPLES' : 'NORMAL');

  const revenueCents = taxAnalysis.summary.totalNetBaseCents;
  const currentTaxCents = taxAnalysis.summary.totalCurrentTaxCents;
  const fullGrossTaxCents = taxAnalysis.summary.totalFullGrossTaxCents;
  const estimatedCreditCents = taxAnalysis.summary.totalEstimatedCreditCents;
  const fullNetTaxCents = taxAnalysis.summary.totalFullNetTaxCents;

  // 1. Custos Operacionais e Margem Líquida Atual (em centavos inteiros)
  const cmvCents = Math.round(revenueCents * cmvRatio);
  const opExCents = Math.round(revenueCents * operatingExpenseRatio);

  const currentNetProfitCents = revenueCents - currentTaxCents - cmvCents - opExCents;
  const currentNetMargin = revenueCents > 0 ? currentNetProfitCents / revenueCents : 0;

  // 2. Margem Líquida Pós-Reforma (se a empresa NÃO ajustar preços)
  const postReformNetProfitCents = revenueCents - fullNetTaxCents - cmvCents - opExCents;
  const postReformNetMargin = revenueCents > 0 ? postReformNetProfitCents / revenueCents : 0;
  const marginErosionPoints = (postReformNetMargin - currentNetMargin) * 100; // em pontos percentuais

  // 3. Impacto do Split Payment no Fluxo de Caixa (LC 214/2025, Art. 31)
  // Na liquidação eletrônica, o banco/adquirente retém automaticamente o débito de IBS/CBS
  // descontado dos créditos já escriturados pelo contribuinte no sistema da Receita/CG-IBS.
  const splitRetentionCents = Math.round(fullNetTaxCents * digitalPaymentShare);
  const netCashInHandCents = Math.max(0, revenueCents - splitRetentionCents);
  const workingCapitalImpactCents = splitRetentionCents;

  // 4. Engenharia Reversa de Preço (Preservação Integral da Margem Líquida)
  // Calcula o preço necessário para absorver a variação tributária líquida mantendo o lucro em R$
  const taxDeltaCents = fullNetTaxCents - currentTaxCents;
  const suggestedTotalPriceCents = Math.max(
    revenueCents,
    revenueCents + taxDeltaCents
  );
  const priceAdjustmentPercent =
    revenueCents > 0 ? ((suggestedTotalPriceCents - revenueCents) / revenueCents) * 100 : 0;

  // 5. Precificação Item a Item (para atualização imediata do ERP / Tabela de Vendas)
  const itemPricing = taxAnalysis.items.map((item) => {
    const itemDeltaCents = item.taxes.netDeltaCents;
    const suggestedItemTotalCents = Math.max(0, item.netBaseCents + itemDeltaCents);
    const qty = item.qCom > 0 ? item.qCom : 1;
    const suggestedUnitPriceCents = Math.round(suggestedItemTotalCents / qty);
    const itemAdjustmentPercent =
      item.netBaseCents > 0 ? (itemDeltaCents / item.netBaseCents) * 100 : 0;

    return {
      nItem: item.nItem,
      cProd: item.cProd,
      xProd: item.xProd,
      ncm: item.ncm,
      category: item.classification.category,
      currentUnitPriceCents: item.vUnComCents,
      suggestedUnitPriceCents,
      currentTotalCents: item.netBaseCents,
      suggestedTotalCents: suggestedItemTotalCents,
      adjustmentPercent: itemAdjustmentPercent,
      recommendation:
        itemDeltaCents > 0
          ? `Reajustar preço em +${itemAdjustmentPercent.toFixed(2)}% para blindar margem`
          : itemDeltaCents < 0
          ? `Ganho tributário de ${Math.abs(itemAdjustmentPercent).toFixed(2)}%: oportunidade de ganhar market share ou ampliar margem`
          : 'Manter preço atual (neutralidade tributária)',
    };
  });

  // 6. Análise Estratégica para Simples Nacional vs. Regime Regular (Art. 41 LC 214/2025)
  const b2bCreditTransferPotentialCents = fullGrossTaxCents;
  const regimeStrategy =
    companyRegime === 'SIMPLES'
      ? {
          regimeTitle: 'Simples Nacional — Decisão Estratégica (Art. 41, LC 214/2025)',
          summary:
            'No Simples Nacional padrão, você recolhe IBS/CBS reduzido no DAS, mas transfere crédito limitado ao cliente B2B. Se seus clientes forem empresas do Regime Regular, optar pelo recolhimento "por fora" permite transferir 100% do crédito integral de IBS/CBS.',
          creditTransferredToClientCents: b2bCreditTransferPotentialCents,
        }
      : {
          regimeTitle: 'Regime Regular (Lucro Real / Presumido) — Não-Cumulatividade Plena',
          summary:
            'Você apropria 100% dos créditos financeiros sobre compras, energia, frete e serviços (exceto uso/consumo pessoal) e destaca IBS/CBS integral para seu cliente.',
          creditTransferredToClientCents: b2bCreditTransferPotentialCents,
        };

  // 7. Plano de Ação Prescritivo ("O que fazer e como fazer")
  const actionPlan = buildActionPlan({
    taxDeltaCents,
    priceAdjustmentPercent,
    splitRetentionCents,
    estimatedCreditCents,
    companyRegime,
    items: taxAnalysis.items,
  });

  return {
    assumptions: {
      cmvRatio,
      operatingExpenseRatio,
      digitalPaymentShare,
      companyRegime,
    },
    profitability: {
      revenueCents,
      cmvCents,
      opExCents,
      currentNetProfitCents,
      currentNetMargin,
      postReformNetProfitCents,
      postReformNetMargin,
      marginErosionPoints,
    },
    cashflow: {
      splitRetentionCents,
      netCashInHandCents,
      workingCapitalImpactCents,
      digitalPaymentShare,
    },
    pricing: {
      currentTotalPriceCents: revenueCents,
      suggestedTotalPriceCents,
      priceAdjustmentPercent,
      itemPricing,
    },
    regimeStrategy,
    actionPlan,
  };
}

/**
 * Gera recomendações práticas e acionáveis para a diretoria e contabilidade
 */
function buildActionPlan({
  taxDeltaCents,
  priceAdjustmentPercent,
  splitRetentionCents,
  estimatedCreditCents,
  companyRegime,
  items,
}) {
  const steps = [];

  if (taxDeltaCents > 0) {
    steps.push({
      priority: 'ALTA',
      title: 'Atualizar Tabela de Preços e Mark-up no ERP',
      whatToDo: `Aplicar reajuste médio de +${priceAdjustmentPercent.toFixed(2)}% nos itens onerados pela alíquota de 26,5%.`,
      howToDo: 'Exporte a tabela item a item deste laudo em CSV e importe os novos preços unitários sugeridos no cadastro comercial antes da virada de alíquota.',
    });
  } else {
    steps.push({
      priority: 'OPORTUNIDADE',
      title: 'Estratégia Comercial de Ganho de Margem ou Volume',
      whatToDo: 'Esta operação apresenta redução líquida de carga tributária na Reforma.',
      howToDo: 'Avalie manter o preço atual para capturar lucro líquido extra ou repassar parte do desconto para vencer concorrências B2B.',
    });
  }

  if (splitRetentionCents > 0) {
    steps.push({
      priority: 'ALTA',
      title: 'Blindagem de Capital de Giro contra o Split Payment',
      whatToDo: 'Preparar o caixa para a retenção automática de IBS/CBS na liquidação via Pix, Cartão e Boleto.',
      howToDo: 'Revise prazos de recebimento com clientes (evite conceder prazos longos sem antecipação) e alinhe o vencimento de fornecedores com o ciclo financeiro.',
    });
  }

  steps.push({
    priority: 'MÉDIA',
    title: 'Auditoria de Créditos Financeiros na Cadeia de Suprimentos',
    whatToDo: 'Garantir que 100% das compras de insumos, fretes, energia e serviços gerem crédito aproveitável.',
    howToDo:
      companyRegime === 'SIMPLES'
        ? 'Compare fornecedores do Simples vs. Regime Regular: compras de fornecedores no Regime Regular geram crédito integral de IBS/CBS.'
        : 'Exija notas fiscais com destaque correto de IBS/CBS e evite fornecedores irregulares ou inadimplentes (onde o crédito fica travado até a liquidação).',
  });

  const hasZeroOrReduced = items.some((i) => i.classification.reductionPercent > 0);
  if (hasZeroOrReduced) {
    steps.push({
      priority: 'CONFORMIDADE',
      title: 'Saneamento Cadastral de NCMs Beneficiados (LC 214/2025)',
      whatToDo: 'Proteger os itens enquadrados na Cesta Básica (0%) ou Redução de 60% (Saúde/Agro).',
      howToDo: 'Valide os 8 dígitos do NCM junto à contabilidade para evitar recolhimento indevido na alíquota cheia de 26,5%.',
    });
  }

  return steps;
}
