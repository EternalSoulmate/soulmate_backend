import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { EmotionType as DiaryEmotionType } from './diary.entity';
// 프로젝트 공통 BaseEntity 상속 — localAuth/socialAuth와 동일한 이유.
// 다만 emotion.service.ts의 delete는 여전히 하드 delete(.delete())를 쓰므로
// deletedAt/deleteReason 컬럼이 생겨도 실제로 소프트 삭제 동작이 새로 생기는
// 건 아니다 — createdAt/updatedAt 감사 이력만 추가되는 것으로 이해해야 한다.
import { BaseEntity } from './base.entity';

// Re-export EmotionType from diary.entity for consistency
export { EmotionType } from './diary.entity';

@Entity()
export class Emotion extends BaseEntity {
  @PrimaryGeneratedColumn()
    id!: number;

  @Column({
    type: 'enum',
    enum: DiaryEmotionType,
  })
    emotionType!: DiaryEmotionType;

  @Column()
    imageUrl!: string;
}
