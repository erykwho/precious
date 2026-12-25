import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: ['**/dist/**', '**/node_modules/**', 'coverage/**', '.agents/**', 'teamwork_tmp/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['packages/core/**/*.ts'],
    languageOptions: {
      globals: {
        ...globals.es2022,
      },
    },
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'window', message: 'INV-ARCH-01: packages/core cannot access window.' },
        { name: 'document', message: 'INV-ARCH-01: packages/core cannot access document.' },
        { name: 'localStorage', message: 'INV-ARCH-01: packages/core cannot access localStorage.' },
      ],
      'no-restricted-properties': [
        'error',
        {
          object: 'Math',
          property: 'random',
          message: 'INV-ARCH-02: Use the deterministic seeded PRNG instead of Math.random().',
        },
        {
          object: 'Date',
          property: 'now',
          message: 'INV-ARCH-01: Use injected dt / GameClock instead of Date.now() in packages/core.',
        },
      ],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.es2022,
      },
    },
  },
  prettier,
);
