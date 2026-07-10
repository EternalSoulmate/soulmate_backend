import axios from 'axios';
import { AuthGoogleService } from './auth.google.service';
import { GoogleEmailNotFoundException } from '../common/auth.exception';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('AuthGoogleService', () => {
  let service: AuthGoogleService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new AuthGoogleService();
    mockedAxios.post.mockResolvedValue({ data: { access_token: 'google-access-token' } });
  });

  it('returns the email from the userinfo response when it is verified', async () => {
    mockedAxios.get.mockResolvedValue({
      data: { email: 'user@gmail.com', verified_email: true },
    });

    const email = await service.getSocialEmail('code');

    expect(email).toBe('user@gmail.com');
  });

  it('throws GoogleEmailNotFoundException when the response has no email', async () => {
    mockedAxios.get.mockResolvedValue({ data: { verified_email: true } });

    await expect(service.getSocialEmail('code')).rejects.toThrow(
      GoogleEmailNotFoundException,
    );
  });

  it('throws GoogleEmailNotFoundException when the email is not verified', async () => {
    mockedAxios.get.mockResolvedValue({
      data: { email: 'user@gmail.com', verified_email: false },
    });

    await expect(service.getSocialEmail('code')).rejects.toThrow(
      GoogleEmailNotFoundException,
    );
  });
});
