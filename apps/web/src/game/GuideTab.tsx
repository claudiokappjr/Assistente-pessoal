import { CheckCircle2, GraduationCap, ListChecks, RotateCcw, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { supabase } from '../lib/supabase'
import { isInstalled } from '../lib/install'
import { useGame } from './GameProvider'
import { Tour, type TourStep } from './Tour'

/** Um passo do guia. "check" diz, pelos dados reais, se já foi feito. */
interface Step {
  emoji: string
  title: string
  to?: string
  label?: string
  check?: { table: string; col?: string; eq?: [string, string]; not?: [string, string] }
  /** Conferido no próprio aparelho (ex.: app instalado). */
  local?: 'installed'
}
interface TabGuide { title: string; emoji?: string; lesson: TourStep[]; steps?: Step[] }
interface Guide { key: string; title: string; emoji: string; lesson: TourStep[]; steps: Step[]; tabs?: Record<string, TabGuide> }

const own = (table: string, eq?: [string, string]): Step['check'] => ({ table, eq })

const GUIDES: { prefix: string; end?: boolean; guide: Guide }[] = [
  { prefix: '/app', end: true, guide: { key: 'inicio', title: 'Começando', emoji: '👋', lesson: [
    { emoji: '👋', title: 'Bem-vindo!', body: 'Este é o seu assistente pessoal. Você manda mensagens pelo WhatsApp (ou pelo app) e ele organiza tudo nos módulos: agenda, finanças, saúde, nutrição, treinos e mais.' },
    { emoji: '📲', title: 'Instale o app no celular', body: 'Ele fica na tela inicial como qualquer aplicativo: abre com um toque e em tela cheia. No Android é um botão; no iPhone, pelo Safari: Compartilhar → Adicionar à Tela de Início.', action: { label: 'Instalar agora', run: () => { window.location.assign('/app?instalar=1') } } },
    { emoji: '📱', title: 'Ligue o WhatsApp', body: 'Em Configurações, conecte seu número. Depois é só mandar "gastei 50 no mercado" ou "dentista amanhã às 15h".' },
    { emoji: '📥', title: 'Caixa de entrada', body: 'Quando o assistente tiver dúvida, o registro fica na Caixa de entrada esperando você confirmar.' },
    { emoji: '🗺️', title: 'Missões da Mandys em todo menu', body: 'Em cada tela tem a aba "Missões" no canto. Ela mostra o que falta fazer e repete esta explicação quando quiser.' },
  ], steps: [
    { emoji: '📲', title: 'Instalar o app no celular', to: '/app?instalar=1', label: 'Instalar', local: 'installed' },
    { emoji: '📱', title: 'Conectar o WhatsApp', to: '/app/configuracoes', label: 'Conectar', check: { table: 'whatsapp_identities', col: 'user_id', not: ['verified_at', 'null'] } },
    { emoji: '💬', title: 'Mandar o primeiro registro ao assistente', to: '/app/assistente', label: 'Mandar', check: own('assistant_drafts') },
    { emoji: '🔮', title: 'Escolher o que ver no Místico (frase, signo, cartas)', to: '/app/mistico', label: 'Escolher', check: own('mystic_prefs') },
  ] } },
  { prefix: '/app/caixa-de-entrada', guide: { key: 'caixa', title: 'Caixa de entrada', emoji: '📥', lesson: [
    { emoji: '📥', title: 'O que é a caixa de entrada', body: 'Tudo que você manda ao assistente e que ele não teve certeza de onde guardar aparece aqui. Confira, ajuste e confirme — aí vai para o módulo certo.' },
  ], steps: [
    { emoji: '💬', title: 'Mandar uma mensagem ao assistente', to: '/app/assistente', label: 'Mandar', check: own('assistant_drafts') },
  ] } },
  { prefix: '/app/agenda', guide: { key: 'agenda', title: 'Agenda e lembretes', emoji: '📅', lesson: [
    { emoji: '📅', title: 'Sua agenda', body: 'Compromissos, lembretes e tarefas. Pode criar aqui ou mandar no WhatsApp: "reunião sexta às 10h".' },
    { emoji: '⏰', title: 'Dica', body: 'Coloque horário sempre que puder: assim o assistente consegue lembrar você na hora certa.' },
    { emoji: '🔗', title: 'Entra sozinho', body: 'Retornos marcados em Saúde → Consultas e consultas marcadas pelo seu profissional aparecem aqui automaticamente.' },
  ], steps: [
    { emoji: '➕', title: 'Criar o primeiro compromisso', to: '/app/agenda', check: own('agenda_events') },
  ] } },
  { prefix: '/app/financas', guide: { key: 'financas_guia', title: 'Finanças', emoji: '💰', lesson: [
    { emoji: '💰', title: 'Gestão financeira em 5 passos', body: 'Contas → extrato → conciliar → resumo → patrimônio. A jornada completa, com missões e XP, fica no topo das Finanças.' },
  ], steps: [
    { emoji: '📥', title: 'Importar um extrato (cria a conta sozinho)', to: '/app/financas?aba=conciliacao&importar=1', label: 'Importar', check: own('fin_imports') },
    { emoji: '🧩', title: 'Conciliar lançamentos', to: '/app/financas?aba=conciliacao', label: 'Conciliar', check: own('fin_statement_lines', ['status', 'conciliado']) },
    { emoji: '🧠', title: 'Ensinar uma regra (marque "Lembrar")', to: '/app/financas?aba=conciliacao', label: 'Ir', check: own('fin_rules') },
    { emoji: '📅', title: 'Lançar algo a receber ou a pagar', to: '/app/financas?aba=receber&novo=1', label: 'Lançar', check: own('finance_transactions', ['status', 'previsto']) },
    { emoji: '🏡', title: 'Cadastrar um bem no patrimônio', to: '/app/financas?aba=patrimonio', label: 'Cadastrar', check: own('fin_assets') },
  ], tabs: {
    resumo: { title: 'Resumo', emoji: '📊', lesson: [{ emoji: '📊', title: 'O retrato do mês', body: 'Quanto entrou, quanto saiu e para onde foi, por categoria e projeto. Só aparece aqui o que já foi conciliado.' }] },
    extrato: { title: 'Extrato', emoji: '📄', lesson: [{ emoji: '📄', title: 'Tudo que aconteceu', body: 'Lista de todos os lançamentos conciliados, com o saldo de cada conta na data. Use a busca e os filtros para achar algo.' }] },
    conciliacao: { title: 'Conciliação', emoji: '🧩', lesson: [
      { emoji: '📥', title: '1. Importe o extrato', body: 'Toque em "Importar" e escolha o PDF ou OFX do banco. Na primeira vez a conta é criada sozinha com agência, número e saldo inicial.' },
      { emoji: '🧩', title: '2. Diga o que é cada linha', body: 'Escolha a categoria (ou transferência, ou conta a receber). Pode dividir uma linha em partes, como capital + juros.' },
      { emoji: '🧠', title: '3. Ensine o app', body: 'Marque "Lembrar": nos próximos extratos as linhas parecidas já vêm preenchidas.' },
    ], steps: [
      { emoji: '📥', title: 'Importar um extrato', to: '/app/financas?aba=conciliacao&importar=1', label: 'Importar', check: own('fin_imports') },
      { emoji: '🧩', title: 'Conciliar o primeiro lançamento', check: own('fin_statement_lines', ['status', 'conciliado']) },
      { emoji: '🧠', title: 'Criar uma regra (marcar "Lembrar")', check: own('fin_rules') },
    ] },
    receber: { title: 'A receber / pagar', emoji: '📅', lesson: [{ emoji: '📅', title: 'O que ainda vai acontecer', body: 'Lance o que vai receber ou pagar (pode parcelar). Quando o dinheiro cair no extrato, a conciliação liga sozinha e dá baixa.' }],
      steps: [{ emoji: '📅', title: 'Lançar algo a receber ou a pagar', to: '/app/financas?aba=receber&novo=1', label: 'Lançar', check: own('finance_transactions', ['status', 'previsto']) }] },
    patrimonio: { title: 'Patrimônio', emoji: '🏡', lesson: [{ emoji: '🏡', title: 'Tudo que você tem', body: 'Imóveis, veículos, investimentos e empresas, agrupados por tipo. Dá para importar da declaração do Imposto de Renda.' }],
      steps: [{ emoji: '🏡', title: 'Cadastrar um bem', check: own('fin_assets') }] },
    projetos: { title: 'Projetos', emoji: '🗂️', lesson: [{ emoji: '🗂️', title: 'Separe por objetivo', body: 'Reforma, viagem, fazenda… Marque o projeto na conciliação e veja quanto cada um custou.' }] },
    dividas: { title: 'Dívidas', emoji: '🏦', lesson: [{ emoji: '🏦', title: 'O que você deve', body: 'Financiamentos, empréstimos e cartões, com saldo devedor. Na conciliação, divida a parcela em capital e juros.' }] },
    cadastros: { title: 'Contas e categorias', emoji: '⚙️', lesson: [{ emoji: '⚙️', title: 'Cadastros', body: 'Contas bancárias, categorias, bancos e pagadores. Categorias repetidas podem ser juntadas em uma só.' }] },
  } } },
  { prefix: '/app/saude', guide: { key: 'saude', title: 'Saúde e Medicina', emoji: '🩺', lesson: [
    { emoji: '🩺', title: 'Sua saúde num lugar só', body: 'Registre sintomas, pressão, glicemia, sono, medicamentos, exames e consultas. Tudo fica com data e vira gráfico.' },
    { emoji: '🔗', title: 'Conversa com os outros módulos', body: 'O peso é um só para Saúde, Nutrição e Exercícios. A aba Resumo junta alimentação, treinos, remédios e próximas consultas. Retorno marcado numa consulta vira compromisso na Agenda.' },
    { emoji: '👩‍⚕️', title: 'Com o seu médico', body: 'Se você autorizar, o profissional vê estes dados (só leitura) e pode acompanhar sua evolução. Você pode tirar a autorização quando quiser.' },
  ], steps: [
    { emoji: '⚖️', title: 'Registrar seu peso', to: '/app/saude?aba=resumo', label: 'Registrar', check: own('body_weights') },
    { emoji: '📝', title: 'Fazer o primeiro registro no diário', to: '/app/saude?aba=diario', check: own('health_entries') },
    { emoji: '💊', title: 'Cadastrar um medicamento em uso', to: '/app/saude', check: own('medications') },
    { emoji: '🧪', title: 'Guardar um exame', to: '/app/saude?aba=exames', check: own('lab_exams') },
  ], tabs: {
    resumo: { title: 'Resumo', emoji: '🩺', lesson: [{ emoji: '🩺', title: 'Tudo junto', body: 'Sua anamnese (vale para todos os módulos), o peso e um resumo da alimentação, treinos, remédios e próximas consultas.' }],
      steps: [{ emoji: '📋', title: 'Preencher a anamnese', check: own('health_profile') }, { emoji: '⚖️', title: 'Registrar o peso', check: own('body_weights') }] },
    exames: { title: 'Exames', emoji: '🧪', lesson: [{ emoji: '🧪', title: 'Mande a foto ou o PDF', body: 'O app lê os resultados, guarda cada valor e mostra a evolução em gráfico. Confira sempre com o laudo.' }],
      steps: [{ emoji: '🧪', title: 'Enviar o primeiro exame', check: own('lab_exams') }] },
    medicamentos: { title: 'Remédios', emoji: '💊', lesson: [{ emoji: '💊', title: 'O que você toma', body: 'Cadastre remédios em uso, ou mande a foto da receita para preencher sozinho.' }],
      steps: [{ emoji: '💊', title: 'Cadastrar um remédio', check: own('medications') }] },
    consultas: { title: 'Consultas', emoji: '🩻', lesson: [{ emoji: '🩻', title: 'Histórico de consultas', body: 'Anote cada consulta e a conduta. Se marcar a data de retorno, ela vai sozinha para a Agenda.' }],
      steps: [{ emoji: '🩻', title: 'Registrar uma consulta', check: own('consultations') }] },
    especialidades: { title: 'Especialidades', emoji: '📏', lesson: [{ emoji: '📏', title: 'Escalas', body: 'Questionários e medidas de cada especialidade, para acompanhar a evolução.' }] },
    diario: { title: 'Diário', emoji: '📝', lesson: [{ emoji: '📝', title: 'Sintomas do dia a dia', body: 'Dor, febre, pressão, sono… Anote com intensidade de 0 a 10 para ver padrões.' }],
      steps: [{ emoji: '📝', title: 'Fazer um registro no diário', check: own('health_entries') }] },
  } } },
  { prefix: '/app/psicanalise', guide: { key: 'psico', title: 'Psicologia e Psicanálise', emoji: '🌙', lesson: [
    { emoji: '🌙', title: 'Diário de sonhos e sentimentos', body: 'Anote sonhos, emoções e pensamentos assim que acordar ou quando algo marcar seu dia. Quanto mais cedo, mais detalhes.' },
    { emoji: '🔒', title: 'Privado', body: 'Só você vê. Se fizer terapia, pode liberar a leitura para o seu profissional.' },
  ], steps: [
    { emoji: '✍️', title: 'Fazer o primeiro registro', to: '/app/psicanalise', check: own('psy_entries') },
  ] } },
  { prefix: '/app/nutricao', guide: { key: 'nutricao', title: 'Nutrição', emoji: '🍎', lesson: [
    { emoji: '🍎', title: 'O que você come', body: 'Registre refeições (foto, texto ou WhatsApp). O app estima calorias e mostra o dia em relação à sua meta.' },
    { emoji: '🎯', title: 'Metas', body: 'Defina sua meta de calorias e água. Peso e treinos de outros módulos entram na conta.' },
  ], steps: [
    { emoji: '🎯', title: 'Definir suas metas', to: '/app/nutricao', check: own('wellness_goals') },
    { emoji: '🍽️', title: 'Registrar a primeira refeição', to: '/app/nutricao', check: own('food_logs') },
    { emoji: '📖', title: 'Salvar uma receita', to: '/app/nutricao?aba=receitas', check: own('recipes') },
  ], tabs: {
    registros: { title: 'Registros', emoji: '🍽️', lesson: [{ emoji: '🍽️', title: 'O que comeu hoje', body: 'Registre aqui ou no WhatsApp ("almocei arroz, feijão e frango"). As calorias são estimadas sozinhas.' }],
      steps: [{ emoji: '🍽️', title: 'Registrar uma refeição', check: own('food_logs') }] },
    dieta: { title: 'Dieta', emoji: '🎯', lesson: [{ emoji: '🎯', title: 'Metas e cardápio', body: 'Defina o objetivo e o app calcula as metas. Peça um cardápio de exemplo que respeita sua anamnese.' }],
      steps: [{ emoji: '🎯', title: 'Definir as metas', check: own('wellness_goals') }] },
    receitas: { title: 'Receitas', emoji: '📖', lesson: [{ emoji: '✨', title: 'Sugestões saudáveis', body: 'Toque em "Sugestões saudáveis", escolha manhã, almoço, tarde ou noite, marque as que gostar e monte a semana com um toque.' }],
      steps: [{ emoji: '📖', title: 'Salvar a primeira receita', check: own('recipes') }] },
    semana: { title: 'Semana', emoji: '🗓️', lesson: [{ emoji: '🗓️', title: 'Cardápio da semana', body: 'Coloque receitas em cada refeição dos dias. Depois é só marcar "comi" que vira registro.' }],
      steps: [{ emoji: '🗓️', title: 'Pôr uma receita na semana', check: own('meal_plan_items') }] },
    compras: { title: 'Compras', emoji: '🛒', lesson: [{ emoji: '🛒', title: 'Lista automática', body: 'A lista de compras é montada com os ingredientes das receitas da semana.' }] },
  } } },
  { prefix: '/app/exercicios', guide: { key: 'exercicios', title: 'Exercícios', emoji: '🏋️', lesson: [
    { emoji: '🏋️', title: 'Seus treinos', body: 'Registre o que treinou, por quanto tempo e a intensidade. A semana vira gráfico e as calorias gastas entram no saldo da Nutrição.' },
  ], steps: [
    { emoji: '🎯', title: 'Definir suas metas', to: '/app/exercicios', check: own('wellness_goals') },
    { emoji: '💪', title: 'Registrar o primeiro treino', to: '/app/exercicios', check: own('exercise_logs') },
  ] } },
  { prefix: '/app/ciclo', guide: { key: 'ciclo', title: 'Ciclo', emoji: '🌸', lesson: [
    { emoji: '🌸', title: 'Seu ciclo em fases', body: 'Registre o primeiro dia de cada menstruação. Com isso o app mostra a fase atual e estima a próxima.' },
    { emoji: '📏', title: 'Informe a duração', body: 'Se você já sabe quantos dias seu ciclo costuma ter, informe abaixo da roda (ou mande no WhatsApp: "meu ciclo dura 36 dias"). O app usa esse número até ter 3 ciclos registrados.' },
  ], steps: [
    { emoji: '📏', title: 'Informar a duração do seu ciclo', to: '/app/ciclo', check: own('cycle_settings') },
    { emoji: '🩸', title: 'Registrar a última menstruação', to: '/app/ciclo', check: own('cycle_entries', ['kind', 'menstruacao']) },
  ] } },
  { prefix: '/app/memorias', guide: { key: 'memorias', title: 'Memórias', emoji: '✨', lesson: [
    { emoji: '✨', title: 'Guarde o que importa', body: 'Ideias, notas e acontecimentos. Fixe os mais importantes no topo.' },
  ], steps: [
    { emoji: '📝', title: 'Guardar a primeira memória', to: '/app/memorias', check: own('memory_entries') },
  ] } },
  { prefix: '/app/estudos', guide: { key: 'estudos', title: 'Estudos', emoji: '🎓', lesson: [
    { emoji: '📝', title: 'Seus temas', body: 'Na aba Temas, coloque o que precisa estudar, quantas horas acha que leva, a importância e a data da prova. Dá para colar vários temas, um por linha.' },
    { emoji: '⏰', title: 'Seu tempo', body: 'Em Meu tempo, diga quanto tempo tem por dia e em quais dias, ou marque horários certos da semana (ex.: seg 19h às 21h).' },
    { emoji: '🗓️', title: 'Cronograma', body: 'O app distribui os temas no seu tempo, priorizando o que é mais importante e com prova mais perto, e coloca revisões. Pode mandar para a Agenda com aviso no celular.' },
  ], steps: [
    { emoji: '📝', title: 'Cadastrar os temas', to: '/app/estudos?aba=temas', check: own('study_topics') },
    { emoji: '⏰', title: 'Dizer seu tempo disponível', to: '/app/estudos?aba=tempo', check: own('study_prefs') },
    { emoji: '🗓️', title: 'Gerar o cronograma', to: '/app/estudos', check: own('study_sessions') },
  ] } },
  { prefix: '/app/mistico', guide: { key: 'mistico', title: 'Místico', emoji: '🔮', lesson: [
    { emoji: '🌅', title: 'Frase do dia', body: 'Na primeira vez que abre o app no dia aparece uma frase nova. Elas não se repetem.' },
    { emoji: '♈', title: 'Seu signo', body: 'Vem da data de nascimento da anamnese (ou escolha aqui). Todo dia tem um horóscopo curto.' },
    { emoji: '🃏', title: 'Carta do dia', body: 'Vire sua carta do tarô e faça a tiragem de 3 cartas. É para reflexão e diversão.' },
  ], steps: [
    { emoji: '📋', title: 'Informar a data de nascimento', to: '/app/saude?aba=resumo', label: 'Informar', check: own('health_profile') },
  ] } },
  { prefix: '/app/sugestoes', guide: { key: 'sugestoes', title: 'Sugestões', emoji: '💡', lesson: [
    { emoji: '💡', title: 'Ajude a melhorar o app', body: 'Escreva o que falta ou o que pode ficar melhor e anexe prints, PDFs, áudios ou vídeos. A resposta aparece aqui mesmo.' },
  ], steps: [
    { emoji: '💡', title: 'Mandar a primeira sugestão', check: own('suggestions') },
  ] } },
  { prefix: '/app/consultas', guide: { key: 'consultas', title: 'Minhas consultas', emoji: '🗓️', lesson: [
    { emoji: '🗓️', title: 'Consultas com profissionais', body: 'Aqui aparecem as consultas marcadas pelos seus profissionais, com data, local ou link da vídeo-chamada.' },
  ], steps: [] } },
  { prefix: '/app/profissionais', guide: { key: 'profissionais', title: 'Meus profissionais', emoji: '👩‍⚕️', lesson: [
    { emoji: '👩‍⚕️', title: 'Quem acompanha você', body: 'Aceite convites dos seus profissionais e escolha, módulo por módulo, o que cada um pode ver. Tirar a autorização é um toque.' },
  ], steps: [] } },
  { prefix: '/app/configuracoes', guide: { key: 'config', title: 'Configurações', emoji: '⚙️', lesson: [
    { emoji: '⚙️', title: 'Ajustes', body: 'Conecte o WhatsApp, escolha como o assistente responde (econômico ou completo) e ligue os módulos que quer usar.' },
  ], steps: [
    { emoji: '📱', title: 'Conectar o WhatsApp', to: '/app/configuracoes', check: { table: 'whatsapp_identities', col: 'user_id', not: ['verified_at', 'null'] } },
  ] } },
  { prefix: '/pro', end: true, guide: { key: 'pro', title: 'Área do profissional', emoji: '💼', lesson: [
    { emoji: '💼', title: 'Seu consultório no app', body: 'Implante clientes, acompanhe o que eles liberarem, escreva prontuário e organize sua agenda e cobranças.' },
    { emoji: '🚀', title: 'Comece pelo "Implantar cliente"', body: 'Um passo a passo guiado que cria o acesso, conecta o WhatsApp do cliente e pede as autorizações.' },
  ], steps: [
    { emoji: '🪪', title: 'Preencher o perfil público', to: '/pro/perfil', check: { table: 'professional_profiles', col: 'user_id' } },
    { emoji: '🚀', title: 'Implantar o primeiro cliente', to: '/pro/implantar', check: { table: 'professional_client_links', col: 'professional_id' } },
    { emoji: '📅', title: 'Marcar uma consulta', to: '/pro/agenda', check: own('pro_appointments') },
    { emoji: '📝', title: 'Escrever no prontuário', to: '/pro/clientes', check: own('clinical_notes') },
  ] } },
  { prefix: '/pro/implantar', guide: { key: 'pro_implantar', title: 'Implantar cliente', emoji: '🚀', lesson: [
    { emoji: '🚀', title: 'Do zero ao funcionando', body: 'Siga as etapas na ordem: dados do cliente, link de acesso, WhatsApp, autorizações e o primeiro registro. Cada etapa mostra se já deu certo.' },
  ], steps: [
    { emoji: '👤', title: 'Implantar o primeiro cliente', to: '/pro/implantar', check: { table: 'professional_client_links', col: 'professional_id' } },
  ] } },
  { prefix: '/pro/clientes', guide: { key: 'pro_clientes', title: 'Clientes', emoji: '👥', lesson: [
    { emoji: '👥', title: 'Seus clientes', body: 'Abra um cliente para ver os módulos que ele liberou (só leitura) e o botão Prontuário, que abre ao lado para você escrever enquanto consulta.' },
    { emoji: '📝', title: 'Modelos prontos', body: 'No prontuário, toque em SOAP, Anamnese, Evolução e outros para começar com a estrutura pronta.' },
  ], steps: [
    { emoji: '📝', title: 'Escrever a primeira anotação no prontuário', to: '/pro/clientes', check: own('clinical_notes') },
  ] } },
  { prefix: '/pro/agenda', guide: { key: 'pro_agenda', title: 'Agenda profissional', emoji: '📅', lesson: [
    { emoji: '📅', title: 'Consultas', body: 'Marque consultas presenciais ou por vídeo. Do compromisso você abre o prontuário daquele atendimento.' },
  ], steps: [
    { emoji: '➕', title: 'Marcar a primeira consulta', to: '/pro/agenda', check: own('pro_appointments') },
  ] } },
  { prefix: '/pro/financeiro', guide: { key: 'pro_fin', title: 'Financeiro do consultório', emoji: '💳', lesson: [
    { emoji: '💳', title: 'Cobranças', body: 'Defina seus valores e acompanhe o que cada cliente pagou ou deve.' },
  ], steps: [
    { emoji: '💲', title: 'Definir seus valores', to: '/pro/financeiro', check: own('pro_billing_settings') },
  ] } },
]

function guideFor(path: string, aba: string | null): Guide | null {
  const g = baseGuide(path)
  const t = g && aba ? g.tabs?.[aba] : undefined
  if (!g || !t) return g
  return { ...g, key: `${g.key}.${aba}`, title: `${g.title} · ${t.title}`, emoji: t.emoji ?? g.emoji, lesson: t.lesson, steps: t.steps ?? g.steps }
}

function baseGuide(path: string): Guide | null {
  let best: { prefix: string; guide: Guide } | null = null
  for (const g of GUIDES) {
    const hit = g.end ? path === g.prefix || path === `${g.prefix}/` : path === g.prefix || path.startsWith(`${g.prefix}/`)
    if (hit && (!best || g.prefix.length > best.prefix.length)) best = g
  }
  return best?.guide ?? null
}

/** Aba "Passo a passo" sempre visível no canto de cada menu: mostra o que falta e repete a aula. */
export function GuideTab() {
  const { session } = useAuth()
  const loc = useLocation()
  const nav = useNavigate()
  const g = useGame()
  const aba = new URLSearchParams(loc.search).get('aba')
  const guide = useMemo(() => guideFor(loc.pathname, aba), [loc.pathname, aba])
  const [open, setOpen] = useState(false)
  const [lesson, setLesson] = useState(false)
  const [done, setDone] = useState<boolean[] | null>(null)
  const uid = session?.user.id

  const load = useCallback(async () => {
    if (!guide || !uid) return
    const res = await Promise.all(guide.steps.map(async (s) => {
      if (s.local === 'installed') return isInstalled()
      if (!s.check) return false
      let q = supabase.from(s.check.table).select('*', { count: 'exact', head: true }).eq(s.check.col ?? 'owner_id', uid)
      if (s.check.eq) q = q.eq(s.check.eq[0], s.check.eq[1])
      if (s.check.not) q = q.not(s.check.not[0], 'is', null)
      const { count } = await q
      return (count ?? 0) > 0
    }))
    setDone(res)
  }, [guide, uid])
  useEffect(() => { setDone(null); setOpen(false); setLesson(false) }, [guide])
  useEffect(() => { if (open) void load() }, [open, load])

  // Primeira visita a um menu: a aula abre sozinha uma vez.
  useEffect(() => {
    if (guide && g?.status && !guide.key.includes('.') && !g.status.tours.includes(`guia.${guide.key}`) && guide.key !== 'financas_guia') setLesson(true)
  }, [guide, g?.status])

  if (!guide || !uid) return null
  const total = guide.steps.length
  const ok = done ? done.filter(Boolean).length : 0
  function closeLesson() { setLesson(false); if (guide && !g?.status?.tours.includes(`guia.${guide.key}`)) void g?.tourSeen(`guia.${guide.key}`) }

  return (
    <>
      <button onClick={() => setOpen(true)} aria-label="Missões da Mandys"
        className="fixed right-0 top-1/2 z-30 hidden -translate-y-1/2 items-center gap-1.5 rounded-l-2xl border-2 border-r-0 border-ink bg-sun px-2 py-3 text-xs font-bold text-ink shadow-[-2px_2px_0_0_var(--color-ink)] [writing-mode:vertical-rl] lg:flex">
        <ListChecks className="size-4 rotate-90" /> Missões
      </button>
      <button onClick={() => setOpen(true)} aria-label="Missões da Mandys"
        className="fixed bottom-20 left-3 z-30 flex items-center gap-1 rounded-full border-2 border-ink bg-sun px-3 py-1.5 text-xs font-bold text-ink shadow-[2px_2px_0_0_var(--color-ink)] lg:hidden">
        <ListChecks className="size-4" /> Missões
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/30" onClick={() => setOpen(false)}>
          <aside className="flex h-full w-full max-w-sm flex-col border-l-2 border-ink bg-white p-4 dark:bg-[#1b1533]" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center gap-2">
              <span className="text-3xl">{guide.emoji}</span>
              <div className="min-w-0 flex-1"><div className="font-display text-lg font-bold">Missões da Mandys</div><div className="text-xs text-stone-500">{guide.title}</div></div>
              <button className="btn-ghost !p-1.5" onClick={() => setOpen(false)} aria-label="Fechar"><X className="size-5" /></button>
            </div>
            {total > 0 && (
              <div className="mb-3">
                <div className="mb-1 flex justify-between text-xs font-bold"><span>Seu progresso</span><span>{done ? `${ok}/${total}` : '…'}</span></div>
                <div className="h-3 overflow-hidden rounded-full border-2 border-ink bg-white"><div className="h-full bg-asaas-500 transition-all" style={{ width: `${total ? (ok / total) * 100 : 0}%` }} /></div>
              </div>
            )}
            <ul className="flex-1 space-y-1.5 overflow-y-auto">
              {guide.steps.map((s, i) => {
                const d = !!done?.[i]
                return (
                  <li key={s.title} className={`flex items-center gap-2 rounded-2xl border-2 px-2.5 py-2 text-sm ${d ? 'border-lime bg-lime/15' : 'border-stone-200 dark:border-stone-700'}`}>
                    <span className="text-xl">{s.emoji}</span>
                    <span className={`min-w-0 flex-1 ${d ? 'text-stone-500 line-through decoration-2' : 'font-semibold'}`}>{i + 1}. {s.title}</span>
                    {d ? <CheckCircle2 className="size-5 shrink-0 text-emerald-600" /> : s.to && (
                      <button className="btn-primary shrink-0 !px-2.5 !py-1 text-xs" onClick={() => { setOpen(false); nav(s.to!) }}>{s.label ?? 'Fazer'}</button>
                    )}
                  </li>
                )
              })}
              {total === 0 && <li className="text-sm text-stone-500">Nada para configurar aqui. Veja a explicação abaixo quando quiser.</li>}
              {total > 0 && done && ok === total && <li className="pt-1 text-sm font-bold text-emerald-700">🏁 Tudo feito neste menu!</li>}
            </ul>
            <div className="mt-3 grid gap-2">
              <button className="btn-outline justify-center" onClick={() => { setOpen(false); setLesson(true) }}><GraduationCap className="size-4" /> Ver a explicação de novo</button>
              {guide.key === 'financas_guia' && <button className="btn-ghost justify-center text-xs" onClick={() => { setOpen(false); nav('/app/financas'); setTimeout(() => document.querySelector('[data-tour="fin-journey"]')?.scrollIntoView({ behavior: 'smooth' }), 300) }}><RotateCcw className="size-3.5" /> Abrir a jornada completa das Finanças</button>}
            </div>
          </aside>
        </div>
      )}
      {lesson && <Tour steps={guide.lesson} onClose={closeLesson} />}
    </>
  )
}
