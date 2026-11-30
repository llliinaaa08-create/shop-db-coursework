import { inTransaction } from '../db';
import { DuplicateError, ValidationError } from '../errors';
import { validateRegisterClientInput } from '../validators';

/**
 * СЦЕНАРІЙ СТВОРЕННЯ: реєстрація клієнта разом з першою адресою доставки.
 *
 * В одній транзакції:
 *   1. знаходимо або створюємо запис довідника postal_location (країна + індекс -> місто),
 *   2. перевіряємо унікальність email,
 *   3. створюємо client і address.
 * Якщо будь-який крок падає, відкочуються всі попередні (зокрема новий postal_location).
 */
export async function registerClient(rawInput: unknown) {
  const input = validateRegisterClientInput(rawInput);

  return inTransaction(async (tx) => {
    const location = await tx.postal_location.upsert({
      where: {
        country_postal_code: { country: input.address.country, postal_code: input.address.postalCode },
      },
      update: {},
      create: { country: input.address.country, city: input.address.city, postal_code: input.address.postalCode },
    });

    // Поштовий індекс у межах країни однозначно визначає місто (залежність з лаб. 5)
    if (location.city.toLowerCase() !== input.address.city.toLowerCase()) {
      throw new ValidationError(
        `Індекс ${input.address.postalCode} (${input.address.country}) належить місту ${location.city}, а не ${input.address.city}`,
      );
    }

    const existing = await tx.client.findUnique({ where: { email: input.email } });
    if (existing) {
      throw new DuplicateError(`Email ${input.email} уже зареєстровано`);
    }

    await tx.client.create({
      data: {
        client_name: input.clientName,
        last_name: input.lastName,
        email: input.email,
        phone_number: input.phone,
        address: { create: { street: input.address.street, location_id: location.location_id } },
      },
    });

    // Повертаємо повну сутність із пов'язаними даними
    return tx.client.findUniqueOrThrow({
      where: { email: input.email },
      include: { address: { include: { postal_location: true } } },
    });
  });
}
