import { NotFoundError, ValidationError } from '../errors';
import type { Tx } from '../db';

/** Перевіряє, що працівник існує і має одну з потрібних ролей. */
export async function assertWorkerRole(tx: Tx, workerId: number, roles: readonly string[]) {
  const worker = await tx.worker.findUnique({ where: { worker_id: workerId } });
  if (!worker) {
    throw new NotFoundError(`Працівника ${workerId} не знайдено`);
  }
  if (!roles.includes(worker.worker_role)) {
    throw new ValidationError(
      `Працівник ${workerId} має роль ${worker.worker_role}, потрібна роль: ${roles.join(' або ')}`,
    );
  }
  return worker;
}
