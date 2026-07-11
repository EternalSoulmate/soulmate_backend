// 부하 테스트용 사용자를 실제 /users/local 회원가입 API로 만든 뒤,
// 이메일 인증만 DB에서 직접 완료 처리하고(실제 메일을 받을 수 없으므로)
// /auth/login으로 로그인해 accessToken을 발급받아 users.json에 저장한다.
import pg from 'pg';
import { writeFileSync } from 'fs';

const BASE_URL = process.env.LOAD_TEST_BASE_URL || 'http://127.0.0.1:3996';
const USER_COUNT = parseInt(process.env.LOAD_TEST_USER_COUNT || '100', 10);
const PASSWORD = 'LoadTest!2026';

const pgConfig = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: parseInt(process.env.DB_PORT || '15435', 10),
  user: process.env.DB_USERNAME || 'test',
  password: process.env.DB_PASSWORD || 'test',
  database: process.env.DB_NAME || 'soulmate_load',
};

async function signup(email, name) {
  const form = new FormData();
  form.set('email', email);
  form.set('name', name);
  form.set('password', PASSWORD);

  const res = await fetch(`${BASE_URL}/users/local`, { method: 'POST', body: form });
  if (!res.ok) {
    throw new Error(`signup failed for ${email}: ${res.status} ${await res.text()}`);
  }
}

async function login(email) {
  const res = await fetch(`${BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'email', email, password: PASSWORD }),
  });
  if (!res.ok) {
    throw new Error(`login failed for ${email}: ${res.status} ${await res.text()}`);
  }
  const data = await res.json();
  return data.accessToken;
}

async function main() {
  console.log(`Seeding ${USER_COUNT} users against ${BASE_URL} ...`);
  const client = new pg.Client(pgConfig);
  await client.connect();

  const emails = Array.from({ length: USER_COUNT }, (_, i) => `loadtest-${i}-${Date.now()}@example.com`);

  // 1. 회원가입 (동시성 제한을 걸어 서버에 과부하 없이 순차적으로 좀 나눠서)
  const BATCH = 10;
  for (let i = 0; i < emails.length; i += BATCH) {
    const batch = emails.slice(i, i + BATCH);
    await Promise.all(batch.map((email, idx) => signup(email, `부하테스트${i + idx}`)));
    process.stdout.write(`\rsigned up ${Math.min(i + BATCH, emails.length)}/${emails.length}`);
  }
  console.log('\n회원가입 완료. 이메일 인증 DB 직접 처리 중...');

  // 2. 이메일 인증 상태를 DB에서 직접 true로 변경 (실제 메일 인증 흐름은 우회)
  await client.query(
    `UPDATE users SET "isVerified" = true WHERE email = ANY($1::text[])`,
    [emails],
  );

  // 3. 로그인해서 accessToken 발급
  const users = [];
  for (let i = 0; i < emails.length; i += BATCH) {
    const batch = emails.slice(i, i + BATCH);
    const tokens = await Promise.all(batch.map((email) => login(email)));
    batch.forEach((email, idx) => users.push({ email, accessToken: tokens[idx] }));
    process.stdout.write(`\rlogged in ${Math.min(i + BATCH, emails.length)}/${emails.length}`);
  }
  console.log('\n로그인 완료.');

  await client.end();

  writeFileSync(new URL('./users.json', import.meta.url), JSON.stringify(users, null, 2));
  console.log(`${users.length}명 분량을 load-test/users.json에 저장했습니다.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
