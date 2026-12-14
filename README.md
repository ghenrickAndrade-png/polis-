# Pólis

**Jogar online:** https://ghenrickandrade-png.github.io/polis-/ · código: https://github.com/ghenrickAndrade-png/polis-

Jogo 2D top-down (estilo *Zelda*) que ensina o capítulo de introdução à Sociologia do 2º ano do ensino médio (págs. 12–51 do livro). Cada conceito vira um item ou uma mecânica; o Caderno do jogo usa o vocabulário do livro.

## Rodar

Publicar uma versão nova no GitHub Pages: `npm run build`, copie `dist/index.html` para a branch `gh-pages` (com `.nojekyll`) e dê push — o Pages republica sozinho.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # lógica dos puzzles + validação do conteúdo
npm run build      # dist/index.html (arquivo único, 1,3 MB)
node tools/artifact.cjs   # dist/polis.html — fragmento para publicar como Artifact
npm run shots      # screenshots automáticos com Chromium headless (QA visual)
```

Controles: setas/WASD mover · **Z**/Enter interagir ou atacar · **X** liga o item da área (Lente, Engrenagem, Cristal) · **C** Caderno · **Esc** pausa. No celular aparecem joystick e botões.

## O que está jogável

| Área | Conceitos | Item / mecânica |
| --- | --- | --- |
| Ilha do Eremita (tutorial) | sociabilidade e razão, identidade construída na convivência, tendência a se associar/isolar | verbo **Cooperar**, jangada que fica para quem chega depois |
| Templo da Lente (4 salas + chefe + Prova) | imaginação sociológica, esfera particular × pública, desnaturalizar, redes sociais | **Lente de Mills**: fios entre problemas privados e questões públicas |
| Duas Aldeias (6 salas + Anomia + Prova) | fato social, consciência coletiva × individual, solidariedade mecânica × orgânica, conflito (Durkheim × Simmel) | **Engrenagem**: anel de dependências, muros-norma invisíveis |
| Castelo das Luzes (salão + 3 alas + Absolutista + Prova) | Iluminismo; Montesquieu; Comte e positivismo; Adam Smith; 1776, 1789, Inconfidência | **Chama da Razão**, **Três Chaves**, Torre dos Três Estados, Fábrica de Alfinetes |
| Templo do Espelho (salão + 4 instituições + Ágora) | indivíduo × sujeito; animal político (Aristóteles); família, escola, trabalho, Estado; alteridade | **Verbos da socialização** aprendidos em cada instituição e usados na Ágora |
| Torre das Escalas (base + 3 andares + chefe duplo + Prova) | microssociologia × macrossociologia; ação social, controle social, relações de produção, coesão social; turismo e globalização | **Cristal de Escala**: na RUA as pessoas falam, no MAPA os fluxos aparecem; o quadro só fecha com um fato de cada escala |
| Distritos (Mesa da Cidade) | SUS (Constituição de 1988), desigualdade e pandemia nos distritos de São Paulo | simulação: fichas dos distritos, onda de 6 semanas, ações do SUS, "e se não houvesse SUS", Relatório de causas |

Em obras: Praça final com O Senso Comum (ver `docs/DESIGN.md`).

## Portal "Mente Social"

`portal/` é uma página separada do jogo: um cérebro 3D feito de fibras de luz, cercado por painéis (Sinapses, Sinal, Leitura). Cada uma das sete regiões do cérebro corresponde a uma área do jogo. Em sete dias a pessoa responde uma pergunta, faz um gesto e anota algo à noite; cada envio "voa" para dentro do cérebro e acende a região em vermelho. Também dá para tocar numa região e mandar uma nota livre, girar, aproximar e entrar no cérebro, e trocar entre tema escuro e claro. As respostas ficam só no `localStorage` do navegador.

```bash
npm run dev:portal     # http://localhost:5173
npm run build:portal   # dist/portal/index.html (arquivo único)
npm run shots:portal   # screenshots do portal em shots/portal/ (precisa do build)
```

`npm run build` gera o jogo e o portal. No site publicado o portal fica em `/portal/` (no GitHub Pages: copie `dist/portal/index.html` para `portal/index.html` na branch `gh-pages`).

- **Trocar textos ou tema do portal:** tudo está em `portal/src/content.ts` (marca, rótulos dos painéis e os sete dias).
- **Cérebro:** `portal/src/brain/` gera as fibras por código (sem modelo 3D nem arquivos externos) e desenha com three.js; `contract.ts` é a interface que o resto do portal usa.
- **Lógica pura e testada:** `portal/src/state.ts` (jornada, notas), `stats.ts` (números dos painéis), `storage.ts` (gravação entre abas), `layout.ts` (arranjo da tela), `gesture.ts` (toque × arrasto) e `labelLayout.ts` (quanto de cada rótulo aparece dentro do cérebro), com testes em `tests/portal/`.

## Estrutura

```
src/
  config.ts            constantes e paleta
  content/             TUDO que é texto e dado do jogo (salas, diálogos, conceitos, dados dos puzzles)
  logic/               lógica pura dos puzzles, sem Phaser, coberta por testes
  engine/              texturas procedurais, Player, Npc, estado/save, input, sons
  scenes/              Boot, Title, Room (sala genérica), UI (HUD, diálogo, Caderno, toque)
  puzzles/             controladores de sala: ligam a lógica aos objetos da cena
portal/                portal "Mente Social": cérebro 3D + jornada de sete dias (página separada)
tests/                 vitest (lógica + validação de conteúdo; tests/portal para o portal)
tools/                 shots.cjs (QA visual headless), artifact.cjs, cenários de teste
docs/                  DESIGN.md, CONTENT.md, DECISIONS.md
```

## Modo de depuração

`?room=<id>&spawn=<nome>&items=lens,gear,crystal&flags=a,b&pages=imaginacao&name=Noa&look=hero&god=1&touch=1`

Entra direto numa sala com itens, flags e páginas do Caderno. `window.__polis` expõe `state`, `bus` e `game` para scripts; `bus.emit('debug:tp', x, y, 'up')` teleporta o jogador e `bus.emit('debug:skipDialogue', 0)` avança um diálogo (escolhendo a opção 0; uma lista como `[1, 0, 2]` escolhe opção a opção).
