/** Доменні помилки. Кожна має HTTP-статус, щоб API міг віддати коректну відповідь. */
export class AppError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status: number,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

/** Некоректні вхідні дані (не пройшла валідація до звернення до БД). */
export class ValidationError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, 'VALIDATION_ERROR', 400, details);
  }
}

export class NotFoundError extends AppError {
  constructor(message: string) {
    super(message, 'NOT_FOUND', 404);
  }
}

/** Порушення унікального обмеження (наприклад, email уже зайнятий). */
export class DuplicateError extends AppError {
  constructor(message: string) {
    super(message, 'DUPLICATE', 409);
  }
}

/** Недостатньо товару на складі. details містить перелік дефіцитних позицій. */
export class InsufficientStockError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, 'INSUFFICIENT_STOCK', 409, details);
  }
}

export class InvalidTransitionError extends AppError {
  constructor(from: string, to: string) {
    super(`Перехід статусу ${from} -> ${to} недопустимий`, 'INVALID_TRANSITION', 409);
  }
}

/** Запис змінено паралельною транзакцією (оптимістичне блокування). */
export class ConcurrentModificationError extends AppError {
  constructor(message: string) {
    super(message, 'CONCURRENT_MODIFICATION', 409);
  }
}

/** Бізнес-конфлікт: операція неможлива в поточному стані даних. */
export class ConflictError extends AppError {
  constructor(message: string) {
    super(message, 'CONFLICT', 409);
  }
}
