import { useState, useEffect, useRef } from 'react';
import {
  Building2,
  Plus,
  Search,
  CheckCircle2,
  Shield,
  Briefcase,
  Trash2,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../supabaseClient';
import { normalizeCompany } from '../supabaseMapping';
import { cleanText, isValidCnpjFormat } from '../security';

const DEMO_COMPANIES = [
  {
    id: 'demo-1',
    cnpj: '14.200.166/0001-87',
    corporate_name: 'BAHIA DISTRIBUIDORA DE ALIMENTOS LTDA',
    tax_regime: 'LUCRO_REAL',
    uf: 'BA',
    default_credit_ratio: 0.42,
  },
  {
    id: 'demo-2',
    cnpj: '33.918.274/0001-10',
    corporate_name: 'METALURGICA POLO INDUSTRIAL CAMACARI S/A',
    tax_regime: 'LUCRO_REAL',
    uf: 'BA',
    default_credit_ratio: 0.48,
  },
  {
    id: 'demo-3',
    cnpj: '48.712.904/0001-55',
    corporate_name: 'MEDSALVADOR DISTRIBUIDORA HOSPITALAR LTDA',
    tax_regime: 'LUCRO_PRESUMIDO',
    uf: 'BA',
    default_credit_ratio: 0.30,
  },
  {
    id: 'demo-4',
    cnpj: '29.845.112/0001-09',
    corporate_name: 'COMERCIO VAREJISTA ITAPUA LTDA (EPP)',
    tax_regime: 'SIMPLES',
    uf: 'BA',
    default_credit_ratio: 0.18,
  },
];

function formatCnpjMask(value) {
  const digits = String(value || '').replace(/\D/g, '').slice(0, 14);
  return digits
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2');
}

const REGIME_LABELS = {
  SIMPLES: { label: 'Simples Nacional', badge: 'badge-info' },
  LUCRO_PRESUMIDO: { label: 'Lucro Presumido', badge: 'badge-warning' },
  LUCRO_REAL: { label: 'Lucro Real', badge: 'badge-success' },
};

// ✅ Declaração que faltava
const inputStyle = {
  width: '100%',
  padding: '0.55rem 0.75rem',
  borderRadius: 'var(--radius-sm)',
  border: '1px solid var(--border-medium)',
  background: 'var(--bg-surface)',
  color: 'var(--text-primary)',
  fontSize: '0.875rem',
  outline: 'none',
  fontFamily: 'inherit',
};

export default function MultiCnpjWorkspace({
  organizationId,
  userId,
  selectedCompany,
  onSelectCompany,
}) {
  const [companies, setCompanies] = useState(() => { try { const saved = JSON.parse(localStorage.getItem('certum-demo-companies') || 'null'); return Array.isArray(saved) && saved.length ? saved : DEMO_COMPANIES; } catch { return DEMO_COMPANIES; } });
  const [searchTerm, setSearchTerm] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState('');

  const [formData, setFormData] = useState({
    cnpj: '',
    corporate_name: '',
    tax_regime: 'LUCRO_REAL',
    uf: 'BA',
    default_credit_ratio: 35,
  });

  // ✅ Refs para evitar loop de dependências
  const selectedCompanyRef = useRef(selectedCompany);
  const onSelectCompanyRef = useRef(onSelectCompany);

  useEffect(() => {
    selectedCompanyRef.current = selectedCompany;
  }, [selectedCompany]);

  useEffect(() => {
    onSelectCompanyRef.current = onSelectCompany;
  }, [onSelectCompany]);

  // Carrega carteira de CNPJs do Supabase quando autenticado
  useEffect(() => {
    let active = true;

    async function loadCompaniesFromSupabase() {
      if (!isSupabaseConfigured || !supabase || !organizationId) {
        if (!selectedCompanyRef.current && DEMO_COMPANIES.length > 0) {
          onSelectCompanyRef.current?.(DEMO_COMPANIES[0]);
        }
        return;
      }

      setLoading(true);
      const { data, error } = await supabase
        .from('company_cnpjs')
        .select('*')
        .eq('org_id', organizationId)
        .order('criado_em', { ascending: false });

      if (!active) return;
      setLoading(false);

      if (!error && Array.isArray(data)) {
        const normalized = data.map(normalizeCompany);
        setCompanies(normalized);
        if (data.length > 0 && !selectedCompanyRef.current) onSelectCompanyRef.current?.(normalized[0]);
        if (data.length === 0) setFeedback('Nenhum CNPJ cadastrado ainda nesta conta. Cadastre o primeiro para salvar na nuvem.');
      } else if (error) {
        setFeedback(`Não foi possível carregar seus CNPJs: ${error.message}`);
      }
    }

    loadCompaniesFromSupabase();
    return () => {
      active = false;
    };
  }, [organizationId]);

  async function handleAddCompany(e) {
    e.preventDefault();
    const cleanDigits = formData.cnpj.replace(/\D/g, '');
    if (!isValidCnpjFormat(cleanDigits)) {
      setFeedback('Informe um CNPJ válido com 14 dígitos.');
      return;
    }
    const cleanCorporateName = cleanText(formData.corporate_name, 160);
    if (!cleanCorporateName) {
      setFeedback('Informe a Razão Social da empresa.');
      return;
    }
    const allowedRegimes = ['SIMPLES', 'LUCRO_PRESUMIDO', 'LUCRO_REAL'];
    const safeRegime = allowedRegimes.includes(formData.tax_regime) ? formData.tax_regime : 'LUCRO_REAL';
    const safeUf = /^[A-Z]{2}$/.test(String(formData.uf || '').toUpperCase()) ? String(formData.uf).toUpperCase() : 'BA';
    const creditRaw = Number(formData.default_credit_ratio);
    const safeCredit = Number.isFinite(creditRaw) ? Math.min(100, Math.max(0, creditRaw)) : 35;

    const newRecord = {
      id: `local-${Date.now()}`,
      organization_id: organizationId || null,
      cnpj: formatCnpjMask(cleanDigits),
      corporate_name: cleanCorporateName.toUpperCase(),
      tax_regime: safeRegime,
      uf: safeUf,
      default_credit_ratio: safeCredit / 100,
    };

    if (isSupabaseConfigured && supabase && organizationId && userId) {
      setLoading(true);
      const { data, error } = await supabase
        .from('company_cnpjs')
        .insert([
          {
            org_id: organizationId,
            user_id: userId,
            cnpj: newRecord.cnpj,
            razao_social: newRecord.corporate_name,
            regime_tributario: newRecord.tax_regime.toLowerCase(),
            uf: newRecord.uf,
            credito_padrao: newRecord.default_credit_ratio,
          },
        ])
        .select()
        .single();

      setLoading(false);

      if (error) {
        setFeedback(`Erro ao salvar no banco: ${error.message}`);
        return;
      }
      if (data) {
        const normalized = normalizeCompany(data);
        setCompanies((prev) => [normalized, ...prev.filter((c) => !String(c.id).startsWith('demo-'))]);
        onSelectCompany(normalized);
      }
    } else {
      setCompanies((prev) => { const updated=[newRecord, ...prev]; try { localStorage.setItem('certum-demo-companies', JSON.stringify(updated)); } catch {} return updated; });
      onSelectCompany(newRecord);
    }

    setFormData({
      cnpj: '',
      corporate_name: '',
      tax_regime: 'LUCRO_REAL',
      uf: 'BA',
      default_credit_ratio: 35,
    });
    setIsAdding(false);
    setFeedback('Empresa vinculada ao Workspace Multi-CNPJ com sucesso.');
    setTimeout(() => setFeedback(''), 4000);
  }

  async function handleDeleteCompany(id, e) {
    e.stopPropagation();
    if (companies.length <= 1) return;

    if (isSupabaseConfigured && supabase && organizationId && !String(id).startsWith('demo-')) {
      await supabase.from('company_cnpjs').delete().eq('id', id);
    }

    const updated = companies.filter((c) => c.id !== id);
    setCompanies(updated);
    if (!organizationId) { try { localStorage.setItem('certum-demo-companies', JSON.stringify(updated)); } catch {} }
    if (selectedCompany?.id === id && updated.length > 0) {
      onSelectCompany(updated[0]);
    }
  }

  const filteredCompanies = companies.filter((item) => {
    const q = cleanText(searchTerm, 120).toLowerCase();
    return (
      String(item.corporate_name || '').toLowerCase().includes(q) ||
      String(item.cnpj || '').includes(q)
    );
  });

  return (
    <div className="card" style={{ marginBottom: '1.5rem' }}>
      {/* Cabeçalho */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '1rem',
          marginBottom: '1.25rem',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Building2 size={20} color="var(--accent)" aria-hidden="true" />
            <h3 style={{ fontSize: '1.1rem', fontWeight: 700 }}>
              Workspace Multi-CNPJ (Carteira Auditada)
            </h3>
            <span className="badge badge-info">
              <Shield size={12} aria-hidden="true" /> {organizationId ? 'Conta logada' : 'Demonstração local'}
            </span>
          </div>
          <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
            Selecione o CNPJ ativo para calibrar automaticamente o regime tributário e a taxa de créditos financeiros.
          </p>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          onClick={() => setIsAdding((prev) => !prev)}
        >
          <Plus size={16} aria-hidden="true" />
          {isAdding ? 'Cancelar Cadastro' : 'Cadastrar Novo CNPJ'}
        </button>
      </div>

      {/* Feedback */}
      {feedback && (
        <div
          style={{
            padding: '0.65rem 1rem',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--success-soft)',
            color: 'var(--success)',
            fontSize: '0.85rem',
            fontWeight: 600,
            marginBottom: '1rem',
          }}
        >
          {feedback}
        </div>
      )}

      {/* Formulário */}
      {isAdding && (
        <form
          onSubmit={handleAddCompany}
          style={{
            background: 'var(--bg-subtle)',
            padding: '1.25rem',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-medium)',
            marginBottom: '1.25rem',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: '1rem',
          }}
        >
          <div>
            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.35rem' }}>
              CNPJ da Empresa
            </label>
            <input
              type="text"
              placeholder="00.000.000/0001-00"
              value={formData.cnpj}
              onChange={(e) => setFormData({ ...formData, cnpj: formatCnpjMask(e.target.value) })}
              style={inputStyle}
              required
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.35rem' }}>
              Razão Social
            </label>
            <input
              type="text"
              placeholder="Ex: Distribuidora Bahia Ltda"
              value={formData.corporate_name}
              onChange={(e) => setFormData({ ...formData, corporate_name: e.target.value })}
              style={inputStyle}
              required
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.35rem' }}>
              Regime Tributário Atual
            </label>
            <select
              value={formData.tax_regime}
              onChange={(e) => setFormData({ ...formData, tax_regime: e.target.value })}
              style={inputStyle}
            >
              <option value="LUCRO_REAL">Lucro Real</option>
              <option value="LUCRO_PRESUMIDO">Lucro Presumido</option>
              <option value="SIMPLES">Simples Nacional</option>
            </select>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.35rem' }}>
              Crédito Médio Insumos (%)
            </label>
            <input
              type="number"
              min="0"
              max="85"
              value={formData.default_credit_ratio}
              onChange={(e) => setFormData({ ...formData, default_credit_ratio: e.target.value })}
              style={inputStyle}
            />
          </div>

          {/* ✅ Botão de submit (faltava) */}
          <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              <CheckCircle2 size={16} aria-hidden="true" />
              {loading ? 'Salvando…' : 'Vincular Empresa'}
            </button>
          </div>
        </form>
      )}

      {/* ✅ Busca (faltava) */}
      <div style={{ position: 'relative', marginBottom: '1rem' }}>
        <Search
          size={16}
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: '0.75rem',
            top: '50%',
            transform: 'translateY(-50%)',
            opacity: 0.5,
          }}
        />
        <input
          type="text"
          placeholder="Buscar por razão social ou CNPJ…"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          style={{ ...inputStyle, paddingLeft: '2.25rem' }}
        />
      </div>

      {/* ✅ Lista de empresas (faltava) */}
      {loading && companies === DEMO_COMPANIES && (
        <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Carregando carteira…</p>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        {filteredCompanies.length === 0 && (
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', textAlign: 'center', padding: '1rem' }}>
            Nenhuma empresa encontrada para “{searchTerm}”.
          </p>
        )}

        {filteredCompanies.map((company) => {
          const isActive = selectedCompany?.id === company.id;
          const regime = REGIME_LABELS[company.tax_regime] || REGIME_LABELS.LUCRO_REAL;
          return (
            <div
              key={company.id}
              onClick={() => onSelectCompany(company)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectCompany(company);
                }
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.75rem',
                padding: '0.75rem 1rem',
                borderRadius: 'var(--radius-md)',
                border: isActive
                  ? '1px solid var(--accent)'
                  : '1px solid var(--border-medium)',
                background: isActive ? 'var(--accent-soft, rgba(37,99,235,0.08))' : 'var(--bg-surface)',
                cursor: 'pointer',
                transition: 'border-color 0.15s ease',
              }}
            >
              <Briefcase size={18} aria-hidden="true" style={{ flexShrink: 0, opacity: 0.7 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: '0.9rem' }}>{company.corporate_name}</strong>
                  <span className={`badge ${regime.badge}`}>{regime.label}</span>
                  {company.uf && <span style={{ fontSize: '0.72rem', opacity: 0.6 }}>{company.uf}</span>}
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                  CNPJ {company.cnpj} • Crédito médio{' '}
                  {(Number(company.default_credit_ratio) * 100).toFixed(0)}%
                </div>
              </div>

              {isActive && (
                <CheckCircle2 size={18} color="var(--accent)" aria-label="Empresa ativa" />
              )}

              {companies.length > 1 && (
                <button
                  type="button"
                  aria-label={`Remover ${company.corporate_name}`}
                  onClick={(e) => handleDeleteCompany(company.id, e)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--danger, #dc2626)',
                    padding: 4,
                    opacity: 0.6,
                  }}
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}