import { DeleteUserResDto } from './deleteUser';

describe('DeleteUserResDto', () => {
  it('holds a boolean success payload', () => {
    const dto = new DeleteUserResDto();
    dto.success = true;
    dto.data = true;

    expect(dto.data).toBe(true);
  });
});
