// ESLint de los servicios Node (core, assistant, notifications) y scripts de operación.
// La web (apps/frontend) y el móvil (apps/mobile) mantienen su propia configuración.
// eslint-plugin-security detecta patrones peligrosos: eval, child_process con entrada variable,
// RegExp no literales (ReDoS), acceso a fs con rutas variables, comparaciones de secretos sin
// tiempo constante, Buffer sin inicializar, etc.
import js from '@eslint/js';
import security from 'eslint-plugin-security';
import globals from 'globals';

export default [
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      '**/uploads/**',
      '.local/**',
      'apps/frontend/**',
      'apps/mobile/**',
      'apps/analytics/**',
      'apps/events/**',
      // Copia histórica del cliente; no es código activo (ver docs/historico/auditoria-cumplimiento-oficial.md).
      'apps/backend/Frontend/**',
      'docs/**',
    ],
  },
  js.configs.recommended,
  security.configs.recommended,
  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: { ...globals.node },
    },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      // Seguridad: lo que indica una vulnerabilidad real se trata como error.
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'security/detect-eval-with-expression': 'error',
      'security/detect-child-process': 'error',
      'security/detect-non-literal-require': 'error',
      'security/detect-non-literal-regexp': 'error',
      'security/detect-unsafe-regex': 'error',
      'security/detect-buffer-noassert': 'error',
      'security/detect-new-buffer': 'error',
      'security/detect-pseudoRandomBytes': 'error',
      'security/detect-disable-mustache-escape': 'error',
      'security/detect-no-csrf-before-method-override': 'error',
      'security/detect-bidi-characters': 'error',
      'security/detect-possible-timing-attacks': 'error',
      'security/detect-non-literal-fs-filename': 'error',
      // Alto índice de falsos positivos (cualquier obj[clave]); se revisa en code review, no en CI.
      'security/detect-object-injection': 'off',
    },
  },
  {
    // Scripts de operación (setup, validaciones, empaquetado): se ejecutan localmente por el operador,
    // con rutas derivadas de la raíz del repositorio y sin entrada de usuarios finales. No se despliegan.
    files: ['scripts/**/*.{js,mjs,cjs}', 'apps/*/scripts/**/*.{js,mjs,cjs}'],
    rules: {
      'security/detect-non-literal-fs-filename': 'off',
      'security/detect-non-literal-regexp': 'off',
      'security/detect-non-literal-require': 'off',
    },
  },
  {
    // Pruebas: se permiten rutas de fixtures y helpers de test; las reglas de ejecución siguen activas.
    files: ['**/tests/**/*.{js,mjs}', '**/*.test.{js,mjs}'],
    rules: {
      'security/detect-non-literal-fs-filename': 'off',
      'security/detect-non-literal-regexp': 'off',
      'security/detect-possible-timing-attacks': 'off',
    },
  },
];
