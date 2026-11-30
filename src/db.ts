import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import type { Prisma } from '../generated/prisma/client';
import { mapPrismaError } from './prismaErrors';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL не задано. Створіть файл .env на основі .env.example');
}

export const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

export type Tx = Prisma.TransactionClient;

/**
 * Виконує callback в одній транзакції. Якщо callback кидає помилку — виконується ROLLBACK,
 * а помилка Prisma перетворюється на доменну помилку.
 */
export async function inTransaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  try {
    return await prisma.$transaction(work, { maxWait: 10_000, timeout: 20_000 });
  } catch (error) {
    throw mapPrismaError(error);
  }
}
