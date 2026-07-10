import axios from 'axios';
import * as jwt from 'jsonwebtoken';
import { AuthAppleService } from './auth.apple.service';
import { AppleTokenEmailNotFoundException } from '../common/auth.exception';

jest.mock('axios');
jest.mock('jsonwebtoken');
const mockedAxios = axios as jest.Mocked<typeof axios>;
const mockedJwt = jwt as jest.Mocked<typeof jwt>;

describe('AuthAppleService', () => {
  let service: AuthAppleService;
  const originalEnv = { ...process.env };

  const validPayload = () => ({
    email: 'user@icloud.com',
    email_verified: true,
    iss: 'https://appleid.apple.com',
    aud: 'client-id',
    exp: Math.floor(Date.now() / 1000) + 3600,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.APPLE_PRIVATE_KEY = 'fake-private-key';
    process.env.APPLE_TEAM_ID = 'team-id';
    process.env.APPLE_CLIENT_ID = 'client-id';
    process.env.APPLE_KEY_ID = 'key-id';
    service = new AuthAppleService();
    (mockedJwt.sign as jest.Mock).mockReturnValue('fake-client-secret');
    mockedAxios.post.mockResolvedValue({ data: { id_token: 'fake-id-token' } });
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('throws when APPLE_PRIVATE_KEY is not configured', async () => {
    delete process.env.APPLE_PRIVATE_KEY;

    await expect(service.getSocialEmail('code')).rejects.toThrow(
      'Missing required environment variable: APPLE_PRIVATE_KEY',
    );
  });

  it('returns the email decoded from the id_token when all claims are valid', async () => {
    (mockedJwt.decode as jest.Mock).mockReturnValue(validPayload());

    const email = await service.getSocialEmail('code');

    expect(email).toBe('user@icloud.com');
  });

  it('throws AppleTokenEmailNotFoundException when the id_token has no email', async () => {
    (mockedJwt.decode as jest.Mock).mockReturnValue({ ...validPayload(), email: undefined });

    await expect(service.getSocialEmail('code')).rejects.toThrow(
      AppleTokenEmailNotFoundException,
    );
  });

  it('throws when the issuer is not Apple', async () => {
    (mockedJwt.decode as jest.Mock).mockReturnValue({ ...validPayload(), iss: 'https://evil.example.com' });

    await expect(service.getSocialEmail('code')).rejects.toThrow(
      AppleTokenEmailNotFoundException,
    );
  });

  it('throws when the audience does not match APPLE_CLIENT_ID', async () => {
    (mockedJwt.decode as jest.Mock).mockReturnValue({ ...validPayload(), aud: 'someone-elses-client-id' });

    await expect(service.getSocialEmail('code')).rejects.toThrow(
      AppleTokenEmailNotFoundException,
    );
  });

  it('throws when the token is expired', async () => {
    (mockedJwt.decode as jest.Mock).mockReturnValue({
      ...validPayload(),
      exp: Math.floor(Date.now() / 1000) - 3600,
    });

    await expect(service.getSocialEmail('code')).rejects.toThrow(
      AppleTokenEmailNotFoundException,
    );
  });

  it('throws when the email is not verified', async () => {
    (mockedJwt.decode as jest.Mock).mockReturnValue({ ...validPayload(), email_verified: false });

    await expect(service.getSocialEmail('code')).rejects.toThrow(
      AppleTokenEmailNotFoundException,
    );
  });
});
