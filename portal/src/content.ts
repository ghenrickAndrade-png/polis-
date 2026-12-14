/**
 * TODO o texto do portal mora aqui: marca, rótulos dos painéis e os sete dias.
 * Para adaptar o portal a outro tema, basta editar este arquivo.
 */
import { REGION } from './brain/contract';

export interface DayContent {
  day: number;
  /** índice da região do cérebro (ver REGION em brain/contract.ts) */
  region: number;
  /** nome curto da região, mostrado no rótulo e nos painéis */
  label: string;
  /** área do jogo Pólis que treina a mesma ideia */
  area: string;
  concepts: string[];
  title: string;
  question: string;
  context: string;
  placeholder: string;
  move: string;
  tonight: string;
  tonightPlaceholder: string;
  inGame: string;
  noteHint: string;
}

/** Endereço público do jogo (GitHub Pages). */
const PUBLIC_GAME_URL = 'https://ghenrickandrade-png.github.io/polis-/';

/**
 * Endereço do jogo. No site publicado o portal fica em /portal/, então "../" é o jogo;
 * fora disso (Artifact, arquivo local) usa o endereço público. `VITE_GAME_URL` força outro valor no build.
 */
export const GAME_URL: string = (() => {
  const forced = import.meta.env.VITE_GAME_URL as string | undefined;
  if (forced) return forced;
  try {
    if (/^https?:$/.test(location.protocol) && /\/portal\/(index\.html)?$/.test(location.pathname)) return '../';
  } catch {
    /* sem `location` (testes) */
  }
  return PUBLIC_GAME_URL;
})();

export const BRAND = {
  name: 'Pólis',
  title: 'Mente Social',
  subtitle: 'Portal do jogo Pólis · Sociologia',
  introWords: ['ESTRANHE', 'O FAMILIAR'] as [string, string],
  pageTitle: 'Pólis · Mente Social',
};

