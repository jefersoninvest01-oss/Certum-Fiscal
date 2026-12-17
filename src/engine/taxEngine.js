/**
 * MÓDULO 2: MOTOR TRIBUTÁRIO REFORMA (EC 132/2023 & LC 214/2025)
 * Classifica itens por NCM e calcula em centavos inteiros:
 * 1) Carga Atual (ICMS + IPI + PIS + COFINS)
 * 2) Transição Teste (0,9% CBS + 0,1% IBS)
 * 3) Regime Pleno Bruto e Líquido (após créditos financeiros não-cumulativos)
 */

// Alíquota de referência projetada (teto legal LC 214/2025)
export const STANDARD_IVA_RATE = 0.265; // 26,50% (8,80% CBS + 17,70% IBS)
export const STANDARD_CBS_SHARE = 0.088; // 8,80%
export const STANDARD_IBS_SHARE = 0.177; // 17,70%

// Alíquotas da Fase de Transição (Teste 2026)
export const TRANSITION_CBS_RATE = 0.009; // 0,90%
export const TRANSITION_IBS_RATE = 0.001; // 0,10%

// Virada de 2027: CBS cheia de referência + IBS inicial (estimativa de planejamento)
export const RATE_2027_CBS = 0.088; // 8,80%
export const RATE_2027_IBS = 0.001; // 0,10%
export const RATE_2027_TOTAL = RATE_2027_CBS + RATE_2027_IBS; // 8,90%

/**
 * Base de regras fiscais determinísticas por prefixo NCM (LC 214/2025)
 */
const NCM_RULES = [
  {
    prefixes: ['1006', '0713', '0401', '0201', '0202', '0207', '1101', '1102', '1507', '1701'],
    category: 'Cesta Básica Nacional',
    reductionPercent: 100,
    selectiveRate: 0,
    legalBasis: 'LC 214/2025, Art. 125 e Anexo I (Alíquota Zero)',
    badgeType: 'success',
  },
  {
    prefixes: ['3003', '3004', '9018', '9021', '3002'],
    category: 'Saúde, Medicamentos e Dispositivos Médicos',
    reductionPercent: 60,
    selectiveRate: 0,
    legalBasis: 'LC 214/2025, Arts. 129 a 131 e Anexos IV/V (Redução 60%)',
    badgeType: 'info',
  },
  {
    prefixes: ['3101', '3102', '3103', '3104', '3105', '2309', '1201'],
    category: 'Insumos Agropecuários e Alimentos In Natura',
    reductionPercent: 60,
    selectiveRate: 0,
    legalBasis: 'LC 214/2025, Art. 137 e Anexo IX (Redução 60%)',
    badgeType: 'info',
  },
  {
    prefixes: ['2202', '2203', '2208', '2402'],
    category: 'Regra Geral + Imposto Seletivo (IS)',
    reductionPercent: 0,
    selectiveRate: 0.05, // Estimativa referencial 5% IS para bebidas açucaradas/alcoólicas
    legalBasis: 'LC 214/2025, Art. 14 e Art. 409 (IVA Padrão + Imposto Seletivo)',
    badgeType: 'danger',
  },
];

/**
 * Classifica um NCM de 8 dígitos segundo os anexos da LC 214/2025
 */
export function classifyNCM(ncm) {
  const cleanNcm = String(ncm || '').replace(/\D/g, '');
  const matched = NCM_RULES.find((rule) =>
    rule.prefixes.some((prefix) => cleanNcm.startsWith(prefix))
  );

  if (matched) {
    const effectiveIvaRate = STANDARD_IVA_RATE * (1 - matched.reductionPercent / 100);
    return {
      ...matched,
      effectiveIvaRate,
      totalEffectiveRate: effectiveIvaRate + matched.selectiveRate,
    };
  }

  return {
    category: 'Regra Geral (Tributação Integral)',
    reductionPercent: 0,
    selectiveRate: 0,
    effectiveIvaRate: STANDARD_IVA_RATE,
    totalEffectiveRate: STANDARD_IVA_RATE,
    legalBasis: 'LC 214/2025, Art. 14 (Alíquota de Referência IBS + CBS)',
    badgeType: 'warning',
  };
}

/**
 * Calcula arredondamento determinístico em centavos inteiros
 */
function calcCentsRate(baseCents, rate) {
  return Math.round(Number(baseCents) * Number(rate));
}

/**
 * Executa a simulação tributária completa da NF-e parseada
 * @param {Object} parsedNFe - Retorno do Módulo 1 (parseNFeXML)
 * @param {Object} options - Parâmetros operacionais (ex: inputCreditRatio = % de insumos com crédito)
 */
