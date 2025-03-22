import { Injectable } from '@nestjs/common';
import { SocialProfileDto } from '../dto/common.dto';
import { IAuthSocialProvider } from './auth.service.interface';

@Injectable()
export class AuthKakaoService implements IAuthSocialProvider {
  async getProfile(accessToken: string): Promise<SocialProfileDto> {
    try {
      // 카카오 프로필 조회 로직
      // 실제 구현에서는 카카오 API를 호출해 프로필 정보를 가져옵니다
      // 예시 구현: 실제로는 Kakao API 호출
      // const response = await fetch(
      //   'https://kapi.kakao.com/v2/user/me',
      //   { headers: { Authorization: `Bearer ${accessToken}` } }
      // );
      // 
      // if (!response.ok) {
      //   throw new Error(`Kakao API 오류: ${response.status}`);
      // }
      // 
      // const data = await response.json();
      // return {
      //   id: data.id.toString(),
      //   name: data.properties?.nickname || '카카오 사용자',
      //   email: data.kakao_account?.email,
      //   picture: data.properties?.profile_image,
      // };

      // 임시 테스트용 리턴값
      return {
        id: 'kakao_user_id',
        name: '카카오 사용자',
        email: 'kakao@example.com',
        picture: 'https://example.com/profile.jpg',
      };
    } catch (error) {
      console.error('[Kakao 인증 오류]', error);
      // 실패시 null 반환, 상위 레이어에서 SocialProfileException으로 처리
      return null;
    }
  }
} 