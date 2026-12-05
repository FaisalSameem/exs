import { defineConfig } from 'vite';

/**
 * Bundles the assertion suite into one Node file. Vite resolves the app's
 * bundler-style extensionless imports at build time, which is why this doesn't
 * go through plain `tsc` (TypeScript 7 removed the CommonJS `node10` resolver).
 */
export default defineConfig({
  logLevel: 'warn',
  build: {
    ssr: 'scripts/selftest.ts',
    outDir: '.selftest',
    emptyOutDir: true,
    target: 'node22',
    minify: false,
    sourcemap: false,
  },
});
