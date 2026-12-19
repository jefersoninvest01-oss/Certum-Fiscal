# Ativação automática Certum Fiscal (Mercado Pago)

Mesmo padrão provado no Aegis em 2026-12-19. Preços inalterados:
Empresa Pro R$ 297, Escritório Contábil R$ 797, Enterprise R$ 1.897.
Pagamento único de 30 dias por compra (não é recorrência automática).

## Como funciona
1. Cliente logado clica no plano (seção Planos ou botões no cabeçalho logado).
2. `create-certum-checkout` (Verify JWT ligado) confere login e organização do
   próprio usuário, cria preferência identificada
   `external_reference=certum:<user_id>:<org_id>:<plano>` com preço fixo no
   servidor e `notification_url` do webhook.
3. `mercadopago-webhook` (Verify JWT desligado) valida `x-signature`
   HMAC-SHA256, reconsulta o pagamento na API do Mercado Pago, só ativa
   `approved` em BRL com valor exato do plano, confere que a organização
   pertence ao usuário, grava `certum_payment_events` (payment_id único =
   idempotente) e libera 30 dias em `certum_subscriptions` +
   `tax_organizations` (plano_atual, subscription_status=ACTIVE,
   mercadopago_payment_id, subscription_expires_at).

## Ligar (Jeffer, chaves nunca no chat)
1. Supabase projeto certum-fiscal → SQL Editor: aplicar
   `supabase/migrations/20261219_certum_subscriptions.sql`.
2. Edge Functions: publicar `create-certum-checkout` (Verify JWT ligado) e
   `mercadopago-webhook` (Verify JWT desligado), cada uma com
   `../_shared/paymentLogic.ts`.
3. Edge Functions → Secrets: colar `MP_ACCESS_TOKEN` (Access Token de
   produção, mesma conta Mercado Pago do Aegis) e `MP_WEBHOOK_SECRET`
   (assinatura secreta do webhook) direto no painel e salvar.
4. Mercado Pago Developers → aplicação → Webhooks: cadastrar
   `https://<PROJECT_REF>.supabase.co/functions/v1/mercadopago-webhook`,
   evento Pagamentos (legacy). Atenção: se a mesma aplicação do Aegis for
   usada, confirmar se o painel aceita segunda URL/evento; se não aceitar,
   criar aplicação separada "Certum Fiscal" na mesma conta (mesmo recebedor)
   e usar o token/assinatura dela nos secrets do Certum.
5. Testar sem pagar: conta de teste logada → plano → checkout Mercado Pago
   com valor e recebedor certos. Virada de plano só se prova no primeiro
   pagamento real aprovado.
