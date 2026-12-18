import { FileCode2, Printer, ShieldCheck, CheckCircle2 } from "lucide-react";
import { formatBRLFromCents } from "../engine/xmlParser";
import { escapeHtml } from "../security";


export default function ExecutiveReport({
  parsedNFe,
  taxAnalysis,
  financialSimulation,
  gatekeeperReport,
  selectedCompany,
  isPaid = false,
}) {
  if (
    !parsedNFe ||
    !taxAnalysis ||
    !financialSimulation ||
    !gatekeeperReport
  ) {
    return null;
  }


  const handleExportCSV = () => {
    const esc = (v) => { const s = String(v ?? ''); const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return `"${safe.replace(/"/g, '""')}"`; };
    const rows = [
      ['NF-e', parsedNFe.ide.nNF], ['Emitente', parsedNFe.emitter.name], ['CNPJ emitente', parsedNFe.emitter.cnpj],
      ['Carga atual (centavos)', taxAnalysis.summary.totalCurrentTaxCents],
      ['Virada 2027 estimada (centavos)', taxAnalysis.summary.total2027NetTaxCents],
      ['Regime pleno estimado (centavos)', taxAnalysis.summary.totalFullNetTaxCents],
      ['Preco sugerido (centavos)', financialSimulation.pricing.suggestedTotalPriceCents],
      ['Hash SHA-256', gatekeeperReport.signatureHash], [],
      ['Item','Descricao','NCM','CFOP','Base (centavos)','Preco sugerido unitario (centavos)'],
      ...taxAnalysis.items.map((item) => { const pr = financialSimulation.pricing.itemPricing?.find((x) => x.nItem === item.nItem); return [item.nItem, item.xProd, item.ncm, item.cfop, item.netBaseCents, pr?.suggestedUnitPriceCents ?? '']; }),
    ];
    const blob = new Blob(['\uFEFF' + rows.map((r) => r.map(esc).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a');
    a.href = url; a.download = `certum-nfe-${escapeHtml(parsedNFe.ide.nNF)}.csv`; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // 👇 FUNÇÃO DO PDF EXECUTIVO COM PADRÃO FORMAL 👇
  const handlePrintPDF = () => {
    const printWindow = window.open("", "", "height=900,width=800");

    // Estilos CSS do PDF
    printWindow.document.write(`
      <html>
        <head>
          <title>Laudo Executivo - Certum Fiscal</title>
          <style>
            body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; padding: 40px; position: relative; color: #333; line-height: 1.5; }
            .watermark { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%) rotate(-45deg); font-size: 100px; color: rgba(0,0,0,0.04); font-weight: bold; z-index: -1; pointer-events: none; white-space: nowrap; }
            .header { border-bottom: 2px solid #0f172a; padding-bottom: 15px; margin-bottom: 25px; display: flex; justify-content: space-between; align-items: flex-end; }
            .header h1 { margin: 0; color: #0f172a; font-size: 24px; text-transform: uppercase; letter-spacing: 1px; }
            .header p { margin: 5px 0 0 0; color: #64748b; font-size: 12px; }
            .company-info { text-align: right; }
            .company-info h2 { margin: 0; color: #2563eb; font-size: 20px; }
            
            .section-title { font-size: 14px; font-weight: bold; background: #f1f5f9; padding: 8px 12px; border-left: 4px solid #2563eb; margin-top: 25px; margin-bottom: 15px; text-transform: uppercase; }
            
            .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
            .data-box { background: #f8fafc; padding: 15px; border-radius: 6px; border: 1px solid #e2e8f0; font-size: 12px; }
            .data-box p { margin: 4px 0; }
            .data-box strong { color: #0f172a; }

            table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 12px; }
            th, td { border-bottom: 1px solid #e2e8f0; padding: 8px 10px; text-align: left; }
            th { background: #f8fafc; font-weight: bold; color: #475569; }
            td.num { text-align: right; font-family: monospace; }
            
            .footer { margin-top: 40px; border-top: 1px solid #e2e8f0; padding-top: 15px; font-size: 10px; color: #64748b; text-align: justify; }
            .hash-box { margin-top: 15px; padding: 10px; background: #f8fafc; border: 1px dashed #cbd5e1; font-family: monospace; font-size: 11px; text-align: center; color: #475569; }
          </style>
        </head>
        <body>
    `);

    // ✅ Marca d'água dinâmica (só aparece se NÃO for assinante PRO)
    if (!isPaid) {
      printWindow.document.write(
        '<div class="watermark">MODO DEMONSTRAÇÃO • CERTUM FISCAL</div>',
      );
    }

    // Cabeçalho do Documento
    printWindow.document.write(`
      <div class="header">
        <div>
          <h1>Laudo Técnico de Auditoria Tributária</h1>
          <p>Documento gerado eletronicamente em conformidade com a EC 132/2023 e LC 214/2025.</p>
        </div>
        <div class="company-info">
          <h2>CERTUM FISCAL</h2>
          <p>Auditoria Institucional Determinística</p>
          <p>Emitido por: <strong>${escapeHtml(selectedCompany?.corporate_name || "Certum Fiscal")}</strong></p>
        </div>
      </div>

      <div class="section-title">1. Identificação da Operação</div>
      <div class="grid-2">
        <div class="data-box">
          <p><strong>Emitente:</strong> ${escapeHtml(parsedNFe.emitter.name)}</p>
          <p><strong>CNPJ:</strong> ${escapeHtml(parsedNFe.emitter.cnpj)}</p>
          <p><strong>UF Origem:</strong> ${escapeHtml(parsedNFe.emitter.uf)}</p>
          <p><strong>Regime Tributário:</strong> ${escapeHtml(parsedNFe.emitter.regimeLabel)}</p>
        </div>
        <div class="data-box">
          <p><strong>Destinatário:</strong> ${escapeHtml(parsedNFe.recipient.name)}</p>
          <p><strong>CNPJ:</strong> ${escapeHtml(parsedNFe.recipient.cnpj)}</p>
          <p><strong>UF Destino:</strong> ${escapeHtml(parsedNFe.recipient.uf)}</p>
          <p><strong>Operação:</strong> ${parsedNFe.ide.isInterstate ? "Interestadual" : "Interna"}</p>
        </div>
        <div class="data-box" style="grid-column: span 2;">
          <p><strong>Nota Fiscal:</strong> Nº ${escapeHtml(parsedNFe.ide.nNF)} - Série ${escapeHtml(parsedNFe.ide.serie)}</p>
          <p><strong>Data de Emissão:</strong> ${new Date(parsedNFe.ide.dhEmi).toLocaleString("pt-BR")}</p>
          <p><strong>Chave de Acesso:</strong> ${escapeHtml(parsedNFe.accessKey)}</p>
        </div>
      </div>

      <div class="section-title">2. Auditoria de Impacto Tributário (Cenários)</div>
      <table>
        <thead>
          <tr>
            <th>Indicador Financeiro</th>
            <th>Hoje (Regras Atuais)</th>
            <th>Virada (2027)</th>
            <th>Regime Pleno (IBS+CBS)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>Carga Tributária Líquida</strong></td>
            <td class="num">${formatBRLFromCents(taxAnalysis.summary.totalCurrentTaxCents)}</td>
            <td class="num" style="color: #f59e0b;">${formatBRLFromCents(taxAnalysis.summary.total2027NetTaxCents)}</td>
            <td class="num" style="color: #ef4444;">${formatBRLFromCents(taxAnalysis.summary.totalFullNetTaxCents)}</td>
          </tr>
          <tr>
            <td><strong>Margem Líquida (%)</strong></td>
            <td class="num">${(financialSimulation.profitability.currentNetMargin * 100).toFixed(2)}%</td>
            <td class="num">-</td><td class="num" style="color: #ef4444; font-weight: bold;">
              ${(financialSimulation.profitability.postReformNetMargin * 100).toFixed(2)}% (Sem reajuste)
            </td>
          </tr>
          <tr>
            <td><strong>Retenção via Split Payment</strong></td>
            <td class="num">-</td>
            <td class="num">-</td><td class="num" style="color: #f59e0b; font-weight: bold;">
              ${formatBRLFromCents(financialSimulation.cashflow.splitRetentionCents)}
            </td>
          </tr>
          <tr style="background: #eff6ff;">
            <td><strong>Preço de Venda Sugerido</strong></td>
            <td class="num">${formatBRLFromCents(financialSimulation.pricing.currentTotalPriceCents)}</td>
            <td class="num">-</td><td class="num" style="color: #2563eb; font-weight: bold;">
              ${formatBRLFromCents(financialSimulation.pricing.suggestedTotalPriceCents)} (+${financialSimulation.pricing.priceAdjustmentPercent.toFixed(2)}%)
            </td>
          </tr>
        </tbody>
      </table>

      <div class="section-title">3. Detalhamento Analítico Item a Item</div>
      <table>
        <thead>
          <tr>
            <th>Item</th>
            <th>Descrição / NCM</th>
            <th>Alíquota Efetiva</th>
            <th>Base de Cálculo</th>
            <th>Preço Sugerido (Un.)</th>
          </tr>
        </thead>
        <tbody>
    `);

    // Loop para listar os itens da nota no PDF
    taxAnalysis.items.forEach((item) => {
      // Encontra o preço sugerido do item no objeto pricing (se existir)
      const itemPricing = financialSimulation.pricing.itemPricing?.find(
        (p) => p.nItem === item.nItem,
      );
      const suggestedUnit = itemPricing
        ? formatBRLFromCents(itemPricing.suggestedUnitPriceCents)
        : "-";

      printWindow.document.write(`
          <tr>
            <td>${item.nItem}</td>
            <td>
              <strong>${escapeHtml(item.xProd)}</strong><br/>
              <span style="font-size: 10px; color: #64748b;">NCM: ${escapeHtml(item.ncm)} | CFOP: ${escapeHtml(item.cfop)}</span>
            </td>
            <td>${(item.classification.totalEffectiveRate * 100).toFixed(2)}%</td>
            <td class="num">${formatBRLFromCents(item.netBaseCents)}</td>
            <td class="num" style="color: #2563eb; font-weight: bold;">${suggestedUnit}</td>
          </tr>
      `);
    });

    // Fechamento do PDF com o rodapé legal e o Hash
    printWindow.document.write(`
        </tbody>
      </table>

      <div class="footer">
        <p><strong>Aviso Legal:</strong> Este relatório é um instrumento de simulação analítica de cenários tributários baseados na Reforma Tributária (EC 132/2023 e LC 214/2025). Os cálculos são determinísticos e baseados nos dados inseridos no sistema. Este documento não substitui a consultoria jurídica ou contábil formal.</p>
        <p>Simulação orientativa para planejamento. Confira enquadramento, créditos e alíquotas com seu contador antes de tomar decisão fiscal.</p>
        
        <div class="hash-box">
          <strong>AUTENTICIDADE DIGITAL GATEKEEPER (SHA-256):</strong><br/>
          ${escapeHtml(gatekeeperReport.signatureHash)}<br/>
          <span style="font-size: 10px; color: #10b981;">✓ Auditado em ${new Date().toLocaleString("pt-BR")} - Status: ${escapeHtml(gatekeeperReport.badgeText)}</span>
        </div>
      </div>

      </body>
      </html>
    `);

    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => {
      printWindow.print();
    }, 500);
  };

  return (
    <div
      className="card"
      style={{ marginTop: "1.5rem", border: "2px solid var(--accent)" }}
    >
      {/* Cabeçalho do Laudo na Tela */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "1rem",
          paddingBottom: "1rem",
          borderBottom: "1px solid var(--border-light)",
          marginBottom: "1.5rem",
        }}
      >
        <div>
          <h2
            style={{
              fontSize: "1.35rem",
              fontWeight: 800,
              color: "var(--text-main)",
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
            }}
          >
            <ShieldCheck color="var(--accent)" size={24} />
            Laudo Técnico Executivo
            {isPaid && (
              <span
                className="badge badge-success"
                style={{ fontSize: "0.68rem", marginLeft: "0.5rem" }}
              >
                PRO
              </span>
            )}
          </h2>
          <p
            style={{
              fontSize: "0.85rem",
              color: "var(--text-secondary)",
              marginTop: "0.25rem",
            }}
          >
            Diagnóstico estimado da NF-e #{parsedNFe.ide.nNF} •{" "}
            {parsedNFe.emitter.name || selectedCompany?.corporate_name || "Emitente da NF-e"}
          </p>
        </div>

        {/* BOTÕES AQUI */}
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={handlePrintPDF}
            className="btn btn-primary"
            style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}
          >
            <Printer size={16} aria-hidden="true" />
            Imprimir / Salvar PDF
          </button>

          <button
            type="button"
            onClick={handleExportCSV}
            className="btn btn-outline"
            style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}
          >
            <FileCode2 size={16} aria-hidden="true" />
            Exportar CSV
          </button>
        </div>
      </div>

      {/* Resumo do Laudo na Tela (Continua bonito com os cards) */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
          gap: "1.5rem",
          marginBottom: "1.5rem",
        }}
      >
        <div
          style={{
            background: "var(--bg-subtle)",
            padding: "1rem",
            borderRadius: "var(--radius-md)",
          }}
        >
          <h3
            style={{ fontSize: "1rem", fontWeight: 700, marginBottom: "1rem" }}
          >
            Diagnóstico de Carga
          </h3>
          <div
            style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: "0.9rem",
              }}
            >
              <span>Carga Atual:</span>
              <strong>
                {formatBRLFromCents(taxAnalysis.summary.totalCurrentTaxCents)}
              </strong>
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: "0.9rem",
                color: "var(--warning)",
              }}
            >
              <span>Impacto na Virada (2027):</span>
              <strong>
                {formatBRLFromCents(taxAnalysis.summary.total2027NetTaxCents)}
              </strong>
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: "0.9rem",
                color: "var(--danger)",
              }}
            >
              <span>Impacto no Regime Pleno:</span>
              <strong>
                {formatBRLFromCents(taxAnalysis.summary.totalFullNetTaxCents)}
              </strong>
            </div>
          </div>
        </div>

        <div
          style={{
            background: "var(--bg-subtle)",
            padding: "1rem",
            borderRadius: "var(--radius-md)",
          }}
        >
          <h3
            style={{ fontSize: "1rem", fontWeight: 700, marginBottom: "1rem" }}
          >
            Ações Financeiras
          </h3>
          <div
            style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: "0.9rem",
              }}
            >
              <span>Preço Atual:</span>
              <strong>
                {formatBRLFromCents(
                  financialSimulation.pricing.currentTotalPriceCents,
                )}
              </strong>
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: "0.9rem",
                color: "var(--accent)",
              }}
            >
              <span>Preço Sugerido:</span>
              <strong>
                {formatBRLFromCents(
                  financialSimulation.pricing.suggestedTotalPriceCents,
                )}
              </strong>
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: "0.9rem",
                color: "var(--warning)",
              }}
            >
              <span>Split Payment na Liquidação:</span>
              <strong>
                {formatBRLFromCents(
                  financialSimulation.cashflow.splitRetentionCents,
                )}
              </strong>
            </div>
          </div>
        </div>
      </div>

      {/* Rodapé de Autenticação na Tela */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "0.5rem",
          padding: "1rem",
          background: "rgba(22, 163, 74, 0.1)",
          borderRadius: "var(--radius-sm)",
          color: "var(--success)",
          fontSize: "0.8rem",
          fontWeight: 600,
        }}
      >
        <CheckCircle2 size={16} />
        Hash SHA-256 reproduzível dos dados e parâmetros • Hash:{" "}
        {gatekeeperReport.signatureHash}
      </div>
    </div>
  );
}