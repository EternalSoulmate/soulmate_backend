import { createParamDecorator, ExecutionContext } from "@nestjs/common";

// 요청에서 전체 사용자 객체를 추출하는 데코레이터
export const GetUser = createParamDecorator(
  (data: string | undefined, context: ExecutionContext) => {
    const request = context.switchToHttp().getRequest();
    
    if (!data) {
      return request.user; // 데이터 필드가 없으면 전체 사용자 객체 반환
    }
    
    return request.user?.[data]; // 데이터 필드가 있으면 특정 속성 반환
  },
);
