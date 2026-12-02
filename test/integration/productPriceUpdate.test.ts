import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/db';
import { NotFoundError, ValidationError } from '../../src/errors';
import { changeProductPrice } from '../../src/services/changeProductPrice';
import { createProduct, createWorker, truncateAll } from '../helpers/factories';

beforeEach(truncateAll);
afterAll(() => prisma.$disconnect());

describe('changeProductPrice (сценарій оновлення з історією)', () => {
  it('змінює ціну й записує рядок в історію цін', async () => {
    const product = await createProduct({ price: '1000.00' });
    const manager = await createWorker('manager');

    const { product: updated, history } = await changeProductPrice({
      productId: product.product_id,
      newPrice: 1200.5,
      workerId: manager.worker_id,
    });

    expect(Number(updated.price)).toBe(1200.5);
    expect(Number(history.old_price)).toBe(1000);
    expect(Number(history.new_price)).toBe(1200.5);
    expect(history.changed_by).toBe(manager.worker_id);
    expect(history.changed_at).toBeInstanceOf(Date);
  });

  it('однакова ціна: ValidationError, історія не змінюється', async () => {
    const product = await createProduct({ price: '1000.00' });

    await expect(changeProductPrice({ productId: product.product_id, newPrice: '1000.00' })).rejects.toBeInstanceOf(
      ValidationError,
    );
    expect(await prisma.product_price_history.count()).toBe(0);
  });

  it.each([0, -5, 'abc', 10.999])('некоректна ціна %s: ValidationError, ціна не змінюється', async (bad) => {
    const product = await createProduct({ price: '1000.00' });

    await expect(changeProductPrice({ productId: product.product_id, newPrice: bad })).rejects.toBeInstanceOf(
      ValidationError,
    );
    const unchanged = await prisma.product.findUniqueOrThrow({ where: { product_id: product.product_id } });
    expect(Number(unchanged.price)).toBe(1000);
  });

  it('неіснуючий товар: NotFoundError', async () => {
    await expect(changeProductPrice({ productId: 999_999, newPrice: 10 })).rejects.toBeInstanceOf(NotFoundError);
  });

  it('змінювати ціну можуть лише manager або admin', async () => {
    const product = await createProduct({ price: '1000.00' });
    const courier = await createWorker('courier');

    await expect(
      changeProductPrice({ productId: product.product_id, newPrice: 900, workerId: courier.worker_id }),
    ).rejects.toBeInstanceOf(ValidationError);

    const unchanged = await prisma.product.findUniqueOrThrow({ where: { product_id: product.product_id } });
    expect(Number(unchanged.price)).toBe(1000);
    expect(await prisma.product_price_history.count()).toBe(0);
  });

  it('паралельні зміни виконуються по черзі: ланцюжок історії не розривається (FOR UPDATE)', async () => {
    const product = await createProduct({ price: '1000.00' });

    await Promise.all([
      changeProductPrice({ productId: product.product_id, newPrice: 1100 }),
      changeProductPrice({ productId: product.product_id, newPrice: 1200 }),
    ]);

    const history = await prisma.product_price_history.findMany({ orderBy: { history_id: 'asc' } });
    expect(history).toHaveLength(2);
    expect(Number(history[0].old_price)).toBe(1000);
    // old_price другої зміни завжди дорівнює new_price першої
    expect(Number(history[1].old_price)).toBe(Number(history[0].new_price));

    const final = await prisma.product.findUniqueOrThrow({ where: { product_id: product.product_id } });
    expect(Number(final.price)).toBe(Number(history[1].new_price));
  });
});

describe('обмеження БД для цін', () => {
  it('CHECK: ціна товару має бути більшою за нуль', async () => {
    const product = await createProduct();
    await expect(
      prisma.product.update({ where: { product_id: product.product_id }, data: { price: '0' } }),
    ).rejects.toThrow();
  });

  it('CHECK: в історії старе й нове значення мають відрізнятися', async () => {
    const product = await createProduct();
    await expect(
      prisma.product_price_history.create({
        data: { product_id: product.product_id, old_price: '100.00', new_price: '100.00' },
      }),
    ).rejects.toThrow();
  });
});