export const UI = {
  synapses: { title: 'Sinapses', firing: (n: number) => `${n} disparando`, stats: ['Hoje', 'Na semana', 'Regiões acesas'] as [string, string, string] },
  signal: { title: 'Sinal', stats: ['Dias feitos', 'Por dia', 'Último pulso'] as [string, string, string], now: 'agora', idle: 'Mente' },
  readout: { title: 'Leitura', turn: 'Giro', tilt: 'Inclinação', zoom: 'Zoom', lights: 'Luzes', signals: 'Sinais', top: 'Região líder', none: 'nenhuma' },
  lastPulseNone: 'nenhum',
  compass: 'Rumo do cérebro em graus',
  gauge: { title: 'Feitos nesta jornada', of: (n: number) => `de ${n}`, resume: (d: number) => `Continuar no dia ${d}`, start: 'Começar o dia um', done: 'Ver o fechamento' },
  journey: {
    eyebrow: 'Sete dias',
    notStarted: 'Não começou',
    running: (n: number) => `${n} de 7 feitos`,
    heading: 'Sete dias para estranhar o familiar.',
    body: 'Cada dia traz uma pergunta e um gesto. A pergunta você responde aqui. O gesto você faz lá fora. Sem ele, a resposta é só texto.',
    cta: 'Começar o dia um',
  },
  day: {
    of: (d: number) => `Dia ${d} de 7`,
    tabs: ['Pergunta', 'Gesto', 'À noite'] as [string, string, string],
    sendAnswer: 'Enviar resposta',
    updateAnswer: 'Reenviar resposta',
    moveDone: 'Fiz o gesto',
    moveDoneAgain: 'Gesto feito',
    sendTonight: 'Guardar a noite',
    updateTonight: 'Guardar de novo',
    sent: 'Enviado ao cérebro',
    answerFirst: 'Responda à pergunta para liberar este passo.',
    inGame: 'No jogo',
    play: 'Jogar Pólis',
    next: (d: number) => `Ir para o dia ${d}`,
    finish: 'Fechar a jornada',
    locked: (d: number) => `O dia ${d} abre quando você responder à pergunta do dia anterior.`,
    stepper: 'Dias da jornada',
    dayButton: (d: number, state: string) => `Dia ${d}${state ? `, ${state}` : ''}`,
    stateDone: 'respondido',
    stateLocked: 'bloqueado',
    stateCurrent: 'aberto',
  },
  note: { eyebrow: (label: string) => `Nova nota para: ${label}`, placeholder: 'Escreva e envie para dentro do cérebro.', send: 'Enviar nota' },
  done: {
    heading: 'Sete regiões acesas.',
    body: 'Você olhou para sete coisas que pareciam naturais e perguntou de onde vêm. O jogo continua esse treino, sala por sala.',
    play: 'Jogar Pólis',
    again: 'Recomeçar a jornada',
    confirm: 'Apagar respostas e recomeçar',
  },
  /** `theme` nomeia o tema que a chave liga (o estado vai em aria-pressed) */
  topbar: { home: 'Visão geral', theme: 'Tema claro', journey: 'Abrir a jornada de sete dias' },
  close: 'Fechar',
  /** botão que desarma um "apagar" antes da confirmação */
  cancel: 'Cancelar',
  /** avisos lidos por leitores de tela depois de cada envio (região invisível) */
  live: {
    answer: (d: number, label: string) => `Resposta do dia ${d} enviada ao cérebro, região ${label}.`,
    move: (d: number) => `Gesto do dia ${d} registrado.`,
    tonight: (d: number) => `Noite do dia ${d} guardada.`,
    unlocked: (d: number) => `Dia ${d} liberado.`,
    complete: 'Os sete dias foram respondidos.',
    note: (label: string) => `Nota enviada ao cérebro, região ${label}.`,
    restarted: 'Jornada recomeçada. Suas notas continuam guardadas.',
    erased: 'Tudo foi apagado.',
  },
  footer: {
    privacy: 'Tudo o que você escreve fica guardado só neste navegador.',
    play: 'Jogar Pólis',
    about: 'Sobre',
    reset: 'Apagar tudo',
    resetConfirm: 'Apagar mesmo?',
    zoomIn: 'Entrar no cérebro',
    zoomOut: 'Sair do cérebro',
    /** chave que para o giro do cérebro e a animação dos painéis (curtos nas telas estreitas) */
    pause: 'Pausar movimento',
    resume: 'Retomar movimento',
    pauseShort: 'Pausar',
    resumeShort: 'Retomar',
  },
  about: {
    heading: 'O que é este portal',
    body: 'Mente Social acompanha o jogo Pólis, que ensina a introdução à Sociologia do 2º ano do ensino médio. Cada região do cérebro corresponde a uma área do jogo. A cada dia, por sete dias, você responde a uma pergunta, faz um gesto e anota algo à noite.',
    hint: 'Arraste o cérebro para girar, use a rolagem ou a pinça para aproximar e toque numa região para mandar uma nota. No teclado, as setas giram o cérebro, + e − aproximam, Tab passa pelas regiões e Enter abre a nota.',
  },
  canvasAlt: 'Cérebro tridimensional feito de fibras de luz. Sete regiões acendem em vermelho conforme você avança nos sete dias.',
  /** o cérebro recebe as setas e o + e −: para leitores de tela, é uma aplicação com este nome de papel */
  canvasRole: 'cérebro interativo',
  canvasKeys: 'Setas giram, + e − aproximam, Tab percorre as regiões, Enter abre uma nota.',
  noWebgl: 'Este aparelho não conseguiu desenhar o cérebro em 3D. A jornada de sete dias funciona normalmente.',
};

