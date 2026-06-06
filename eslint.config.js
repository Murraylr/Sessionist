import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

// Flat config. Pragmatic for a stub-heavy skeleton: type-aware linting is off
// (kept fast), unused vars are allowed when prefixed with `_` (stub params),
// and the valuable react-hooks rules are on.
export default tseslint.config(
  {
    // backend is C# (linted via .editorconfig / dotnet). The worker IS linted —
    // it's security-sensitive (Stripe + license minting) — but its deps/output
    // are not.
    ignores: [
      '.wxt/**',
      '.output/**',
      'node_modules/**',
      'worker/node_modules/**',
      'worker/.wrangler/**',
      'backend/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: {
      globals: { ...globals.browser, chrome: 'readonly' },
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-explicit-any': 'warn',
    },
  },
  {
    // Cloudflare Worker — service-worker globals, no React.
    files: ['worker/**/*.ts'],
    languageOptions: {
      globals: { ...globals.serviceworker },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // Tests + harness — browser + chrome + node globals, lenient unused-var rule.
    files: ['tests/**/*.{ts,tsx}', 'e2e/**/*.{ts,tsx}'],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node, chrome: 'readonly' },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
);
