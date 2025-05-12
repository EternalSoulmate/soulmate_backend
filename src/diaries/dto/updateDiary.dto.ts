export class UpdateDiaryDto {
  title?: string;
  content?: string;
  image?: string;
  singURL?: string;
  isScrap?: boolean;
  isPublic?: boolean;
  emotionId?: number;
}

export class UpdateDiaryResponseDto {
  id: number;
  title: string;
  content: string;
  image: string;
  emotionId: number;
}