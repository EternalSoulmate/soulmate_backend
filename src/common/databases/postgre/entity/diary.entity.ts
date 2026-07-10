import { Column, Entity, ManyToOne, PrimaryGeneratedColumn, JoinColumn, Unique } from 'typeorm';
import { BaseEntity } from './base.entity';
import { User } from './user.entity';
import { IsNumber, IsString } from 'class-validator';

export enum EmotionType {
  HAPPINESS = 1,
  ANGER = 2,
  ANXIETY = 3,
  NEUTRAL = 4,
  PANIC = 5,
  SADNESS = 6,
  WOUND = 7,
}

export class EmotionData {
  @IsNumber()
    emotion!: EmotionType;

  @IsString()
    summary!: string;

  @IsString()
    cause!: string;
}
@Entity()
@Unique(['userId', 'date'])
export class Diary extends BaseEntity {
  @PrimaryGeneratedColumn()
    id!: number;

  // 하루에 한 사용자당 일기는 하나뿐이므로 시간 정보 없는 순수 날짜로 저장한다.
  // (userId, date) unique 제약과 결합되어 동시 요청 시 중복 일기 생성을 DB 레벨에서 막는다.
  @Column({ type: 'date' })
    date!: Date;

  @Column('json')
    emotionData!: EmotionData[];

  @Column()
    todayDiary!: string;

  @Column()
    advice!: string;

  @Column({ default: false })
    isScrap!: boolean;

  @Column({ default: true })
    isPublic!: boolean;

  @Column({ type: 'varchar', nullable: true })
    singURL!: string | null;

  @Column({ type: 'varchar', nullable: true })
    image!: string | null;

  @Column({ type: 'int', nullable: true })
    beforeId!: number | null;

  @Column({ name: 'userId' })
    userId!: string;

  @ManyToOne(() => User, (user) => user.diaries, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'userId' })
    user!: User;

}