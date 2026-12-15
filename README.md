# 🛡️ Certum Fiscal — Auditoria Determinística & Reforma Tributária (LC 214/2025)

<img width="864" height="1152" alt="image_10656b4a" src="https://github.com/user-attachments/assets/f97abfc8-2b93-4ff8-9385-7810de006047" />


Plataforma SaaS B2B de inteligência tributária e auditoria determinística de documentos fiscais eletrônicos (**NF-e**). Projetada para simular o impacto da **Reforma Tributária Brasileira (EC 132/2023 e LC 214/2025)**, antecipar a transição de **2026**, a virada de **2027**, o **Split Payment** e recalcular o preço sugerido para proteger a margem líquida das empresas.

🔗 **Acesse a aplicação em produção:** [https://certum-fiscal.vercel.app/]

---

## 🎯 Principais Funcionalidades

* **Motor Determinístico em Centavos Inteiros:** Todos os cálculos fiscais são executados utilizando aritmética de inteiros (centavos), eliminando falhas clássicas de ponto flutuante (`IEEE 754`) e garantindo precisão contábil absoluta.
* **Parser e Validador de XML (NF-e):** Leitura e extração automatizada de itens, NCM, CFOP, CST, bases de cálculo e tributos diretamente do XML da Nota Fiscal Eletrônica.
* **Simulador da Jornada Tributária (2026 – 2033):** Projeção comparativa entre o regime atual (PIS, COFINS, ICMS, ISS, IPI) e o novo modelo IVA Dual (**CBS** e **IBS**), incluindo o impacto de caixa do **Split Payment**.
* **Engenharia de Precificação & Fluxo de Caixa:** Cálculo automático do **Novo Preço Sugerido** e análise de elasticidade para evitar erosão de margem durante a transição tributária.
* **Gestão Multi-CNPJ (Workspace B2B):** Ambiente preparado para escritórios contábeis, consultorias tributárias e grupos empresariais gerenciarem múltiplas filiais e carteiras de clientes.
* **Auditoria em Lote & Relatório Executivo:** Processamento de múltiplas notas simultaneamente com geração de diagnósticos gerenciais prontos para tomada de decisão.
* **Assistente IA Tributário:** Copiloto integrado para tirar dúvidas sobre regras da LC 214/2025, enquadramentos e interpretação dos resultados da auditoria.

---

## 🏗️ Arquitetura do Projeto

O sistema foi estruturado de forma modular, separando o motor matemático puro da camada de interface e autenticação:

```text
certum-fiscal/
├── public/                 # Recursos estáticos
├── src/
│   ├── components/         # Módulos visuais e telas do sistema
│   │   ├── AuthScreen.jsx          # Autenticação e controle de acesso (Supabase Auth)
│   │   ├── CertumAIAuditor.jsx     # Módulo de auditoria assistida por IA
│   │   ├── DashboardScreen.jsx     # Painel principal com indicadores e gráficos
│   │   ├── ExecutiveReport.jsx     # Relatório executivo consolidado
│   │   ├── FloatingAIAssistant.jsx # Copiloto flutuante interativo
│   │   └── MultiCnpjWorkspace.jsx  # Seletor e gerenciador Multi-CNPJ
│   ├── engine/             # Núcleo determinístico de regras de negócio
│   │   ├── auditValidator.js       # Regras de validação e consistência fiscal
│   │   ├── pricingAndCashflow.js   # Simulação de margem, preço sugerido e Split Payment
│   │   ├── taxEngine.js            # Motor de cálculo IBS/CBS em centavos inteiros
│   │   └── xmlParser.js            # Leitura e normalização de XML NF-e
│   ├── App.jsx             # Orquestração de rotas, estados e layout responsivo
│   ├── index.css           # Design system, temas e responsividade fluida
│   ├── main.jsx            # Ponto de entrada da aplicação React
│   └── supabaseClient.js   # Configuração e cliente de integração Supabase
├── index.html
├── package.json
└── vite.config.js
```

---

## 🛠️ Stack Tecnológica

* **Frontend:** React.js, Vite, JavaScript (ES6+), CSS3 Responsivo (Design System próprio)
* **Visualização de Dados:** Recharts
* **Backend & Autenticação:** Supabase (PostgreSQL, Row Level Security, Auth)
* **Infraestrutura & CI/CD:** Vercel com integração contínua via GitHub

---

## 🚀 Como Executar Localmente

### Pré-requisitos
* Node.js (v18 ou superior)
* Conta e projeto configurados no [Supabase](https://supabase.com)

### Passo a passo

1. **Clone o repositório:**
   ```bash
   git clone https://github.com
   cd Certum-Fiscal
   ```

2. **Instale as dependências:**
   ```bash
   npm install
   ```

3. **Configure as variáveis de ambiente:**
   Crie um arquivo `.env` na raiz do projeto com as credenciais do seu projeto Supabase:
   ```env
   VITE_SUPABASE_URL=sua_url_do_supabase
   VITE_SUPABASE_ANON_KEY=sua_chave_anonima_do_supabase
   ```

4. **Inicie o servidor de desenvolvimento:**
   ```bash
   npm run dev
   ```
   Acesse `http://localhost:5173` no navegador.

---

## 👨‍💻 Autor

Desenvolvido por **Jeferson Teles Conceição** — Desenvolvedor Full-Stack.

* **GitHub:** [@jefersoninvest01-oss](https://github.com)
* **Aplicação Online:** [certum-fiscal.vercel.app](https://vercel.app)
