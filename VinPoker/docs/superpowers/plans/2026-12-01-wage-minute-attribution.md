# K04: phân bổ chi phí nhân sự theo phút đã xác minh

CRITICAL BUILD; một writer, nhánh `codex/wage-minute-attribution`, kế thừa Draft1838 tại `8b80df02641a4d10039fcab8f9ba6993abfd5f0b`. Dùng quy trình Superpowers: test hành vi server trước, triển khai từng lát, xác minh runtime thật. Không giao việc ghi cho agent khác. Auditor chỉ đọc khi cần.

## Yêu cầu và quyết định

Owner đã chốt trong chat ngày01/12/2026: **“Chốt phân bổ theo phút đã xác minh”**. Ví dụ500k với60%/20%/20% phải thành300k cho A,100k cho B,100k chưa phân bổ. Đây là chi phí báo cáo đã nằm trong Finance, không phải khoản chi mới. Không thay quyền lợi hoặc số tiền nhân viên nhận. Đây chưa phải GO production.

Spec nguồn: `D:/Quy trình/deliverables/VBacker-ke-hoach-tong-phan-quyen-du-lieu-satellite-2026-11-19.md`, K04, và attachment kế hoạch tổng `43b064a8-2395-4a46-86c8-4743c84fdb23/pasted-text-1.txt`, Goal3/E06. Các phần khác của Goal0–6/E01–E10 vẫn mở.

## Thiết kế

Phân bổ ở server từ nguồn chi phí đã lưu và thời gian có bằng chứng. Giữ nguyên cơ sở Finance hiện tại: dealer payroll lưu sẵn theo kỳ giao nhau; staff FT locked/paid; dealer/staff PT nonvoided theo paid_at. Không tính lại lương, không cộng lại PT monthly summary. Lương chưa được xác minh hoặc chưa có liên kết công việc đủ bằng chứng giữ nguyên toàn bộ trong nhóm chưa phân bổ, ghi rõ lý do. Lát runtime đầu tiên dùng khoản dealer PT500k sinh qua public writer hiện có; các loại nguồn khác vẫn phải được cộng vào tổng và giữ chưa phân bổ khi chưa có nguồn phút đã đóng băng phù hợp.

Dealer có `dealer_assignments.attendance_id/table_session_id/assigned_at/released_at/version`; phiên bàn giữ club/tournament/opened_at/closed_at/control_epoch/revision. Chỉ dùng khóa phiên đã lưu, không tra bàn đang mở để gán lại lịch sử. Attendance phải đã đóng, đúng dealer/club và có khoảng thời gian hợp lệ. Clip các khoảng nửa mở vào covered period của nguồn lương, gộp thời gian attendance để không đếm hai lần. Chia tại mọi biên assignment/session/attendance. Đoạn có đúng một context xác minh được mới vào giải; đoạn thiếu, legacy hoặc chồng chéo/mâu thuẫn vào chưa phân bổ. Generic staff chưa có canonical assignment không được suy đoán giải từ tên/chức danh.

PT dealer dùng các `accrual_policy_snapshot.rate_segments` đã lưu trên khoản chi (attendance_id, segment_start/end, elapsed_seconds), không tái dựng từ covered_from/to vốn chỉ là envelope. Snapshot này đã loại reset/reservation và áp dụng rate/eligibility/cap tại thời điểm trả. Kiểm cấu trúc, elapsed khớp biên, attendance/dealer/club và không overlap; malformed/legacy/partial coverage chưa đủ proof giữ chưa phân bổ. Không tính lại số tiền bằng rate hiện hành. Monthly source dùng toàn kỳ nguồn lương, không cắt thành một phần chỉ vì cửa sổ report giao tháng. Thời điểm ghi nhận chi phí vẫn theo Finance; thời gian làm việc dùng để phân bổ, không thay ngày hạch toán.

Chia số tiền nguyên theo trọng số phút chính xác của từng nhóm. Dùng largest remainder với tie-break ổn định, xử lý dấu ở độ lớn tuyệt đối. Tổng phân bổ luôn bằng đúng nguồn chi phí, kể cả tiền lẻ và số điều chỉnh âm. Không cho client gửi amount hoặc phần trăm để quyết định kết quả.

