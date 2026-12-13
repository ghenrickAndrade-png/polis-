import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Portal "Mente Social": página separada do jogo, também empacotada num único HTML (dist/portal/index.html).
export default defineConfig({
  root: 'portal',
  base: './',
  plugins: [viteSingleFile()],
  build: {
    outDir: '../dist/portal',
    emptyOutDir: true,
    target: 'es2022',
    assetsInlineLimit: 100_000_000,
    chunkSizeWarningLimit: 5000,
  },
});
