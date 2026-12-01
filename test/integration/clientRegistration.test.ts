import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/db';
import { DuplicateError, ValidationError } from '../../src/errors';
import { registerClient } from '../../src/services/registerClient';
import { truncateAll } from '../helpers/factories';

const valid = (overrides: Record<string, unknown> = {}) => ({
  clientName: 'Ivan',
  lastName: 'Petrenko',
  email: 'ivan@example.com',
  phone: '+380501234567',
  address: { street: 'Shevchenka 12', country: 'Ukraine', city: 'Kyiv', postalCode: '01001' },
  ...overrides,
});

beforeEach(truncateAll);
afterAll(() => prisma.$disconnect());

describe('registerClient (сценарій створення)', () => {
  it('створює клієнта, адресу та запис довідника міст в одній операції', async () => {
    const client = await registerClient(valid());

    expect(client.email).toBe('ivan@example.com');
    expect(client.deleted_at).toBeNull();
    expect(client.created_at).toBeInstanceOf(Date);
    expect(client.address).toHaveLength(1);
    expect(client.address[0].postal_location.city).toBe('Kyiv');

    expect(await prisma.client.count()).toBe(1);
    expect(await prisma.address.count()).toBe(1);
    expect(await prisma.postal_location.count()).toBe(1);
  });

  it('нормалізує email (обрізає пробіли, нижній регістр)', async () => {
    const client = await registerClient(valid({ email: '  IVAN@Example.COM ' }));
    expect(client.email).toBe('ivan@example.com');
  });

  it('використовує наявний запис postal_location для того самого індексу (3НФ)', async () => {
    await registerClient(valid());
    await registerClient(valid({ email: 'olga@example.com', lastName: 'Shevchenko' }));

    expect(await prisma.postal_location.count()).toBe(1);
    expect(await prisma.address.count()).toBe(2);
  });

  it('відхиляє місто, що не збігається з містом для цього поштового індексу', async () => {
    await registerClient(valid());
    const wrongCity = valid({
      email: 'other@example.com',
      address: { street: 'Franko 3', country: 'Ukraine', city: 'Lviv', postalCode: '01001' },
    });

    await expect(registerClient(wrongCity)).rejects.toBeInstanceOf(ValidationError);
    expect(await prisma.client.count()).toBe(1);
  });

  it('дублікат email: помилка DuplicateError і повний відкат транзакції', async () => {
    await registerClient(valid());

    // новий поштовий індекс: postal_location буде створено ДО перевірки email,
    // тому після відкату його не має бути в базі
    const duplicate = valid({
      address: { street: 'Franko 3', country: 'Ukraine', city: 'Lviv', postalCode: '79000' },
    });
    await expect(registerClient(duplicate)).rejects.toBeInstanceOf(DuplicateError);

    expect(await prisma.client.count()).toBe(1);
    expect(await prisma.address.count()).toBe(1);
    expect(await prisma.postal_location.count()).toBe(1);
  });

  it('некоректний email: ValidationError, у БД нічого не з\'являється', async () => {
    await expect(registerClient(valid({ email: 'not-an-email' }))).rejects.toBeInstanceOf(ValidationError);
    expect(await prisma.client.count()).toBe(0);
    expect(await prisma.postal_location.count()).toBe(0);
  });

  it('відсутня адреса: ValidationError', async () => {
    await expect(registerClient(valid({ address: undefined }))).rejects.toBeInstanceOf(ValidationError);
  });
});
