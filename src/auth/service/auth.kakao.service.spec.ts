import axios from 'axios';
import { AuthKakaoService } from './auth.kakao.service';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('AuthKakaoService', () => {
  let service: AuthKakaoService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new AuthKakaoService({} as never);
    mockedAxios.post.mockResolvedValue({ data: { access_token: 'kakao-access-token' } });
  });

  it('uses the kakao_account email when present', async () => {
    mockedAxios.get.mockResolvedValue({
      data: {
        id: 123,
        kakao_account: { email: 'user@kakao.com', profile: { nickname: 'nick' } },
      },
    });

    const email = await service.getSocialEmail('code');

    expect(email).toBe('user@kakao.com');
  });

  it('falls back to nickname@kakao.com when no email is provided', async () => {
    mockedAxios.get.mockResolvedValue({
      data: {
        id: 123,
        kakao_account: { profile: { nickname: 'nick' } },
      },
    });

    const email = await service.getSocialEmail('code');

    expect(email).toBe('nick@kakao.com');
  });

  it('falls back to kakao_user_{id}@kakao.com when no email or nickname is available', async () => {
    mockedAxios.get.mockResolvedValue({
      data: { id: 999, kakao_account: {} },
    });

    const email = await service.getSocialEmail('code');

    expect(email).toBe('kakao_user_999@kakao.com');
  });
});
