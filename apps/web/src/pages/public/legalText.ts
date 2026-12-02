// Rascunho dos Termos de Uso e da Política de Privacidade.
// IMPORTANTE: texto-base para revisão por advogado antes do lançamento comercial.
// Os campos entre colchetes precisam ser preenchidos com os dados reais da empresa.

export const LEGAL_VERSION = 'Rascunho de 01/12/2026'
export const COMPANY = {
  name: '[RAZÃO SOCIAL DA EMPRESA]',
  cnpj: '[CNPJ]',
  address: '[ENDEREÇO COMPLETO]',
  email: '[E-MAIL DE CONTATO]',
  dpo: '[NOME DO ENCARREGADO DE DADOS]',
  dpoEmail: '[E-MAIL DO ENCARREGADO]',
}

export interface LegalSection { title: string; body: string[] }

const C = COMPANY

export const TERMS: LegalSection[] = [
  { title: 'Quem somos e o que é este documento', body: [
    `A Mandys, assistente pessoal ("Aplicativo") é oferecido por ${C.name}, CNPJ ${C.cnpj}, com sede em ${C.address} ("nós"). Estes Termos de Uso são o contrato entre você e nós. Ao criar a conta ou usar o Aplicativo, você declara que leu, entendeu e concorda com eles e com a Política de Privacidade.`,
    'Se não concordar com qualquer parte, não use o Aplicativo.',
  ] },
  { title: 'O que o Aplicativo faz', body: [
    'O Aplicativo é uma ferramenta de organização pessoal. Ele recebe registros feitos por você (pelo app ou pelo WhatsApp) e os organiza em módulos como agenda, finanças, saúde, nutrição, exercícios, ciclo, psicologia e memórias. Profissionais podem acompanhar clientes que os autorizarem.',
    'Parte do funcionamento usa inteligência artificial (IA) para entender mensagens, ler documentos (extratos, exames, receitas), estimar calorias, sugerir categorias, receitas e cardápios e fazer leituras de sonhos.',
  ] },
  { title: 'O Aplicativo NÃO é serviço de saúde, nutrição, psicologia, finanças ou contabilidade', body: [
    'Nada no Aplicativo é diagnóstico, prescrição, tratamento, orientação médica, nutricional, psicológica, jurídica, contábil, tributária, financeira ou de investimento. Sugestões, estimativas, cardápios, receitas, leituras de sonhos, metas e cálculos são apenas informativos e gerais.',
    'Antes de qualquer decisão sobre sua saúde, alimentação, atividade física, medicamentos, tratamento, dinheiro, impostos ou investimentos, consulte um profissional habilitado. Nunca deixe de procurar atendimento, nem atrase, por causa de algo que viu no Aplicativo.',
    'EM EMERGÊNCIA, ligue 192 (SAMU) ou procure o pronto-socorro. Se estiver em sofrimento emocional, o CVV atende de graça pelo 188, 24 horas. O Aplicativo não monitora seus registros e não aciona ajuda.',
  ] },
  { title: 'Riscos de usar o Aplicativo (leia com atenção)', body: [
    'IA pode errar. A leitura de documentos e mensagens, as estimativas de calorias e de gasto em exercícios, as categorias sugeridas, as receitas, os cardápios e as leituras de sonhos podem conter erros, omissões ou informações inadequadas para o seu caso. Confira sempre com o documento original e com um profissional.',
    'Dados podem estar incompletos ou desatualizados. Saldos, gráficos, resumos e históricos dependem do que você e terceiros (bancos, laboratórios, profissionais) informam. Erros de digitação, importações erradas ou documentos ilegíveis geram resultados errados.',
    'Serviços de terceiros podem falhar. O Aplicativo depende de internet, de provedores de nuvem, do WhatsApp (Meta), de provedores de IA e de meios de pagamento. Eles podem ficar fora do ar, mudar regras, cobrar valores ou atrasar mensagens. Lembretes e avisos podem não chegar.',
    'Nenhum sistema é 100% seguro. Usamos medidas de segurança, mas sempre existe risco de acesso indevido, vazamento ou perda de dados, inclusive por falha de terceiros ou por uso indevido da sua senha ou do seu celular.',
    'WhatsApp e celular. Mensagens no WhatsApp ficam também no seu celular e nos servidores da Meta, sob as regras dela. Quem tiver acesso ao seu celular pode ver suas conversas.',
    'Você deve manter cópia do que for importante. O Aplicativo não substitui prontuário, documentos fiscais, comprovantes, laudos nem a sua contabilidade.',
  ] },
  { title: 'Suas responsabilidades', body: [
    'Informar dados verdadeiros e mantê-los atualizados; guardar sua senha e seu celular com segurança e avisar-nos se suspeitar de uso indevido; conferir as informações antes de usá-las em qualquer decisão.',
    'Só registrar dados de outras pessoas (familiares, clientes, pacientes) quando tiver o direito e, quando necessário, a autorização delas.',
    'Não usar o Aplicativo para atividades ilegais, para enviar conteúdo ofensivo, para tentar invadir, copiar ou sobrecarregar o sistema, nem para revender o serviço sem autorização.',
    'Você é responsável pelas decisões que tomar com base no que vê no Aplicativo.',
  ] },
  { title: 'Profissionais (médicos, nutricionistas, psicólogos e outros)', body: [
    'O profissional usa o Aplicativo como ferramenta de apoio. Ele continua integralmente responsável pelo atendimento, pelos diagnósticos, condutas, prescrições, pelo conteúdo do prontuário e pelo cumprimento das normas do seu conselho de classe (incluindo regras de telessaúde, sigilo e guarda de prontuário).',
    'Em relação aos dados dos seus pacientes, o profissional é o controlador (quem decide o que fazer com os dados) e nós somos operadores (tratamos os dados por conta dele). O profissional deve obter as autorizações necessárias dos pacientes.',
    'O profissional deve exportar e guardar os prontuários pelo prazo exigido pelo seu conselho. Ao cancelar o plano, ele terá acesso de leitura e exportação por 90 dias; depois disso os dados poderão ser excluídos conforme a Política de Privacidade.',
    'O profissional se compromete a nos ressarcir por prejuízos, multas e condenações que sofrermos por atos ou omissões dele, inclusive pelo uso dos dados de pacientes sem base legal.',
  ] },
  { title: 'Planos, pagamento, renovação e cancelamento', body: [
    'Os preços, limites e módulos de cada plano estão na página de Preços e valem no momento da contratação. A assinatura é renovada automaticamente no mesmo ciclo (mensal ou anual) até você cancelar.',
    'Direito de arrependimento: você pode desistir em até 7 dias da contratação, pelo próprio Aplicativo, com devolução integral do que pagou (Código de Defesa do Consumidor, art. 49).',
    'Cancelamento: pode ser feito a qualquer momento em Configurações. O acesso continua até o fim do período já pago e não há nova cobrança. Seus dados continuam guardados pelo prazo da Política de Privacidade.',
    'Reajuste: se o preço do seu plano aumentar, avisamos com pelo menos 30 dias de antecedência, pelo Aplicativo e/ou e-mail. Se não concordar, cancele antes da data informada, sem custo. Reduções de preço valem imediatamente.',
    'Limites: cada plano tem limites mensais (por exemplo, mensagens ao assistente e leituras de documentos). Ao atingir o limite, o recurso fica pausado até o mês seguinte. Não cobramos nada além do plano sem o seu aceite.',
    'Atraso no pagamento: o acesso pode ser limitado. Para profissionais, a leitura e a exportação de prontuários já registrados não são bloqueadas por atraso.',
  ] },
  { title: 'Limitação de responsabilidade', body: [
    'Na máxima extensão permitida pela lei, o Aplicativo é oferecido "no estado em que se encontra" e "conforme disponível". Não garantimos que funcionará sem interrupções ou erros, nem que os resultados (inclusive os gerados por IA) serão exatos, completos ou adequados ao seu caso.',
    'Na máxima extensão permitida pela lei, não respondemos por: decisões tomadas por você ou por profissionais com base em informações do Aplicativo; danos indiretos, lucros cessantes ou perda de oportunidade; falhas de internet, do seu aparelho, do WhatsApp/Meta, de provedores de IA, de nuvem ou de pagamento; dados incorretos informados por você ou por terceiros; e uso indevido da sua conta por quem teve acesso à sua senha ou ao seu celular.',
    'Para clientes profissionais (pessoa jurídica ou autônomo que usa o Aplicativo na sua atividade), nossa responsabilidade total fica limitada ao valor pago por ele nos 12 meses anteriores ao fato.',
    'Nada nestes Termos afasta direitos que a lei garante e que não podem ser renunciados, especialmente os previstos no Código de Defesa do Consumidor e na Lei Geral de Proteção de Dados.',
  ] },
  { title: 'Conteúdo, propriedade e licença', body: [
    'Seus registros são seus. Você nos autoriza a tratá-los apenas para prestar o serviço, conforme a Política de Privacidade. O Aplicativo, sua marca, código e layout são nossos e não podem ser copiados.',
  ] },
  { title: 'Suspensão e encerramento', body: [
    'Podemos suspender ou encerrar contas que violem estes Termos, a lei ou que coloquem outras pessoas ou o sistema em risco, avisando quando possível. Podemos encerrar o serviço avisando com pelo menos 30 dias de antecedência, com prazo para você exportar seus dados e devolução proporcional do que estiver pago e não usado.',
  ] },
  { title: 'Mudanças nestes Termos', body: [
    'Podemos atualizar estes Termos. Mudanças relevantes serão avisadas no Aplicativo com antecedência. Se continuar usando depois da data indicada, você concorda com a nova versão; se não concordar, pode cancelar.',
  ] },
  { title: 'Lei e foro', body: [
    'Estes Termos seguem as leis do Brasil. Para consumidores, vale o foro do seu domicílio. Para clientes profissionais, fica eleito o foro de [CIDADE/UF].',
    `Dúvidas e reclamações: ${C.email}.`,
  ] },
]

