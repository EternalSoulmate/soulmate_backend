import axios from 'axios';
import { AuthKakaoService } from './auth.kakao.service';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('AuthKakaoService', () => {
  let service: AuthKakaoService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new AuthKakaoService();
    mockedAxios.post.mockResolvedValue({ data: { access_token: 'kakao-access-token' } });
  });

  it('uses the kakao_account email when it is verified', async () => {
    mockedAxios.get.mockResolvedValue({
      data: {
        id: 123,
        kakao_account: { email: 'user@kakao.com', is_email_verified: true },
      },
    });

    const email = await service.getSocialEmail('code');

    expect(email).toBe('user@kakao.com');
  });

  it('falls back to kakao_user_{id}@kakao.com when the email is not verified', async () => {
    mockedAxios.get.mockResolvedValue({
      data: {
        id: 123,
        kakao_account: { email: 'user@kakao.com', is_email_verified: false },
      },
    });

    const email = await service.getSocialEmail('code');

    expect(email).toBe('kakao_user_123@kakao.com');
  });

  it('never falls back to a nickname-derived email (nickname is not unique)', async () => {
    mockedAxios.get.mockResolvedValue({
      data: {
        id: 456,
        kakao_account: { profile: { nickname: 'nick' } },
      },
    });

    const email = await service.getSocialEmail('code');

    expect(email).toBe('kakao_user_456@kakao.com');
  });

  it('falls back to kakao_user_{id}@kakao.com when no email is available', async () => {
    mockedAxios.get.mockResolvedValue({
      data: { id: 999, kakao_account: {} },
    });

    const email = await service.getSocialEmail('code');

    expect(email).toBe('kakao_user_999@kakao.com');
  });
});
