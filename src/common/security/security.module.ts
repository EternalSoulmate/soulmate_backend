import { Module } from '@nestjs/common';
import { CryptoService } from './crypto.service';

// 이전엔 여기서 SecurityMiddleware(REST 요청에 x-signature/x-timestamp/x-nonce
// 헤더를 강제하는 HMAC 검증)를 모든 라우트에 적용했었다. 그런데 이 미들웨어는
// forRoutes('*')로 라우트별로 마운트되면서 req.path가 항상 "/"로 찍혀 제외 조건
// (req.path === '/')에 걸려버려 사실상 모든 요청에서 검증이 통째로 스킵되는
// 버그가 있었다(실제로 재현/확인함). 게다가 애초에 이 검증이 필요했던 대상은
// REST API가 아니라 영상/음성 소켓 프레임 전송이었고, Socket.IO는 Express
// 미들웨어 파이프라인을 아예 거치지 않으므로 이 미들웨어는 원래 목적도 달성할
// 수 없었다. 실제 필요한 검증(해시/서명/nonce/timestamp)은 VideoService의
// processVideoFrame/processAudioFrame에 직접 구현했으므로 이 미들웨어는 제거한다.
@Module({
  providers: [CryptoService],
  exports: [CryptoService],
})
export class SecurityModule {}
