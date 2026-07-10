import axios from 'axios';
import { AuthGoogleService } from './auth.google.service';
import { GoogleEmailNotFoundException } from '../common/auth.exception';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('AuthGoogleService', () => {
  let service: AuthGoogleService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new AuthGoogleService({} as never);
    mockedAxios.post.mockResolvedValue({ data: { access_token: 'google-access-token' } });
  });

  it('returns the email from the userinfo response', async () => {
    mockedAxios.get.mockResolvedValue({ data: { email: 'user@gmail.com' } });

    const email = await service.getSocialEmail('code');

    expect(email).toBe('user@gmail.com');
  });

  it('throws GoogleEmailNotFoundException when the response has no email', async () => {
    mockedAxios.get.mockResolvedValue({ data: {} });

    await expect(service.getSocialEmail('code')).rejects.toThrow(
      GoogleEmailNotFoundException,
    );
  });
});
