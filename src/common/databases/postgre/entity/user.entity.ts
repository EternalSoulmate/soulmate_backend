import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  OneToOne,
  OneToMany,
} from 'typeorm';
import { BaseEntity } from './base.entity';
import { LocalAuth } from './localAuth.entity';
import { SocialAuth } from './socialAuth.entity';
import { Diary } from './diary.entity';

@Entity('users')
export class User extends BaseEntity {
  @PrimaryGeneratedColumn('uuid')
    id: string;

  @Column({ unique: true })
    email: string;

  @Column({ type: 'varchar' })
    name: string;

  @Column({ type: 'varchar', nullable: true })
    profileImage: string;

  @Column({ type: 'boolean', default: false })
    isVerified: boolean;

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