export const DAYS: DayContent[] = [
  {
    day: 1, region: REGION.LIMBIC, label: 'Convívio', area: 'Ilha do Eremita', concepts: ['Sociabilidade e razão'],
    title: 'Ninguém se faz sozinho',
    question: 'Pense em algo que você sabe fazer bem. Quem estava por perto quando você aprendeu?',
    context: 'Pensar, falar, aprender e criar são capacidades que só se desenvolvem na convivência. Até o que parece mais seu foi construído com outras pessoas.',
    placeholder: 'Escreva sua resposta.',
    move: 'Hoje, peça ajuda a alguém em uma coisa pequena que você costuma resolver sozinho. Repare no que muda na conversa.',
    tonight: 'Antes de dormir, anote um momento de hoje em que você quis se isolar e um em que quis estar com gente.',
    tonightPlaceholder: 'Dois momentos de hoje.',
    inGame: 'Na Ilha do Eremita você aprende o verbo Cooperar e constrói com a Lia a jangada que quem chega depois encontra pronta.',
    noteHint: 'Algo que você aprendeu com alguém.',
  },
  {
    day: 2, region: REGION.OCCIPITAL, label: 'Lente', area: 'Templo da Lente', concepts: ['Imaginação sociológica', 'Desnaturalizar'],
    title: 'O que é só seu quase nunca é só seu',
    question: 'Qual problema de ontem pareceu só seu? Quantas pessoas da sua idade devem viver o mesmo?',
    context: 'Imaginação sociológica é ligar a vida pessoal à sociedade e à história. O que parece um problema particular costuma ser vivido por milhares de pessoas e ter causas sociais.',
    placeholder: 'Escreva sua resposta.',
    move: 'Escolha uma reclamação que você ouvir hoje. Pense: isso acontece só com essa pessoa? Conte quantas pessoas que você conhece passam pelo mesmo.',
    tonight: 'Anote uma coisa que hoje você viu como "sempre foi assim" e imagine um lugar ou uma época em que era diferente.',
    tonightPlaceholder: 'O que sempre foi assim.',
    inGame: 'No Templo da Lente você usa a Lente de Mills para puxar fios entre problemas privados e questões públicas.',
    noteHint: 'Um problema privado que é público.',
  },
  {
    day: 3, region: REGION.CENTRAL, label: 'Norma', area: 'Duas Aldeias', concepts: ['Fato social (Durkheim)', 'Consciência coletiva e individual'],
    title: 'A regra que ninguém escreveu',
    question: 'Qual regra você seguiu ontem sem ninguém mandar? O que aconteceria se você não seguisse?',
    context: 'Para Durkheim, fatos sociais são maneiras de agir, pensar e sentir que existem fora de nós e nos pressionam. A língua, a moda e os costumes já estavam aqui quando você chegou. O que o grupo acredita e sente em comum é a consciência coletiva.',
    placeholder: 'Escreva sua resposta.',
    move: 'Hoje, quebre de leve um costume sem prejudicar nem constranger ninguém: sente em outro lugar, cumprimente de outro jeito. Observe as reações.',
    tonight: 'Anote quem reagiu ao seu gesto e como. Se ninguém reagiu, anote o que você sentiu ao fazer. Essa pressão é a coercitividade de que Durkheim fala.',
    tonightPlaceholder: 'Quem reagiu e como.',
    inGame: 'Nas Duas Aldeias você esbarra nos muros invisíveis das normas e monta o anel de quem depende de quem.',
    noteHint: 'Uma regra invisível que você notou.',
  },
  {
    day: 4, region: REGION.FRONTAL, label: 'Razão', area: 'Castelo das Luzes', concepts: ['Iluminismo'],
    title: '"Porque sim" não é resposta',
    question: 'Em que você acredita só porque sempre ouviu? Que prova faria você mudar de ideia?',
    context: 'O Iluminismo colocou a razão e a ciência no lugar da tradição e do "porque sempre foi assim". Dessa atitude de pedir provas também nasce a Sociologia.',
    placeholder: 'Escreva sua resposta.',
    move: 'Quando ouvir hoje uma afirmação dita com muita certeza, pergunte com calma: como a gente sabe disso? Escute a resposta até o fim.',
    tonight: 'Anote uma opinião sua que ficou mais firme ou mais fraca hoje, e o que fez isso acontecer.',
    tonightPlaceholder: 'Uma opinião que mudou de peso.',
    inGame: 'No Castelo das Luzes você leva a Chama da Razão a seis tochas e separa os poderes com as três chaves da Ala de Montesquieu.',
    noteHint: 'Uma certeza que você quer testar.',
  },
  {
    day: 5, region: REGION.TEMPORAL, label: 'Espelho', area: 'Templo do Espelho', concepts: ['Indivíduo e sujeito', 'Alteridade'],
    title: 'Você aprendeu a ser você',
    question: 'Que jeito seu de falar ou de agir veio da família, da escola ou dos amigos? De quem você pegou?',
    context: 'Família, escola, trabalho e Estado ensinam como viver em grupo. A identidade não nasce pronta: é construída na convivência e muda com as fases da vida.',
    placeholder: 'Escreva sua resposta.',
    move: 'Hoje, converse com alguém bem diferente de você e descubra uma coisa que essa pessoa aprendeu num lugar em que você nunca esteve.',
    tonight: 'Anote uma coisa que você faz de um jeito em casa e de outro na escola. Qual dos dois é você?',
    tonightPlaceholder: 'Em casa e na escola.',
    inGame: 'No Templo do Espelho cada instituição ensina um verbo da socialização, e você usa todos na Ágora.',
    noteHint: 'Algo seu que veio de outra pessoa.',
  },
  {
    day: 6, region: REGION.PARIETAL, label: 'Escala', area: 'Torre das Escalas', concepts: ['Microssociologia e macrossociologia'],
    title: 'A rua e o mapa contam a mesma história',
    question: 'Escolha uma cena de ontem. O que ela mostra de perto, entre as pessoas, e o que mostra de longe, na sociedade?',
    context: 'A microssociologia olha as interações do dia a dia. A macrossociologia olha as grandes estruturas. Um fato só se explica quando as duas escalas se encontram.',
    placeholder: 'Escreva sua resposta.',
    move: 'No caminho de hoje, conte quantas pessoas trabalham para você chegar aonde vai: motorista, porteiro, quem limpou a rua. De perto, você vê cada uma. De longe, pense no que organiza o dia delas: horário, salário, lei.',
    tonight: 'Anote um produto que você usou hoje e até onde você consegue seguir o caminho que ele fez até a sua mão.',
    tonightPlaceholder: 'O caminho de um produto.',
    inGame: 'Na Torre das Escalas o Cristal alterna entre a RUA, onde as pessoas falam, e o MAPA, onde os fluxos aparecem.',
    noteHint: 'Uma cena vista de perto e de longe.',
  },
  {
    day: 7, region: REGION.CEREBELLUM, label: 'Cidade', area: 'Distritos', concepts: ['SUS, desigualdade e pandemia'],
    title: 'O endereço pesa',
    question: 'O que no seu bairro facilita ou dificulta cuidar da saúde? Seria igual em outro bairro da sua cidade?',
    context: 'A mesma doença pesa diferente em cada bairro. Renda, moradia e transporte mudam o risco, e o SUS existe para que o cuidado não dependa da renda nem do endereço.',
    placeholder: 'Escreva sua resposta.',
    move: 'Descubra hoje qual é o posto de saúde do SUS mais perto da sua casa e quanto tempo leva para chegar lá a pé. Vale olhar no mapa ou perguntar em casa.',
    tonight: 'Anote uma desigualdade que você viu hoje e que antes era só paisagem.',
    tonightPlaceholder: 'Uma desigualdade que ficou visível.',
    inGame: 'Nos Distritos, na Mesa da Cidade, você distribui ações do SUS numa onda de covid de seis semanas e fecha o Relatório de causas.',
    noteHint: 'Algo do seu bairro que pesa.',
  },
];

/** Rótulo curto de cada região, na ordem dos índices do cérebro. */
export const REGION_LABELS: string[] = (() => {
  const out = new Array<string>(7).fill('');
  for (const d of DAYS) out[d.region] = d.label;
  return out;
})();

export const dayByNumber = (n: number): DayContent | undefined => DAYS.find((d) => d.day === n);
export const dayByRegion = (r: number): DayContent | undefined => DAYS.find((d) => d.region === r);
