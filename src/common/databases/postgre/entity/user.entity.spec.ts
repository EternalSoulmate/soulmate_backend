import { User } from './user.entity';

describe('User entity', () => {
  // 회귀 테스트: DB의 email unique 제약은 대소문자를 구분하므로, 정규화 없이는
  // Test@a.com과 test@a.com이 서로 다른 계정으로 저장될 수 있었다.
  describe('normalizeEmail (@BeforeInsert/@BeforeUpdate hook)', () => {
    it('lowercases and trims the email in place', () => {
      const user = new User();
      user.email = '  Test@Example.COM  ';

      user.normalizeEmail();

      expect(user.email).toBe('test@example.com');
    });

    it('does nothing when email is not set', () => {
      const user = new User();

      expect(() => user.normalizeEmail()).not.toThrow();
      expect(user.email).toBeUndefined();
    });
  });
});
