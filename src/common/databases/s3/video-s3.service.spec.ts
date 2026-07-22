import { Test } from '@nestjs/testing';
import { VideoS3Service } from './video-s3.service';
import { S3Connection } from './s3Connect';
import { CryptoService } from '../../security/crypto.service';

describe('VideoS3Service', () => {
  let service: VideoS3Service;
  let cryptoService: CryptoService;
  let sendMock: jest.Mock;
  const originalEncryptionKey = process.env.ENCRYPTION_KEY;
  const originalHmacKey = process.env.HMAC_SECRET_KEY;
  const originalBucketName = process.env.S3_BUCKET_NAME;

  beforeEach(async () => {
    process.env.ENCRYPTION_KEY = 'd'.repeat(32);
    process.env.HMAC_SECRET_KEY = 'e'.repeat(32);
    process.env.S3_BUCKET_NAME = 'test-bucket';
    sendMock = jest.fn().mockResolvedValue({});

    const moduleRef = await Test.createTestingModule({
      providers: [
        VideoS3Service,
        CryptoService,
        {
          provide: S3Connection,
          useValue: { getConnection: () => ({ send: sendMock }) },
        },
      ],
    }).compile();

    service = moduleRef.get(VideoS3Service);
    cryptoService = moduleRef.get(CryptoService);
  });

  afterAll(() => {
    process.env.ENCRYPTION_KEY = originalEncryptionKey;
    process.env.HMAC_SECRET_KEY = originalHmacKey;
    process.env.S3_BUCKET_NAME = originalBucketName;
  });

  it('uploads video segments encrypted with AES-256-GCM, never plaintext bytes', async () => {
    const videoBuffer = Buffer.from('fake-mp4-bytes-with-a-face-in-it');

    await service.uploadVideoSegment('session-1', videoBuffer, 1, 1000, 2000, 'mp4');

    expect(sendMock).toHaveBeenCalledTimes(1);
    const putCommand = sendMock.mock.calls[0][0];
    const { Body, Metadata, ContentType } = putCommand.input;

    // 원본 평문이 S3로 나가는 바이트에 그대로 포함되면 안 된다.
    expect(Buffer.isBuffer(Body)).toBe(true);
    expect((Body as Buffer).includes(videoBuffer)).toBe(false);
    expect(ContentType).toBe('application/octet-stream');
    expect(Metadata.encrypted).toBe('aes-256-gcm');
    expect(Metadata.iv).toBeDefined();
    expect(Metadata.authtag).toBeDefined();

    // 업로드된 iv/authTag로 복호화하면 원본 영상 바이트가 정확히 복원되어야 한다
    // (Lambda가 다운로드 시 수행하는 것과 동일한 검증).
    const decrypted = cryptoService.decryptBuffer(Body as Buffer, Metadata.iv, Metadata.authtag);
    expect(decrypted).toEqual(videoBuffer);
  });

  it('uploads analysis frames encrypted with AES-256-GCM, never plaintext bytes', async () => {
    const frameBuffer = Buffer.from('fake-jpeg-bytes-of-a-face');

    await service.uploadFrameForAnalysis('session-1', 'frame-1', frameBuffer, 1000);

    const putCommand = sendMock.mock.calls[0][0];
    const { Body, Metadata } = putCommand.input;

    expect((Body as Buffer).includes(frameBuffer)).toBe(false);
    const decrypted = cryptoService.decryptBuffer(Body as Buffer, Metadata.iv, Metadata.authtag);
    expect(decrypted).toEqual(frameBuffer);
  });
});
