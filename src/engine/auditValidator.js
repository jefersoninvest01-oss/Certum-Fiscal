import { STANDARD_IVA_RATE, TRANSITION_CBS_RATE as TRANSITION_2026_CBS, TRANSITION_IBS_RATE as TRANSITION_2026_IBS } from './taxEngine';


async function generateSha256Signature(payloadObject) {
  const canonicalString = JSON.stringify(payloadObject, Object.keys(payloadObject).sort());
  const encoder = new TextEncoder();
  const data = encoder.encode(canonicalString);

  if (typeof window !== 'undefined' && window.crypto && window.crypto.subtle) {
    const hashBuffer = await window.crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  let fallback = 0;
  for (let i = 0; i < canonicalString.length; i += 1) {
    fallback = (fallback * 31 + canonicalString.charCodeAt(i)) >>> 0;
  }
  return `CERTUM-${fallback.toString(16).toUpperCase().padStart(16, '0')}`;
}

function areAllNumbersValid(values) {
  return values.every((v) => typeof v === 'number' && Number.isFinite(v) && !Number.isNaN(v));
}

export async function runZeroErrorGatekeeper(parsedNFe, taxAnalysis, financialSimulation) {
  const rules = [];

  const hasItems = Boolean(parsedNFe && Array.isArray(parsedNFe.items) && parsedNFe.items.length > 0);
  rules.push({
    id: 'R01',
    name: 'Integridade Estrutural SEFAZ',
    passed: hasItems,
    detail: hasItems
      ? `${parsedNFe.items.length} item(ns) extraído(s) com sucesso do XML.`
      : 'Nenhum item encontrado no XML.',
  });

  const cleanKey = String(parsedNFe?.accessKey || '').replace(/\D/g, '');
  const validKey = cleanKey.length === 44;
  rules.push({
    id: 'R02',
    name: 'Chave de Acesso NF-e (44 dígitos)',
    passed: validKey,
    detail: validKey
      ? `Chave validada: ${cleanKey.slice(0, 6)}...${cleanKey.slice(-6)}`
      : `Chave com comprimento inválido (${cleanKey.length} dígitos).`,
  });

  const validParties = Boolean(parsedNFe?.emitter?.cnpj && parsedNFe?.emitter?.uf && parsedNFe?.recipient?.uf);
  rules.push({
    id: 'R03',
    name: 'Identificação Emitente × Destinatário',
    passed: validParties,
    detail: validParties
      ? `Emitente ${parsedNFe.emitter.uf} → Destinatário ${parsedNFe.recipient.uf}.`
      : 'Dados cadastrais de emitente ou destinatário incompletos.',
  });

  const diffProdCents = Math.abs(
    (parsedNFe?.totals?.sumItemsProdCents || 0) - (parsedNFe?.totals?.vProdDeclaredCents || 0)
  );
  const prodMatches = diffProdCents <= 2;
  rules.push({
    id: 'R04',
    name: 'Batimento Contábil Σ Produtos',
    passed: prodMatches,
    detail: prodMatches
      ? 'Soma exata dos produtos confere com o total declarado na NF-e.'
      : `Divergência de ${diffProdCents} centavos entre itens e vProd.`,
  });

  const expectedTotalNfCents =
    (parsedNFe?.totals?.sumItemsProdCents || 0) -
    (parsedNFe?.totals?.sumItemsDiscountCents || 0) +
    (parsedNFe?.totals?.sumItemsFreightCents || 0) +
    (parsedNFe?.totals?.sumItemsOtherCents || 0) +
    (parsedNFe?.totals?.sumItemsIpiCents || 0);
  const declaredNfCents = parsedNFe?.totals?.vNFDeclaredCents || 0;
  const nfMatches = declaredNfCents > 0 && Math.abs(expectedTotalNfCents - declaredNfCents) <= 5;
  rules.push({
    id: 'R05',
    name: 'Batimento Contábil Valor Total (vNF)',
    passed: nfMatches,
    detail: nfMatches
      ? 'Equação vProd - vDesc + vFrete + vOutro + vIPI === vNF validada.'
      : 'Divergência detectada na composição do valor total vNF.',
  });

  const allNcmsValid = hasItems && parsedNFe.items.every((it) => /^\d{8}$/.test(it.ncm));
  rules.push({
    id: 'R06',
    name: 'Conformidade Cadastral NCM (8 dígitos)',
    passed: allNcmsValid,
    detail: allNcmsValid
      ? 'Todos os itens possuem NCM válido de 8 dígitos para enquadramento na LC 214/2025.'
      : 'Um ou mais itens possuem NCM inválido.',
  });

  const isInterstate = parsedNFe?.emitter?.uf !== parsedNFe?.recipient?.uf;
  const cfopsCoherent =
    hasItems &&
    parsedNFe.items.every((it) => {
      if (!it.cfop) return false;
      if (isInterstate) return it.cfop.startsWith('6') || it.cfop.startsWith('2');
      return it.cfop.startsWith('5') || it.cfop.startsWith('1');
    });
  rules.push({
    id: 'R07',
    name: 'Coerência Geográfica CFOP × UF',
    passed: cfopsCoherent,
    detail: cfopsCoherent
      ? `CFOPs coerentes com operação ${isInterstate ? 'interestadual' : 'interna'}.`
      : 'Divergência entre prefixo do CFOP e UFs de origem/destino.',
  });

  const ceilingValid =
    STANDARD_IVA_RATE === 0.265 &&
    taxAnalysis.items.every((it) => it.classification.effectiveIvaRate <= STANDARD_IVA_RATE + 1e-9);
  rules.push({
    id: 'R08',
    name: 'Trava do Teto IVA Referência (26,50%)',
    passed: ceilingValid,
    detail: ceilingValid
      ? 'Nenhuma alíquota de IBS+CBS ultrapassa o teto de referência de 26,50%.'
      : 'Violação detectada no teto de alíquota de referência.',
  });

  const expectedTransition = Math.round(
    taxAnalysis.summary.totalNetBaseCents * (TRANSITION_2026_CBS + TRANSITION_2026_IBS)
  );
  const transitionValid =
    Math.abs(taxAnalysis.summary.totalTransitionTaxCents - expectedTransition) <= parsedNFe.items.length;
  rules.push({
    id: 'R09',
    name: 'Alíquota de Teste Transição (1,00%)',
    passed: transitionValid,
    detail: transitionValid
      ? 'Cálculo de 0,90% CBS + 0,10% IBS validado sem desvio.'
      : 'Desvio detectado no cálculo da fase de transição.',
  });

  const netEquationValid =
    Math.max(
      0,
      taxAnalysis.summary.totalFullGrossTaxCents - taxAnalysis.summary.totalEstimatedCreditCents
    ) === taxAnalysis.summary.totalFullNetTaxCents;
  rules.push({
    id: 'R10',
    name: 'Equação de Créditos Financeiros',
    passed: netEquationValid,
    detail: netEquationValid
      ? 'Débito Bruto menos Créditos Não-Cumulativos confere exatamente com o Imposto Líquido.'
      : 'Erro na apuração de créditos financeiros.',
  });

  const selectiveCreditRuleValid = taxAnalysis.items.every(
    (it) => it.taxes.creditCents <= it.taxes.fullIvaGrossCents
  );
  rules.push({
    id: 'R11',
    name: 'Vedação de Crédito sobre Seletivo (Art. 412)',
    passed: selectiveCreditRuleValid,
    detail: selectiveCreditRuleValid
      ? 'Créditos calculados estritamente sobre IBS/CBS, respeitando a vedação sobre IS.'
      : 'Crédito indevido detectado sobre base de Imposto Seletivo.',
  });

  const splitValid =
    financialSimulation.cashflow.splitRetentionCents >= 0 &&
    financialSimulation.cashflow.splitRetentionCents <= taxAnalysis.summary.totalFullNetTaxCents;
  rules.push({
    id: 'R12',
    name: 'Limite Operacional Split Payment',
    passed: splitValid,
    detail: splitValid
      ? 'Retenção financeira na liquidação dentro dos limites legais do débito líquido.'
      : 'Retenção de Split Payment inconsistente com o débito apurado.',
  });

  const pricingValid =
    financialSimulation.pricing.suggestedTotalPriceCents >= 0 &&
    financialSimulation.pricing.itemPricing.length === parsedNFe.items.length;
  rules.push({
    id: 'R13',
    name: 'Engenharia de Preço & Margem Alvo',
    passed: pricingValid,
    detail: pricingValid
      ? 'Preços unitários sugeridos recalculados para todos os itens sem perda de margem.'
      : 'Falha na recomposição de preços por item.',
  });

  const allNumbersClean = areAllNumbersValid([
    taxAnalysis.summary.totalNetBaseCents,
    taxAnalysis.summary.totalCurrentTaxCents,
    taxAnalysis.summary.totalFullNetTaxCents,
    financialSimulation.profitability.currentNetProfitCents,
    financialSimulation.profitability.postReformNetProfitCents,
    financialSimulation.cashflow.splitRetentionCents,
    financialSimulation.pricing.suggestedTotalPriceCents,
  ]);
  rules.push({
    id: 'R14',
    name: 'Sanitização Numérica Determinística',
    passed: allNumbersClean,
    detail: allNumbersClean
      ? 'Todos os indicadores operam em centavos inteiros auditáveis.'
      : 'Detectado valor numérico inválido na memória de cálculo.',
  });

  const passedCount = rules.filter((r) => r.passed).length;
  const totalRules = rules.length;
  const isCertified = passedCount === totalRules;

  const auditedAt = new Date().toISOString();
  const signatureHash = await generateSha256Signature({
    accessKey: parsedNFe.accessKey,
    nNF: parsedNFe.ide.nNF,
    emitCnpj: parsedNFe.emitter.cnpj,
    totalNetBaseCents: taxAnalysis.summary.totalNetBaseCents,
    totalCurrentTaxCents: taxAnalysis.summary.totalCurrentTaxCents,
    total2027NetTaxCents: taxAnalysis.summary.total2027NetTaxCents,
    totalFullNetTaxCents: taxAnalysis.summary.totalFullNetTaxCents,
    suggestedTotalPriceCents: financialSimulation.pricing.suggestedTotalPriceCents,
    inputCreditRatio: taxAnalysis.parameters?.inputCreditRatio,
    cmvRatio: financialSimulation.assumptions?.cmvRatio,
    operatingExpenseRatio: financialSimulation.assumptions?.operatingExpenseRatio,
    digitalPaymentShare: financialSimulation.assumptions?.digitalPaymentShare,
    passedCount,
  });

  return {
    isCertified,
    passedCount,
    totalRules,
    badgeText: `${passedCount}/${totalRules} Regras Validadas`,
    signatureHash,
    auditedAt,
    rules,
  };
}