export const PRIVACY: LegalSection[] = [
  { title: 'Quem cuida dos seus dados', body: [
    `${C.name}, CNPJ ${C.cnpj}, ${C.address}, é a controladora dos dados pessoais tratados no Aplicativo, exceto dos dados de pacientes registrados por profissionais, dos quais o profissional é o controlador e nós somos operadores.`,
    `Encarregado de dados (DPO): ${C.dpo} — ${C.dpoEmail}.`,
  ] },
  { title: 'Quais dados tratamos', body: [
    'Cadastro: nome, e-mail, telefone (WhatsApp), senha (guardada de forma cifrada), plano e histórico de pagamentos.',
    'O que você registra: compromissos, finanças (contas, extratos, patrimônio), memórias e anotações.',
    'Dados pessoais sensíveis de saúde: anamnese (data de nascimento, sexo, altura, peso, doenças próprias e na família, alergias, hábitos), exames, receitas, medicamentos, consultas, sintomas, alimentação, exercícios, ciclo menstrual, sonhos e registros emocionais, e prontuário feito por profissionais.',
    'Convicção religiosa (opcional, só se você escolher no Místico e autorizar): usada apenas para personalizar a frase do dia. Só você vê; não é compartilhada com profissionais nem com a administração, e você pode apagar a qualquer momento.',
    'Dados de uso: data e hora de acesso, endereço IP, tipo de aparelho e registros técnicos (logs), além da contagem de mensagens e de uso de IA, sem o conteúdo, para controle de custos e limites.',
  ] },
  { title: 'Para que usamos e com qual base legal', body: [
    'Prestar o serviço contratado e cumprir o contrato (LGPD, art. 7º, V): criar sua conta, organizar seus registros, enviar respostas no WhatsApp, cobrar o plano.',
    'Dados de saúde: somente com o seu consentimento específico e destacado (LGPD, art. 11, I), dado no cadastro e que pode ser retirado a qualquer momento; ou, no caso de profissionais de saúde, para tutela da saúde (art. 11, II, "f").',
    'Cumprir obrigações legais (art. 7º, II): emitir notas fiscais e guardar registros de acesso por 6 meses (Marco Civil da Internet, art. 15).',
    'Segurança e prevenção a fraudes, e melhoria do serviço com dados agregados e sem identificação (legítimo interesse, art. 7º, IX), nunca com dados de saúde.',
    'Não vendemos seus dados. Não usamos seus dados para publicidade de terceiros. Não usamos seus registros para treinar modelos de IA.',
  ] },
  { title: 'Com quem compartilhamos', body: [
    'Com profissionais que VOCÊ autorizar, módulo por módulo. Você pode retirar a autorização quando quiser no Aplicativo. A administração do Aplicativo não tem acesso ao conteúdo clínico.',
    'Com fornecedores que operam o serviço por nossa conta, sob contrato e só para isso: hospedagem e banco de dados (Supabase), site (Vercel), inteligência artificial (Anthropic — os textos e documentos enviados para leitura são processados para gerar a resposta), WhatsApp (Meta) e meio de pagamento (ex.: Asaas).',
    'Alguns desses fornecedores ficam ou processam dados fora do Brasil (por exemplo, nos Estados Unidos). Nesses casos, a transferência internacional é feita para cumprir o contrato com você e com garantias contratuais de proteção, conforme a LGPD (art. 33).',
    'Com autoridades, quando a lei ou uma ordem judicial exigir.',
  ] },
  { title: 'Por quanto tempo guardamos', body: [
    'Enquanto sua conta existir. Depois do cancelamento, guardamos seus dados por até 90 dias para você poder voltar ou exportar; em seguida, são excluídos ou anonimizados, exceto o que a lei mandar guardar (como dados fiscais por 5 anos e registros de acesso por 6 meses).',
    'Prontuários feitos por profissionais seguem o prazo das normas do conselho e da lei (por exemplo, 20 anos para prontuário médico), sob responsabilidade do profissional controlador.',
  ] },
  { title: 'Seus direitos (LGPD, art. 18)', body: [
    'Você pode pedir: confirmação de que tratamos seus dados; acesso e cópia; correção; anonimização, bloqueio ou eliminação do que for desnecessário; portabilidade; informação sobre com quem compartilhamos; retirada do consentimento (sabendo que, sem ele, os módulos de saúde deixam de funcionar); e revisão de decisões automatizadas.',
    `Faça o pedido pelo e-mail ${C.dpoEmail}. Respondemos em até 15 dias. Você também pode reclamar à Autoridade Nacional de Proteção de Dados (ANPD).`,
  ] },
  { title: 'Segurança', body: [
    'Usamos conexão cifrada, senhas cifradas, controle de acesso por pessoa (cada um só vê o que é seu ou o que foi autorizado), registros de auditoria e chaves secretas fora do aplicativo. Mesmo assim, nenhum sistema é totalmente seguro.',
    'Se houver um incidente de segurança que possa trazer risco ou dano relevante, avisaremos você e a ANPD nos prazos da lei.',
  ] },
  { title: 'Menores de idade', body: [
    'O Aplicativo é para maiores de 18 anos. Dados de crianças e adolescentes só podem ser registrados pelos pais ou responsáveis, ou por profissional de saúde no atendimento, no melhor interesse deles.',
  ] },
  { title: 'Cookies e armazenamento no aparelho', body: [
    'Usamos apenas o armazenamento necessário para manter você conectado e lembrar preferências (como tema e avisos já vistos). Não usamos cookies de publicidade.',
    'Para o app funcionar sem internet, uma cópia dos últimos dados que você abriu fica guardada no próprio aparelho, assim como os registros feitos sem conexão até serem enviados. Essa cópia é apagada quando você sai da conta ou quando outra pessoa entra no mesmo aparelho. Não use o app em aparelhos de terceiros sem sair da conta ao terminar.',
  ] },
  { title: 'Mudanças nesta Política', body: [
    'Podemos atualizar esta Política. Mudanças relevantes serão avisadas no Aplicativo antes de valer.',
  ] },
]
