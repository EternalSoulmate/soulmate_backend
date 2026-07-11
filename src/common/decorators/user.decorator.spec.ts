import { ExecutionContext } from '@nestjs/common';
import { extractUser } from './user.decorator';

describe('extractUser (GetUser decorator factory)', () => {
  function buildContext(user: unknown) {
    return {
      switchToHttp: () => ({
        getRequest: () => ({ user }),
      }),
    } as unknown as ExecutionContext;
  }

  it('returns the whole user payload when no field name is given', () => {
    const user = { id: 'user-1', email: 'a@a.com' };

    expect(extractUser(undefined, buildContext(user))).toEqual(user);
  });

  it('returns only the requested field when a field name is given', () => {
    const user = { id: 'user-1', email: 'a@a.com' };

    expect(extractUser('id', buildContext(user))).toBe('user-1');
  });

  it('returns undefined when there is no authenticated user on the request', () => {
    expect(extractUser('id', buildContext(undefined))).toBeUndefined();
  });
});
