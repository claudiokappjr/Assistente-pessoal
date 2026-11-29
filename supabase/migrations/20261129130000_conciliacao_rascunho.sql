-- Conciliação: guarda as escolhas feitas em cada linha (categoria, descrição, ligações) antes de
-- conciliar, para não perder o trabalho ao sair da tela. Só acréscimo.
alter table public.fin_statement_lines add column draft jsonb check (draft is null or jsonb_typeof(draft) = 'object');
