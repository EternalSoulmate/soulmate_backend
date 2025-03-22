import { Injectable } from '@nestjs/common';
import { SocialProfileDto } from '../dto/common.dto';
import { IAuthSocialProvider } from './auth.service.interface';

@Injectable()
export class AuthGoogleService implements IAuthSocialProvider {
  async getProfile(accessToken: string): Promise<SocialProfileDto> {
    try {
      // 구글 프로필 조회 로직
      // 실제 구현에서는 구글 API를 호출해 프로필 정보를 가져옵니다
      // 예시 구현: 실제로는 Google API 호출
      // const response = await fetch(
      //   'https://www.googleapis.com/oauth2/v3/userinfo',
      //   { headers: { Authorization: `Bearer ${accessToken}` } }
      // );
      // 
      // if (!response.ok) {
      //   throw new Error(`Google API 오류: ${response.status}`);
      // }
      // 
      // const data = await response.json();
      // return {
      //   id: data.sub,
      //   name: data.name,
      //   email: data.email,
      //   picture: data.picture,
      // };

      // 임시 테스트용 리턴값
      return {
        id: 'google_user_id',
        name: '구글 사용자',
        email: 'google@example.com',
        picture: 'https://example.com/google-profile.jpg',
      };
    } catch (error) {
      console.error('[Google 인증 오류]', error);
      // 실패시 null 반환, 상위 레이어에서 SocialProfileException으로 처리
      return null;
    }
  }
} 