// Camada de segurança do front-end (complementar ao Supabase Auth + RLS).
// Rate-limit local não substitui o rate-limit do servidor; ele só freia
// abuso repetido no mesmo navegador e melhora a experiência de erro.

export function cleanText(value, maxLength = 200) {
  return String(value ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

export function normalizeEmail(value) {
  return cleanText(value, 254).toLowerCase();
}

export function isValidEmail(value) {
  const email = normalizeEmail(value);
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

export function cnpjDigits(value) {
  return String(value ?? '').replace(/\D/g, '').slice(0, 14);
}

// Formato: 14 dígitos, sem sequência repetida. O dígito verificador não é
// exigido aqui para não bloquear CNPJs de demonstração/teste já validados;
// a conferência fiscal continua sendo do contador/SEFAZ.
export function isValidCnpjFormat(value) {
  const digits = cnpjDigits(value);
  return digits.length === 14 && !/^(\d)\1{13}$/.test(digits);
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const MAX_XML_BYTES = 5 * 1024 * 1024;
export const MAX_BATCH_XML_FILES = 100;
export const MAX_BATCH_XML_BYTES = 50 * 1024 * 1024;

export function validateXmlFile(file) {
  if (!file) return 'Arquivo não selecionado.';
  if (!String(file.name || '').toLowerCase().endsWith('.xml')) {
    return 'Por favor, selecione um arquivo válido com extensão .xml (NF-e SEFAZ).';
  }
  if (!file.size || file.size > MAX_XML_BYTES) {
    return 'Arquivo XML muito grande. O limite é 5 MB por NF-e.';
  }
  return '';
}

// Bloqueia XXE / entity expansion antes do DOMParser.
export function assertSafeXmlText(xmlText) {
  if (typeof xmlText !== 'string' || !xmlText.trim()) {
    throw new Error('Conteúdo XML vazio ou inválido.');
  }
  if (new Blob([xmlText]).size > MAX_XML_BYTES) {
    throw new Error('Arquivo XML muito grande. O limite é 5 MB por NF-e.');
  }
  if (/<!DOCTYPE|<!ENTITY|<!\[CDATA\[[\s\S]*?<!ENTITY/i.test(xmlText)) {
    throw new Error('XML com DOCTYPE/ENTITY não é aceito por segurança. Envie a NF-e padrão SEFAZ.');
  }
}

const attempts = new Map();

export function checkRateLimit(key, maxAttempts, windowMs) {
  const now = Date.now();
  const list = (attempts.get(key) || []).filter((t) => now - t < windowMs);
  if (list.length >= maxAttempts) {
    const waitMin = Math.max(1, Math.ceil((windowMs - (now - list[0])) / 60000));
    return { allowed: false, waitMin };
  }
  list.push(now);
  attempts.set(key, list);
  return { allowed: true, waitMin: 0 };
}
