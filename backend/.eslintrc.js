module.exports = {
  root: true,
  parser: '@typescript-eslint/parser',
  parserOptions: { ecmaVersion: 2022, sourceType: 'module' },
  env: { node: true, jest: true, es2022: true },
  plugins: ['@typescript-eslint', 'prettier'],
  extends: ['eslint:recommended', 'plugin:@typescript-eslint/recommended', 'prettier'],
  ignorePatterns: ['.eslintrc.js', 'jest.config.js', 'dist/**', 'coverage/**', 'node_modules/**'],
  rules: {
    'prettier/prettier': 'warn',
    'no-console': 'warn',
  },
};
