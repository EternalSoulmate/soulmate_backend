import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  JoinColumn,
  OneToOne,
} from "typeorm";
import { BaseEntity } from "./base.entity";
import { LocalAuth } from "./localAuth.entity";
import { SocialAuth } from "./socialAuth.entity";

@Entity("users")
export class User extends BaseEntity {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ unique: true })
  email: string;

  @Column({ type: "varchar" })
  name: string;

  @Column({ type: "varchar", nullable: true })
  profileImage: string;

  @Column({ type: "boolean", default: false })
  isVerified: boolean;

  @OneToOne(() => LocalAuth)
  @JoinColumn()
  localAccount?: LocalAuth;

  @OneToOne(() => SocialAuth)
  @JoinColumn()
  socialAccount?: SocialAuth;
}
