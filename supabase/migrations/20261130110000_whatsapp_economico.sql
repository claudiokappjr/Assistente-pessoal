-- Como o assistente responde no WhatsApp (economia: desde out/2026 a Meta cobra cada resposta de texto).
-- economico: salva direto e só reage na mensagem (✅ / 📥); texto só para perguntas e problemas.
-- completo: resumo + botões Confirmar/Descartar (mais mensagens = mais custo).
alter table public.profiles add column whatsapp_reply_mode text not null default 'economico'
  check (whatsapp_reply_mode in ('economico', 'completo'));
