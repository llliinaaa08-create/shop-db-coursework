import { prisma } from '../db';
import { optionalDate, optionalText, validatePagination } from '../validators';

/**
 * ПРОСТИЙ SELECT №3: активні клієнти (deleted_at IS NULL).
 * Фільтр за датою реєстрації, пошук за прізвищем або email, пагінація.
 * Використовує частковий індекс idx_client_active_created.
 */
export async function listActiveClients(query: Record<string, unknown> = {}) {
  const { page, pageSize, offset } = validatePagination(query);
  const createdAfter = optionalDate(query.createdAfter, 'createdAfter');
  const search = optionalText(query.search, 'search');

  const where = {
    deleted_at: null,
    ...(createdAfter && { created_at: { gt: createdAfter } }),
    ...(search && {
      OR: [
        { last_name: { contains: search, mode: 'insensitive' as const } },
        { email: { contains: search, mode: 'insensitive' as const } },
      ],
    }),
  };

  const [items, total] = await prisma.$transaction([
    prisma.client.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { client_id: 'desc' }],
      skip: offset,
      take: pageSize,
      include: { address: { include: { postal_location: true } } },
    }),
    prisma.client.count({ where }),
  ]);

  return { items, total, page, pageSize };
}
