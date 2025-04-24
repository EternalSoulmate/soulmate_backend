import { BaseEntity, Column, Entity, PrimaryGeneratedColumn } from "typeorm";

@Entity("social_auth")
export class SocialAuth extends BaseEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: "uuid" })
  userId: string;

  @Column({ type: "varchar" })
  socialId: string;

  @Column({ type: "varchar" }) // 유동적인 social 로그인 추가를 위해서 varchar로 설정
  provider: Provider;
}

export enum Provider {
  GOOGLE = "google",
  KAKAO = "kakao",
  APPLE = "apple",
}
