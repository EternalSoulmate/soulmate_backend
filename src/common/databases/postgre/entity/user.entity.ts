import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  OneToOne,
  OneToMany,
  VersionColumn,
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
