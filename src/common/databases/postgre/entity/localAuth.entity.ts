import {
  BaseEntity,
  Column,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from './user.entity';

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
