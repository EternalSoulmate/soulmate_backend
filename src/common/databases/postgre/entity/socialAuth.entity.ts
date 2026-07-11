import {
  Column,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from './user.entity';
// 프로젝트 공통 BaseEntity 상속 — localAuth.entity.ts와 동일한 이유
// (감사 컬럼 부재 문제).
import { BaseEntity } from './base.entity';

export enum Provider {
  GOOGLE = 'google',
  KAKAO = 'kakao',
  APPLE = 'apple',
}

@Entity('socialAuth')
export class SocialAuth extends BaseEntity {
  @PrimaryGeneratedColumn()
    id!: number;

  @Column({ type: 'varchar' })
    socialId!: string;

  @Column({ type: 'varchar' })
    provider!: Provider;

  @Column({ name: 'userId' })
    userId!: string;

  @OneToOne(() => User, (user) => user.socialAccount, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'userId' })
    user!: User;
}
