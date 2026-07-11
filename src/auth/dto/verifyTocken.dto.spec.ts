import { VerifyTokenPayload } from './verifyTocken.dto';

describe('VerifyTokenPayload', () => {
  it('holds the decoded JWT claims used across the app', () => {
    const payload = new VerifyTokenPayload();
    payload.email = 'a@a.com';
    payload.id = 'user-1';
    payload.type = 'access';

    expect(payload).toMatchObject({ email: 'a@a.com', id: 'user-1', type: 'access' });
  });
});