export function calculateReformTaxes(parsedNFe, options = {}) {
  if (!parsedNFe || !Array.isArray(parsedNFe.items)) {
    throw new Error('Dados da NF-e inválidos para o motor tributário.');
  }

  // Percentual médio de créditos financeiros sobre compras/insumos (padrão 35% da receita bruta)
  const inputCreditRatio =
    typeof options.inputCreditRatio === 'number'
      ? Math.max(0, Math.min(0.85, options.inputCreditRatio))
      : 0.35;

  let totalNetBaseCents = 0;
  let totalCurrentTaxCents = 0;

  let totalTransitionCbsCents = 0;
  let totalTransitionIbsCents = 0;

  let total2027GrossTaxCents = 0;
  let total2027CreditCents = 0;
  let total2027NetTaxCents = 0;
  let totalFullIvaGrossCents = 0;
  let totalFullSelectiveCents = 0;
  let totalEstimatedCreditCents = 0;

  const auditedItems = parsedNFe.items.map((item) => {
    const classification = classifyNCM(item.ncm);
    const baseCents = item.netBaseCents;

    // 1. Carga Atual do Item
    const currentTaxCents = item.currentTaxes.totalCurrentTaxCents;
    const currentEffectiveRate = baseCents > 0 ? currentTaxCents / baseCents : 0;

    // 2. Transição Teste (0,9% CBS + 0,1% IBS)
    const transitionCbsCents = calcCentsRate(baseCents, TRANSITION_CBS_RATE);
    const transitionIbsCents = calcCentsRate(baseCents, TRANSITION_IBS_RATE);
    const transitionTotalCents = transitionCbsCents + transitionIbsCents;

    // 3. Virada de 2027 (CBS 8,8% + IBS 0,1%, respeitando redução do item)
    const rate2027 = RATE_2027_TOTAL * (1 - classification.reductionPercent / 100);
    const tax2027GrossCents = calcCentsRate(baseCents, rate2027);
    const credit2027Cents = calcCentsRate(tax2027GrossCents, inputCreditRatio);
    const tax2027NetCents = Math.max(0, tax2027GrossCents - credit2027Cents);

    // 4. Regime Pleno Bruto (IBS + CBS + eventual Imposto Seletivo)
    const fullIvaGrossCents = calcCentsRate(baseCents, classification.effectiveIvaRate);
    const fullSelectiveCents = calcCentsRate(baseCents, classification.selectiveRate);
    const fullGrossTotalCents = fullIvaGrossCents + fullSelectiveCents;

    // Crédito financeiro não-cumulativo estimado (proporcional à alíquota efetiva de IVA)
    // Obs: Imposto Seletivo não gera crédito financeiro (LC 214/2025, Art. 412)
    const creditCents = calcCentsRate(fullIvaGrossCents, inputCreditRatio);
    const fullNetTaxCents = Math.max(0, fullGrossTotalCents - creditCents);

    // Variação líquida em relação à carga atual (positivo = aumento de carga; negativo = economia)
    const netDeltaCents = fullNetTaxCents - currentTaxCents;

    totalNetBaseCents += baseCents;
    totalCurrentTaxCents += currentTaxCents;
    totalTransitionCbsCents += transitionCbsCents;
    totalTransitionIbsCents += transitionIbsCents;
    total2027GrossTaxCents += tax2027GrossCents;
    total2027CreditCents += credit2027Cents;
    total2027NetTaxCents += tax2027NetCents;
    totalFullIvaGrossCents += fullIvaGrossCents;
    totalFullSelectiveCents += fullSelectiveCents;
    totalEstimatedCreditCents += creditCents;

    return {
      ...item,
      classification,
      taxes: {
        currentTaxCents,
        currentEffectiveRate,
        transitionCbsCents,
        transitionIbsCents,
        transitionTotalCents,
        rate2027,
        tax2027GrossCents,
        credit2027Cents,
        tax2027NetCents,
        fullIvaGrossCents,
        fullSelectiveCents,
        fullGrossTotalCents,
        creditCents,
        fullNetTaxCents,
        netDeltaCents,
      },
    };
  });

  const totalTransitionTaxCents = totalTransitionCbsCents + totalTransitionIbsCents;
  const totalFullGrossTaxCents = totalFullIvaGrossCents + totalFullSelectiveCents;
  const totalFullNetTaxCents = Math.max(0, totalFullGrossTaxCents - totalEstimatedCreditCents);
  const totalNetDeltaCents = totalFullNetTaxCents - totalCurrentTaxCents;

  const currentOverallRate =
    totalNetBaseCents > 0 ? totalCurrentTaxCents / totalNetBaseCents : 0;
  const fullNetOverallRate =
    totalNetBaseCents > 0 ? totalFullNetTaxCents / totalNetBaseCents : 0;

  return {
    parameters: {
      standardIvaRate: STANDARD_IVA_RATE,
      inputCreditRatio,
    },
    items: auditedItems,
    summary: {
      totalNetBaseCents,
      totalCurrentTaxCents,
      currentOverallRate,
      totalTransitionCbsCents,
      totalTransitionIbsCents,
      totalTransitionTaxCents,
      total2027GrossTaxCents,
      total2027CreditCents,
      total2027NetTaxCents,
      totalFullIvaGrossCents,
      totalFullSelectiveCents,
      totalFullGrossTaxCents,
      totalEstimatedCreditCents,
      totalFullNetTaxCents,
      fullNetOverallRate,
      totalNetDeltaCents,
    },
  };
}
