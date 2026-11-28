import { defineConfig } from 'vite';

// `base: './'` makes the build work from any folder or GitHub Pages sub-path.
export default defineConfig({
  base: './',
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
