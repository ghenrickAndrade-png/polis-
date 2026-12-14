import { describe, expect, it } from 'vitest';
import { shownParts } from '../../portal/src/layout';

// As mesmas condições do style.css: o que some não desenha, não recebe toque nem fica com o foco.
describe('portal/layout: o que está à vista', () => {
  it('tela estreita: trilho e rodapé só aparecem sem cartão e sem nota', () => {
    expect(shownParts(true, 'none', false)).toEqual({ left: true, readout: true, gone: null });
    for (const view of ['gauge', 'journey', 'day', 'done', 'about']) {
      expect(shownParts(true, view, false)).toEqual({ left: false, readout: false, gone: 'rail-dock' });
    }
    expect(shownParts(true, 'none', true)).toEqual({ left: false, readout: false, gone: 'rail-dock' });
  });

  it('antes do primeiro cartão (sem data-view) conta como cartão aberto', () => {
    expect(shownParts(true, '', false).gone).toBe('rail-dock');
    expect(shownParts(false, '', false)).toEqual({ left: true, readout: true, gone: 'zoom' });
  });

  it('palco: a nota tira a coluna esquerda e a Leitura; a jornada e o "sobre" tiram a Leitura', () => {
    expect(shownParts(false, 'none', false)).toEqual({ left: true, readout: true, gone: null });
    expect(shownParts(false, 'none', true)).toEqual({ left: false, readout: false, gone: null });
    expect(shownParts(false, 'gauge', false)).toEqual({ left: true, readout: true, gone: 'zoom' });
    for (const view of ['journey', 'day', 'done', 'about']) {
      expect(shownParts(false, view, false)).toEqual({ left: true, readout: false, gone: 'zoom' });
    }
  });
});
