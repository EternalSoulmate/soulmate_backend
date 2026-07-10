import { BaseEntity, Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { EmotionType as DiaryEmotionType } from './diary.entity';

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
