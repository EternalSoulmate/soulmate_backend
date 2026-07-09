import { Column, Entity, ManyToOne, PrimaryGeneratedColumn, JoinColumn } from 'typeorm';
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
    emotion: EmotionType;

  @IsString()
    summary: string;

  @IsString()
    cause: string;
}
@Entity()
export class Diary extends BaseEntity {
  @PrimaryGeneratedColumn()
    id: number;

  @Column()
    date: Date;

  @Column('json')
    emotionData: EmotionData[];

  @Column()
    todayDiary: string;

  @Column()
    advice: string;

  @Column({ default: false })
    isScrap: boolean;

  @Column({ default: true })
    isPublic: boolean;

  @Column({ nullable: true })
    singURL: string;

  @Column({ nullable: true })
    image: string;

  @Column({ nullable: true })
    beforeId: number;

  @Column({ name: 'userId' })
    userId: string;

  @ManyToOne(() => User, (user) => user.diaries, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'userId' })
    user: User;

}