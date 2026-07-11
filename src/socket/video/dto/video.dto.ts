import { IsString, IsNumber, IsBoolean, IsOptional, IsEnum, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { VideoStreamStatus, VideoQuality, VideoStreamConfig } from '../type/video.types';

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

  @IsString()
    audioData!: string; // base64 encoded audio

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

  @IsString()
    frameData!: string; // base64 encoded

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