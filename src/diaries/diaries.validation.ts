import { endOfDay, isAfter, isBefore, isValid, startOfDay } from 'date-fns';
import { getDateDto, GetDiaryByDateRequestDto } from './dto/getDiaryByDate.dto';
import { DiariesException } from './diaries.exception';

export async function stringStartEndDateValidation(
  year: number,
  month: number,
  date: number,
): Promise<getDateDto> {
  const startDate = new Date(year, month, date);
  const endDate = new Date(year, month, date);
  if (!isValid(startDate) || !isValid(endDate)) {
    throw DiariesException.InvalidDate();
  }
  if (isAfter(startDate, endDate)) {
    throw DiariesException.InvalidDateRange();
  }
  if (isAfter(endDate, new Date())) {
    throw DiariesException.InvalidEndDate();
  }
  return {
    startDate: startOfDay(new Date(startDate).setHours(0, 0, 0, 0)),
    endDate: endOfDay(new Date(endDate).setHours(23, 59, 59, 999)),
  };
}
