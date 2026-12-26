import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../../../node_modules/.vite/libs/web/demo/feature-import',
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    name: 'web-demo-feature-import',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['{src,tests}/**/*.{test,spec}.ts'],
    passWithNoTests: false,
    reporters: ['default'],
    coverage: {
      reportsDirectory: '../../../../coverage/libs/web/demo/feature-import',
      provider: 'v8' as const,
    },
  },
}));
