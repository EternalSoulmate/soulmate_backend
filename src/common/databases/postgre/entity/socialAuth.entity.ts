import {
  BaseEntity,
  Column,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
} from "typeorm";
import { User } from "./user.entity";

export enum Provider {
  GOOGLE = "google",
  KAKAO = "kakao",
  APPLE = "apple",
}

@Entity("socialAuth")
export class SocialAuth extends BaseEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: "varchar" })
  socialId: string;

  @Column({ type: "varchar" })
  provider: Provider;

  @OneToOne(() => User)
  @JoinColumn()
  user: User;
}
