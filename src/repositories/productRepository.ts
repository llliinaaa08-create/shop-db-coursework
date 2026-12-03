import type { Prisma } from '../../generated/prisma/client';
import { prisma } from '../db';
import { ValidationError } from '../errors';
import { optionalId, optionalText, parseNonNegativeNumber, parseStockStatus, validatePagination } from '../validators';

const SORTS = {
  price_asc: [{ price: 'asc' }, { product_id: 'asc' }],
  price_desc: [{ price: 'desc' }, { product_id: 'asc' }],
  name_asc: [{ product_name: 'asc' }, { product_id: 'asc' }],
  newest: [{ created_at: 'desc' }, { product_id: 'desc' }],
} satisfies Record<string, Prisma.productOrderByWithRelationInput[]>;

export type ProductSort = keyof typeof SORTS;

export async function listProducts(query: Record<string, unknown> = {}) {
  const { page, pageSize, offset } = validatePagination(query);
  const categoryId = optionalId(query.categoryId, 'categoryId');
  const stockStatus = query.stockStatus ? parseStockStatus(query.stockStatus) : undefined;
  const search = optionalText(query.search, 'search');
  const minPrice = query.minPrice === undefined ? undefined : parseNonNegativeNumber(query.minPrice, 'minPrice', 0);
  const maxPrice = query.maxPrice === undefined ? undefined : parseNonNegativeNumber(query.maxPrice, 'maxPrice', 0);
  if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
    throw new ValidationError('minPrice не може бути більшим за maxPrice');
  }

  const sort = (query.sort ?? 'price_desc') as string;
  if (!(sort in SORTS)) {
    throw new ValidationError(`sort має бути одним із: ${Object.keys(SORTS).join(', ')}`);
  }

  const where: Prisma.productWhereInput = {
    ...(categoryId !== undefined && { category_id: categoryId }),
    ...(stockStatus && { stock_status: stockStatus }),
    ...((minPrice !== undefined || maxPrice !== undefined) && {
      price: { ...(minPrice !== undefined && { gte: minPrice }), ...(maxPrice !== undefined && { lte: maxPrice }) },
    }),
    ...(search && {
      OR: [
        { product_name: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
      ],
    }),
  };

  const [items, total] = await prisma.$transaction([
    prisma.product.findMany({
      where,
      orderBy: SORTS[sort as ProductSort],
      skip: offset,
      take: pageSize,
      include: { category: true },
    }),
    prisma.product.count({ where }),
  ]);

  return { items, total, page, pageSize };
}