Snapshot phân bổ riêng bất biến, có actor/server timestamp/source fingerprint/policy version/revision. Điều chỉnh tạo revision mới và giữ revision cũ. Dùng expected revision và request ID để chống stale/double-click/retry, khóa riêng hàng phân bổ; không khóa writer lương/dealer. Tính nguồn và context trong cùng MVCC statement. Khi nguồn đổi, báo cần xác minh revision mới; không ghi lại bảng lương hoặc lịch sử allocation. Server và frontend gates mặc định OFF.

Owner/accountant đúng CLB đọc được chi phí phân bổ; không mở quyền writer payroll hoặc raw private snapshots. Nhân viên không thấy lương người khác qua report này. UI thuộc “Tài chính & Đối soát”, không thuộc báo cáo dành riêng nhân sự F&B. Hiển thị tổng nguồn, từng giải, chưa phân bổ, cơ sở kỳ, revision và tình trạng nguồn; không cộng chi phí lần hai.

## Từng lát thực hiện

- [x] Xác minh đầy đủ schema/nguồn Finance và PT covered semantics. Ghi fingerprint của đúng definitions; không đoán cột. Tạo test seed riêng từ candidate đã nghiệm thu, giữ nguyên fixture5548 và các chứng từ gốc.
- [ ] Native test public/server-authoritative seam cho fixture500k/60-20-20 thất bại trước triển khai. Thêm test conservation, phút chồng/thiếu/khác CLB/legacy, tiền lẻ, dấu âm và PT đã vào monthly không bị cộng đôi.
- [x] Tạo migration mới bằng CLI, chọn slot mới sau kiểm tra catalog và chỉ thêm SQL mới. Snapshot/private helper/caller-bound RPC/gates có guard, grants tối thiểu và rollback hướng dẫn. Chạy native tests đến xanh trên DB TEST riêng.
- [x] Hai kết nối thật cho cùng request, khác request cùng expected revision, nguồn đổi khi đọc, điều chỉnh revision; kiểm hash payroll/payment trước=sau. Revision cũ đọc lại đúng số cũ. Accountant bị revoke/foreign actor/anon không đọc hay ghi được.
- [x] UI consumer defaultOFF dùng parser, key actor/session/club/period/revision, hủy stale requests và phân biệt chưa xác minh/rỗng/lỗi. Component regression red→green; actual Main/Auth/REST runtime hiển thị300k/100k/100k, tổng500k và employee vẫn500k.
- [ ] Fresh typecheck/build cần thiết, targeted tests/lint, auditor chỉ đọc; draft PR có CI live và bằng chứng. Không đóng goal tổng từ K04 hoặc source-only.

## Phạm vi file dự kiến

Migration additive mới; native runtime tests trong `tests/ops/`; parser/tests trong `src/lib/`; card tài chính dùng chung trong `src/components/finance/` với accountant consumer chỉ xem nối vào workspace hiện hữu sau khi đọc scope reader; flag mới defaultOFF; source catalog nếu repo yêu cầu; release note của gói này. Không sửa migrations cũ, money writers, payroll calculation, chính sách quyền của module khác hoặc canonical vault.

## Rollback và cổng phát hành

Tắt frontend consumer và server capture gate; giữ snapshots/revisions cùng chứng từ gốc. Không DROP dữ liệu phân bổ hoặc sửa tiền lương để rollback. Production apply/deploy/flag activation chỉ theo runbook, exact release manifest và GO riêng của owner sau UAT. Full workload nhân viên, doanh thu, Series/CRM/Satellite, backup/restore và live verification vẫn là yêu cầu độc lập của goal tổng.

## Checkpoint đã quan sát

Native final clone `vinpoker_wage374_final_20261201:5549`, SQL374 SHA256 `9402f5d287cb1eff9b298c9bc95d10b784bbe2add91e4669ea0580f6c29810c7`:500k/300k/100k/100k, rounding, one-dong, fractional và5ca concurrency PASS. Test signed DTO có; chưa tuyên bố native negative-payment fixture. Actual owner lostACK/retry/reopen và accountant read-only/foreign403/revoke PASS; source500k unchanged. Native provenance negativecontrol giữ riêng. Full workload/common fixture tích hợp chưa hoàn tất.
