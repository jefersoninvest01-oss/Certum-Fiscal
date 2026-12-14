import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

// ✅ LOGS DE DEBUG (vamos ver no console se o Vite está lendo o .env)
console.log("🔍 URL do Supabase:", supabaseUrl);
console.log("🔍 Chave do Supabase:", supabaseAnonKey ? "Carregada com sucesso!" : "NÃO ENCONTRADA!");

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : null;