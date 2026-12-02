import { Prisma } from '../../generated/prisma/client';
import { inTransaction } from '../db';
import { NotFoundError, ValidationError } from '../errors';
import { centsToDecimalString } from '../pricing';
import { parseId, parsePriceToCents } from '../validators';
import { assertWorkerRole } from './shared';

export interface ChangePriceInput {
  productId: unknown;
  newPrice: unknown;
  workerId?: unknown;
}

/**
 * СЦЕНАРІЙ ОНОВЛЕННЯ: зміна ціни товару з веденням історії цін.
 *
 * Песимістичне блокування: SELECT ... FOR UPDATE блокує рядок товару до кінця транзакції,
 * тому дві паралельні зміни ціни виконуються по черзі, а в історії old_price
 * наступної зміни завжди дорівнює new_price попередньої.
 */
export async function changeProductPrice(input: ChangePriceInput) {
  const productId = parseId(input.productId, 'productId');
  const newCents = parsePriceToCents(input.newPrice, 'price');
  const workerId =
    input.workerId === undefined || input.workerId === null ? null : parseId(input.workerId, 'workerId');

  return inTransaction(async (tx) => {
    const rows = await tx.$queryRaw<{ price_cents: number }[]>(Prisma.sql`
      SELECT (price * 100)::float8 AS price_cents
      FROM product
      WHERE product_id = ${productId}
      FOR UPDATE
    `);
    if (rows.length === 0) {
      throw new NotFoundError(`Товар ${productId} не знайдено`);
    }

    const oldCents = Math.round(rows[0].price_cents);
    if (oldCents === newCents) {
      throw new ValidationError('Нова ціна збігається з поточною');
    }
    if (workerId !== null) {
      await assertWorkerRole(tx, workerId, ['manager', 'admin']);
    }

    const product = await tx.product.update({
      where: { product_id: productId },
      data: { price: centsToDecimalString(newCents) },
    });
    const history = await tx.product_price_history.create({
      data: {
        product_id: productId,
        old_price: centsToDecimalString(oldCents),
        new_price: centsToDecimalString(newCents),
        changed_by: workerId,
      },
    });

    return { product, history };
  });
}
