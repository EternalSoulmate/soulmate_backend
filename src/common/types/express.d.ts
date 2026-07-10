import { VerifyTokenPayload } from '../../auth/dto/verifyTocken.dto';

/**
 * AuthGuard.canActivate()가 검증된 JWT payload를 request.user에 실어두면
 * GetUser 데코레이터/컨트롤러가 이를 꺼내 쓴다. @types/express의 Request에는
 * 이 필드가 없어서(패스포트 등 별도 타입 보강 없이 쓰는 프로젝트) 예전엔
 * getRequest()를 타입 인자 없이 호출해 request 전체가 암묵적 any가 되고,
 * 그 결과 request.user 접근도 타입 체크 없이 통과되고 있었다.
 */
declare global {
  namespace Express {
    interface Request {
      user?: VerifyTokenPayload;
    }
  }
}
