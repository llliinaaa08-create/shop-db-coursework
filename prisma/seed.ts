// Заповнення БД тестовими даними з seed.sql
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const force = process.argv.includes('--force');
const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL не задано');
}

const sqlFile = path.join(path.dirname(fileURLToPath(import.meta.url)), 'seed.sql');
const client = new pg.Client({ connectionString });

await client.connect();
try {
  const { rows } = await client.query('SELECT COUNT(*)::int AS n FROM client');
  if (rows[0].n > 0 && !force) {
    console.log('БД вже містить дані — seed пропущено (npm run db:reseed перезапише їх).');
  } else {
    await client.query('BEGIN');
    if (force) {
      await client.query(
        `TRUNCATE TABLE product_price_history, review, shipment, payment, order_item, orders, product,
                        category, worker, carrier, address, postal_location, client RESTART IDENTITY CASCADE`,
      );
    }
    await client.query(readFileSync(sqlFile, 'utf8'));
    await client.query('COMMIT');
    console.log('Тестові дані завантажено.');
  }
} catch (error) {
  await client.query('ROLLBACK').catch(() => undefined);
  throw error;
} finally {
  await client.end();
}
