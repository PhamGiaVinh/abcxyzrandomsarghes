import {expect,it} from 'vitest';
import {paidSeatReason} from './paidSeatReason';

it.each([
  ['starting_stack_missing','chưa cấu hình stack khởi điểm'],
  ['player_already_active','người chơi đã có lượt đang hoạt động'],
  ['tournament_not_open','giải không mở'],
  ['internal_database_error','cần kiểm tra bàn và ghế'],
  [null,'cần kiểm tra bàn và ghế']
])('explains seat error %s without exposing internal details',(reason,label)=>{
  expect(paidSeatReason(reason)).toBe(label);
});
