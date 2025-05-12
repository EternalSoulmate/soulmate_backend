export class UpdateDiaryDto {// ?이걸로 받아도 되나???
  title?: string;
  content?: string;
  image?: string;
  singURL?: string;
  isScrap?: boolean;
  isPublic?: boolean;
}

export class UpdateDiaryResponseDto {
  id: number;
  title: string;
  content: string;
  image: string;
}