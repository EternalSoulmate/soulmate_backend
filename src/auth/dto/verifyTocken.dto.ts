export type TokenType = 'access' | 'refresh';

export class VerifyTokenPayload {
  email!: string;

  id!: string;

  type!: TokenType;

  exp?: number;

  iat?: number;
}
