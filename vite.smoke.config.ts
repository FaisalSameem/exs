import { defineConfig } from 'vite';

/** Bundles the jsdom smoke test into one Node file (see run-node.mjs). */
export default defineConfig({
  logLevel: 'warn',
  build: {
    ssr: 'scripts/smoke.tsx',
    outDir: '.smoke',
    emptyOutDir: true,
    target: 'node22',
    minify: false,
    sourcemap: false,
  },
  ssr: {
    external: ['jsdom'],
    noExternal: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'],
  },
});
