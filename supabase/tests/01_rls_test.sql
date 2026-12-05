-- Testes de isolamento da Fase 1.
-- Personagens: Ana (cliente), Bruno (profissional), Carla (admin), Davi (estranho).
-- Rodar após 00_supabase_shim.sql e as migrations, num banco descartável.
\set ON_ERROR_STOP 1

create schema if not exists test;
create or replace function test.ok(_cond boolean, _name text) returns void language plpgsql as $$
begin
  if _cond is not true then raise exception 'FALHOU: %', _name; end if;
  raise notice 'ok - %', _name;
end $$;
-- Executa SQL como um usuário e confirma que dá erro.
create or replace function test.fails(_sql text, _name text) returns void language plpgsql as $$
begin
  begin
    execute _sql;
  exception when others then
    raise notice 'ok - % (bloqueado: %)', _name, sqlerrm;
    return;
  end;
  raise exception 'FALHOU: % (deveria ter sido bloqueado)', _name;
end $$;
grant usage on schema test to anon, authenticated;
grant execute on all functions in schema test to anon, authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@teste.com',   '{"full_name":"Ana Souza"}'),
  ('00000000-0000-0000-0000-00000000000b', 'bruno@teste.com', '{"full_name":"Bruno Lima"}'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@teste.com', '{"full_name":"Carla Admin"}'),
  ('00000000-0000-0000-0000-00000000000d', 'davi@teste.com',  '{"full_name":"Davi Costa"}');
-- Primeiro admin é criado diretamente pelo servidor (bootstrap).
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-00000000000c', 'admin');

select test.ok((select count(*) from public.profiles) = 4, 'cadastro cria perfil automaticamente');
select test.ok((select count(*) from public.organizations where kind = 'personal') = 4, 'cadastro cria organização pessoal');
select test.ok((select count(*) from public.user_modules where user_id = '00000000-0000-0000-0000-00000000000a' and enabled) = 0, 'Sem assinatura, nenhum módulo liberado');
-- Assinaturas de teste (como faria o servidor/admin): Ana individual; Bruno e Davi profissionais.
insert into public.subscriptions (user_id, plan_id, status, source) select '00000000-0000-0000-0000-00000000000a', id, 'active', 'admin' from public.plans where key = 'individual';
insert into public.subscriptions (user_id, plan_id, status, source, pro_modules) select '00000000-0000-0000-0000-00000000000b', id, 'active', 'admin', '{saude,agenda}' from public.plans where key = 'pro_10';
insert into public.subscriptions (user_id, plan_id, status, source, pro_modules) select '00000000-0000-0000-0000-00000000000d', id, 'active', 'admin', '{exercicios}' from public.plans where key = 'pro_10';
select test.ok((select count(*) from public.user_modules where user_id = '00000000-0000-0000-0000-00000000000a' and enabled) = 10, 'Assinatura ativa libera os 10 módulos (com Místico e Estudos)');

-- ------------------------------------------------------------- Ana
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.ok((select count(*) from public.profiles) = 1, 'Ana vê só o próprio perfil');
select test.ok((select count(*) from public.user_roles) = 1, 'Ana vê só os próprios papéis');
select test.fails($$insert into public.user_roles values ('00000000-0000-0000-0000-00000000000a','admin')$$, 'Ana não se torna admin');
select test.fails($$select public.admin_stats()$$, 'Ana não acessa estatísticas do admin');
select test.fails($$select public.admin_set_role('00000000-0000-0000-0000-00000000000a','admin',true)$$, 'Ana não concede papel admin');
update public.profiles set full_name = 'Ana S.' where id = '00000000-0000-0000-0000-00000000000b';
select test.ok((select full_name from public.profiles where id = '00000000-0000-0000-0000-00000000000a') = 'Ana Souza', 'Ana não altera perfil alheio');
insert into public.whatsapp_identities (user_id, phone_e164, verified_at) values ('00000000-0000-0000-0000-00000000000a', '+5565999990000', now());
select test.ok((select verified_at is null from public.whatsapp_identities), 'Ana não marca o próprio WhatsApp como verificado');
select test.fails($$insert into public.whatsapp_identities (user_id, phone_e164) values ('00000000-0000-0000-0000-00000000000d', '+5565999991111')$$, 'Ana não cadastra número em nome de outro');
commit;

-- ------------------------------------------------------------- Bruno vira profissional
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select public.become_professional('Dr. Bruno Lima', 'CRM', '12345',
  array(select id from public.specialties where key = 'medicina'));
select test.ok((select approved_at is null from public.professional_profiles), 'Profissional nasce pendente de aprovação');
select test.fails($$update public.professional_profiles set approved_at = now()$$, 'Profissional não se auto-aprova');
select test.fails($$select public.invite_client('ana@teste.com')$$, 'Profissional não aprovado não convida');
commit;

-- Catálogo público não mostra profissional pendente
begin;
set local role anon;
select test.ok((select count(*) from public.professional_profiles) = 0, 'Visitante não vê profissional pendente');
select test.ok((select count(*) from public.modules) = 10, 'Visitante vê catálogo de módulos');
select test.ok((select count(*) from public.profiles) = 0, 'Visitante não vê perfis');
commit;

-- ------------------------------------------------------------- Carla (admin) aprova
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select public.admin_approve_professional('00000000-0000-0000-0000-00000000000b', true);
select test.ok((select (public.admin_stats() ->> 'usuarios')::int) = 4, 'Admin vê estatísticas');
select test.ok((select count(*) from public.admin_list_users()) = 4, 'Admin lista usuários');
select test.fails($$select public.admin_set_role('00000000-0000-0000-0000-00000000000c','admin',false)$$, 'Admin não remove o próprio acesso');
commit;

-- ------------------------------------------------------------- Bruno convida Ana
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select public.invite_client('ana@teste.com');
select test.ok((select count(*) from public.profiles) = 2, 'Profissional vê o perfil do cliente convidado');
select test.fails($$update public.professional_client_links set status = 'active'$$, 'Profissional não aceita convite pelo cliente');
select test.fails($$insert into public.consent_grants (client_id, professional_id, module_key, purpose) values ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000b','saude','x')$$, 'Profissional não concede consentimento a si mesmo');
commit;

-- ------------------------------------------------------------- Ana aceita e consente
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.fails($$insert into public.consent_grants (client_id, professional_id, module_key, purpose) values ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000b','saude','Acompanhamento')$$, 'Consentimento exige vínculo aceito');
update public.professional_client_links set status = 'active';
insert into public.consent_grants (client_id, professional_id, module_key, purpose)
values ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'saude', 'Acompanhamento clínico');
commit;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select test.ok(private.has_consent('00000000-0000-0000-0000-00000000000a', 'saude'), 'Bruno acessa Saúde da Ana com consentimento');
select test.ok(not private.has_consent('00000000-0000-0000-0000-00000000000a', 'financas'), 'Bruno não acessa Finanças sem consentimento');
update public.consent_grants set expires_at = now() + interval '10 years';
select test.ok((select expires_at is null from public.consent_grants), 'Profissional não altera consentimento');
commit;

-- ------------------------------------------------------------- Davi (estranho)
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select test.ok((select count(*) from public.profiles) = 1, 'Estranho não vê perfis alheios');
select test.ok((select count(*) from public.professional_client_links) = 0, 'Estranho não vê vínculos alheios');
select test.ok((select count(*) from public.consent_grants) = 0, 'Estranho não vê consentimentos alheios');
select test.ok((select count(*) from public.whatsapp_identities) = 0, 'Estranho não vê WhatsApp alheio');
select test.ok((select count(*) from public.audit_logs where subject_id <> '00000000-0000-0000-0000-00000000000d') = 0, 'Estranho não vê auditoria alheia');
select test.ok(not private.has_consent('00000000-0000-0000-0000-00000000000a', 'saude'), 'Estranho não tem acesso a Saúde da Ana');
select test.fails($$insert into public.consent_grants (client_id, professional_id, module_key, purpose) values ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000d','saude','x')$$, 'Estranho não cria consentimento em nome da Ana');
commit;

-- ------------------------------------------------------------- Ana revoga e encerra
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.ok((select count(*) from public.audit_logs) > 0, 'Ana vê o histórico de acessos aos próprios dados');
update public.consent_grants set revoked_at = now();
commit;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select test.ok(not private.has_consent('00000000-0000-0000-0000-00000000000a', 'saude'), 'Revogação corta o acesso na hora');
commit;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.consent_grants (client_id, professional_id, module_key, purpose)
values ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'saude', 'Novo acompanhamento');
update public.professional_client_links set status = 'ended';
select test.ok((select count(*) from public.consent_grants where revoked_at is null) = 0, 'Encerrar vínculo revoga todos os consentimentos');
select test.fails($$update public.professional_client_links set status = 'active'$$, 'Vínculo encerrado não reabre');
commit;

-- Auditoria é imutável
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select test.fails($$delete from public.audit_logs$$, 'Nem o admin apaga auditoria');
select test.fails($$update public.audit_logs set action = 'x'$$, 'Nem o admin edita auditoria');
commit;

-- ============================================================ Fase 2: assistente
-- O servidor (Edge Function) grava a mensagem e os rascunhos.
insert into public.assistant_messages (id, owner_id, content_text, status, intent)
values ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a',
        'Paguei R$ 120 na academia e fiz 40 min de musculação', 'processed', 'registro');
insert into public.assistant_drafts (id, owner_id, message_id, module_key, kind, title, data, confidence) values
  ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001', 'financas', 'despesa', 'Academia', '{"valor":120}', 0.95),
  ('20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001', 'exercicios', 'exercicio', 'Musculação', '{"minutos":40}', 0.9);

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.ok((select count(*) from public.assistant_drafts) = 2, 'Ana vê os próprios rascunhos');
select test.fails($$insert into public.assistant_messages (owner_id, content_text) values ('00000000-0000-0000-0000-00000000000a', 'x')$$, 'Usuário não grava mensagem direto (só pelo servidor)');
select test.fails($$insert into public.assistant_drafts (owner_id, message_id, kind, title) values ('00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001', 'x', 'x')$$, 'Usuário não cria rascunho direto');
update public.assistant_drafts set data = '{"valor":125}', status = 'confirmed' where id = '20000000-0000-0000-0000-000000000001';
select test.ok((select decided_at is not null from public.assistant_drafts where id = '20000000-0000-0000-0000-000000000001'), 'Ana corrige e confirma rascunho');
select test.fails($$update public.assistant_drafts set status = 'rejected' where id = '20000000-0000-0000-0000-000000000001'$$, 'Rascunho decidido não muda mais');
select test.fails($$update public.assistant_drafts set owner_id = '00000000-0000-0000-0000-00000000000d' where id = '20000000-0000-0000-0000-000000000002'$$, 'Rascunho não muda de dono');
commit;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select test.ok((select count(*) from public.assistant_messages) = 0, 'Estranho não vê mensagens alheias');
select test.ok((select count(*) from public.assistant_drafts) = 0, 'Estranho não vê rascunhos alheios');
update public.assistant_drafts set status = 'rejected';
commit;
select test.ok((select status from public.assistant_drafts where id = '20000000-0000-0000-0000-000000000002') = 'pending', 'Estranho não decide rascunho alheio');

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select test.ok((select count(*) from public.assistant_messages) = 0, 'Profissional não vê mensagens do cliente');
commit;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select test.ok((select count(*) from public.assistant_messages) = 0, 'Admin não lê conteúdo das mensagens');
select test.ok((select count(*) from public.assistant_drafts) = 0, 'Admin não lê rascunhos');
select test.ok((select (public.admin_stats() ->> 'mensagens_mes')::int) = 1, 'Admin vê só a contagem de mensagens');
commit;

-- ============================================================ Módulos v1
-- Rascunho já confirmado pela Ana (financas) virou lançamento.
select test.ok((select count(*) from public.finance_transactions where source_draft_id = '20000000-0000-0000-0000-000000000001') = 1, 'Rascunho confirmado vira lançamento em Finanças');
select test.ok(private.try_time('14h30') = '14:30'::time and private.try_time('9h') = '09:00'::time and private.try_date('25/12/2026') = '2026-12-25', 'Conversões de hora e data');

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update public.assistant_drafts set status = 'confirmed' where id = '20000000-0000-0000-0000-000000000002';
select test.ok((select count(*) from public.exercise_logs) = 1, 'Treino confirmado aparece em Exercícios');
insert into public.health_entries (kind, description, intensity) values ('sintoma', 'Dor de cabeça', 4);
select test.ok((select owner_id from public.health_entries) = '00000000-0000-0000-0000-00000000000a', 'Registro manual assume o dono automaticamente');
select test.fails($$insert into public.finance_transactions (owner_id, kind, amount_cents, description) values ('00000000-0000-0000-0000-00000000000d', 'despesa', 100, 'x')$$, 'Não grava registro em nome de outro');
commit;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select test.ok((select count(*) from public.finance_transactions) = 0, 'Estranho não vê finanças alheias');
select test.ok((select count(*) from public.health_entries) = 0, 'Estranho não vê saúde alheia');
update public.health_entries set description = 'hack';
delete from public.exercise_logs;
commit;
select test.ok((select description from public.health_entries) = 'Dor de cabeça' and (select count(*) from public.exercise_logs) = 1, 'Estranho não altera nem apaga dados alheios');

-- Davi vira profissional aprovado, Ana autoriza só Exercícios.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select public.become_professional('Davi Personal', 'CREF', '999', array(select id from public.specialties where key = 'educacao_fisica'));
commit;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select public.admin_approve_professional('00000000-0000-0000-0000-00000000000d', true);
select test.ok((select count(*) from public.finance_transactions) = 0 and (select count(*) from public.health_entries) = 0, 'Admin não vê conteúdo dos módulos');
commit;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select public.invite_client('ana@teste.com');
commit;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update public.professional_client_links set status = 'active' where professional_id = '00000000-0000-0000-0000-00000000000d';
insert into public.consent_grants (client_id, professional_id, module_key, purpose)
values ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000d', 'exercicios', 'Acompanhamento de treino');
commit;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select test.ok((select count(*) from public.exercise_logs) = 1, 'Profissional autorizado vê Exercícios do cliente');
select test.ok((select count(*) from public.finance_transactions) = 0 and (select count(*) from public.health_entries) = 0, 'Profissional não vê módulos não autorizados');
update public.exercise_logs set activity = 'alterado';
commit;
select test.ok((select activity from public.exercise_logs) <> 'alterado', 'Profissional só lê, não altera');

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update public.consent_grants set revoked_at = now() where professional_id = '00000000-0000-0000-0000-00000000000d' and revoked_at is null;
commit;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select test.ok((select count(*) from public.exercise_logs) = 0, 'Revogar autorização some com os dados para o profissional');
commit;

-- ============================================================ Assinaturas
-- Cadastro pelo site com plano escolhido: nasce pendente, sem módulos.
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000e1', 'eva@teste.com', '{"full_name":"Eva Individual","plan_key":"individual"}'),
  ('00000000-0000-0000-0000-0000000000f1', 'fabio@teste.com', '{"full_name":"Fábio Nutri","plan_key":"pro_10","public_name":"Fábio Nutricionista","council":"CRN","registration":"123","specialties":["nutricao"],"pro_modules":["nutricao","inexistente"]}');
select test.ok((select status from public.subscriptions where user_id = '00000000-0000-0000-0000-0000000000e1') = 'pending_payment', 'Cadastro pelo site nasce aguardando pagamento');
select test.ok((select count(*) from public.user_modules where user_id = '00000000-0000-0000-0000-0000000000e1' and enabled) = 0, 'Assinatura pendente não libera módulos');
select test.ok(exists (select 1 from public.user_roles where user_id = '00000000-0000-0000-0000-0000000000f1' and role = 'professional')
  and (select pro_modules from public.subscriptions where user_id = '00000000-0000-0000-0000-0000000000f1') = '{nutricao}', 'Cadastro de profissional guarda módulos válidos do plano');

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select test.fails($$insert into public.subscriptions (user_id, plan_id, status) select '00000000-0000-0000-0000-0000000000e1', id, 'active' from public.plans where key = 'individual'$$, 'Usuário não se dá assinatura ativa');
select test.fails($$update public.subscriptions set status = 'active'$$, 'Usuário não ativa a própria assinatura');
select test.fails($$select public.admin_set_subscription('00000000-0000-0000-0000-0000000000e1', 'individual', 'active')$$, 'Só admin concede cortesia');
commit;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select public.admin_set_subscription('00000000-0000-0000-0000-0000000000e1', 'individual', 'active', '{}', null, 'Cortesia');
select public.admin_set_subscription('00000000-0000-0000-0000-0000000000f1', 'pro_10', 'active', '{nutricao}', 1);
commit;
select test.ok((select count(*) from public.user_modules where user_id = '00000000-0000-0000-0000-0000000000e1' and enabled) = 10, 'Cortesia do admin libera os módulos');
select test.ok((select count(*) from public.subscriptions where user_id = '00000000-0000-0000-0000-0000000000e1') = 1, 'Ativar não duplica assinatura');

-- Vagas: Fábio tem 1 vaga.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
select test.ok((select seats from public.my_pro_plan()) = 1, 'Profissional vê o próprio plano e vagas');
select public.invite_client('eva@teste.com');
select test.fails($$select public.invite_client('ana@teste.com')$$, 'Sem vaga, não convida mais clientes');
commit;

-- Eva aceita e libera Nutrição e Finanças; Fábio só contratou Nutrição.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
update public.professional_client_links set status = 'active';
insert into public.consent_grants (client_id, professional_id, module_key, purpose) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000f1', 'nutricao', 'Plano alimentar'),
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000f1', 'financas', 'Teste');
insert into public.food_logs (meal, items) values ('almoço', '{arroz}');
insert into public.finance_transactions (kind, amount_cents, description) values ('despesa', 1000, 'Mercado');
commit;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
select test.ok((select count(*) from public.food_logs) = 1, 'Profissional vê módulo contratado e autorizado');
select test.ok((select count(*) from public.finance_transactions) = 0, 'Profissional não vê módulo fora do plano, mesmo autorizado');
commit;

-- Cliente patrocinado: Gil entra pelo convite do Bruno e ganha acesso; ao encerrar, perde.
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000a1', 'gil@teste.com', '{"full_name":"Gil"}');
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select public.invite_client('gil@teste.com');
commit;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
update public.professional_client_links set status = 'active';
commit;
select test.ok((select count(*) from public.user_modules where user_id = '00000000-0000-0000-0000-0000000000a1' and enabled) = 10, 'Cliente do profissional ganha os 10 módulos');
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select test.ok((select count(*) from public.subscriptions where sponsor_id = '00000000-0000-0000-0000-00000000000b') = 1, 'Profissional vê as assinaturas que patrocina');
update public.professional_client_links set status = 'ended' where client_id = '00000000-0000-0000-0000-0000000000a1';
commit;
select test.ok((select count(*) from public.user_modules where user_id = '00000000-0000-0000-0000-0000000000a1' and enabled) = 0, 'Encerrar vínculo encerra o acesso patrocinado');

-- Usuário existente pede plano profissional: fica pendente e não ganha acesso extra.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select public.request_pro_subscription('pro_30', '{saude,inexistente}');
select test.ok((select status from public.subscriptions s join public.plans p on p.id = s.plan_id where p.key = 'pro_30') = 'pending_payment', 'Pedido de plano profissional fica aguardando pagamento');
select test.ok((select pro_modules from public.subscriptions s join public.plans p on p.id = s.plan_id where p.key = 'pro_30') = '{saude}', 'Pedido guarda só módulos válidos');
commit;
select test.ok((select count(*) from public.user_modules where user_id = '00000000-0000-0000-0000-0000000000a1' and enabled) = 0, 'Pedido pendente não libera módulos');

-- ============================================================ Nutrição: receitas e cardápio
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
insert into public.recipes (id, title, meal_types, servings) values ('30000000-0000-0000-0000-000000000001', 'Omelete', '{cafe,jantar}', 2);
insert into public.recipe_ingredients (recipe_id, name, quantity, unit) values
  ('30000000-0000-0000-0000-000000000001', 'Ovo', 4, 'unid'), ('30000000-0000-0000-0000-000000000001', 'Sal', null, 'a_gosto');
insert into public.meal_plan_items (plan_date, meal_type, recipe_id, servings) values ('2026-11-30', 'cafe', '30000000-0000-0000-0000-000000000001', 1);
insert into public.shopping_checks (week_start, item_key) values ('2026-11-30', 'ovo|unid');
select test.ok((select count(*) from public.recipe_ingredients) = 2 and (select count(*) from public.meal_plan_items) = 1, 'Eva cria receita, ingredientes e cardápio');
select test.fails($$insert into public.recipes (title, meal_types) values ('X', '{brunch}')$$, 'Tipo de refeição inválido é recusado');
commit;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select test.ok((select count(*) from public.recipes) = 0 and (select count(*) from public.meal_plan_items) = 0, 'Estranho não vê receitas nem cardápio alheios');
select test.fails($$insert into public.recipe_ingredients (recipe_id, name) values ('30000000-0000-0000-0000-000000000001', 'veneno')$$, 'Não adiciona ingrediente em receita alheia');
select test.fails($$insert into public.meal_plan_items (plan_date, meal_type, recipe_id) values ('2026-11-30', 'cafe', '30000000-0000-0000-0000-000000000001')$$, 'Não usa receita alheia no próprio cardápio');
commit;

-- Fábio (nutricionista com Nutrição no plano, autorizado pela Eva) só lê.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
select test.ok((select count(*) from public.recipes) = 1 and (select count(*) from public.meal_plan_items) = 1, 'Nutricionista autorizado vê receitas e cardápio do cliente');
update public.recipes set title = 'alterado';
delete from public.meal_plan_items;
commit;
select test.ok((select title from public.recipes where id = '30000000-0000-0000-0000-000000000001') = 'Omelete'
  and (select count(*) from public.meal_plan_items) = 1, 'Nutricionista não altera receitas nem cardápio do cliente');

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select test.ok((select count(*) from public.recipes) = 0, 'Admin não vê receitas');
commit;

-- ============================================================ Receitas compartilhadas
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
insert into public.recipes (id, title, meal_types, servings, share_token) values ('30000000-0000-0000-0000-000000000002', 'Salada da nutri', '{almoco}', 1, 'token-publico-receita-12345');
insert into public.recipe_ingredients (recipe_id, name, quantity, unit) values ('30000000-0000-0000-0000-000000000002', 'Alface', 100, 'g');
insert into public.recipe_shares (recipe_id, shared_with) values ('30000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000e1');
select test.fails($$insert into public.recipe_shares (recipe_id, shared_with) values ('30000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000d')$$, 'Só envia receita para cliente/profissional vinculado');
select test.fails($$insert into public.recipe_shares (recipe_id, shared_with) values ('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000e1')$$, 'Não envia receita de outra pessoa');
commit;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select test.ok((select count(*) from public.recipes where id = '30000000-0000-0000-0000-000000000002') = 1
  and (select count(*) from public.recipe_ingredients where recipe_id = '30000000-0000-0000-0000-000000000002') = 1, 'Cliente vê receita e ingredientes enviados pelo profissional');
update public.recipes set title = 'alterada' where id = '30000000-0000-0000-0000-000000000002';
select public.copy_recipe('30000000-0000-0000-0000-000000000002');
select test.ok((select count(*) from public.recipes where owner_id = '00000000-0000-0000-0000-0000000000e1' and title = 'Salada da nutri') = 1, 'Cliente salva cópia nas próprias receitas');
commit;
select test.ok((select title from public.recipes where id = '30000000-0000-0000-0000-000000000002') = 'Salada da nutri', 'Destinatário não altera a receita original');

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select test.ok((select count(*) from public.recipes where id = '30000000-0000-0000-0000-000000000002') = 0, 'Estranho não vê receita enviada a outra pessoa');
select test.fails($$select public.copy_recipe('30000000-0000-0000-0000-000000000002')$$, 'Estranho não copia receita sem acesso');
select public.copy_recipe(null, 'token-publico-receita-12345');
select test.ok((select count(*) from public.recipes where owner_id = '00000000-0000-0000-0000-00000000000d') = 1, 'Quem tem o link salva a receita');
commit;

begin;
set local role anon;
select test.ok((public.get_shared_recipe('token-publico-receita-12345') ->> 'title') = 'Salada da nutri', 'Link público mostra a receita');
select test.ok(public.get_shared_recipe('token-errado-0000000000000') is null, 'Link inválido não mostra nada');
select test.ok((public.get_shared_recipe('token-publico-receita-12345') ? 'owner_id') = false, 'Link público não expõe o autor');
commit;

-- ============================================================ Saúde: exames, medicamentos, consultas
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.lab_exams (id, collected_on, lab_name, title) values ('40000000-0000-0000-0000-000000000001', '2026-10-01', 'Lab X', 'Bioquímica');
insert into public.lab_results (exam_id, marker, value, unit, ref_low, ref_high, flag) values
  ('40000000-0000-0000-0000-000000000001', 'Glicose', 105, 'mg/dL', 70, 99, 'alto'),
  ('40000000-0000-0000-0000-000000000001', 'Colesterol  total', 180, 'mg/dL', null, 190, 'normal');
insert into public.medications (name, dose, frequency) values ('Losartana', '50 mg', '1x ao dia');
insert into public.consultations (specialty, professional_name, summary) values ('Cardiologia', 'Dr. Bruno', 'Ajuste de pressão');
select test.ok((select marker_key from public.lab_results where marker like 'Colesterol%') = 'colesterol total', 'Marcador é normalizado para o gráfico');
select test.fails($$insert into public.lab_results (exam_id, marker) values ('40000000-0000-0000-0000-000000000001', 'Vazio')$$, 'Resultado sem valor é recusado');
select test.fails($$insert into public.lab_results (exam_id, marker, value, is_previous) values ('40000000-0000-0000-0000-000000000001', 'Glicose', 90, true)$$, 'Resultado anterior exige a data da medição');
insert into public.lab_results (exam_id, marker, value, is_previous, measured_on) values ('40000000-0000-0000-0000-000000000001', 'Glicose', 90, true, '2025-03-12');
select test.ok((select count(*) from public.lab_results where is_previous and measured_on = '2025-03-12') = 1, 'Resultado anterior do laudo fica guardado com a data');
commit;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select test.ok((select count(*) from public.lab_exams) + (select count(*) from public.lab_results) + (select count(*) from public.medications where owner_id = '00000000-0000-0000-0000-00000000000a') + (select count(*) from public.consultations) = 0, 'Estranho não vê exames, medicamentos nem consultas');
select test.fails($$insert into public.lab_results (exam_id, marker, value) values ('40000000-0000-0000-0000-000000000001', 'Hack', 1)$$, 'Não adiciona resultado em exame alheio');
commit;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select test.ok((select count(*) from public.lab_results) = 0 and (select count(*) from public.medications) = 0, 'Admin não vê dados de saúde');
commit;

-- Assistente: medicamento confirmado vai para Medicamentos; consulta para Consultas.
insert into public.assistant_messages (id, owner_id, content_text, status) values ('10000000-0000-0000-0000-000000000009', '00000000-0000-0000-0000-00000000000a', 'x', 'processed');
insert into public.assistant_drafts (id, owner_id, message_id, module_key, kind, title, data) values
  ('20000000-0000-0000-0000-000000000009', '00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000009', 'saude', 'medicamento', 'Dipirona', '{"medicamento":"Dipirona","dose":"500 mg"}'),
  ('20000000-0000-0000-0000-000000000010', '00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000009', 'saude', 'consulta', 'Consulta', '{"especialidade":"Dermatologia","descricao":"Mancha na pele"}');
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update public.assistant_drafts set status = 'confirmed' where message_id = '10000000-0000-0000-0000-000000000009';
select test.ok(exists (select 1 from public.medications where name = 'Dipirona' and dose = '500 mg')
  and exists (select 1 from public.consultations where specialty = 'Dermatologia'), 'Assistente leva medicamento e consulta para as abas certas');
commit;

-- WhatsApp: verificação por código.
insert into public.whatsapp_identities (id, user_id, phone_e164) values ('50000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', '+5565999990001');
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.ok(public.whatsapp_start_verification('50000000-0000-0000-0000-000000000001') ~ '^[0-9]{6}$', 'Dono gera código de 6 dígitos para verificar o WhatsApp');
select test.ok((select verified_at from public.whatsapp_identities where id = '50000000-0000-0000-0000-000000000001') is null, 'Gerar código não verifica o número sozinho');
commit;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select test.fails($$select public.whatsapp_start_verification('50000000-0000-0000-0000-000000000001')$$, 'Estranho não gera código para número alheio');
commit;
update public.whatsapp_identities set verified_at = now() where id = '50000000-0000-0000-0000-000000000001';
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.fails($$select public.whatsapp_start_verification('50000000-0000-0000-0000-000000000001')$$, 'Número já verificado não gera novo código');
commit;

-- Ferramenta de configuração: só o servidor consulta o token.
insert into private.setup_tokens (token, purpose) values ('tok-teste', 'whatsapp');
select test.ok(public.check_setup_token('tok-teste', 'whatsapp') and not public.check_setup_token('tok-teste', 'outro'), 'Token de configuração vale só para o propósito certo');
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select test.fails($$select public.check_setup_token('tok-teste', 'whatsapp')$$, 'Usuário logado (mesmo admin) não consulta token de configuração');
commit;

-- Calorias, gasto nos treinos e metas.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.food_logs (id, kind, meal, items) values ('60000000-0000-0000-0000-000000000001', 'refeicao', 'almoço', '{arroz,feijão}');
insert into public.food_logs (id, kind, meal, items, kcal) values ('60000000-0000-0000-0000-000000000002', 'refeicao', 'jantar', '{sopa}', 300);
insert into public.food_logs (id, kind, water_ml) values ('60000000-0000-0000-0000-000000000003', 'agua', 500);
select test.ok((select nutrition_status from public.food_logs where id = '60000000-0000-0000-0000-000000000001') = 'pendente', 'Refeição sem calorias fica pendente de estimativa');
select test.ok((select nutrition_status from public.food_logs where id = '60000000-0000-0000-0000-000000000002') = 'manual', 'Refeição com calorias informadas é manual');
select test.ok((select nutrition_status from public.food_logs where id = '60000000-0000-0000-0000-000000000003') is null, 'Água não tem estimativa de calorias');
update public.food_logs set kcal = 700 where id = '60000000-0000-0000-0000-000000000001';
select test.ok((select nutrition_status from public.food_logs where id = '60000000-0000-0000-0000-000000000001') = 'manual', 'Corrigir calorias à mão vira manual');
update public.food_logs set items = '{arroz,feijão,bife}' where id = '60000000-0000-0000-0000-000000000001';
select test.ok((select nutrition_status from public.food_logs where id = '60000000-0000-0000-0000-000000000001') = 'pendente', 'Mudar alimentos pede nova estimativa');
insert into public.exercise_logs (id, activity, duration_min) values ('60000000-0000-0000-0000-000000000004', 'Corrida', 30);
insert into public.exercise_logs (id, activity) values ('60000000-0000-0000-0000-000000000005', 'Yoga');
select test.ok((select kcal_status from public.exercise_logs where id = '60000000-0000-0000-0000-000000000004') = 'pendente'
  and (select kcal_status from public.exercise_logs where id = '60000000-0000-0000-0000-000000000005') = 'sem_duracao', 'Treino com duração é estimado; sem duração aguarda');
-- Treino só com séries: duração estimada pelas séries
insert into public.exercise_logs (id, activity, sets, reps) values ('60000000-0000-0000-0000-0000000000e1', 'Supino', 3, 10);
select test.ok((select duration_min = 6 and duration_estimated and kcal_status = 'pendente' from public.exercise_logs where id = '60000000-0000-0000-0000-0000000000e1'), 'Treino só com séries ganha duração estimada e é calculado');
update public.exercise_logs set duration_min = 15 where id = '60000000-0000-0000-0000-0000000000e1';
select test.ok((select duration_min = 15 and not duration_estimated from public.exercise_logs where id = '60000000-0000-0000-0000-0000000000e1'), 'Duração informada pela pessoa substitui a estimada');
delete from public.exercise_logs where id = '60000000-0000-0000-0000-0000000000e1';

insert into public.wellness_goals (weight_kg, kcal_day, exercise_minutes_month) values (80, 2200, 600);
select test.ok((select kcal_day from public.wellness_goals) = 2200, 'Dono define as próprias metas');
select test.fails($$insert into public.wellness_goals (owner_id, kcal_day) values ('00000000-0000-0000-0000-00000000000d', 2000)$$, 'Não cria metas em nome de outro');
select test.fails($$select public.check_internal_key('x')$$, 'Usuário não consulta a chave interna de estimativa');
commit;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select test.ok((select count(*) from public.wellness_goals) = 0, 'Estranho não vê metas alheias');
commit;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select test.ok((select count(*) from public.wellness_goals) = 0 and (select count(*) from public.food_logs) = 0, 'Admin não vê metas nem refeições');
commit;

-- Sonhos e escalas. Davi (profissional vinculado à Ana) passa a ter Saúde no plano e autorização da Ana.
update public.subscriptions set pro_modules = '{exercicios,saude}' where user_id = '00000000-0000-0000-0000-00000000000d';
insert into public.consent_grants (client_id, professional_id, module_key, purpose)
values ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000d', 'saude', 'Escalas');
select test.ok((select name from public.modules where key = 'psicanalise') = 'Psicologia e Psicanálise', 'Módulo renomeado para Psicologia e Psicanálise');
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.psy_entries (kind, content, themes, interpretation) values ('sonho', 'Eu caía de um prédio', '{queda,trabalho}', 'Medo de perder o controle');
select test.ok((select themes from public.psy_entries where content like 'Eu caía%') = '{queda,trabalho}', 'Sonho guarda motivos e interpretação');
insert into public.scale_responses (scale_key, module_key, answers, score, severity) values ('gad7', 'psicanalise', '{2,2,2,2,2,2,2}', 0, 'minimo');
select test.ok((select score = 14 and severity = 'moderado' and filled_role = 'paciente' from public.scale_responses where scale_key = 'gad7'), 'GAD-7 é pontuado pelo banco (não aceita resultado inventado)');
select test.fails($$insert into public.scale_responses (scale_key, module_key, answers) values ('gad7', 'psicanalise', '{1,1}')$$, 'Escala incompleta é recusada');
select test.fails($$insert into public.scale_responses (scale_key, module_key, answers) values ('auditc', 'psicanalise', '{1,1,1}')$$, 'Escala fora do módulo é recusada');
insert into public.scale_responses (scale_key, module_key, answers) values ('phq9', 'psicanalise', '{0,0,0,0,0,0,0,0,1}');
select test.ok((select alert from public.scale_responses where scale_key = 'phq9'), 'PHQ-9 sinaliza a pergunta 9 para atenção');
select test.fails($$update public.scale_responses set score = 0$$, 'Resultado de escala não pode ser alterado');
commit;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
insert into public.scale_assignments (id, owner_id, scale_key, module_key, specialty) values ('70000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'findrisc', 'saude', 'endocrinologia');
select test.fails($$insert into public.scale_assignments (owner_id, scale_key, module_key) values ('00000000-0000-0000-0000-00000000000a', 'gad7', 'psicanalise')$$, 'Profissional não libera escala em módulo sem autorização');
insert into public.scale_responses (owner_id, scale_key, module_key, answers) values ('00000000-0000-0000-0000-00000000000a', 'eva_dor', 'saude', '{7}');
select test.ok((select filled_role = 'profissional' and severity = 'intensa' from public.scale_responses where scale_key = 'eva_dor'), 'Profissional aplica a escala junto com o paciente');
select test.ok((select count(*) from public.scale_responses where scale_key in ('gad7', 'phq9')) = 0, 'Profissional não vê escalas de módulo não autorizado');
commit;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.ok((select count(*) from public.scale_assignments where status = 'pendente') = 1, 'Paciente vê o pedido do profissional');
insert into public.scale_responses (scale_key, module_key, answers, assignment_id) values ('findrisc', 'saude', '{2,1,3,0,0,0,0,3}', '70000000-0000-0000-0000-000000000001');
select test.ok((select status from public.scale_assignments where id = '70000000-0000-0000-0000-000000000001') = 'respondida', 'Responder o pedido marca como respondido');
select test.fails($$insert into public.scale_responses (scale_key, module_key, answers, assignment_id) values ('findrisc', 'saude', '{0,0,0,0,0,0,0,0}', '70000000-0000-0000-0000-000000000001')$$, 'Pedido já respondido não aceita outra resposta');
commit;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select test.ok((select score from public.scale_responses where scale_key = 'findrisc') = 9, 'Profissional vê o resultado do pedido');
commit;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select test.ok((select count(*) from public.scale_responses) = 0 and (select count(*) from public.scale_assignments) = 0, 'Estranho não vê escalas nem pedidos');
commit;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select test.ok((select count(*) from public.scale_responses) = 0 and (select count(*) from public.psy_entries) = 0, 'Admin não vê escalas nem sonhos');
commit;

-- Metas calculadas: dados do objetivo ficam com o dono.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update public.wellness_goals set sex = 'feminino', birth_year = 1990, height_cm = 165, activity_level = 'moderado', goal_type = 'perder_gordura', target_weight_kg = 70, target_date = '2027-03-01';
select test.ok((select goal_type from public.wellness_goals) = 'perder_gordura', 'Dono guarda objetivo, altura e prazo');
select test.fails($$update public.wellness_goals set goal_type = 'inventado'$$, 'Objetivo fora da lista é recusado');
commit;

begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update public.wellness_goals set diet_preferences = 'sem lactose', diet_suggestion = '{"meals":[]}';
select test.ok((select diet_preferences from public.wellness_goals) = 'sem lactose', 'Preferências e sugestão de dieta ficam nas metas do dono');
commit;

-- Admin vincula profissional e paciente direto.
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000b1', 'hugo@teste.com', '{"full_name":"Hugo Paciente"}');
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select test.fails($$select public.admin_link_client('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000b1')$$, 'Só o admin vincula diretamente');
commit;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select public.admin_link_client('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000b1');
select test.fails($$select public.admin_link_client('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-00000000000b')$$, 'Admin só vincula quem é profissional como profissional');
select test.ok((select status from public.admin_list_links() where client_id = '00000000-0000-0000-0000-0000000000b1') = 'active', 'Vínculo feito pelo admin já nasce ativo');
commit;
select test.ok(private.has_active_subscription('00000000-0000-0000-0000-0000000000b1'), 'Paciente vinculado pelo admin ganha acesso patrocinado');
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select test.ok((select count(*) from public.health_entries where owner_id = '00000000-0000-0000-0000-0000000000b1') = 0
  and exists (select 1 from public.professional_client_links where client_id = '00000000-0000-0000-0000-0000000000b1' and status = 'active'), 'Profissional vê o vínculo, mas nenhum dado sem a liberação do paciente');
commit;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select public.admin_end_link((select id from public.admin_list_links() where client_id = '00000000-0000-0000-0000-0000000000b1'));
select test.ok((select status from public.admin_list_links() where client_id = '00000000-0000-0000-0000-0000000000b1') = 'ended', 'Admin encerra o vínculo');
select public.admin_link_client('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000b1');
select test.ok((select status from public.admin_list_links() where client_id = '00000000-0000-0000-0000-0000000000b1') = 'active', 'Admin refaz um vínculo encerrado');
commit;

-- Pedido de acesso do profissional ao cliente.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
insert into public.consent_requests (id, client_id, module_key) values ('80000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'exercicios');
select test.fails($$insert into public.consent_requests (client_id, module_key) values ('00000000-0000-0000-0000-00000000000a', 'financas')$$, 'Profissional não pede módulo fora do plano');
select test.fails($$update public.consent_requests set status = 'aprovado' where id = '80000000-0000-0000-0000-000000000001'$$, 'Profissional não aprova o próprio pedido');
commit;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select test.fails($$insert into public.consent_requests (client_id, module_key) values ('00000000-0000-0000-0000-00000000000a', 'saude')$$, 'Sem vínculo não dá para pedir acesso');
select test.ok((select count(*) from public.consent_requests) = 0, 'Estranho não vê pedidos de acesso');
commit;
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.ok((select count(*) from public.consent_requests where status = 'pendente') = 1, 'Cliente vê o pedido de acesso');
update public.consent_requests set status = 'aprovado' where id = '80000000-0000-0000-0000-000000000001';
select test.ok(exists (select 1 from public.consent_grants where professional_id = '00000000-0000-0000-0000-00000000000d' and module_key = 'exercicios' and revoked_at is null), 'Aprovar o pedido libera o módulo');
select test.fails($$update public.consent_requests set status = 'recusado' where id = '80000000-0000-0000-0000-000000000001'$$, 'Pedido respondido não muda mais');
commit;

select test.ok((select name from public.modules where key = 'saude') = 'Saúde e Medicina', 'Módulo Saúde se chama Saúde e Medicina');

-- Pedido de acesso junto com o convite pendente (Bruno convida Ciro).
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000c1', 'ciro@teste.com', '{"full_name":"Ciro"}');
insert into public.professional_client_links (professional_id, client_id, invited_by) values ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-00000000000b')
on conflict do nothing;
update public.subscriptions set pro_modules = '{saude,agenda}' where user_id = '00000000-0000-0000-0000-00000000000b' and status = 'active';
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select test.ok((select count(*) from public.professional_client_links where client_id = '00000000-0000-0000-0000-0000000000c1' and status = 'invited') = 1, 'Convite pendente existe');
insert into public.consent_requests (client_id, module_key) values ('00000000-0000-0000-0000-0000000000c1', 'saude');
select test.ok((select count(*) from public.consent_requests where client_id = '00000000-0000-0000-0000-0000000000c1') = 1, 'Pedido de acesso acompanha o convite');
commit;

-- Sonhos com IA: relato novo/alterado fica pendente de interpretação; outras edições não.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.psy_entries (kind, content) values ('sonho', 'Eu nadava num mar escuro');
select test.ok((select ai_status from public.psy_entries where content like 'Eu nadava%') = 'pendente', 'Sonho novo entra na fila da IA');
update public.psy_entries set ai_status = 'pronto', symbols = '{mar}' where content like 'Eu nadava%';
update public.psy_entries set notes = 'lembrei da praia' where content like 'Eu nadava%';
select test.ok((select ai_status from public.psy_entries where content like 'Eu nadava%') = 'pronto', 'Editar associações não reinterpreta');
update public.psy_entries set content = 'Eu nadava num mar escuro e calmo' where content like 'Eu nadava%';
select test.ok((select ai_status from public.psy_entries where content like 'Eu nadava%') = 'pendente', 'Mudar o relato reinterpreta');
insert into public.psy_entries (kind, content) values ('insight', 'Percebi algo');
select test.ok((select ai_status from public.psy_entries where content = 'Percebi algo') is null, 'Insight não passa pela IA de sonhos');
rollback;

-- Agenda profissional: Bruno marca consultas com cliente vinculado ou avulso; ninguém mais vê.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.pro_appointments (client_id, client_name, starts_at, price_cents) values ('00000000-0000-0000-0000-0000000000c1', 'Ciro', now() + interval '1 day', 20000);
insert into public.pro_appointments (client_name, starts_at, price_cents, payment_status) values ('Avulso', now() - interval '1 day', 15000, 'pago');
select test.ok((select paid_on is not null from public.pro_appointments where client_name = 'Avulso'), 'Pagamento guarda a data');
update public.pro_appointments set payment_status = 'pendente' where client_name = 'Avulso';
select test.ok((select paid_on is null from public.pro_appointments where client_name = 'Avulso'), 'Desfazer pagamento limpa a data');
select test.fails($$insert into public.pro_appointments (client_id, client_name, starts_at) values ('00000000-0000-0000-0000-0000000000a1', 'X', now())$$, 'Não agenda cliente que não é seu');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select test.ok((select count(*) from public.pro_appointments) = 0, 'Outro profissional não vê a agenda');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select test.ok((select count(*) from public.pro_appointments) = 0, 'Cliente não vê anotações/valores da agenda do profissional');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select test.ok((select count(*) from public.pro_appointments) = 0, 'Admin não vê a agenda profissional');
-- Desmarcar: paciente só com mais de 24h; profissional quando quiser
reset role;
insert into public.pro_appointments (owner_id, client_id, client_name, starts_at) values
  ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000c1', 'Ciro longe', now() + interval '3 days'),
  ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000c1', 'Ciro perto', now() + interval '5 hours');
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select test.fails($$select public.client_cancel_appointment((select id from public.pro_appointments where client_name = 'Ciro longe'))$$, 'Outra pessoa não cancela a consulta');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select test.fails($$select public.client_cancel_appointment((select id from public.my_consultations() where starts_at < now() + interval '1 day' limit 1))$$, 'Paciente não cancela com menos de 24h');
select public.client_cancel_appointment((select id from public.my_consultations() where starts_at > now() + interval '2 days' limit 1));
reset role;
select test.ok((select status = 'cancelada' and cancelled_by = 'paciente' from public.pro_appointments where client_name = 'Ciro longe'), 'Paciente cancela com mais de 24h');
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
update public.pro_appointments set status = 'cancelada' where client_name = 'Ciro perto';
select test.ok((select cancelled_by = 'profissional' from public.pro_appointments where client_name = 'Ciro perto'), 'Profissional desmarca e fica registrado');
rollback;

-- Editar mensagem enviada: só o dono.
insert into public.assistant_messages (id, owner_id, content_text, status) values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000000a', 'gastei 50', 'processed');
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select public.edit_assistant_message('00000000-0000-0000-0000-0000000000e1', 'gastei 60 no mercado');
select test.ok((select content_text from public.assistant_messages where id = '00000000-0000-0000-0000-0000000000e1') = 'gastei 60 no mercado', 'Dono edita a própria mensagem');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select test.fails($$select public.edit_assistant_message('00000000-0000-0000-0000-0000000000e1', 'hack')$$, 'Ninguém edita mensagem alheia');
rollback;

-- Leitura da IA dos sonhos: só o profissional autorizado vê, até ele liberar ao paciente.
begin;
update public.subscriptions set pro_modules = '{exercicios,saude,psicanalise}' where user_id = '00000000-0000-0000-0000-00000000000d';
insert into public.consent_grants (client_id, professional_id, module_key, purpose)
values ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000d', 'psicanalise', 'Sonhos');
insert into public.psy_entries (id, owner_id, kind, content) values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-00000000000a', 'sonho', 'Sonhei com uma porta');
insert into public.dream_ai_readings (dream_id, owner_id, interpretation) values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-00000000000a', 'Pode falar de novas possibilidades');
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.ok((select count(*) from public.dream_ai_readings) = 0, 'Paciente não vê a leitura da IA sem liberação');
select test.fails($$insert into public.dream_ai_releases (client_id, professional_id) values ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000d')$$, 'Paciente não libera a leitura para si');
select test.fails($$insert into public.dream_ai_readings (dream_id, owner_id, interpretation) values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-00000000000a', 'x')$$, 'Paciente não grava leitura');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select test.ok((select count(*) from public.dream_ai_readings) = 0, 'Profissional sem autorização não vê a leitura');
select test.fails($$insert into public.dream_ai_releases (client_id) values ('00000000-0000-0000-0000-00000000000a')$$, 'Profissional sem autorização não libera');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select test.ok((select count(*) from public.dream_ai_readings) = 1, 'Profissional autorizado vê a leitura');
insert into public.dream_ai_releases (client_id) values ('00000000-0000-0000-0000-00000000000a');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.ok((select count(*) from public.dream_ai_readings) = 1, 'Paciente vê depois que o profissional libera');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select test.ok((select count(*) from public.dream_ai_readings) = 0, 'Admin não vê leitura de sonho');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
delete from public.dream_ai_releases where client_id = '00000000-0000-0000-0000-00000000000a';
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.ok((select count(*) from public.dream_ai_readings) = 0, 'Profissional recolhe a liberação');
rollback;

-- Paciente vê as próprias consultas, sem valores.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.pro_appointments (client_id, client_name, starts_at, price_cents, notes, mode) values ('00000000-0000-0000-0000-0000000000c1', 'Ciro', now() + interval '2 days', 30000, 'privado', 'online');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select test.ok((select count(*) from public.my_appointments()) = 1, 'Paciente vê a consulta marcada');
select test.ok((select count(*) from public.pro_appointments) = 0, 'Paciente não lê valores/observações da consulta');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.ok((select count(*) from public.my_appointments()) = 0, 'Outra pessoa não vê a consulta');
rollback;

-- Prontuário: só o profissional autor lê; cliente vinculado obrigatório.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.clinical_notes (client_id, content, tags, mood, items) values ('00000000-0000-0000-0000-0000000000c1', 'Primeira sessão', '{ansiedade,trabalho}', 6, '[{"tipo":"sonho","texto":"porta"}]');
select test.ok((select count(*) from public.clinical_notes) = 1, 'Profissional escreve no prontuário do cliente');
select test.fails($$insert into public.clinical_notes (client_id, content) values ('00000000-0000-0000-0000-0000000000a1', 'x')$$, 'Não escreve prontuário de quem não é cliente');
select test.fails($$insert into public.clinical_notes (client_id, content, mood) values ('00000000-0000-0000-0000-0000000000c1', 'x', 11)$$, 'Escala fora de 0 a 10 é recusada');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select test.ok((select count(*) from public.clinical_notes) = 0, 'Outro profissional não vê o prontuário');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select test.ok((select count(*) from public.clinical_notes) = 0, 'Paciente não vê o prontuário');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select test.ok((select count(*) from public.clinical_notes) = 0, 'Admin não vê o prontuário');
rollback;

-- Cobrança: créditos, baixa e visão do paciente.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.client_credits (client_id, kind, quantity, amount_cents) values ('00000000-0000-0000-0000-0000000000c1', 'compra', 4, 60000);
select test.fails($$insert into public.client_credits (client_id, kind, quantity, appointment_id) select '00000000-0000-0000-0000-0000000000c1', 'uso', -1, null$$, 'Profissional não lança uso de crédito à mão');
select test.fails($$insert into public.client_credits (client_id, kind, quantity) values ('00000000-0000-0000-0000-0000000000a1', 'compra', 1)$$, 'Não vende crédito para quem não é cliente');
insert into public.pro_appointments (id, client_id, client_name, starts_at, billing_mode) values ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'Ciro', now() - interval '1 hour', 'credito');
select test.ok((select payment_status from public.pro_appointments where id = '00000000-0000-0000-0000-0000000000d1') = 'isento', 'Consulta no crédito não fica como dívida');
update public.pro_appointments set status = 'realizada' where id = '00000000-0000-0000-0000-0000000000d1';
select test.ok((select sum(quantity) from public.client_credits where client_id = '00000000-0000-0000-0000-0000000000c1') = 3, 'Consulta realizada usa 1 crédito');
update public.pro_appointments set status = 'realizada', notes = 'x' where id = '00000000-0000-0000-0000-0000000000d1';
select test.ok((select sum(quantity) from public.client_credits where client_id = '00000000-0000-0000-0000-0000000000c1') = 3, 'Não desconta duas vezes');
update public.pro_appointments set status = 'agendada' where id = '00000000-0000-0000-0000-0000000000d1';
select test.ok((select sum(quantity) from public.client_credits where client_id = '00000000-0000-0000-0000-0000000000c1') = 4, 'Desfazer devolve o crédito');
select test.fails($$insert into public.pro_appointments (client_name, starts_at, billing_mode) values ('Avulso', now(), 'credito')$$, 'Crédito exige cliente cadastrado');
insert into public.pro_billing_settings (pix_key) values ('pix@exemplo.com');
insert into public.pro_appointments (id, client_id, client_name, starts_at, price_cents, payment_request, status) values ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000c1', 'Ciro', now() - interval '2 hours', 25000, 'pix', 'realizada');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select test.ok((select payment_status from public.my_consultations() where id = '00000000-0000-0000-0000-0000000000d2') = 'pendente'
  and (select pix_key from public.my_consultations() where id = '00000000-0000-0000-0000-0000000000d2') = 'pix@exemplo.com', 'Paciente vê o que deve e a chave Pix');
select test.ok((select balance from public.my_credit_balances()) = 4, 'Paciente vê o saldo de créditos');
select test.fails($$insert into public.client_credits (owner_id, client_id, kind, quantity) values ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000c1', 'compra', 10)$$, 'Paciente não cria crédito para si');
select public.confirm_appointment('00000000-0000-0000-0000-0000000000d2');
select test.ok((select client_confirmed_at is not null from public.my_consultations() where id = '00000000-0000-0000-0000-0000000000d2'), 'Paciente confirma a consulta realizada');
select test.fails($$select public.confirm_appointment('00000000-0000-0000-0000-0000000000d1')$$, 'Não confirma consulta que não foi realizada');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.ok((select count(*) from public.client_credits) = 0 and (select count(*) from public.my_credit_balances()) = 0, 'Outra pessoa não vê créditos alheios');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select test.ok((select count(*) from public.client_credits) = 0, 'Admin não vê créditos');
rollback;

-- Finanças completas: categorias, extrato, conciliação com aprendizado, patrimônio, projetos, dívidas.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.ok(public.fin_seed_categories() > 20, 'Cria categorias iniciais');
select test.ok(public.fin_seed_categories() = 0, 'Não duplica categorias');
insert into public.fin_accounts (id, name, bank) values ('00000000-0000-0000-0000-0000000000b1', 'Conta corrente', 'Banco X');
insert into public.fin_statement_lines (id, account_id, posted_on, amount_cents, description, fitid) values
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b1', '2026-11-03', -15230, 'COMPRA CARTAO MERCADO SAO JOAO 03/11', 'f1'),
  ('00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b1', '2026-11-10', -9870, 'COMPRA CARTAO MERCADO SAO JOAO 10/11', 'f2'),
  ('00000000-0000-0000-0000-0000000000b4', '00000000-0000-0000-0000-0000000000b1', '2026-11-12', -500000, 'TED OBRA SITIO', 'f3'),
  ('00000000-0000-0000-0000-0000000000b5', '00000000-0000-0000-0000-0000000000b1', '2026-11-15', -120000, 'PARCELA FINANCIAMENTO', 'f4');
select test.fails($$insert into public.fin_statement_lines (account_id, posted_on, amount_cents, description, fitid) values ('00000000-0000-0000-0000-0000000000b1', '2026-11-03', -1, 'x', 'f1')$$, 'Extrato importado de novo não duplica');
select test.fails($$select public.fin_reconcile('00000000-0000-0000-0000-0000000000b2', (select id from public.fin_categories where name = 'Salário'))$$, 'Categoria de receita não vale para saída de dinheiro');
select public.fin_reconcile('00000000-0000-0000-0000-0000000000b2', (select id from public.fin_categories where name = 'Supermercado'), 'Mercado');
select test.ok((select status from public.fin_statement_lines where id = '00000000-0000-0000-0000-0000000000b2') = 'conciliado'
  and (select count(*) from public.finance_transactions where description = 'Mercado' and amount_cents = 15230 and reconciled) = 1, 'Conciliar cria o lançamento');
select test.ok((select count(*) from public.fin_rules where pattern = public.fin_norm('COMPRA CARTAO MERCADO SAO JOAO 03/11')) = 1, 'Aprende a regra');
select test.ok(public.fin_auto_reconcile('00000000-0000-0000-0000-0000000000b1') = 1, 'Concilia sozinho o parecido');
select test.ok((select auto_reconciled from public.finance_transactions where amount_cents = 9870), 'Marca o que foi conciliado sozinho');
insert into public.fin_projects (id, name) values ('00000000-0000-0000-0000-0000000000b6', 'Sítio');
insert into public.fin_assets (id, name, kind, project_id) values ('00000000-0000-0000-0000-0000000000b7', 'Sítio Boa Vista', 'imovel_rural', '00000000-0000-0000-0000-0000000000b6');
select public.fin_reconcile('00000000-0000-0000-0000-0000000000b4', (select id from public.fin_categories where name = 'Investimento em bens e projetos'), null, '00000000-0000-0000-0000-0000000000b7');
select test.ok((select project_id from public.finance_transactions where amount_cents = 500000) = '00000000-0000-0000-0000-0000000000b6'
  and (select count(*) from public.fin_asset_entries where asset_id = '00000000-0000-0000-0000-0000000000b7' and kind = 'compra') = 1, 'Lançamento no bem cai no projeto e no custo do bem');
insert into public.fin_debts (id, name, principal_cents) values ('00000000-0000-0000-0000-0000000000b8', 'Financiamento', 10000000);
select public.fin_reconcile('00000000-0000-0000-0000-0000000000b5', (select id from public.fin_categories where name = 'Pagamento de dívidas'), null, null, null, null, '00000000-0000-0000-0000-0000000000b8');
select test.ok((select count(*) from public.fin_debt_payments where debt_id = '00000000-0000-0000-0000-0000000000b8') = 1, 'Pagamento entra na dívida');
select public.fin_unreconcile('00000000-0000-0000-0000-0000000000b4');
select test.ok((select status from public.fin_statement_lines where id = '00000000-0000-0000-0000-0000000000b4') = 'pendente'
  and (select count(*) from public.fin_asset_entries where asset_id = '00000000-0000-0000-0000-0000000000b7') = 0, 'Desfazer conciliação limpa tudo');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.fin_accounts (id, name) values ('00000000-0000-0000-0000-0000000000b9', 'Conta do Bruno');
select test.ok((select count(*) from public.fin_accounts) = 1 and (select count(*) from public.fin_rules) = 0, 'Ninguém vê as finanças de outra pessoa');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.fails($$insert into public.finance_transactions (kind, amount_cents, description, account_id) values ('despesa', 100, 'x', '00000000-0000-0000-0000-0000000000b9')$$, 'Não liga lançamento à conta de outra pessoa');
select test.fails($$select public.fin_reconcile('00000000-0000-0000-0000-0000000000b4', null, null, '00000000-0000-0000-0000-0000000000b9')$$, 'Não liga a bem que não é seu');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select test.ok((select count(*) from public.fin_accounts) = 0 and (select count(*) from public.fin_assets) = 0, 'Admin não vê finanças');
rollback;

-- Conciliação liga recebimento à consulta do profissional.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.fin_accounts (id, name) values ('00000000-0000-0000-0000-0000000000e2', 'Conta PJ');
insert into public.pro_appointments (id, client_id, client_name, starts_at, price_cents, status) values
  ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000c1', 'Ciro Souza', now() - interval '3 days', 25000, 'realizada'),
  ('00000000-0000-0000-0000-0000000000e4', null, 'Maria Lima', now() - interval '2 days', 30000, 'realizada');
insert into public.fin_statement_lines (id, account_id, posted_on, amount_cents, description, fitid) values
  ('00000000-0000-0000-0000-0000000000e5', '00000000-0000-0000-0000-0000000000e2', current_date, 25000, 'PIX RECEBIDO CIRO SOUZA', 'p1'),
  ('00000000-0000-0000-0000-0000000000e6', '00000000-0000-0000-0000-0000000000e2', current_date, 30000, 'TED RECEBIDA 123', 'p2');
select test.ok(public.fin_auto_link_receipts('00000000-0000-0000-0000-0000000000e2') = 1, 'Liga sozinho o Pix com o nome do cliente');
select test.ok((select payment_status from public.pro_appointments where id = '00000000-0000-0000-0000-0000000000e3') = 'pago', 'Consulta fica paga');
select test.ok((select payment_status from public.pro_appointments where id = '00000000-0000-0000-0000-0000000000e4') = 'pendente', 'Sem o nome não liga sozinho');
select public.fin_link_receipt('00000000-0000-0000-0000-0000000000e6', '00000000-0000-0000-0000-0000000000e4');
select test.ok((select paid_on from public.pro_appointments where id = '00000000-0000-0000-0000-0000000000e4') = current_date, 'Ligação manual dá baixa com a data do extrato');
select test.fails($$select public.fin_link_receipt('00000000-0000-0000-0000-0000000000e6', '00000000-0000-0000-0000-0000000000e3')$$, 'Não liga duas vezes');
select public.fin_unreconcile('00000000-0000-0000-0000-0000000000e6');
select test.ok((select payment_status from public.pro_appointments where id = '00000000-0000-0000-0000-0000000000e4') = 'pendente', 'Desfazer volta para a receber');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select test.fails($$select public.fin_link_receipt('00000000-0000-0000-0000-0000000000e6', '00000000-0000-0000-0000-0000000000e4')$$, 'Outro profissional não liga');
rollback;

-- Patrimônio por ano: contas guardam valores do IR.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.fin_accounts (name, kind, opening_balance_cents, opening_on, irpf_year, irpf_value_prev_cents, irpf_value_cents)
values ('CDB Banco X', 'investimento', 2477268, '2025-12-31', 2025, 2000000, 2477268);
select test.ok((select irpf_value_prev_cents from public.fin_accounts where name = 'CDB Banco X') = 2000000, 'Conta guarda saldo do ano anterior da declaração');
select test.fails($$insert into public.fin_accounts (name, irpf_year) values ('x', 1800)$$, 'Ano inválido é recusado');
rollback;

-- Rascunho da conciliação: só o dono grava.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.fin_accounts (id, name) values ('00000000-0000-0000-0000-0000000000f7', 'C');
insert into public.fin_statement_lines (id, account_id, posted_on, amount_cents, description, fitid) values ('00000000-0000-0000-0000-0000000000f8', '00000000-0000-0000-0000-0000000000f7', '2026-11-01', -100, 'x', 'r1');
update public.fin_statement_lines set draft = '{"description":"Padaria"}' where id = '00000000-0000-0000-0000-0000000000f8';
select test.ok((select draft->>'description' from public.fin_statement_lines where id = '00000000-0000-0000-0000-0000000000f8') = 'Padaria', 'Escolhas da conciliação ficam salvas');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
update public.fin_statement_lines set draft = '{"description":"hack"}' where id = '00000000-0000-0000-0000-0000000000f8';
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.ok((select draft->>'description' from public.fin_statement_lines where id = '00000000-0000-0000-0000-0000000000f8') = 'Padaria', 'Outra pessoa não mexe no rascunho');
rollback;

-- Rende Fácil: movimentos da aplicação automática são conciliados como neutros.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.fin_accounts (id, name) values ('00000000-0000-0000-0000-0000000000f9', 'BB');
insert into public.fin_statement_lines (account_id, posted_on, amount_cents, description, fitid) values
  ('00000000-0000-0000-0000-0000000000f9', '2026-11-02', -50000, 'BB Rende Fácil - Aplicação', 'rf1'),
  ('00000000-0000-0000-0000-0000000000f9', '2026-11-09', 20000, 'BB RENDE FACIL RESGATE', 'rf2'),
  ('00000000-0000-0000-0000-0000000000f9', '2026-11-30', 312, 'RENDE FACIL RENDIMENTO', 'rf3');
select test.ok(public.fin_auto_reconcile('00000000-0000-0000-0000-0000000000f9') = 2, 'Aplicação e resgate do Rende Fácil conciliam sozinhos');
select test.ok((select bool_and(c.kind = 'transferencia') from public.finance_transactions t join public.fin_categories c on c.id = t.category_id where t.account_id = '00000000-0000-0000-0000-0000000000f9'), 'Ficam como transferência (não contam como gasto/receita)');
select test.ok((select status from public.fin_statement_lines where fitid = 'rf3') = 'pendente', 'Rendimento continua para você classificar');
rollback;

-- Pagadores: recebimento ligado ao empregador; regra aprendida repete o pagador.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select public.fin_seed_categories();
insert into public.fin_payers (id, name, kind) values ('00000000-0000-0000-0000-0000000000fa', 'Empresa Alfa', 'empregador');
insert into public.fin_accounts (id, name) values ('00000000-0000-0000-0000-0000000000fb', 'C');
insert into public.fin_statement_lines (id, account_id, posted_on, amount_cents, description, fitid) values
  ('00000000-0000-0000-0000-0000000000fc', '00000000-0000-0000-0000-0000000000fb', '2026-10-05', 800000, 'CRED SALARIO EMPRESA ALFA', 's1'),
  ('00000000-0000-0000-0000-0000000000fd', '00000000-0000-0000-0000-0000000000fb', '2026-11-05', 800000, 'CRED SALARIO EMPRESA ALFA', 's2');
select public.fin_reconcile('00000000-0000-0000-0000-0000000000fc', (select id from public.fin_categories where name = 'Salário'));
update public.finance_transactions set payer_id = '00000000-0000-0000-0000-0000000000fa'
 where id = (select transaction_id from public.fin_statement_lines where id = '00000000-0000-0000-0000-0000000000fc');
update public.fin_rules set payer_id = '00000000-0000-0000-0000-0000000000fa' where pattern = public.fin_norm('CRED SALARIO EMPRESA ALFA');
select public.fin_auto_reconcile('00000000-0000-0000-0000-0000000000fb');
select test.ok((select count(*) from public.finance_transactions where payer_id = '00000000-0000-0000-0000-0000000000fa') = 2, 'Salário do mês seguinte já vem com o empregador');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select test.ok((select count(*) from public.fin_payers) = 0, 'Ninguém vê os pagadores de outra pessoa');
select test.fails($$insert into public.finance_transactions (kind, amount_cents, description, payer_id) values ('receita', 1, 'x', '00000000-0000-0000-0000-0000000000fa')$$, 'Não liga a pagador de outra pessoa');
rollback;

-- Mover arquivo de extrato para a conta certa (linhas e lançamentos conciliados juntos).
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select public.fin_seed_categories();
insert into public.fin_accounts (id, name) values ('00000000-0000-0000-0000-0000000000e1', 'Errada'), ('00000000-0000-0000-0000-0000000000e2', 'Certa');
insert into public.fin_imports (id, account_id, source) values ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000e1', 'ofx');
insert into public.fin_statement_lines (id, account_id, import_id, posted_on, amount_cents, description, fitid) values
  ('00000000-0000-0000-0000-0000000000e4', '00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e3', '2026-01-20', 5000, 'BB RENDE FACIL', 'm1'),
  ('00000000-0000-0000-0000-0000000000e5', '00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e3', '2026-01-21', -2000, 'PIX ENVIADO', 'm2');
select public.fin_reconcile('00000000-0000-0000-0000-0000000000e5', (select id from public.fin_categories where kind = 'despesa' limit 1));
select test.ok(public.fin_move_import('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000e2') = 2, 'Move todas as linhas do arquivo');
select test.ok((select count(*) from public.fin_statement_lines where account_id = '00000000-0000-0000-0000-0000000000e2') = 2, 'Linhas agora estão na conta certa');
select test.ok((select account_id from public.finance_transactions where id = (select transaction_id from public.fin_statement_lines where id = '00000000-0000-0000-0000-0000000000e5')) = '00000000-0000-0000-0000-0000000000e2', 'Lançamento já conciliado também muda de conta');
select test.ok((select account_id from public.fin_imports where id = '00000000-0000-0000-0000-0000000000e3') = '00000000-0000-0000-0000-0000000000e2', 'Arquivo fica registrado na conta certa');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select test.fails($$select public.fin_move_import('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000e1')$$, 'Ninguém move o extrato de outra pessoa');
rollback;

-- Dividir lançamento: parcela = capital + juros; desfazer remove as duas partes.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select public.fin_seed_categories();
insert into public.fin_accounts (id, name) values ('00000000-0000-0000-0000-0000000000d1', 'Conta');
insert into public.fin_debts (id, name, principal_cents) values ('00000000-0000-0000-0000-0000000000d2', 'Financiamento', 1000000);
insert into public.fin_statement_lines (id, account_id, posted_on, amount_cents, description, fitid) values
  ('00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000d1', '2026-02-10', -150000, 'DEB PARCELA FINANC', 'p1');
select test.fails($$select public.fin_reconcile_split('00000000-0000-0000-0000-0000000000d3', jsonb_build_array(
  jsonb_build_object('category_id', (select id from public.fin_categories where kind = 'despesa' limit 1), 'amount_cents', 100000),
  jsonb_build_object('category_id', (select id from public.fin_categories where kind = 'despesa' limit 1), 'amount_cents', 40000)))$$, 'Partes precisam somar o valor do extrato');
select test.ok(public.fin_reconcile_split('00000000-0000-0000-0000-0000000000d3', jsonb_build_array(
  jsonb_build_object('category_id', (select id from public.fin_categories where kind = 'despesa' limit 1), 'amount_cents', 120000, 'description', 'Capital', 'debt_id', '00000000-0000-0000-0000-0000000000d2', 'debt_part', 'capital'),
  jsonb_build_object('category_id', (select id from public.fin_categories where kind = 'despesa' limit 1), 'amount_cents', 30000, 'description', 'Juros', 'debt_id', '00000000-0000-0000-0000-0000000000d2', 'debt_part', 'juros'))) = 2, 'Divide a parcela em capital e juros');
select test.ok((select sum(principal_cents) from public.fin_debt_payments where debt_id = '00000000-0000-0000-0000-0000000000d2') = 120000, 'Só o capital abate a dívida');
select test.ok((select sum(interest_cents) from public.fin_debt_payments where debt_id = '00000000-0000-0000-0000-0000000000d2') = 30000, 'Juros ficam registrados à parte');
select public.fin_unreconcile('00000000-0000-0000-0000-0000000000d3');
select test.ok((select count(*) from public.finance_transactions where statement_line_id = '00000000-0000-0000-0000-0000000000d3') = 0, 'Desfazer remove todas as partes');
select test.ok((select status from public.fin_statement_lines where id = '00000000-0000-0000-0000-0000000000d3') = 'pendente', 'Linha volta para a conciliar');
rollback;

-- Transferência entre contas: cria a contrapartida, concilia a outra ponta e desfaz as duas.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select public.fin_seed_categories();
insert into public.fin_accounts (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Corrente'), ('00000000-0000-0000-0000-0000000000c2', 'Cartão');
insert into public.fin_statement_lines (id, account_id, posted_on, amount_cents, description, fitid) values
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000c1', '2026-01-07', -81402, 'PAGTO CARTAO CREDITO', 't1'),
  ('00000000-0000-0000-0000-0000000000c4', '00000000-0000-0000-0000-0000000000c2', '2026-01-08', 81402, 'PAGAMENTO RECEBIDO', 't2');
select public.fin_reconcile_transfer('00000000-0000-0000-0000-0000000000c3', (select id from public.fin_categories where kind = 'transferencia' and affects_balance limit 1), '00000000-0000-0000-0000-0000000000c2');
select test.ok((select count(*) from public.finance_transactions where account_id = '00000000-0000-0000-0000-0000000000c2' and kind = 'receita' and amount_cents = 81402) = 1, 'Transferência cria a entrada na outra conta');
select test.ok((select status from public.fin_statement_lines where id = '00000000-0000-0000-0000-0000000000c4') = 'conciliado', 'A outra ponta já importada é conciliada junto');
select test.ok((select transfer_account_id from public.fin_rules where pattern = public.fin_norm('PAGTO CARTAO CREDITO')) = '00000000-0000-0000-0000-0000000000c2', 'Regra aprende a conta de destino');
select public.fin_unreconcile('00000000-0000-0000-0000-0000000000c3');
select test.ok((select count(*) from public.finance_transactions where account_id in ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c2')) = 0, 'Desfazer remove as duas pontas');
select test.ok((select status from public.fin_statement_lines where id = '00000000-0000-0000-0000-0000000000c4') = 'pendente', 'Desfazer devolve a outra ponta para a conciliar');
-- Outra ponta importada depois: concilia sozinha.
delete from public.fin_statement_lines where id = '00000000-0000-0000-0000-0000000000c4';
select public.fin_reconcile_transfer('00000000-0000-0000-0000-0000000000c3', (select id from public.fin_categories where kind = 'transferencia' and affects_balance limit 1), '00000000-0000-0000-0000-0000000000c2');
insert into public.fin_statement_lines (id, account_id, posted_on, amount_cents, description, fitid) values
  ('00000000-0000-0000-0000-0000000000c5', '00000000-0000-0000-0000-0000000000c2', '2026-01-09', 81402, 'PAGAMENTO RECEBIDO', 't3');
select public.fin_auto_reconcile('00000000-0000-0000-0000-0000000000c2');
select test.ok((select status from public.fin_statement_lines where id = '00000000-0000-0000-0000-0000000000c5') = 'conciliado', 'Extrato da outra conta importado depois concilia sozinho');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.fin_accounts (id, name) values ('00000000-0000-0000-0000-0000000000c6', 'Minha');
select test.fails($$select public.fin_reconcile_transfer('00000000-0000-0000-0000-0000000000c3', (select id from public.fin_categories limit 1), '00000000-0000-0000-0000-0000000000c6')$$, 'Ninguém transfere com o extrato de outra pessoa');
rollback;

-- Contas a receber: baixa parcial e total pela conciliação; desfazer reabre.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.fin_accounts (id, name) values ('00000000-0000-0000-0000-0000000000b1', 'Conta');
insert into public.finance_transactions (id, kind, status, amount_cents, occurred_on, due_on, description) values
  ('00000000-0000-0000-0000-0000000000b2', 'receita', 'previsto', 100000, '2026-03-10', '2026-03-10', 'Venda do trator (1/2)');
insert into public.fin_statement_lines (id, account_id, posted_on, amount_cents, description, fitid) values
  ('00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b1', '2026-03-11', 40000, 'PIX RECEBIDO JOAO', 'r1'),
  ('00000000-0000-0000-0000-0000000000b4', '00000000-0000-0000-0000-0000000000b1', '2026-03-20', 60000, 'PIX RECEBIDO JOAO', 'r2'),
  ('00000000-0000-0000-0000-0000000000b5', '00000000-0000-0000-0000-0000000000b1', '2026-03-21', 99999999, 'TED', 'r3');
select public.fin_link_forecast('00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b2');
select test.ok((select amount_cents from public.finance_transactions where id = '00000000-0000-0000-0000-0000000000b2') = 60000, 'Recebimento parcial abate o saldo em aberto');
select test.fails($$select public.fin_link_forecast('00000000-0000-0000-0000-0000000000b5', '00000000-0000-0000-0000-0000000000b2')$$, 'Não baixa valor maior que o saldo em aberto');
select public.fin_link_forecast('00000000-0000-0000-0000-0000000000b4', '00000000-0000-0000-0000-0000000000b2');
select test.ok((select status from public.finance_transactions where id = '00000000-0000-0000-0000-0000000000b2') = 'realizado', 'Recebimento do restante quita a conta');
select public.fin_unreconcile('00000000-0000-0000-0000-0000000000b4');
select test.ok((select status from public.finance_transactions where id = '00000000-0000-0000-0000-0000000000b2') = 'previsto', 'Desfazer reabre a conta a receber');
select public.fin_unreconcile('00000000-0000-0000-0000-0000000000b3');
select test.ok((select amount_cents from public.finance_transactions where id = '00000000-0000-0000-0000-0000000000b2') = 100000, 'Desfazer parcial devolve o valor ao saldo em aberto');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select test.fails($$select public.fin_link_forecast('00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b2')$$, 'Ninguém baixa conta a receber de outra pessoa');
rollback;

-- Cadastro de bancos: contas com nomes diferentes do mesmo banco ficam juntas.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.fin_accounts (id, name, bank, account_ref) values
  ('00000000-0000-0000-0000-0000000000a1', 'Cartão de crédito', 'Banco do brasil', null),
  ('00000000-0000-0000-0000-0000000000a2', 'BB - Conta Corrente', 'Banco do Brasil', 'Banco 001 Ag 0957 Conta 1'),
  ('00000000-0000-0000-0000-0000000000a3', 'CDB Rende Fácil Banco do Brasil', 'CDB Rende Fácil Banco do Brasil', '00.000.000/0001-91'),
  ('00000000-0000-0000-0000-0000000000a4', 'Cooperativa X', 'Coop Xingu', null);
insert into public.fin_banks (id, name) values ('00000000-0000-0000-0000-0000000000a6', 'Banco Secreto');
select public.fin_match_banks();
select test.ok((select count(distinct bank_id) from public.fin_accounts where id in ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a3')) = 1, 'Contas do Banco do Brasil ficam no mesmo banco');
select test.ok((select b.name from public.fin_accounts a join public.fin_banks b on b.id = a.bank_id where a.id = '00000000-0000-0000-0000-0000000000a4') = 'Coop Xingu', 'Banco que não está na lista é cadastrado');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select test.ok((select count(*) from public.fin_banks where name = 'Coop Xingu') = 0, 'Ninguém vê os bancos de outra pessoa');
insert into public.fin_accounts (id, name) values ('00000000-0000-0000-0000-0000000000a5', 'Minha');
select test.fails($$update public.fin_accounts set bank_id = '00000000-0000-0000-0000-0000000000a6' where id = '00000000-0000-0000-0000-0000000000a5'$$, 'Não liga conta a banco de outra pessoa');
rollback;

-- Juntar categorias duplicadas.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.fin_categories (id, name, kind) values ('00000000-0000-0000-0000-0000000000f1', 'Mercado', 'despesa'), ('00000000-0000-0000-0000-0000000000f2', 'Supermercado X', 'despesa'), ('00000000-0000-0000-0000-0000000000f3', 'Salário X', 'receita');
insert into public.finance_transactions (kind, amount_cents, description, category_id, category) values ('despesa', 100, 'a', '00000000-0000-0000-0000-0000000000f1', 'Mercado'), ('despesa', 200, 'b', '00000000-0000-0000-0000-0000000000f1', 'Mercado');
select test.ok(public.fin_merge_categories('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f2') = 2, 'Juntar move os lançamentos para a categoria certa');
select test.ok((select archived and merged_into = '00000000-0000-0000-0000-0000000000f2' from public.fin_categories where id = '00000000-0000-0000-0000-0000000000f1'), 'Categoria juntada fica escondida');
select test.fails($$select public.fin_merge_categories('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000f3')$$, 'Não junta despesa com receita');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select test.fails($$select public.fin_merge_categories('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000f1')$$, 'Ninguém junta categorias de outra pessoa');
rollback;

-- Regra aprendida vale para descrição parecida.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select public.fin_seed_categories();
insert into public.fin_accounts (id, name) values ('00000000-0000-0000-0000-0000000000e9', 'Conta');
insert into public.fin_statement_lines (id, account_id, posted_on, amount_cents, description, fitid) values
  ('00000000-0000-0000-0000-0000000000ea', '00000000-0000-0000-0000-0000000000e9', '2026-01-10', -2000, 'Telefone Pre-Pago 10/01', 'x1'),
  ('00000000-0000-0000-0000-0000000000eb', '00000000-0000-0000-0000-0000000000e9', '2026-02-10', -2500, 'Telefone Pre-Pago 26/02 16:09 (42)98882-4602 Claro', 'x2');
select public.fin_reconcile('00000000-0000-0000-0000-0000000000ea', (select id from public.fin_categories where kind = 'despesa' limit 1));
select public.fin_auto_reconcile('00000000-0000-0000-0000-0000000000e9');
select test.ok((select status from public.fin_statement_lines where id = '00000000-0000-0000-0000-0000000000eb') = 'conciliado', 'Regra aprendida concilia descrição parecida');
rollback;

-- Rende Fácil: conta no saldo da corrente e vira transferência para a conta do Rende Fácil.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select public.fin_seed_categories();
insert into public.fin_accounts (id, name) values ('00000000-0000-0000-0000-0000000000d7', 'BB Corrente'), ('00000000-0000-0000-0000-0000000000d8', 'CDB Rende Fácil Banco do Brasil');
insert into public.fin_statement_lines (id, account_id, posted_on, amount_cents, description, fitid) values
  ('00000000-0000-0000-0000-0000000000d9', '00000000-0000-0000-0000-0000000000d7', '2026-01-20', 307101, 'BB Rende Fácil Rende Facil', 'rf1');
select public.fin_auto_reconcile('00000000-0000-0000-0000-0000000000d7');
select test.ok((select count(*) from public.finance_transactions where account_id = '00000000-0000-0000-0000-0000000000d8' and kind = 'despesa' and amount_cents = 307101) = 1, 'Resgate do Rende Fácil sai da conta do Rende Fácil');
select test.ok((select affects_balance from public.fin_categories where name = 'Aplicação automática da conta (Rende Fácil)'), 'Rende Fácil conta no saldo da conta corrente');
rollback;

-- Implantação guiada: profissional cadastra o WhatsApp do cliente e acompanha a situação.
begin;
insert into public.professional_client_links (professional_id, client_id, invited_by, status) values
  ('00000000-0000-0000-0000-00000000000d', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-00000000000d', 'active')
  on conflict (professional_id, client_id) do update set status = 'active';
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select test.ok(length(public.pro_onboard_whatsapp('00000000-0000-0000-0000-0000000000c1', '+5542999990001')) = 6, 'Profissional gera código de ativação do WhatsApp do cliente');
select test.ok((public.pro_client_onboarding('00000000-0000-0000-0000-0000000000c1') -> 'whatsapp' ->> 'status') = 'pendente', 'Situação mostra WhatsApp aguardando o cliente');
select test.fails($$select public.pro_onboard_whatsapp('00000000-0000-0000-0000-00000000000b', '+5542999990002')$$, 'Não cadastra WhatsApp de quem não é seu cliente');
select test.fails($$select public.pro_client_onboarding('00000000-0000-0000-0000-00000000000b')$$, 'Não vê situação de quem não é seu cliente');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select test.ok((select count(*) from public.whatsapp_identities where phone_e164 = '+5542999990001') = 1, 'Cliente vê o número cadastrado para ele');
rollback;

-- Modo de resposta do WhatsApp: padrão econômico; a pessoa muda o próprio.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.ok((select whatsapp_reply_mode from public.profiles where id = '00000000-0000-0000-0000-00000000000a') = 'economico', 'WhatsApp começa no modo econômico');
update public.profiles set whatsapp_reply_mode = 'completo' where id = '00000000-0000-0000-0000-00000000000a';
select test.ok((select whatsapp_reply_mode from public.profiles where id = '00000000-0000-0000-0000-00000000000a') = 'completo', 'Pessoa escolhe respostas completas');
select test.fails($$update public.profiles set whatsapp_reply_mode = 'gratis' where id = '00000000-0000-0000-0000-00000000000a'$$, 'Só aceita modos conhecidos');
rollback;

-- Contador do WhatsApp: ninguém lê o registro direto; só admin vê o resumo.
begin;
insert into public.whatsapp_outbound_log (kind) values ('reaction'), ('reaction'), ('text');
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.fails($$select * from public.whatsapp_outbound_log$$, 'Usuário não lê o registro de envios');
select test.fails($$select public.admin_whatsapp_usage()$$, 'Só admin vê o uso do WhatsApp');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select test.ok((public.admin_whatsapp_usage() ->> 'reaction')::int >= 2, 'Admin vê quantas reações saíram no mês');
rollback;

-- Conta sem nome: o nome sai das características (tipo, banco, agência, conta).
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.fin_accounts (id, name, kind, bank, agency, account_number) values ('00000000-0000-0000-0000-0000000000a9', '', 'corrente', 'Banco do Brasil', '0957', '6236-7');
select test.ok((select name from public.fin_accounts where id = '00000000-0000-0000-0000-0000000000a9') = 'Conta corrente Banco do Brasil · Ag 0957 · Conta 6236-7', 'Nome automático pelas características');
update public.fin_accounts set account_number = '9999-1' where id = '00000000-0000-0000-0000-0000000000a9';
select test.ok((select name from public.fin_accounts where id = '00000000-0000-0000-0000-0000000000a9') like '%Conta 9999-1', 'Nome automático acompanha a mudança da conta');
update public.fin_accounts set name = 'Conta da fazenda' where id = '00000000-0000-0000-0000-0000000000a9';
update public.fin_accounts set agency = '1111' where id = '00000000-0000-0000-0000-0000000000a9';
select test.ok((select name from public.fin_accounts where id = '00000000-0000-0000-0000-0000000000a9') = 'Conta da fazenda', 'Apelido digitado é mantido');
rollback;

-- Gamificação: XP vem do catálogo, missão conta uma vez, sequência de dias.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select public.game_complete('fin.conta');
select public.game_complete('fin.conta');
select test.ok((public.game_status() ->> 'xp')::int = 20, 'Missão dá XP uma vez só');
select test.fails($$select public.game_complete('trapaca')$$, 'Não aceita missão inventada');
select test.fails($$update public.game_progress set xp = 99999$$, 'Ninguém altera o próprio XP direto');
insert into public.finance_transactions (kind, amount_cents, description) values ('despesa', 100, 'x');
select test.ok((public.game_status() ->> 'streak')::int >= 1, 'Registro de hoje conta na sequência');
select public.game_tour_seen('financas');
select test.ok((public.game_status() -> 'tours') ? 'financas', 'Tour marcado como visto');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select test.ok((select count(*) from public.game_progress where owner_id = '00000000-0000-0000-0000-00000000000a') = 0, 'Ninguém vê o progresso de outra pessoa');
rollback;

-- Ciclo: duração informada pela pessoa; só ela (e profissional com consentimento) vê.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.cycle_settings (cycle_length) values (36);
select test.ok((select cycle_length from public.cycle_settings) = 36, 'Dona salva a duração do ciclo');
select test.fails($$update public.cycle_settings set cycle_length = 5$$, 'Duração fora do possível é recusada');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select test.ok((select count(*) from public.cycle_settings) = 0, 'Admin não vê a duração do ciclo');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select test.ok((select count(*) from public.cycle_settings) = 0, 'Profissional sem consentimento não vê');
with u as (update public.cycle_settings set cycle_length = 28 returning 1) select test.ok((select count(*) from u) = 0, 'Outra pessoa não altera');
rollback;

-- Ligação entre módulos: peso, retorno de consulta, consulta do profissional, assistente.
insert into public.assistant_messages (id, owner_id, content_text, status) values ('10000000-0000-0000-0000-000000000030', '00000000-0000-0000-0000-00000000000a', 'x', 'processed');
insert into public.assistant_drafts (id, owner_id, message_id, module_key, kind, title, data) values
  ('20000000-0000-0000-0000-000000000030', '00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000030', 'saude', 'peso', 'Peso', '{"peso_kg":"81,5"}'),
  ('20000000-0000-0000-0000-000000000031', '00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000030', 'ciclo', 'duracao_ciclo', 'Ciclo', '{"duracao_dias":"36"}');
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.body_weights (measured_on, weight_kg) values (current_date - 10, 80);
select test.ok((select weight_kg from public.wellness_goals) = 80, 'Peso registrado atualiza as metas');
insert into public.body_weights (measured_on, weight_kg) values (current_date - 30, 85);
select test.ok((select weight_kg from public.wellness_goals) = 80, 'Peso antigo não substitui o mais recente');
update public.wellness_goals set weight_kg = 79;
select test.ok((select count(*) from public.body_weights where weight_kg = 79) = 1, 'Peso mudado nas metas entra no histórico');
update public.assistant_drafts set status = 'confirmed' where message_id = '10000000-0000-0000-0000-000000000030';
select test.ok((select weight_kg from public.wellness_goals) = 81.5, 'Assistente registra o peso');
select test.ok((select cycle_length from public.cycle_settings) = 36, 'Assistente guarda a duração do ciclo');
insert into public.consultations (id, specialty, professional_name, next_return_on) values ('00000000-0000-0000-0000-0000000000e1', 'Cardiologia', 'Dr. Bruno', current_date + 30);
select test.ok((select title from public.agenda_events where consultation_id = '00000000-0000-0000-0000-0000000000e1') = 'Retorno: Dr. Bruno', 'Retorno da consulta vai para a agenda');
update public.consultations set next_return_on = current_date + 40 where id = '00000000-0000-0000-0000-0000000000e1';
select test.ok((select count(*) from public.agenda_events where consultation_id = '00000000-0000-0000-0000-0000000000e1' and (starts_at at time zone 'America/Sao_Paulo')::date = current_date + 40) = 1, 'Mudar o retorno muda a agenda (sem duplicar)');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select test.ok((select count(*) from public.body_weights) = 0, 'Admin não vê peso');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select test.ok((select count(*) from public.body_weights where owner_id = '00000000-0000-0000-0000-00000000000a') > 0, 'Profissional com consentimento de Exercícios vê o peso');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select test.ok((select count(*) from public.body_weights) = 0, 'Estranho não vê peso');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.pro_appointments (id, client_id, client_name, starts_at) values ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000c1', 'Ciro', now() + interval '2 days');
update public.pro_appointments set status = 'cancelada' where id = '00000000-0000-0000-0000-0000000000e2';
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select test.ok((select title like 'Cancelada:%' and done from public.agenda_events where pro_appointment_id = '00000000-0000-0000-0000-0000000000e2'), 'Consulta do profissional aparece (e cancela) na agenda do cliente');
rollback;

-- WhatsApp: o que a Meta cobrou fica registrado; só admin vê o resumo.
insert into public.whatsapp_outbound_log (kind, wamid) values ('reaction', 'wamid.TESTE1');
select public.whatsapp_log_pricing('wamid.TESTE1', false, 'service', 'free_customer_service');
select test.ok((select billable = false from public.whatsapp_outbound_log where wamid = 'wamid.TESTE1'), 'Status da Meta marca se a reação foi cobrada');
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.fails($$select public.whatsapp_log_pricing('wamid.TESTE1', true, 'x', 'y')$$, 'Usuário comum não altera o registro de cobrança');
select test.fails($$select public.admin_whatsapp_usage()$$, 'Usuário comum não vê o resumo do WhatsApp');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select test.ok((select (public.admin_whatsapp_usage() -> 'meta' -> 'reaction' ->> 'gratis')::int >= 1), 'Admin vê quantas reações a Meta não cobrou');
rollback;

-- Planos, custos, limites, reajuste com aviso e cancelamento.
select test.ok((select p.key from public.subscriptions s join public.plans p on p.id = s.plan_id where s.source = 'professional' limit 1) = 'cliente_pro', 'Cliente trazido pelo profissional fica no plano interno com limites');
select test.ok((select count(*) from public.public_plans() x) = 1 and jsonb_array_length(public.public_plans()) = 0, 'Nada aparece na página de preços antes de publicar');
insert into public.ai_usage_log (owner_id, fn, model, tokens_in, tokens_out) select '00000000-0000-0000-0000-00000000000a', 'finance-doc-parse', 'claude-sonnet-5-5', 8000, 6000 from generate_series(1, 10);
select test.ok((public.ai_quota_check('00000000-0000-0000-0000-00000000000a', 'pdf') ->> 'allowed')::boolean = false, 'Limite de PDFs do plano bloqueia o 11º PDF do mês');
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.fails($$select count(*) from public.ai_usage_log$$, 'Usuário não lê o registro de custos de IA');
select test.ok((select count(*) from public.pricing_config) = 0, 'Usuário não lê os parâmetros de preço');
select test.fails($$select public.admin_save_plan('{"key":"essencial","price_monthly_cents":100}')$$, 'Usuário não altera planos');
select test.fails($$select public.admin_cost_measurements()$$, 'Usuário não vê custos medidos');
select test.ok((public.my_plan_usage() ->> 'pdfs_used')::int = 10 and (public.my_plan_usage() ->> 'pdfs_limit')::int = 10, 'Pessoa vê quanto usou do plano');
select test.fails($$select public.request_cancellation('x', false)$$, 'Cortesia do admin não é cancelada pelo usuário');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select test.fails($$select public.admin_save_plan('{"key":"essencial","price_monthly_cents":500,"limits":{"mensagens_ia_mes":300}}', true, 10)$$, 'Trava: não publica com margem abaixo do mínimo');
select public.admin_save_plan('{"key":"essencial","price_monthly_cents":1990,"price_yearly_cents":19900}', true, 55);
select test.ok(jsonb_array_length(public.public_plans()) = 1, 'Plano publicado aparece na página de preços');
select test.ok((select count(*) from public.pricing_config) = 1, 'Admin lê os parâmetros');
select test.ok(public.admin_cost_measurements() ? 'funcoes', 'Admin vê custos medidos');
rollback;
-- Assinante pagante: reajuste com 30 dias de aviso, redução imediata, desistência em 7 dias.
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000a9', 'pag@teste.com', '{"full_name":"Paula Pagante","plan_key":"essencial"}');
update public.subscriptions set status = 'active', started_at = now() - interval '2 days', price_cents = 1990 where user_id = '00000000-0000-0000-0000-0000000000a9';
select test.ok((select count(*) from public.user_modules where user_id = '00000000-0000-0000-0000-0000000000a9' and enabled) = 5, 'Pacote libera só os módulos dele');
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select public.admin_save_plan('{"key":"essencial","price_monthly_cents":2490}', true, 50);
select test.ok((select pending_price_cents = 2490 and price_cents = 1990 and pending_effective_at >= now() + interval '29 days' from public.subscriptions where user_id = '00000000-0000-0000-0000-0000000000a9'), 'Aumento só vale após 30 dias de aviso para quem já assina');
select public.admin_save_plan('{"key":"essencial","price_monthly_cents":1790}', true, 45);
select test.ok((select price_cents = 1790 and pending_price_cents is null from public.subscriptions where user_id = '00000000-0000-0000-0000-0000000000a9'), 'Redução de preço vale na hora');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a9';
select test.ok((public.my_plan_usage() ->> 'can_withdraw')::boolean, 'Dentro de 7 dias pode desistir');
select public.request_cancellation('teste', true);
select test.ok((select status = 'canceled' and refund_requested from public.subscriptions where user_id = '00000000-0000-0000-0000-0000000000a9'), 'Desistência cancela e marca reembolso');
select test.ok((select count(*) from public.user_modules where user_id = '00000000-0000-0000-0000-0000000000a9' and enabled) = 0, 'Após cancelar, módulos param (dados ficam guardados)');
rollback;

-- Anamnese única: vale para todos os módulos; profissional só com autorização; admin nunca.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.health_profile (birth_date, sex, height_cm, family_history) values ('1990-05-10', 'feminino', 165, '[{"condition":"Diabetes","who":"pai"}]');
select test.ok((select birth_year = 1990 and sex = 'feminino' and height_cm = 165 from public.wellness_goals), 'Nascimento, sexo e altura da anamnese valem para as metas');
select test.fails($$insert into public.health_profile (owner_id, sex) values ('00000000-0000-0000-0000-00000000000b', 'masculino')$$, 'Ninguém cria anamnese de outra pessoa');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select test.ok((select count(*) from public.health_profile) = 0, 'Admin não vê anamnese');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select test.ok((select count(*) from public.health_profile where owner_id = '00000000-0000-0000-0000-00000000000a') = 1, 'Profissional com consentimento vê a anamnese');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select test.ok((select count(*) from public.health_profile) = 0, 'Estranho não vê anamnese');
rollback;
-- Cadastro anual guarda o preço anual.
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000a8', 'anual@teste.com', '{"full_name":"Ana Anual","plan_key":"individual","billing_cycle":"anual"}');
select test.ok((select billing_cycle = 'anual' and price_cents = 35880 from public.subscriptions where user_id = '00000000-0000-0000-0000-0000000000a8'), 'Cadastro anual guarda ciclo e preço anual');

-- Místico (conteúdo do dia) e sugestões.
insert into public.daily_content (day, kind, text) values (current_date, 'frase', 'Um passo de cada vez também chega lá.');
select test.fails($$insert into public.daily_content (day, kind, text) values (current_date + 1, 'frase', 'um passo de cada vez   também chega lá.')$$, 'A mesma frase do dia nunca se repete');
select test.ok((select count(*) from public.user_modules where user_id = '00000000-0000-0000-0000-00000000000a' and module_key = 'mistico' and enabled) = 1, 'Místico liberado para quem tem plano');
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.ok((select count(*) from public.daily_content where day = current_date) = 1, 'Usuário lê a frase do dia');
select test.fails($$insert into public.daily_content (day, kind, text) values (current_date + 2, 'frase', 'Frase inventada pelo usuário')$$, 'Usuário não grava conteúdo do dia');
select test.fails($$insert into public.suggestions (title) values ('Minha ideia')$$, 'Sem liberação não manda sugestão');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
insert into public.suggestion_access (user_id) values ('00000000-0000-0000-0000-00000000000a');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.suggestions (title, body) values ('Minha ideia', 'Detalhes');
with u as (update public.suggestions set status = 'feita' returning 1) select test.ok((select count(*) from u) = 0, 'Autor não muda o status da sugestão');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select test.ok((select count(*) from public.suggestions) = 0, 'Outro usuário não vê sugestões alheias');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select test.ok((select count(*) from public.admin_suggestions()) = 1, 'Admin vê as sugestões');
update public.suggestions set status = 'feita' where title = 'Minha ideia';
reset role;
select test.ok((select done_at is not null from public.suggestions where title = 'Minha ideia'), 'Sugestão implantada guarda a data do check');
set local role authenticated;
select test.ok(public.admin_cost_extras() ? 'conteudo', 'Admin vê os custos extras de IA');
rollback;


-- Admin liga/desliga módulos por usuário e o que o profissional atende
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select test.fails($$select public.admin_set_user_module('00000000-0000-0000-0000-0000000000e1', 'financas', 'bloqueado')$$, 'Usuário não muda os próprios módulos');
select test.fails($$select * from public.admin_user_modules('00000000-0000-0000-0000-0000000000e1')$$, 'Usuário não vê a tela de módulos do admin');
select test.fails($$insert into public.user_module_overrides (user_id, module_key, enabled) values ('00000000-0000-0000-0000-0000000000e1', 'financas', true)$$, 'Ninguém grava direto na tabela de escolhas do admin');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select public.admin_set_user_module('00000000-0000-0000-0000-0000000000e1', 'financas', 'bloqueado');
select test.ok(not (select enabled from public.user_modules where user_id = '00000000-0000-0000-0000-0000000000e1' and module_key = 'financas'), 'Admin bloqueia um módulo do plano');
select public.admin_set_subscription('00000000-0000-0000-0000-0000000000e1', 'individual', 'active', '{}', null, 'Cortesia');
select test.ok(not (select enabled from public.user_modules where user_id = '00000000-0000-0000-0000-0000000000e1' and module_key = 'financas'), 'Bloqueio do admin continua quando o plano é salvo de novo');
select public.admin_set_user_module('00000000-0000-0000-0000-0000000000e1', 'financas', 'plano');
select test.ok((select enabled from public.user_modules where user_id = '00000000-0000-0000-0000-0000000000e1' and module_key = 'financas'), 'Voltar para "segue o plano" libera de novo');
select public.admin_set_user_module('00000000-0000-0000-0000-0000000000f1', 'financas', 'liberado');
select test.ok((select enabled from public.user_modules where user_id = '00000000-0000-0000-0000-0000000000f1' and module_key = 'financas'), 'Admin libera módulo fora do plano');
select test.ok((select override from public.admin_user_modules('00000000-0000-0000-0000-0000000000f1') where module_key = 'financas'), 'Tela do admin mostra a escolha feita');
select public.admin_set_pro_module('00000000-0000-0000-0000-0000000000f1', 'exercicios', true);
select public.admin_set_pro_module('00000000-0000-0000-0000-0000000000f1', 'nutricao', false);
select test.ok((select pro_modules from public.subscriptions s join public.plans p on p.id = s.plan_id where s.user_id = '00000000-0000-0000-0000-0000000000f1' and p.audience = 'professional') = '{exercicios}', 'Admin define o que o profissional atende');
select test.fails($$select public.admin_set_pro_module('00000000-0000-0000-0000-0000000000e1', 'nutricao', true)$$, 'Sem plano profissional não define atendimento');
rollback;


-- Assistente: despesa cai na conta, categoria e projeto cadastrados (pelo nome exato)
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.fin_accounts (id, name) values ('70000000-0000-0000-0000-0000000000a1', 'Mercado Pago - Conta');
insert into public.fin_projects (id, name) values ('70000000-0000-0000-0000-0000000000b1', 'Casa Nova');
insert into public.fin_categories (id, name, kind) values ('70000000-0000-0000-0000-0000000000c1', 'Material construção', 'despesa');
reset role;
insert into public.assistant_messages (id, owner_id, content_text, status) values ('70000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-00000000000a', 'calhas 870 pix mercado pago casa nova', 'processed');
insert into public.assistant_drafts (id, owner_id, message_id, module_key, kind, title, data)
values ('70000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-00000000000a', '70000000-0000-0000-0000-0000000000d1', 'financas', 'despesa', 'Calhas',
        '{"valor_centavos": 87000, "conta": "mercado pago - conta", "projeto": "Casa Nova", "categoria": "Material Construção"}');
set local role authenticated;
update public.assistant_drafts set status = 'confirmed' where id = '70000000-0000-0000-0000-0000000000d2';
select test.ok((select account_id = '70000000-0000-0000-0000-0000000000a1' and project_id = '70000000-0000-0000-0000-0000000000b1' and category_id = '70000000-0000-0000-0000-0000000000c1'
                  from public.finance_transactions where source_draft_id = '70000000-0000-0000-0000-0000000000d2'), 'Despesa do assistente cai na conta, projeto e categoria certos');
rollback;


-- Avisos da agenda (push)
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.agenda_events (id, title, starts_at, notify_before_min) values ('71000000-0000-0000-0000-0000000000a1', 'Dentista', '2030-01-10 15:00-03', 30);
select test.ok((select notify_at = '2030-01-10 14:30-03'::timestamptz from public.agenda_events where id = '71000000-0000-0000-0000-0000000000a1'), 'Aviso calculado 30 min antes');
insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://push.exemplo/ana', 'k', 'a');
select test.fails($$insert into public.push_subscriptions (owner_id, endpoint, p256dh, auth) values ('00000000-0000-0000-0000-00000000000b', 'https://push.exemplo/x', 'k', 'a')$$, 'Ninguém cadastra aparelho em nome de outro');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select test.ok((select count(*) = 0 from public.push_subscriptions where endpoint = 'https://push.exemplo/ana'), 'Aparelho de outra pessoa não aparece');
select public.push_register('https://push.exemplo/ana', 'k2', 'a2');
select test.ok((select count(*) = 1 from public.push_subscriptions where endpoint = 'https://push.exemplo/ana'), 'Mesmo aparelho passa para a conta que está usando');
select test.fails($$select * from public.push_take_due()$$, 'Usuário não dispara avisos');
select test.fails($$select public.push_vapid()$$, 'Usuário não lê as chaves de aviso');
rollback;


-- Cultura, lugares e lista de compras (inclusive pelo assistente)
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.media_entries (title, kind, rating) values ('O Alquimista', 'livro', 8.5);
insert into public.places (name, status) values ('Restaurante Teste', 'quero_ir');
insert into public.shopping_items (name) values ('Leite');
select test.fails($$insert into public.media_entries (title, rating) values ('X', 11)$$, 'Nota vai de 0 a 10');
update public.shopping_items set done = true where name = 'Leite';
select test.ok((select done_at is not null from public.shopping_items where name = 'Leite'), 'Item comprado guarda a hora');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select test.ok((select count(*) = 0 from public.media_entries where title = 'O Alquimista'), 'Leituras são privadas');
select test.ok((select count(*) = 0 from public.places where name = 'Restaurante Teste'), 'Lugares são privados');
reset role;
insert into public.assistant_messages (id, owner_id, content_text, status) values ('72000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-00000000000a', 'x', 'processed');
insert into public.assistant_drafts (id, owner_id, message_id, module_key, kind, title, data) values
  ('72000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-00000000000a', '72000000-0000-0000-0000-0000000000d1', 'memorias', 'cultura', 'Duna', '{"tipo": "filme", "titulo": "Duna", "nota": 9, "resumo": "Lindo"}'),
  ('72000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-00000000000a', '72000000-0000-0000-0000-0000000000d1', 'memorias', 'lugar', 'Bar X', '{"nome": "Bar X", "tipo_lugar": "bar", "status": "fui", "nota": 7}'),
  ('72000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-00000000000a', '72000000-0000-0000-0000-0000000000d1', 'nutricao', 'compra', 'Compras', '{"itens": ["pão", "café", "sabão"]}'),
  ('72000000-0000-0000-0000-0000000000d5', '00000000-0000-0000-0000-00000000000a', '72000000-0000-0000-0000-0000000000d1', 'nutricao', 'compra', 'Kit', '{"itens": ["kit de carne"], "data": "2030-12-10", "local": "Açougue"}');
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update public.assistant_drafts set status = 'confirmed' where message_id = '72000000-0000-0000-0000-0000000000d1';
select test.ok((select rating = 9 and kind = 'filme' from public.media_entries where title = 'Duna'), 'Assistente registra filme com nota');
select test.ok((select status = 'fui' and kind = 'bar' and visited_on is not null from public.places where name = 'Bar X'), 'Assistente registra lugar visitado');
select test.ok((select count(*) = 3 from public.shopping_items where name in ('pão', 'café', 'sabão')), 'Assistente põe vários itens na lista de compras');
select test.ok((select kind = 'lembrete' and title = 'Comprar: kit de carne' and location = 'Açougue' from public.agenda_events where source_draft_id = '72000000-0000-0000-0000-0000000000d5'), 'Compra com dia vira lembrete na Agenda');
select test.ok((select count(*) = 0 from public.agenda_events where source_draft_id = '72000000-0000-0000-0000-0000000000d4'), 'Compra sem dia fica só na lista');
rollback;


-- Místico: preferências e religião (dado sensível, só a pessoa)
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.fails($$insert into public.mystic_prefs (faith) values ('catolica')$$, 'Religião só com consentimento');
insert into public.mystic_prefs (faith, faith_consent_at, show_tarot) values ('catolica', now(), false);
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select test.ok((select count(*) = 0 from public.mystic_prefs), 'Admin não vê religião de ninguém');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select test.ok((select count(*) = 0 from public.mystic_prefs), 'Profissional não vê religião do cliente');
select test.fails($$select public.mystic_faiths_in_use()$$, 'Lista de fés em uso só para o servidor');
rollback;


-- Profissional edita dados próprios do paciente (só ele vê)
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.pro_client_notes (client_id, label, phone) values ('00000000-0000-0000-0000-0000000000c1', 'Dona Maria', '11999990000');
select test.fails($$insert into public.pro_client_notes (client_id, label) values ('00000000-0000-0000-0000-0000000000e1', 'X')$$, 'Só anota quem é seu paciente');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select test.ok((select count(*) = 0 from public.pro_client_notes), 'Paciente não vê as anotações do profissional');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select test.ok((select count(*) = 0 from public.pro_client_notes), 'Outro profissional não vê');
rollback;


-- Admin registra sugestão direto
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
insert into public.suggestions (title) values ('Botão nova sugestão');
select test.ok((select count(*) = 1 from public.suggestions where title = 'Botão nova sugestão'), 'Admin registra sugestão sem estar na lista');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select test.fails($$insert into public.suggestions (title) values ('Sem acesso')$$, 'Quem não foi liberado não envia sugestão');
rollback;


-- Dieta/treino do profissional em PDF ou foto
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.plan_documents (module_key, title, file_path) values ('exercicios', 'Treino A/B', '00000000-0000-0000-0000-00000000000a/exercicios/x.pdf');
select test.fails($$insert into public.plan_documents (module_key, title, file_path) values ('nutricao', 'X', '00000000-0000-0000-0000-00000000000b/nutricao/x.pdf')$$, 'Arquivo do plano precisa estar na pasta da própria pessoa');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select test.ok((select count(*) = 1 from public.plan_documents where title = 'Treino A/B'), 'Profissional autorizado em Exercícios vê o treino entregue');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select test.ok((select count(*) = 0 from public.plan_documents), 'Admin não vê dieta nem treino');
rollback;


-- Estudos: temas, horários e cronograma são da pessoa
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.study_topics (id, title, hours, priority) values ('73000000-0000-0000-0000-0000000000a1', 'Direito Constitucional', 10, 3);
insert into public.study_prefs (mode, minutes_per_day) values ('livre', 90);
insert into public.study_slots (weekday, start_time, end_time) values (1, '19:00', '21:00');
insert into public.study_sessions (topic_id, planned_on, minutes) values ('73000000-0000-0000-0000-0000000000a1', '2030-01-07', 50);
select test.fails($$insert into public.study_slots (weekday, start_time, end_time) values (1, '21:00', '19:00')$$, 'Horário precisa terminar depois de começar');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select test.fails($$insert into public.study_sessions (topic_id, planned_on, minutes) values ('73000000-0000-0000-0000-0000000000a1', '2030-01-07', 50)$$, 'Não usa tema de outra pessoa');
select test.ok((select count(*) = 0 from public.study_topics), 'Temas de estudo são privados');
rollback;


-- Diário do sono: da pessoa; profissional só com autorização de Saúde; admin não vê
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.sleep_logs (night_of, bed_time, try_sleep_time, latency_min, awakenings, waso_min, wake_time, quality, caffeine_late)
values ('2030-01-07', '23:00', '23:15', 20, 1, 10, '06:45', 4, true);
select test.fails($$insert into public.sleep_logs (night_of, bed_time, wake_time) values ('2030-01-07', '23:30', '07:00')$$, 'Uma noite por dia');
select test.fails($$insert into public.sleep_logs (night_of, bed_time, wake_time, quality) values ('2030-01-08', '23:30', '07:00', 9)$$, 'Qualidade vai de 1 a 5');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select test.ok((select count(*) = 0 from public.sleep_logs), 'Outra pessoa não vê o sono');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select test.ok((select count(*) = 0 from public.sleep_logs), 'Admin não vê o sono');
rollback;

-- Bom dia: check dos remédios da manhã
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.medications (name, started_on, take_morning) values ('Remédio manhã', '2030-01-01', true);
insert into public.medication_doses (medication_id, taken_on, taken) values ((select id from public.medications where name = 'Remédio manhã'), '2030-01-02', true);
select test.fails($$insert into public.medication_doses (medication_id, taken_on, taken) values ((select id from public.medications where name = 'Remédio manhã'), '2030-01-02', true)$$, 'Um check por remédio por dia');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select test.ok((select count(*) = 0 from public.medication_doses), 'Outra pessoa não vê os remédios tomados');
select test.fails($$insert into public.medication_doses (owner_id, medication_id, taken_on, taken) values ('00000000-0000-0000-0000-0000000000e1', (select id from public.medications limit 1), '2030-01-03', true)$$, 'Não marca remédio de outra pessoa');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select test.ok((select count(*) = 0 from public.medication_doses), 'Admin não vê os remédios tomados');
rollback;

-- Convite para criar a senha: só o servidor vê
begin;
insert into public.account_invites (token_hash, user_id, expires_at) values ('h1', '00000000-0000-0000-0000-00000000000a', now() + interval '14 days');
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.fails($$select * from public.account_invites$$, 'Usuário não lê convites (nem o próprio)');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select test.fails($$select * from public.account_invites$$, 'Admin não lê convites pelo app');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update public.profiles set onboarded_at = now() where id = '00000000-0000-0000-0000-00000000000a';
select test.ok((select onboarded_at is not null from public.profiles where id = '00000000-0000-0000-0000-00000000000a'), 'Pessoa conclui as boas-vindas');
reset role;
insert into public.professional_client_links (professional_id, client_id, invited_by, status) values ('00000000-0000-0000-0000-00000000000d', '00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000000d', 'active') on conflict do nothing;
update auth.users set last_sign_in_at = null where id = '00000000-0000-0000-0000-0000000000e1';
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select test.ok((select '00000000-0000-0000-0000-0000000000e1'::uuid in (select public.pro_clients_never_signed_in())), 'Profissional vê cliente que ainda não criou a senha');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select test.ok((select '00000000-0000-0000-0000-0000000000e1'::uuid not in (select public.pro_clients_never_signed_in())), 'Outro profissional não vê esse cliente');
rollback;

\echo 'TODOS OS TESTES PASSARAM'
