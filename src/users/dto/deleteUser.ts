import { BaseResDto } from '../../common/dto/baseRes.dto';

export class DeleteUserResDto extends BaseResDto<boolean> {
  data!: boolean;
}
