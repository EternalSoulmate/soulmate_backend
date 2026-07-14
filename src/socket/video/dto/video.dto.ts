import { IsString, IsNumber, IsBoolean, IsOptional, IsEnum, ValidateNested, registerDecorator, ValidationOptions } from 'class-validator';
import { Type } from 'class-transformer';
import { VideoStreamStatus, VideoQuality, VideoStreamConfig } from '../type/video.types';

// 프레임 페이로드는 base64 문자열(JSON 호환) 또는 Socket.IO가 그대로 Buffer로
// 복원해주는 바이너리 둘 다 허용한다. base64는 원본보다 약 33% 크기가 커지는데,
// video.service.ts의 processVideoFrame/processAudioFrame은 이미 두 타입을 모두
// 처리하도록 만들어져 있었다 - DTO만 문자열로 막고 있어서 바이너리 경로가
// 죽어있던 것을 여기서 풀어준다.
function IsStringOrBuffer(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isStringOrBuffer',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown): boolean {
          return typeof value === 'string' || Buffer.isBuffer(value);
        },
        defaultMessage(): string {
          return `${propertyName} must be a base64 string or binary buffer`;
        },
      },
    });
  };
}

export class VideoQualityDto {
  @IsNumber()
    width!: number;

  @IsNumber()
    height!: number;

  @IsNumber()
    frameRate!: number;

  @IsNumber()
    bitrate!: number;
}

export class AudioFrameDto {
  @IsString()
    sessionId!: string;

  @IsString()
    frameId!: string;

  @IsNumber()
    timestamp!: number;

  @IsStringOrBuffer()
    audioData!: string | Buffer; // base64 encoded string 또는 바이너리(Buffer)

  @IsNumber()
    sequenceNumber!: number;

  @IsString()
  @IsOptional()
    format?: string = 'webm'; // webm, mp3, wav 등

  @IsString()
  @IsOptional()
    fileHash?: string; // SHA-256 hash for integrity verification

  @IsString()
  @IsOptional()
    signature?: string; // HMAC signature for authentication

  @IsString()
  @IsOptional()
    nonce?: string; // Nonce for replay attack prevention
}

export class StartVideoStreamDto {
  @IsString()
    sessionId!: string;

  @IsString()
    userId!: string;

  @ValidateNested()
  @Type(() => VideoQualityDto)
    quality!: VideoQualityDto;

  @IsBoolean()
  @IsOptional()
    enableAudio?: boolean = true;

  @IsBoolean()
  @IsOptional()
    recordingEnabled?: boolean = false;

  @IsBoolean()
  @IsOptional()
    aiProcessingEnabled?: boolean = true;

  @IsNumber()
  @IsOptional()
    maxDuration?: number;
}

export class VideoFrameDto {
  @IsString()
    sessionId!: string;

  @IsString()
    frameId!: string;

  @IsNumber()
    timestamp!: number;

  @IsStringOrBuffer()
    frameData!: string | Buffer; // base64 encoded string 또는 바이너리(Buffer)

  @IsNumber()
    sequenceNumber!: number;

  @IsString()
  @IsOptional()
    fileHash?: string; // SHA-256 hash for integrity verification

  @IsString()
  @IsOptional()
    signature?: string; // HMAC signature for authentication

  @IsString()
  @IsOptional()
    nonce?: string; // Nonce for replay attack prevention
}

export class VideoStreamStatusDto {
  @IsString()
    sessionId!: string;

  @IsEnum(VideoStreamStatus)
    status!: VideoStreamStatus;

  @IsNumber()
    timestamp!: number;

  @IsString()
  @IsOptional()
    message?: string;
}

export class StartAudioStreamDto {
  @IsString()
    sessionId!: string;

  @IsString()
    userId!: string;

  @IsString()
  @IsOptional()
    format?: string = 'webm';

  @IsNumber()
  @IsOptional()
    sampleRate?: number = 44100;

  @IsNumber()
  @IsOptional()
    channels?: number = 1; // mono
}

export class StopVideoStreamDto {
  @IsString()
    sessionId!: string;

  @IsString()
    userId!: string;

  @IsString()
  @IsOptional()
    reason?: string;
}