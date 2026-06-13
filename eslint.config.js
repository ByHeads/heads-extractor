// Flat config — applies to all workspace packages from the repo root.
// Run `pnpm lint` (or `pnpm lint --fix`) to apply.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

export default [
  {
    ignores: [
      '**/dist/**',
      '**/out/**',
      '**/release/**',
      '**/node_modules/**',
      '**/*.d.ts',
      'apps/desktop/build/**',
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommended,

  // Node / Electron main + preload + Node tools
  {
    files: [
      'apps/desktop/src/main/**/*.ts',
      'apps/desktop/src/preload/**/*.ts',
      'apps/desktop/electron.vite.config.ts',
      'packages/*/src/**/*.ts',
      'scripts/**/*.{js,mjs}',
    ],
    languageOptions: {
      globals: { ...globals.node },
    },
  },

  // React renderer
  {
    files: ['apps/desktop/src/renderer/**/*.{ts,tsx}'],
    plugins: { react, 'react-hooks': reactHooks },
    languageOptions: {
      globals: { ...globals.browser },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    settings: { react: { version: '18.3' } },
    rules: {
      ...react.configs.recommended.rules,
      ...reactHooks.configs.recommended.rules,
      'react/react-in-jsx-scope': 'off',
      'react/prop-types': 'off',
      // Fetch-on-mount is a fundamental pattern; the v7 rule treats every
      // setState inside an effect (including async loaders) as an error.
      // Revisit when we adopt a data-fetching layer that hoists state out.
      'react-hooks/set-state-in-effect': 'off',
    },
  },

  // Tests
  {
    files: ['**/*.test.ts', '**/*.test.tsx'],
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },

  // Workspace-wide rule tweaks
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-non-null-assertion': 'off',
      'no-empty': ['warn', { allowEmptyCatch: true }],
    },
  },

  // Must come last so it disables formatting rules from the rules above.
  prettier,
];
