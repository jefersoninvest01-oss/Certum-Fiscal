import { assertSafeXmlText, cleanText } from '../security';

export function toCents(valueStr) {
  if (!valueStr) return 0;
  const normalized = String(valueStr).trim().replace(',', '.');
  const num = Number(normalized);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function formatBRLFromCents(cents) {
  const value = (Number(cents) || 0) / 100;
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function getTagText(parent, tagName) {
  if (!parent) return '';
  const el = parent.getElementsByTagName(tagName)[0];
  return el ? cleanText(el.textContent, 500) : '';
}

function parseItemCurrentTaxes(impostoNode) {
  if (!impostoNode) {
    return {
      icmsCents: 0,
      ipiCents: 0,
      pisCents: 0,
      cofinsCents: 0,
      totalCurrentTaxCents: 0,
    };
  }

  const icmsCents = toCents(getTagText(impostoNode, 'vICMS'));
  const ipiCents = toCents(getTagText(impostoNode, 'vIPI'));
  const pisCents = toCents(getTagText(impostoNode, 'vPIS'));
  const cofinsCents = toCents(getTagText(impostoNode, 'vCOFINS'));

  return {
    icmsCents,
    ipiCents,
    pisCents,
    cofinsCents,
    totalCurrentTaxCents: icmsCents + ipiCents + pisCents + cofinsCents,
  };
}

export function parseNFeXML(xmlString, sourceLabel = 'Upload XML') {
  assertSafeXmlText(xmlString);
  sourceLabel = cleanText(sourceLabel, 160) || 'Upload XML';

  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlString, 'application/xml');

  const parserError = doc.getElementsByTagName('parsererror')[0];
  if (parserError) {
    throw new Error('Arquivo XML malformado. Verifique se é uma NF-e padrão SEFAZ.');
  }

  const infNFe = doc.getElementsByTagName('infNFe')[0];
  if (!infNFe) {
    throw new Error('Tag <infNFe> não encontrada. Envie um arquivo XML válido de NF-e.');
  }

  const ide = infNFe.getElementsByTagName('ide')[0];
  const nNF = getTagText(ide, 'nNF') || '000000';
  const serie = getTagText(ide, 'serie') || '1';
  const dhEmi = getTagText(ide, 'dhEmi') || new Date().toISOString();
  const natOp = getTagText(ide, 'natOp') || 'VENDA DE MERCADORIA';
  const finNFe = getTagText(ide, 'finNFe') || '1';

  const rawId = infNFe.getAttribute('Id') || '';
  const accessKey = rawId.replace(/^NFe/i, '') || '00000000000000000000000000000000000000000000';

  const emit = infNFe.getElementsByTagName('emit')[0];
  const emitCnpj = getTagText(emit, 'CNPJ') || getTagText(emit, 'CPF');
  const emitName = getTagText(emit, 'xNome') || 'EMITENTE NÃO IDENTIFICADO';
  const emitUf = getTagText(emit, 'UF') || 'BA';
  const crt = getTagText(emit, 'CRT') || '3';

  const dest = infNFe.getElementsByTagName('dest')[0];
  const destCnpj = getTagText(dest, 'CNPJ') || getTagText(dest, 'CPF') || 'CONSUMIDOR FINAL';
  const destName = getTagText(dest, 'xNome') || 'DESTINATÁRIO NÃO IDENTIFICADO';
  const destUf = getTagText(dest, 'UF') || emitUf;

  const detNodes = Array.from(infNFe.getElementsByTagName('det'));
  if (detNodes.length > 1000) {
    throw new Error('NF-e com itens demais para auditoria segura (limite de 1.000 itens).');
  }
  if (detNodes.length === 0) {
    throw new Error('A NF-e não possui itens (<det>) para auditar.');
  }

  let sumItemsProdCents = 0;
  let sumItemsDiscountCents = 0;
  let sumItemsFreightCents = 0;
  let sumItemsOtherCents = 0;
  let sumItemsIpiCents = 0;

  const items = detNodes.map((det, idx) => {
    const prod = det.getElementsByTagName('prod')[0];
    const imposto = det.getElementsByTagName('imposto')[0];

    const nItem = Number(det.getAttribute('nItem') || idx + 1);
    const cProd = getTagText(prod, 'cProd') || `ITEM-${nItem}`;
    const xProd = getTagText(prod, 'xProd') || 'PRODUTO SEM DESCRIÇÃO';
    const ncm = getTagText(prod, 'NCM').replace(/\D/g, '').padEnd(8, '0').slice(0, 8);
    const cfop = getTagText(prod, 'CFOP').replace(/\D/g, '');
    const uCom = getTagText(prod, 'uCom') || 'UN';
    const qComRaw = Number(getTagText(prod, 'qCom') || '1');
    const qCom = Number.isFinite(qComRaw) && qComRaw > 0 ? Math.min(qComRaw, 1e9) : 1;

    const vUnComCents = toCents(getTagText(prod, 'vUnCom'));
    const vProdCents = toCents(getTagText(prod, 'vProd'));
    const vDescCents = toCents(getTagText(prod, 'vDesc'));
    const vFreteCents = toCents(getTagText(prod, 'vFrete'));
    const vOutroCents = toCents(getTagText(prod, 'vOutro'));

    const currentTaxes = parseItemCurrentTaxes(imposto);
    const netBaseCents = vProdCents - vDescCents + vFreteCents + vOutroCents;

    sumItemsProdCents += vProdCents;
    sumItemsDiscountCents += vDescCents;
    sumItemsFreightCents += vFreteCents;
    sumItemsOtherCents += vOutroCents;
    sumItemsIpiCents += currentTaxes.ipiCents;

    return {
      nItem, cProd, xProd, ncm, cfop, uCom, qCom,
      vUnComCents, vProdCents, vDescCents, vFreteCents, vOutroCents,
      netBaseCents, currentTaxes,
    };
  });

  const icmsTot = infNFe.getElementsByTagName('ICMSTot')[0];
  const vProdDeclaredCents = toCents(getTagText(icmsTot, 'vProd'));
  const vDescDeclaredCents = toCents(getTagText(icmsTot, 'vDesc'));
  const vFreteDeclaredCents = toCents(getTagText(icmsTot, 'vFrete'));
  const vOutroDeclaredCents = toCents(getTagText(icmsTot, 'vOutro'));
  const vNFDeclaredCents = toCents(getTagText(icmsTot, 'vNF'));

  const totalCurrentIcmsCents = toCents(getTagText(icmsTot, 'vICMS'));
  const totalCurrentIpiCents = toCents(getTagText(icmsTot, 'vIPI'));
  const totalCurrentPisCents = toCents(getTagText(icmsTot, 'vPIS'));
  const totalCurrentCofinsCents = toCents(getTagText(icmsTot, 'vCOFINS'));
  const totalCurrentTaxCents = totalCurrentIcmsCents + totalCurrentIpiCents + totalCurrentPisCents + totalCurrentCofinsCents;

  return {
    sourceLabel, accessKey,
    ide: { nNF, serie, dhEmi, natOp, finNFe, isInterstate: emitUf !== destUf },
    emitter: {
      cnpj: emitCnpj, name: emitName, uf: emitUf, crt,
      regimeLabel: crt === '1' ? 'Simples Nacional' : crt === '2' ? 'Simples Nacional (Excesso)' : 'Regime Normal (Lucro Real / Presumido)',
    },
    recipient: { cnpj: destCnpj, name: destName, uf: destUf },
    items,
    totals: {
      sumItemsProdCents, sumItemsDiscountCents, sumItemsFreightCents, sumItemsOtherCents, sumItemsIpiCents,
      vProdDeclaredCents, vDescDeclaredCents, vFreteDeclaredCents, vOutroDeclaredCents, vNFDeclaredCents,
      totalCurrentIcmsCents, totalCurrentIpiCents, totalCurrentPisCents, totalCurrentCofinsCents, totalCurrentTaxCents,
    },
  };
}

export const SAMPLE_XMLS = [
  {
    id: 'cesta-basica',
    badge: 'Comércio & Alimentos',
    title: 'NF-e #45812 — Atacadista Alimentos Bahia (Cesta Básica)',
    description: 'Mistura itens da Cesta Básica Nacional (alíquota zero) com bebidas sujeitas à regra geral.',
    xml: `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc versao="4.00" xmlns="http://portalfiscal.inf.br">
  <NFe>
    <infNFe Id="NFe29261214200166000187550010000458121000458129" versao="4.00">
      <ide>
        <cUF>29</cUF>
        <natOp>VENDA DE MERCADORIA ADQUIRIDA DE TERCEIROS</natOp>
        <mod>55</mod>
        <serie>1</serie>
        <nNF>45812</nNF>
        <dhEmi>2026-12-10T10:15:00-03:00</dhEmi>
        <tpNF>1</tpNF>
        <idDest>1</idDest>
        <finNFe>1</finNFe>
      </ide>
      <emit>
        <CNPJ>14200166000187</CNPJ>
        <xNome>BAHIA DISTRIBUIDORA DE ALIMENTOS LTDA</xNome>
        <enderEmit><UF>BA</UF></enderEmit>
        <CRT>3</CRT>
      </emit>
      <dest>
        <CNPJ>28491023000145</CNPJ>
        <xNome>SUPERMERCADO LITORAL NORTE LTDA</xNome>
        <enderDest><UF>BA</UF></enderDest>
      </dest>
      <det nItem="1">
        <prod>
          <cProd>ARR001</cProd>
          <xProd>ARROZ BRANCO TIPO 1 PACOTE 5KG (CESTA BASICA)</xProd>
          <NCM>10063021</NCM>
          <CFOP>5102</CFOP>
          <uCom>FD</uCom>
          <qCom>100.0000</qCom>
          <vUnCom>120.00</vUnCom>
          <vProd>12000.00</vProd>
        </prod>
        <imposto>
          <ICMS><ICMS00><vICMS>840.00</vICMS></ICMS00></ICMS>
          <PIS><PISAliq><vPIS>0.00</vPIS></PISAliq></PIS>
          <COFINS><COFINSAliq><vCOFINS>0.00</vCOFINS></COFINSAliq></COFINS>
        </imposto>
      </det>
      <det nItem="2">
        <prod>
          <cProd>FEI002</cProd>
          <xProd>FEIJAO CARIOCA TIPO 1 FARDO 30KG (CESTA BASICA)</xProd>
          <NCM>07133399</NCM>
          <CFOP>5102</CFOP>
          <uCom>FD</uCom>
          <qCom>50.0000</qCom>
          <vUnCom>160.00</vUnCom>
          <vProd>8000.00</vProd>
        </prod>
        <imposto>
          <ICMS><ICMS00><vICMS>560.00</vICMS></ICMS00></ICMS>
          <PIS><PISAliq><vPIS>0.00</vPIS></PISAliq></PIS>
          <COFINS><COFINSAliq><vCOFINS>0.00</vCOFINS></COFINSAliq></COFINS>
        </imposto>
      </det>
      <det nItem="3">
        <prod>
          <cProd>REF009</cProd>
          <xProd>REFRIGERANTE COLA PET 2L FARDO C/ 6 UNIDADES</xProd>
          <NCM>22021000</NCM>
          <CFOP>5102</CFOP>
          <uCom>FD</uCom>
          <qCom>100.0000</qCom>
          <vUnCom>50.00</vUnCom>
          <vProd>5000.00</vProd>
        </prod>
        <imposto>
          <ICMS><ICMS00><vICMS>1025.00</vICMS></ICMS00></ICMS>
          <PIS><PISAliq><vPIS>82.50</vPIS></PISAliq></PIS>
          <COFINS><COFINSAliq><vCOFINS>380.00</vCOFINS></COFINSAliq></COFINS>
        </imposto>
      </det>
      <total>
        <ICMSTot>
          <vProd>25000.00</vProd>
          <vDesc>0.00</vDesc>
          <vFrete>0.00</vFrete>
          <vOutro>0.00</vOutro>
          <vICMS>2425.00</vICMS>
          <vIPI>0.00</vIPI>
          <vPIS>82.50</vPIS>
          <vCOFINS>380.00</vCOFINS>
          <vNF>25000.00</vNF>
        </ICMSTot>
      </total>
    </infNFe>
  </NFe>
</nfeProc>`,
  },
  {
    id: 'industria-geral',
    badge: 'Indústria & B2B',
    title: 'NF-e #90341 — Metalúrgica Polo Camaçari (Regra Geral 26,5%)',
    description: 'Operação industrial interestadual com múltiplos itens e alíquotas integrais.',
    xml: `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc versao="4.00" xmlns="http://portalfiscal.inf.br">
  <NFe>
    <infNFe Id="NFe29261233880123000110550010000903411000903411" versao="4.00">
      <ide>
        <cUF>29</cUF>
        <natOp>VENDA DE PRODUCAO DO ESTABELECIMENTO</natOp>
        <serie>1</serie>
        <nNF>90341</nNF>
        <dhEmi>2026-12-12T14:30:00-03:00</dhEmi>
      </ide>
      <emit>
        <CNPJ>33880123000110</CNPJ>
        <xNome>METALURGICA POLO INDUSTRIAL CAMACARI S/A</xNome>
        <enderEmit><UF>BA</UF></enderEmit>
        <CRT>3</CRT>
      </emit>
      <dest>
        <CNPJ>59281022000199</CNPJ>
        <xNome>INDUSTRIA AUTOMOTIVA SUL PAULISTA LTDA</xNome>
        <enderDest><UF>SP</UF></enderDest>
      </dest>
      <det nItem="1">
        <prod>
          <cProd>CHP023</cProd>
          <xProd>CHAPA DE ACO CARBONO 2MM</xProd>
          <NCM>72085100</NCM>
          <CFOP>6101</CFOP>
          <uCom>KG</uCom>
          <qCom>5000.0000</qCom>
          <vUnCom>40.00</vUnCom>
          <vProd>200000.00</vProd>
        </prod>
        <imposto>
          <ICMS><ICMS00><vICMS>24000.00</vICMS></ICMS00></ICMS>
          <IPI><IPITrib><vIPI>10000.00</vIPI></IPITrib></IPI>
          <PIS><PISAliq><vPIS>3300.00</vPIS></PISAliq></PIS>
          <COFINS><COFINSAliq><vCOFINS>15200.00</vCOFINS></COFINSAliq></COFINS>
        </imposto>
      </det>
      <total>
        <ICMSTot>
          <vProd>200000.00</vProd>
          <vDesc>0.00</vDesc>
          <vFrete>0.00</vFrete>
          <vOutro>0.00</vOutro>
          <vICMS>24000.00</vICMS>
          <vIPI>10000.00</vIPI>
          <vPIS>3300.00</vPIS>
          <vCOFINS>15200.00</vCOFINS>
          <vNF>210000.00</vNF>
        </ICMSTot>
      </total>
    </infNFe>
  </NFe>
</nfeProc>`,
  }
];