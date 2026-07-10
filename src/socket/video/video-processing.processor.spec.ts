import * as fs from 'fs';
import * as childProcess from 'child_process';
import { Job } from 'bull';
import { VideoProcessingProcessor } from './video-processing.processor';
import { VideoS3Service } from '../../common/databases/s3/video-s3.service';
import { VideoService } from './video.service';

// video-processing.processor.ts는 모듈 로드 시점에
// `const execAsync = promisify(exec)`로 exec 레퍼런스를 즉시 캡처하므로,
// beforeEach에서 spyOn 하는 것만으로는 이미 캡처된 참조를 바꿀 수 없다 —
// import 시점에 이미 목이 적용돼 있어야 하는 child_process만 jest.mock으로
// 모듈 전체를 모킹한다(fs는 AWS SDK의 fs.promises 사용을 깨뜨리므로 spyOn 유지).
jest.mock('child_process');

describe('VideoProcessingProcessor', () => {
  let processor: VideoProcessingProcessor;
  const mockVideoS3Service = { uploadVideoSegment: jest.fn() };
  const mockVideoService = {
    getActiveStream: jest.fn(),
    processVideoSegmentWithAI: jest.fn(),
    generateRealtimeDiaryFromEmotion: jest.fn(),
  };

  // fs 전체를 automock하면 @aws-sdk/client-s3가 내부적으로 쓰는 fs.promises가
  // 깨져서 모듈 로드 자체가 실패한다 — 필요한 함수만 spyOn으로 개별 모킹한다.
  const mockedFs = {
    existsSync: jest.spyOn(fs, 'existsSync'),
    rmSync: jest.spyOn(fs, 'rmSync'),
    unlinkSync: jest.spyOn(fs, 'unlinkSync'),
    mkdirSync: jest.spyOn(fs, 'mkdirSync'),
    writeFileSync: jest.spyOn(fs, 'writeFileSync'),
    readFileSync: jest.spyOn(fs, 'readFileSync'),
  };
  const mockedChildProcess = {
    exec: jest.mocked(childProcess.exec),
  };

  function buildJob(frames: { frameBuffer: string }[] = [{ frameBuffer: Buffer.from('frame-1').toString('base64') }]): Job<never> {
    return {
      data: {
        sessionId: 'session-1',
        frames,
        segmentNumber: 1,
        startTimestamp: 1000,
        endTimestamp: 2000,
      },
      attemptsMade: 1,
      opts: { attempts: 3 },
    } as unknown as Job<never>;
  }

  beforeEach(() => {
    jest.clearAllMocks();
    processor = new VideoProcessingProcessor(
      mockVideoS3Service as unknown as VideoS3Service,
      mockVideoService as unknown as VideoService,
    );

    // 임시 디렉토리 정리 체크(초반)에는 false를, ffmpeg 산출물 존재 체크(후반)에는
    // true를 반환해야 정상 플로우가 끝까지 진행된다. uniqueId가 랜덤이라 정확한
    // 경로를 예측할 수 없으므로 tempDir 관련 경로만 false로 걸러내고 나머지는 true.
    mockedFs.existsSync.mockImplementation((p) => !String(p).includes('video-frames-'));
    mockedFs.rmSync.mockImplementation(() => undefined);
    mockedFs.unlinkSync.mockImplementation(() => undefined);
    mockedFs.mkdirSync.mockImplementation(() => undefined as never);
    mockedFs.writeFileSync.mockImplementation(() => undefined);
    mockedFs.readFileSync.mockReturnValue(Buffer.from('merged-video-bytes'));

    // execAsync는 모듈 로드 시점에 util.promisify(child_process.exec)로 생성되므로,
    // exec의 콜백 시그니처(err, stdout, stderr)를 그대로 흉내내야 promisify가 정상 동작한다.
    (mockedChildProcess.exec as unknown as jest.Mock).mockImplementation(
      (_cmd: string, _opts: unknown, callback: (err: Error | null, result: { stdout: string; stderr: string }) => void) => {
        callback(null, { stdout: '', stderr: '' });
        return {} as never;
      },
    );
  });

  it('decodes each frame from base64 back to a Buffer before writing to disk (Bull/Redis 직렬화 회귀 테스트)', async () => {
    const originalBytes = 'hello-frame-bytes';
    const job = buildJob([{ frameBuffer: Buffer.from(originalBytes).toString('base64') }]);
    mockVideoS3Service.uploadVideoSegment.mockResolvedValue('https://bucket.s3.amazonaws.com/video.mp4');
    mockVideoService.getActiveStream.mockReturnValue({ aiProcessingEnabled: false });

    await processor.handleVideoMerge(job);

    const [, writtenBuffer] = mockedFs.writeFileSync.mock.calls[0];
    expect(Buffer.isBuffer(writtenBuffer)).toBe(true);
    expect((writtenBuffer as Buffer).toString()).toBe(originalBytes);
  });

  it('throws immediately when there are no frames to merge', async () => {
    const job = buildJob([]);

    await expect(processor.handleVideoMerge(job)).rejects.toThrow('병합할 프레임이 없습니다');
  });

  it('uploads the merged video to S3 and skips AI processing when aiProcessingEnabled is false', async () => {
    const job = buildJob();
    mockVideoS3Service.uploadVideoSegment.mockResolvedValue('https://bucket.s3.amazonaws.com/video.mp4');
    mockVideoService.getActiveStream.mockReturnValue({ aiProcessingEnabled: false });

    const result = await processor.handleVideoMerge(job);

    expect(result).toEqual({ success: true, videoUrl: 'https://bucket.s3.amazonaws.com/video.mp4' });
    expect(mockVideoService.processVideoSegmentWithAI).not.toHaveBeenCalled();
  });

  it('runs AI processing and forwards emotions to the diary generator when aiProcessingEnabled is true', async () => {
    const job = buildJob();
    mockVideoS3Service.uploadVideoSegment.mockResolvedValue('https://bucket.s3.amazonaws.com/video.mp4');
    mockVideoService.getActiveStream.mockReturnValue({ aiProcessingEnabled: true });
    mockVideoService.processVideoSegmentWithAI.mockResolvedValue({ emotions: [{ type: 'happiness', score: 0.9 }] });

    await processor.handleVideoMerge(job);

    expect(mockVideoService.generateRealtimeDiaryFromEmotion).toHaveBeenCalledWith(
      'session-1',
      [{ type: 'happiness', score: 0.9 }],
    );
  });

  it('still returns success when AI processing fails (video upload already succeeded)', async () => {
    const job = buildJob();
    mockVideoS3Service.uploadVideoSegment.mockResolvedValue('https://bucket.s3.amazonaws.com/video.mp4');
    mockVideoService.getActiveStream.mockReturnValue({ aiProcessingEnabled: true });
    mockVideoService.processVideoSegmentWithAI.mockRejectedValue(new Error('AI down'));

    const result = await processor.handleVideoMerge(job);

    expect(result).toEqual({ success: true, videoUrl: 'https://bucket.s3.amazonaws.com/video.mp4' });
  });

  it('throws when ffmpeg does not produce an output file', async () => {
    const job = buildJob();
    mockedFs.existsSync.mockReturnValue(false);

    await expect(processor.handleVideoMerge(job)).rejects.toThrow('FFmpeg로 영상 파일이 생성되지 않았습니다');
  });
});
