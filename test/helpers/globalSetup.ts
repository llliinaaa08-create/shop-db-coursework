import { execSync } from 'node:child_process';
import { TEST_DATABASE_URL } from './testDbUrl';

/** Один раз перед усіма тестами: застосовує міграції до тестової бази. */
export default function setup() {
  if (!/_test(\?.*)?$/.test(TEST_DATABASE_URL)) {
    throw new Error(`TEST_DATABASE_URL має вказувати на базу з суфіксом _test, а не на ${TEST_DATABASE_URL}`);
  }
  execSync('npx prisma migrate deploy', {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
  });
}
