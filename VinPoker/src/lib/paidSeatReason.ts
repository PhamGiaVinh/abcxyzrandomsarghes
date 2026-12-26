/** Keep internal database errors out of the cashier worklist and receipt. */
export function paidSeatReason(reason: string | null): string {
  switch (reason) {
    case 'starting_stack_missing': return 'chưa cấu hình stack khởi điểm';
    case 'player_already_active': return 'người chơi đã có lượt đang hoạt động';
    case 'tournament_not_open': return 'giải không mở';
    default: return 'cần kiểm tra bàn và ghế';
  }
}
