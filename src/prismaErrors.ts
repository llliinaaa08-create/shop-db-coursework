import { Prisma } from '../generated/prisma/client';
import { AppError, DuplicateError, NotFoundError, ValidationError } from './errors';

/**
 * Перетворює помилки Prisma / PostgreSQL на доменні помилки з зрозумілими повідомленнями.
 * Невідомі помилки повертаються як є.
 */
export function mapPrismaError(error: unknown): unknown {
  if (error instanceof AppError) return error;

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    switch (error.code) {
      case 'P2002':
        return new DuplicateError('Запис із такими унікальними значеннями вже існує');
      case 'P2003':
        return new ValidationError("Порушено зовнішній ключ: пов'язаного запису не існує або він використовується");
      case 'P2025':
        return new NotFoundError('Запис не знайдено');
    }
  }

  // 23514 = check_violation у PostgreSQL
  const message = error instanceof Error ? error.message : '';
  if (/23514/.test(message) || /check constraint/i.test(message)) {
    return new ValidationError('Дані порушують CHECK-обмеження бази даних');
  }

  return error;
}
