import { useState } from 'react';
import {
  ShieldCheck,
  Building,
  Mail,
  Lock,
  ArrowRight,
  X,
  CheckCircle2,
  Briefcase,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../supabaseClient';
import { normalizeOrganization } from '../supabaseMapping';
import { cleanText, normalizeEmail, isValidEmail, checkRateLimit } from '../security';

const labelStyle = { display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.4rem', color: 'var(--text-main)' };
const inputStyle = { width: '100%', padding: '0.6rem 0.85rem 0.6rem 2.25rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-medium)', background: '#ffffff', color: 'var(--text-main)', fontSize: '0.875rem', outline: 'none', fontFamily: 'inherit' };
const iconPosStyle = { position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' };
const typeBtnStyle = { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', padding: '0.6rem 0.75rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-medium)', background: '#ffffff', color: 'var(--text-main)', fontSize: '0.82rem', fontWeight: 600, cursor: 'pointer', transition: 'border-color 0.15s ease, background 0.15s ease' };

export default function AuthScreen({
  initialPlan = 'ESCRITORIO_CONTABIL',
  onClose,
  onAuthSuccess,
}) {
  const [mode, setMode] = useState('signup');
  const [selectedPlan, setSelectedPlan] = useState(initialPlan);
  const [orgName, setOrgName] = useState('');
  const [accountType, setAccountType] = useState(initialPlan === 'EMPRESA_PRO' ? 'EMPRESA' : 'CONTABILIDADE');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const planLabel = { EMPRESA_PRO: 'Empresa Pro — R$ 297/mês', ESCRITORIO_CONTABIL: 'Escritório Contábil — R$ 797/mês', ENTERPRISE: 'Enterprise — R$ 1.897/mês' }[selectedPlan] || selectedPlan;

  async function handleSubmit(e) {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');

    const cleanEmail = normalizeEmail(email);
    const cleanOrgName = cleanText(orgName, 120);

    if (!cleanEmail || !password) {
      setErrorMsg('Preencha seu e-mail corporativo e senha.');
      return;
    }
    if (!isValidEmail(cleanEmail)) {
      setErrorMsg('Informe um e-mail válido.');
      return;
    }
    if (password.length < 6 || password.length > 128) {
      setErrorMsg('A senha deve ter entre 6 e 128 caracteres.');
      return;
    }
    const limit = checkRateLimit(mode === 'signup' ? 'auth-signup' : 'auth-login', mode === 'signup' ? 3 : 8, 10 * 60 * 1000);
    if (!limit.allowed) {
      setErrorMsg(`Muitas tentativas. Aguarde ${limit.waitMin} min e tente novamente.`);
      return;
    }

    if (mode === 'signup' && !cleanOrgName) {
      setErrorMsg('Informe o nome da sua empresa ou escritório contábil.');
      return;
    }

    setLoading(true);

    // ✅ TRAVA DE SEGURANÇA PARA O MODO DEMO
    if (!isSupabaseConfigured || !supabase) {
      setTimeout(() => {
        setLoading(false);
        onAuthSuccess({
          user: { id: 'demo-user', email: cleanEmail },
          organization: { id: 'demo-org-id', name: cleanOrgName || 'Organização Demo', plan_tier: selectedPlan, trial_days_left: 7 },
        });
      }, 450);
      return;
    }

    try {
      if (mode === 'signup') {
        const { data: authData, error: signUpError } = await supabase.auth.signUp({ email: cleanEmail, password, options: { data: { org_name: cleanOrgName, account_type: accountType, plan_tier: selectedPlan } } });
        if (signUpError) throw signUpError;

        if (!authData?.session) {
          setMode('login');
          setInfoMsg('Conta criada. Confirme seu e-mail pelo link enviado e depois entre aqui para ativar o trial de 7 dias.');
          return;
        }
        const userId = authData?.user?.id;
        let orgRecord = null;

        if (userId) {
          const { data: createdOrg, error: orgError } = await supabase.from('tax_organizations').insert([{ owner_id: userId, nome_fantasia: cleanOrgName, tipo_perfil: accountType === 'EMPRESA' ? 'empresa' : 'contabilidade', plano_atual: selectedPlan, subscription_status: 'TRIAL_7_DAYS' }]).select().single();
          if (!orgError && createdOrg) orgRecord = normalizeOrganization(createdOrg);
        }

        onAuthSuccess({ user: authData.user, organization: orgRecord || { id: null, name: cleanOrgName, plan_tier: selectedPlan, trial_days_left: 7 } });
      } else {
        const { data: loginData, error: loginError } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
        if (loginError) throw loginError;

        const userId = loginData?.user?.id;
        let orgRecord = null;

        if (userId) {
          const { data: existingOrg } = await supabase.from('tax_organizations').select('*').eq('owner_id', userId).limit(1).maybeSingle();
          if (existingOrg) orgRecord = normalizeOrganization(existingOrg);
          if (!orgRecord) {
            const meta = loginData.user.user_metadata || {};
            const { data: createdOrg, error: orgError } = await supabase.from('tax_organizations').insert([{ owner_id: userId, nome_fantasia: meta.org_name || 'Minha Organização', tipo_perfil: (meta.account_type || accountType) === 'EMPRESA' ? 'empresa' : 'contabilidade', plano_atual: meta.plan_tier || selectedPlan, subscription_status: 'TRIAL_7_DAYS' }]).select().single();
            if (orgError) throw new Error(`Login ok, mas não consegui criar sua organização: ${orgError.message}`);
            orgRecord = normalizeOrganization(createdOrg);
          }
        }

        onAuthSuccess({ user: loginData.user, organization: orgRecord || { id: null, name: loginData.user.email, plan_tier: selectedPlan, trial_days_left: 7 } });
      }
    } catch (err) {
      setErrorMsg(String(err.message || '').toLowerCase().includes('email not confirmed') ? 'E-mail ainda não confirmado. Abra o link enviado para sua caixa de entrada e tente entrar novamente.' : (err.message || 'Não foi possível concluir a autenticação. Verifique seus dados.'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.72)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem', zIndex: 1000, overflowY: 'auto' }}>
      <div className="card" style={{ width: '100%', maxWidth: '480px', position: 'relative', padding: '1.75rem', boxShadow: 'var(--shadow-lg)' }}>
        <button type="button" onClick={onClose} aria-label="Fechar janela" style={{ position: 'absolute', top: '1rem', right: '1rem', background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: '0.25rem' }}>
          <X size={20} aria-hidden="true" />
        </button>

        <div style={{ marginBottom: '1.25rem' }}>
          <span className="badge badge-success" style={{ marginBottom: '0.5rem' }}><ShieldCheck size={13} aria-hidden="true" /> 7 Dias Grátis • Sem Cartão de Crédito • {planLabel}</span>
          <h2 style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--text-main)' }}>{mode === 'signup' ? 'Ativar Conta Corporativa Certum Fiscal' : 'Acessar Workspace Auditado'}</h2>
          <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>{mode === 'signup' ? 'Audite XMLs ilimitados, gerencie múltiplos CNPJs e emita laudos com Hash SHA-256.' : 'Entre com suas credenciais para acessar sua carteira de CNPJs e laudos salvos.'}</p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.4rem', background: 'var(--bg-subtle)', padding: '0.3rem', borderRadius: 'var(--radius-sm)', marginBottom: '1.25rem' }}>
          <button type="button" onClick={() => { setMode('signup'); setErrorMsg(''); }} style={{ padding: '0.5rem', borderRadius: '4px', border: 'none', fontWeight: 600, fontSize: '0.85rem', cursor: 'pointer', background: mode === 'signup' ? '#ffffff' : 'transparent', color: mode === 'signup' ? 'var(--text-main)' : 'var(--text-secondary)', boxShadow: mode === 'signup' ? 'var(--shadow-sm)' : 'none' }}>Criar Conta (7 Dias Grátis)</button>
          <button type="button" onClick={() => { setMode('login'); setErrorMsg(''); }} style={{ padding: '0.5rem', borderRadius: '4px', border: 'none', fontWeight: 600, fontSize: '0.85rem', cursor: 'pointer', background: mode === 'login' ? '#ffffff' : 'transparent', color: mode === 'login' ? 'var(--text-main)' : 'var(--text-secondary)', boxShadow: mode === 'login' ? 'var(--shadow-sm)' : 'none' }}>Já Tenho Conta</button>
        </div>

        {infoMsg && <div role="status" style={{ padding: '0.7rem 0.9rem', borderRadius: 'var(--radius-sm)', background: 'var(--success-soft)', color: 'var(--success)', fontSize: '0.83rem', fontWeight: 600, marginBottom: '1rem' }}>{infoMsg}</div>}
        {errorMsg && <div role="alert" style={{ padding: '0.7rem 0.9rem', borderRadius: 'var(--radius-sm)', background: 'var(--danger-soft)', color: 'var(--danger)', fontSize: '0.83rem', fontWeight: 600, marginBottom: '1rem' }}>{errorMsg}</div>}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
          {mode === 'signup' && (
            <>
              <div>
                <label style={labelStyle}>Perfil da Organização</label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                  <button type="button" onClick={() => { setAccountType('CONTABILIDADE'); setSelectedPlan('ESCRITORIO_CONTABIL'); }} style={{ ...typeBtnStyle, borderColor: accountType === 'CONTABILIDADE' ? 'var(--accent)' : 'var(--border-medium)', background: accountType === 'CONTABILIDADE' ? 'var(--accent-soft)' : '#ffffff' }}><Briefcase size={15} aria-hidden="true" /> Escritório Contábil</button>
                  <button type="button" onClick={() => { setAccountType('EMPRESA'); setSelectedPlan('EMPRESA_PRO'); }} style={{ ...typeBtnStyle, borderColor: accountType === 'EMPRESA' ? 'var(--accent)' : 'var(--border-medium)', background: accountType === 'EMPRESA' ? 'var(--accent-soft)' : '#ffffff' }}><Building size={15} aria-hidden="true" /> Empresa / Indústria</button>
                </div>
              </div>
              <div>
                <label htmlFor="orgName" style={labelStyle}>{accountType === 'CONTABILIDADE' ? 'Nome do Escritório de Contabilidade' : 'Razão Social ou Nome Fantasia'}</label>
                <div style={{ position: 'relative' }}>
                  <Building size={16} color="var(--text-muted)" style={iconPosStyle} aria-hidden="true" />
                  <input id="orgName" name="orgName" type="text" value={orgName} onChange={(e) => setOrgName(e.target.value)} placeholder={accountType === 'CONTABILIDADE' ? 'Ex: Contabilidade Silva & Associados' : 'Ex: Indústria Bahia Ltda'} maxLength={120} style={inputStyle} required />
                </div>
              </div>
            </>
          )}
          <div>
            <label htmlFor="email" style={labelStyle}>E-mail Corporativo</label>
            <div style={{ position: 'relative' }}>
              <Mail size={16} color="var(--text-muted)" style={iconPosStyle} aria-hidden="true" />
              <input id="email" name="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="voce@empresa.com.br" autoComplete="email" style={inputStyle} required />
            </div>
          </div>
          <div>
            <label htmlFor="password" style={labelStyle}>Senha</label>
            <div style={{ position: 'relative' }}>
              <Lock size={16} color="var(--text-muted)" style={iconPosStyle} aria-hidden="true" />
              <input id="password" name="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Mínimo 6 caracteres" maxLength={128} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} minLength={6} style={inputStyle} required />
            </div>
          </div>
          <button type="submit" className="btn btn-primary" disabled={loading} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', padding: '0.7rem 1rem', fontSize: '0.9rem', fontWeight: 700, marginTop: '0.25rem', opacity: loading ? 0.7 : 1, cursor: loading ? 'not-allowed' : 'pointer', width: '100%' }}>
            {loading ? <><CheckCircle2 size={16} aria-hidden="true" /> Processando…</> : <>{mode === 'signup' ? 'Criar Conta e Iniciar Trial' : 'Entrar no Workspace'}<ArrowRight size={16} aria-hidden="true" /></>}
          </button>
          <div style={{ textAlign: 'center', marginTop: '0.5rem' }}>
            <button type="button" onClick={() => onAuthSuccess({ user: { id: 'demo-user', email: 'demo@certum.com' }, organization: { id: 'demo-org-id', name: 'Organização Demo', plan_tier: 'DEMO', trial_days_left: 7 }, isDemo: true })} style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', fontSize: '0.85rem', textDecoration: 'underline', cursor: 'pointer', padding: '0.5rem' }}>Apenas testar sem cadastro (Modo Demo)</button>
          </div>
        </form>
        <p style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textAlign: 'center', marginTop: '1rem', lineHeight: 1.5 }}>Ao continuar, você concorda com os Termos de Uso e a Política de Privacidade (LGPD). Seus dados são criptografados e isolados por RLS no Supabase.</p>
      </div>
    </div>
  );
}