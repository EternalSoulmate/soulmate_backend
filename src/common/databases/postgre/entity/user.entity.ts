import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';
import { BaseEntity } from './base.entity';

@Entity('users')
export class User extends BaseEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  email: string;

  @Column({type: 'varchar'})
  password: string;

  @Column({type: 'varchar'})
  name: string;

  @Column({type: 'varchar', nullable: true})
  profileImage: string;

  @Column({type: 'boolean', default: false})
  isVerified: boolean;
} 