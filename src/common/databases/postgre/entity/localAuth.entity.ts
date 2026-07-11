import {
  Column,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from './user.entity';
// typeorm의 BaseEntity(ActiveRecord용 빈 클래스)가 아니라 프로젝트 공통
// BaseEntity(createdAt/updatedAt/deletedAt/deleteReason 제공)를 상속한다 —
// 예전엔 typeorm 것을 그대로 써서 비밀번호가 언제 바뀌었는지 이력이 전혀
// 안 남고 있었다.
import { BaseEntity } from './base.entity';

@Entity('localAuth')
export class LocalAuth extends BaseEntity {
  @PrimaryGeneratedColumn()
    id!: number;

  @Column()
    password!: string;

  @Column({ name: 'userId' })
    userId!: string;

  @OneToOne(() => User, (user) => user.localAccount, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'userId' })
    user!: User;
}
