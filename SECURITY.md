# Segurança — Certum Fiscal

## Camadas aplicadas
- HTTPS/HSTS, CSP, anti-clickjacking e demais cabeçalhos via `vercel.json`.
- Supabase Auth (senhas com hash no provedor) e isolamento por RLS.
  Nunca desativar RLS nem expor `service_role` no front-end.
- A chave `anon` do Supabase é pública por design; a proteção real é o RLS.
- Validação/sanitização de entradas no front (`src/security.js`):
  e-mail, CNPJ (formato), limites de texto, rate-limit local complementar
  em login/cadastro e formulário de contato.
- Upload de XML com limite de tamanho/quantidade e bloqueio de
  DOCTYPE/ENTITY (XXE) antes do parser.
- Escape de HTML no laudo impresso e proteção contra injeção de fórmula
  no CSV exportado.

## Pendências de painel (fora do código)
- Ativar CAPTCHA (hCaptcha/Turnstile) e revisar rate limits no Supabase Auth.
- Restringir a chave pública do Web3Forms ao domínio no painel do Web3Forms.
- Conferir backups/PITR do plano Supabase.
- Cloudflare/WAF somente quando houver domínio próprio.

## Reporte
Encontrou uma falha? Fale com a equipe pelo canal oficial do site antes de
divulgar publicamente. Não inclua senhas, chaves ou dados de clientes.
