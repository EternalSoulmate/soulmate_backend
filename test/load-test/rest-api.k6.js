// REST API 부하 테스트: 인증된 사용자가 일기 목록 조회/생성/자기 정보 조회를 반복한다.
// 사전 준비: node load-test/seed-users.mjs 로 load-test/users.json을 먼저 만들어야 한다.
//
// 실행: k6 run load-test/rest-api.k6.js
// 대상 서버 변경: k6 run -e BASE_URL=http://127.0.0.1:3996 load-test/rest-api.k6.js
import http from 'k6/http';
import { check, sleep } from 'k6';
import { SharedArray } from 'k6/data';

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:3996';

const users = new SharedArray('users', function () {
  return JSON.parse(open('./users.json'));
});

export const options = {
  scenarios: {
    ramping_load: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '20s', target: 20 },
        { duration: '40s', target: 50 },
        { duration: '20s', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'], // 1% 넘게 실패하면 테스트 자체를 fail 처리
    http_req_duration: ['p(95)<1000'], // 95%가 1초 안에 응답
  },
};

function authHeaders(token) {
  return { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } };
}

export default function () {
  const user = users[Math.floor(Math.random() * users.length)];
  const opts = authHeaders(user.accessToken);

  // 1. 내 정보 조회
  const meRes = http.get(`${BASE_URL}/users`, opts);
  check(meRes, { '/users 200': (r) => r.status === 200 });

  // 2. 일기 목록 조회 (페이지네이션)
  const listRes = http.get(`${BASE_URL}/diaries?page=1&limit=20`, opts);
  check(listRes, { '/diaries 200': (r) => r.status === 200 });

  // 3. 오늘 일기 생성/업데이트 (같은 유저가 반복 호출하면 (userId,date) unique라 update 경로를 탐)
  const createRes = http.post(
    `${BASE_URL}/diaries`,
    JSON.stringify({
      todayDiary: `부하테스트 일기 ${Date.now()}`,
      date: new Date().toISOString(),
      advice: '부하 테스트 조언',
      emotionData: [{ emotion: 1, summary: '테스트 감정', cause: '부하 테스트' }],
    }),
    opts,
  );
  check(createRes, { '/diaries POST 200/201': (r) => r.status === 200 || r.status === 201 });

  sleep(1);
}
