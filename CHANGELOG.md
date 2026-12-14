# Changelog

## 0.5.0 — Portal "Mente Social"
- Nova página `portal/`: cérebro 3D procedural feito de fibras (three.js), com sete regiões ligadas às sete áreas do jogo, painéis Sinapses, Sinal e Leitura, régua de rumo e linha-guia até a região em foco.
- Jornada de sete dias: uma pergunta, um gesto e uma nota à noite por dia; cada envio voa para dentro do cérebro e acende a região. Notas livres por região, anel de progresso e fechamento com convite para jogar.
- Girar, inclinar, aproximar e entrar no cérebro (mouse, toque e teclado), tema escuro e claro, abertura em duas palavras, layout próprio para celular (em pé e deitado).
- Cuidados: apagar e recomeçar pedem confirmação em dois passos (duplo clique não apaga), um toque duplo lento não aciona o botão que aparece debaixo do dedo, recomeçar a jornada guarda as notas livres, várias abas abertas não sobrescrevem respostas, botão "Pausar movimento", foco do teclado preservado, setas nas abas, avisos para leitores de tela e contraste revisado nos dois temas.
- Dentro do cérebro os rótulos das regiões não se sobrepõem nem ficam meio escondidos sob os painéis: quem não cabe mostra menos (sem as notas, ou só o ponto) e volta quando há espaço, sem piscar com o cérebro girando.
- Lógica do portal coberta por testes (`tests/portal`); `npm run build` passa a gerar também `dist/portal/index.html`.

## 0.4.0 — M4: Espelho, Escalas e Distritos
- Templo do Espelho: Família, Escola, Trabalho e Estado ensinam verbos de socialização; a Ágora usa todos (indivíduo × sujeito, Aristóteles, alteridade).
- Torre das Escalas: Cristal de Escala (X alterna RUA/micro e MAPA/macro), três andares com quadro de análise de duas colunas, chefe duplo (O Míope só é vulnerável no mapa; o Gigante Cego, na rua) e Prova de classificação de situações novas.
- Distritos: Mesa da Cidade com os cinco distritos do livro + centro; fichas (renda, casa, transporte, trabalho, plano de saúde), onda de 6 semanas com 2 ações do SUS por semana (testes, leitos, vacinação), contrafactual "e se não houvesse SUS" e Relatório que só aceita causas presentes nos dados.
- Páginas do Caderno: sujeito, Aristóteles, alteridade, micro-macro, SUS (17 no total).
- Motor: portas disparam só ao entrar (quem chega segurando a seta não volta), rótulo de interação não cobre o jogador, caixa de escolhas se alarga, `debug:skipDialogue` aceita lista de escolhas.
- Pólis: Torre ao norte da praça, Mesa da Cidade na praia; falas novas da Profª Clara.

## 0.3.0 — M3: Castelo das Luzes
- Salão Escuro (Chama da Razão × Dogma), Sala do Trono (Três Chaves e decretos arbitrários; O espírito das leis), Torre dos Três Estados, Fábrica de Alfinetes (divisão do trabalho e pedágios), O Absolutista e a Sala dos Três Sábios (portas de 1776 e 1789).
- Páginas do Caderno: Iluminismo, Montesquieu, Comte, Smith (12 páginas no total).
- Pólis: estrada do oeste aberta; falas novas da Profª Clara.

## 0.2.0 — M2: Duas Aldeias
- Encruzilhada, Aldeia das Semelhanças, Cidade das Engrenagens, Vila Nova, Corredor das Normas, Sala do Conflito, A Anomia (chefe) e Prova com Durkheim e Simmel.
- Item Engrenagem (anel de dependências, muros-norma), luz coletiva/individual, névoa viva.
- Páginas do Caderno: fato social, consciência coletiva e individual, solidariedade mecânica e orgânica, conflito.
- Pólis: estrada do leste aberta; falas novas da Profª Clara.

## 0.1.0 — M1: motor, Ilha e Templo da Lente
- Motor: salas em ASCII, NPCs com patrulha/rota, portas por flag, diálogos com escolhas, Caderno, Resumão, save em localStorage, controles de toque.
- Ilha do Eremita (tutorial) e Templo da Lente (4 salas, O Culpador, Prova do Mills).
