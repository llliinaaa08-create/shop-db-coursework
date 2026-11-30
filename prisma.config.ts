import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// Дефолтний URL дозволяє запускати prisma generate без .env
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: process.env.DATABASE_URL ?? 'postgresql://shop:shop_password@localhost:5432/shop',
  },
});
