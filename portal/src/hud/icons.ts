import { svg } from './dom';

const base = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'icon' };
const path = (d: string) => svg('path', { d });

export const icons = {
  arrowRight: () => svg('svg', base, path('M5 12h14'), path('M13 6l6 6-6 6')),
  arrowUp: () => svg('svg', base, path('M12 19V5'), path('M6 11l6-6 6 6')),
  check: () => svg('svg', base, path('M5 12.5l4.5 4.5L19 7.5')),
  close: () => svg('svg', base, path('M6 6l12 12'), path('M18 6L6 18')),
  sun: () => svg('svg', base, svg('circle', { cx: 12, cy: 12, r: 3.6 }), path('M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7')),
  moon: () => svg('svg', base, path('M20 14.2A8 8 0 0 1 9.8 4a8 8 0 1 0 10.2 10.2z')),
  /** Marca do portal: um pórtico (pólis) dentro de um círculo. */
  mark: () => svg('svg', { ...base, 'stroke-width': 1.9 }, path('M5 9.2L12 5l7 4.2'), path('M7.2 10.2v7M12 10.2v7M16.8 10.2v7'), path('M5 18.6h14')),
  journey: () => svg('svg', base, svg('circle', { cx: 12, cy: 12, r: 2.4 }), svg('circle', { cx: 12, cy: 12, r: 7.6, 'stroke-dasharray': '2.2 3.1' })),
  zoomIn: () => svg('svg', base, svg('circle', { cx: 11, cy: 11, r: 6 }), path('M20 20l-4.5-4.5M11 8.5v5M8.5 11h5')),
  zoomOut: () => svg('svg', base, svg('circle', { cx: 11, cy: 11, r: 6 }), path('M20 20l-4.5-4.5M8.5 11h5')),
};
