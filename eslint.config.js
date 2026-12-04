// @ts-check
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/', '.wrangler/', 'node_modules/', 'coverage/', 'src/sw.template.js'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': ['warn', { fixStyle: 'inline-type-imports' }],
      'prefer-const': 'error',
      eqeqeq: ['error', 'smart'],
      'no-console': 'off',
      // Input sanitizers intentionally strip control characters.
      'no-control-regex': 'off',
      'no-useless-assignment': 'warn',
    },
  },
  { files: ['src/client/**', 'public/**'], languageOptions: { globals: globals.browser } },
  { files: ['scripts/**', 'test/**', '*.config.*'], languageOptions: { globals: globals.node } },
  prettier,
);
