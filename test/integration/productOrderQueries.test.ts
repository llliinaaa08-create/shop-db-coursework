import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/db';
import { ValidationError } from '../../src/errors';
import { listOrdersByStatus } from '../../src/repositories/orderRepository';
import { listProducts } from '../../src/repositories/productRepository';
import {
  createCategory,
  createClientWithAddress,
  createOrderDirect,
  createProduct,
  truncateAll,
} from '../helpers/factories';

beforeEach(truncateAll);
afterAll(() => prisma.$disconnect());

describe('listProducts (простий SELECT: фільтри, сортування, пагінація)', () => {
  async function catalog() {
    const computers = await createCategory('Computers');
    const accessories = await createCategory('Accessories');
    const laptop = await createProduct({ name: 'Laptop Pro', price: '50000.00', categoryId: computers.category_id });
    const phone = await createProduct({ name: 'Phone Max', price: '30000.00', categoryId: computers.category_id });
    const cable = await createProduct({ name: 'USB Cable', price: '100.00', categoryId: accessories.category_id });
    const mouse = await createProduct({
      name: 'Wireless Mouse',
      price: '500.00',
      quantity: 0,
      categoryId: accessories.category_id,
    });
    return { computers, accessories, laptop, phone, cable, mouse };
  }

  it('за замовчуванням сортує за ціною від дорогих до дешевих', async () => {
    const { laptop } = await catalog();
    const result = await listProducts();
    expect(result.total).toBe(4);
    expect(result.items[0].product_id).toBe(laptop.product_id);
    const prices = result.items.map((p) => Number(p.price));
    expect(prices).toEqual([...prices].sort((a, b) => b - a));
  });

  it('фільтрує за категорією', async () => {
    const { accessories } = await catalog();
    const result = await listProducts({ categoryId: accessories.category_id });
    expect(result.items.map((p) => p.product_name).sort()).toEqual(['USB Cable', 'Wireless Mouse']);
  });

  it('фільтрує за статусом наявності та діапазоном цін', async () => {
    await catalog();
    const soldOut = await listProducts({ stockStatus: 'out_of_stock' });
    expect(soldOut.items.map((p) => p.product_name)).toEqual(['Wireless Mouse']);

    const cheap = await listProducts({ minPrice: 100, maxPrice: 1000, sort: 'price_asc' });
    expect(cheap.items.map((p) => p.product_name)).toEqual(['USB Cable', 'Wireless Mouse']);
  });

  it('пошук не залежить від регістру', async () => {
    await catalog();
    const result = await listProducts({ search: 'LAPTOP' });
    expect(result.items.map((p) => p.product_name)).toEqual(['Laptop Pro']);
  });

  it('пагінація: total не залежить від сторінки', async () => {
    const { phone } = await catalog();
    const page2 = await listProducts({ page: 2, pageSize: 1 });
    expect(page2.total).toBe(4);
    expect(page2.items).toHaveLength(1);
    expect(page2.items[0].product_id).toBe(phone.product_id); // друга за ціною
  });

  it('відхиляє некоректні параметри', async () => {
    await expect(listProducts({ sort: 'random' })).rejects.toBeInstanceOf(ValidationError);
    await expect(listProducts({ minPrice: 10, maxPrice: 5 })).rejects.toBeInstanceOf(ValidationError);
    await expect(listProducts({ pageSize: 500 })).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('listOrdersByStatus (простий SELECT з JOIN)', () => {
  it('повертає замовлення потрібного статусу разом із клієнтом і містом', async () => {
    const ivan = await createClientWithAddress({ lastName: 'Petrenko', city: 'Kyiv', postalCode: '01001' });
    const olga = await createClientWithAddress({ lastName: 'Shevchenko', city: 'Lviv', postalCode: '79000' });
    const product = await createProduct({ price: '100.00' });
    const item = [{ productId: product.product_id, quantity: 1, unitPrice: 100 }];

    const older = await createOrderDirect({ addressId: ivan.address.address_id, status: 'confirmed', date: '2026-03-01', items: item });
    const newer = await createOrderDirect({ addressId: olga.address.address_id, status: 'confirmed', date: '2026-04-01', items: item });
    await createOrderDirect({ addressId: ivan.address.address_id, status: 'delivered', date: '2026-02-01', items: item });

    const rows = await listOrdersByStatus({ status: 'confirmed' });

    expect(rows.map((r) => r.order_id)).toEqual([newer.order_id, older.order_id]); // новіші першими
    expect(rows[0].client_full_name).toBe('Test Shevchenko');
    expect(rows[0].city).toBe('Lviv');
    expect(rows[1].city).toBe('Kyiv');
    expect(rows[0].status).toBe('confirmed');
    expect(rows[0].order_price).toBeCloseTo(100, 2);
  });

  it('обмежує кількість рядків і вимагає коректний статус', async () => {
    const { address } = await createClientWithAddress();
    const product = await createProduct();
    for (let i = 0; i < 3; i++) {
      await createOrderDirect({ addressId: address.address_id, items: [{ productId: product.product_id, quantity: 1, unitPrice: 100 }] });
    }
    expect(await listOrdersByStatus({ status: 'confirmed', pageSize: 2 })).toHaveLength(2);
    await expect(listOrdersByStatus({ status: 'nope' })).rejects.toBeInstanceOf(ValidationError);
    await expect(listOrdersByStatus({})).rejects.toBeInstanceOf(ValidationError);
  });
});
