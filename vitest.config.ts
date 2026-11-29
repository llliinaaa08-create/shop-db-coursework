import 'dotenv/config';
import { defineConfig } from 'vitest/config';

const testDbUrl =
  process.env.TEST_DATABASE_URL ?? 'postgresql://shop:shop_password@localhost:5432/shop_test';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['test/helpers/globalSetup.ts'],
    
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    
    env: { DATABASE_URL: testDbUrl, TEST_DATABASE_URL: testDbUrl },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/index.ts', 'src/demo.ts', 'src/api/**', 'src/db.ts'],
      reporter: ['text', 'html'],
    },
  },
});
