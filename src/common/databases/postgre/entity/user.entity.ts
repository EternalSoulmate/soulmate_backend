import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  OneToOne,
  OneToMany,
  VersionColumn,
  BeforeInsert,
  BeforeUpdate,
} from 'typeorm';
import { BaseEntity } from './base.entity';
import { LocalAuth } from './localAuth.entity';
import { SocialAuth } from './socialAuth.entity';
import { Diary } from './diary.entity';

@Entity('users')
export class User extends BaseEntity {
  @PrimaryGeneratedColumn('uuid')
    id!: string;

  @Column({ unique: true })
    email!: string;

  // DB의 unique 제약은 대소문자를 구분하므로, 정규화 없이는 Test@a.com과
  // test@a.com이 서로 다른 계정으로 가입될 수 있었다. 저장 시점에 항상
  // 소문자로 고정해서 실질적인 유일성을 보장한다 — 조회 쪽(레포지토리)도
  // 입력값을 동일하게 소문자화해서 짝을 맞춘다.
  @BeforeInsert()
  @BeforeUpdate()
  normalizeEmail(): void {
    if (this.email) {
      this.email = this.email.trim().toLowerCase();
    }
  }

  @Column({ type: 'varchar' })
    name!: string;

  @Column({ type: 'varchar', nullable: true })
    profileImage!: string | null;

  @Column({ type: 'boolean', default: false })
    isVerified!: boolean;

  // 동시 프로필 수정 시 lost update를 막기 위한 낙관적 락
  @VersionColumn()
    version!: number;

  @OneToOne(() => LocalAuth, (localAuth) => localAuth.user, {
    cascade: true,
    onDelete: 'CASCADE',
  })
    localAccount?: LocalAuth;

  @OneToOne(() => SocialAuth, (socialAuth) => socialAuth.user, {
    cascade: true,
    onDelete: 'CASCADE',
  })
    socialAccount?: SocialAuth;

  @OneToMany(() => Diary, (diary) => diary.user)
    diaries?: Diary[];
}
