import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../src/errors';
import {
  optionalDate,
  parseId,
  parseNonNegativeNumber,
  parsePriceToCents,
  validateCreateOrderInput,
  validateEmail,
  validatePagination,
  validatePhone,
  validateRegisterClientInput,
} from '../../src/validators';

describe('parseId', () => {
  it('приймає додатні цілі числа та числові рядки', () => {
    expect(parseId(5)).toBe(5);
    expect(parseId('42')).toBe(42);
  });
  it.each([0, -1, 1.5, 'abc', '', null, undefined, {}])('відхиляє %s', (value) => {
    expect(() => parseId(value)).toThrow(ValidationError);
  });
});

describe('validateEmail', () => {
  it('нормалізує регістр і пробіли', () => {
    expect(validateEmail('  Ivan@Example.COM ')).toBe('ivan@example.com');
  });
  it.each(['', 'plain', 'a@b', '@example.com', 'a b@example.com', 'a@@example.com'])('відхиляє "%s"', (value) => {
    expect(() => validateEmail(value)).toThrow(ValidationError);
  });
  it('відхиляє email довший за 255 символів', () => {
    expect(() => validateEmail(`${'a'.repeat(250)}@x.com`)).toThrow(ValidationError);
  });
});

describe('validatePhone', () => {
  it('телефон необов\'язковий', () => {
    expect(validatePhone(undefined)).toBeNull();
    expect(validatePhone('')).toBeNull();
  });
  it('приймає міжнародний формат', () => {
    expect(validatePhone('+380501234567')).toBe('+380501234567');
  });
  it.each(['12345', '+38-050-123', 'phone', '+3805012345678901234567'])('відхиляє "%s"', (value) => {
    expect(() => validatePhone(value)).toThrow(ValidationError);
  });
});

describe('parsePriceToCents', () => {
  it.each([
    [100, 10_000],
    ['1200.50', 120_050],
    [0.01, 1],
    ['99999999.99', 9_999_999_999],
  ])('%s -> %i копійок', (value, cents) => {
    expect(parsePriceToCents(value)).toBe(cents);
  });
  it.each([0, -5, '0.00', 'abc', 10.999, '1e3', null, undefined, '100000000'])('відхиляє %s', (value) => {
    expect(() => parsePriceToCents(value)).toThrow(ValidationError);
  });
});

describe('validatePagination', () => {
  it('має розумні значення за замовчуванням', () => {
    expect(validatePagination()).toEqual({ page: 1, pageSize: 20, offset: 0 });
  });
  it('рахує зміщення', () => {
    expect(validatePagination({ page: '3', pageSize: '10' })).toEqual({ page: 3, pageSize: 10, offset: 20 });
  });
  it('обмежує pageSize', () => {
    expect(() => validatePagination({ pageSize: 101 })).toThrow(ValidationError);
  });
  it('відхиляє page = 0', () => {
    expect(() => validatePagination({ page: 0 })).toThrow(ValidationError);
  });
});

describe('допоміжні парсери', () => {
  it('parseNonNegativeNumber: значення за замовчуванням, рядки, помилки', () => {
    expect(parseNonNegativeNumber(undefined, 'x', 7)).toBe(7);
    expect(parseNonNegativeNumber('12.5', 'x', 0)).toBe(12.5);
    expect(() => parseNonNegativeNumber(-1, 'x', 0)).toThrow(ValidationError);
    expect(() => parseNonNegativeNumber('abc', 'x', 0)).toThrow(ValidationError);
  });
  it('optionalDate: розбирає ISO-дату та відхиляє сміття', () => {
    expect(optionalDate(undefined, 'd')).toBeUndefined();
    expect(optionalDate('2026-06-01', 'd')?.getUTCFullYear()).toBe(2026);
    expect(() => optionalDate('not a date', 'd')).toThrow(ValidationError);
  });
});

describe('validateRegisterClientInput', () => {
  const valid = {
    clientName: ' Ivan ',
    lastName: 'Petrenko',
    email: 'Ivan@example.com',
    phone: '+380501234567',
    address: { street: 'Shevchenka 12', country: 'Ukraine', city: 'Kyiv', postalCode: '01001' },
  };

  it('повертає нормалізовані дані', () => {
    const result = validateRegisterClientInput(valid);
    expect(result.clientName).toBe('Ivan');
    expect(result.email).toBe('ivan@example.com');
    expect(result.address.postalCode).toBe('01001');
  });
  it('відхиляє тіло без адреси', () => {
    expect(() => validateRegisterClientInput({ ...valid, address: undefined })).toThrow(ValidationError);
  });
  it('відхиляє занадто довге ім\'я (> 32 символів)', () => {
    expect(() => validateRegisterClientInput({ ...valid, clientName: 'x'.repeat(33) })).toThrow(ValidationError);
  });
  it('відхиляє не-об\'єкт', () => {
    expect(() => validateRegisterClientInput('text')).toThrow(ValidationError);
    expect(() => validateRegisterClientInput(null)).toThrow(ValidationError);
  });
});

describe('validateCreateOrderInput', () => {
  const valid = {
    clientId: 1,
    addressId: 2,
    paymentMethod: 'by_card',
    items: [
      { productId: 10, quantity: 2 },
      { productId: 11, quantity: 1 },
    ],
  };

  it('застосовує значення за замовчуванням (знижка 0, менеджера немає)', () => {
    const result = validateCreateOrderInput(valid);
    expect(result.discount).toBe(0);
    expect(result.workerId).toBeNull();
    expect(result.items).toHaveLength(2);
  });
  it('відхиляє порожній список позицій', () => {
    expect(() => validateCreateOrderInput({ ...valid, items: [] })).toThrow(ValidationError);
  });
  it('відхиляє дублікат товару', () => {
    const items = [
      { productId: 10, quantity: 1 },
      { productId: 10, quantity: 2 },
    ];
    expect(() => validateCreateOrderInput({ ...valid, items })).toThrow(/більше одного разу/);
  });
  it('відхиляє кількість 0 і надмірну кількість', () => {
    expect(() => validateCreateOrderInput({ ...valid, items: [{ productId: 1, quantity: 0 }] })).toThrow(ValidationError);
    expect(() => validateCreateOrderInput({ ...valid, items: [{ productId: 1, quantity: 1001 }] })).toThrow(ValidationError);
  });
  it.each([-1, 101, 2.5, '10'])('відхиляє знижку %s', (discount) => {
    expect(() => validateCreateOrderInput({ ...valid, discount })).toThrow(ValidationError);
  });
  it('відхиляє невідомий спосіб оплати', () => {
    expect(() => validateCreateOrderInput({ ...valid, paymentMethod: 'bitcoin' })).toThrow(ValidationError);
  });
});
