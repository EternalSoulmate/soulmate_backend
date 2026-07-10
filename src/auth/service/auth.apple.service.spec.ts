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

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.APPLE_PRIVATE_KEY = 'fake-private-key';
    process.env.APPLE_TEAM_ID = 'team-id';
    process.env.APPLE_CLIENT_ID = 'client-id';
    process.env.APPLE_KEY_ID = 'key-id';
    service = new AuthAppleService({} as never);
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

  it('returns the email decoded from the id_token', async () => {
    (mockedJwt.decode as jest.Mock).mockReturnValue({ email: 'user@icloud.com' });

    const email = await service.getSocialEmail('code');

    expect(email).toBe('user@icloud.com');
  });

  it('throws AppleTokenEmailNotFoundException when the id_token has no email', async () => {
    (mockedJwt.decode as jest.Mock).mockReturnValue({});

    await expect(service.getSocialEmail('code')).rejects.toThrow(
      AppleTokenEmailNotFoundException,
    );
  });
});
