import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

// Vitest config for the extension's unit + integration tests.
// E2E (Playwright) lives separately under e2e/ and runs via `npm run test:e2e`.
export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.{ts,tsx}'],
    exclude: ['e2e/**', 'node_modules/**', '.output/**', '.wxt/**'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}', 'worker/src/**/*.ts'],
      exclude: ['src/entrypoints/**/main.tsx', 'src/entrypoints/**/*.html', '**/*.d.ts'],
      reporter: ['text-summary', 'html'],
    },
  },
});
