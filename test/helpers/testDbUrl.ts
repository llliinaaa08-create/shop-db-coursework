import 'dotenv/config';

/** Рядок підключення до ТЕСТОВОЇ бази. Робоча БД у тестах не використовується. */
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://shop:shop_password@localhost:5432/shop_test';
