# K04 — phân bổ chi phí lương theo phút đã xác minh

CRITICAL BUILD, tiếp nối Draft1838 tại `8b80df02641a4d10039fcab8f9ba6993abfd5f0b`. Owner đã chốt chính sách trong chat: phút xác minh được ở giải nào thì phân bổ chi phí ở giải đó, phần còn lại giữ “Chưa phân bổ”. Không đổi số tiền nhân viên nhận. Chưa có GO production.

## Hành vi

Migration additive374 lưu các revision phân bổ bất biến, tách khỏi chứng từ lương. Public RPC chỉ nhận CLB, kỳ, expected revision và request UUID; không nhận số tiền, phút hay tỷ lệ do client quyết định. Capture gate và frontend flag `VITE_WAGE_MINUTE_ATTRIBUTION_V1` mặc định OFF. Owner/accountant đúng CLB có server scope; raw private tables/helpers không được cấp quyền cho client. Accountant UI chỉ đọc, không có nút capture và không đổi quyền Ops owner-only.

Nguồn chi phí dùng cùng cơ sở Finance: dealer payroll không excluded, staff FT locked/paid và dealer/staff PT nonvoided. Không cộng lại PT monthly summary. Dealer PT chỉ phân bổ khi frozen paid rate_segments khớp attendance đã đóng và có bằng chứng thực thi/đóng phiên hợp lệ. Chỉ status completed không đủ. Context chồng chéo, legacy, thiếu audit hoặc bị sửa sau khi đóng giữ chưa phân bổ. Nếu boundary audit cho phép client ghi hoặc sở hữu bảng thì không tin audit. Không sửa dealer writer, lương, RLS/grants của audit hoặc các migration cũ.

Lương FT/generic staff hiện chưa có frozen work context đủ bằng chứng nên giữ toàn bộ ở chưa phân bổ. `should_audit_version` hiện mặc định false: bản này không tự tạo nguồn audit mới và không đảm bảo mọi giờ vận hành đều phân bổ được. Chia tiền nguyên theo largest remainder, bảo toàn tổng từng nguồn; phút không biết trả NULL.

Kỳ hiển thị dùng identity tháng ổn định. Query nguồn chặn trên tại thời điểm statement, tránh kéo nguồn tương lai vào báo cáo; refresh Finance month-to-now không làm mất snapshot. Thay đổi nguồn chỉ đánh dấu bản cũ, xác minh tiếp tạo revision mới. Retry mất phản hồi dùng lại UUID, không ghi lại khoản lương.

## Bằng chứng TEST

- `D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/k04-minute-allocation/qualified-fresh-replay.json`: full374 replay trên clone TEST mới `vinpoker_wage374_qualified_20261201:5549`, SQL SHA256 `9402f5d287cb1eff9b298c9bc95d10b784bbe2add91e4669ea0580f6c29810c7`. Clone binary pipe, không tạo plaintext dump; source ACL được giữ trong binary dump. Control manifest giữ10 reservations.
- `qualified-native.log`, `qualified-rounding.log`, `qualified-one-dong.log`, `qualified-fractional.log`: public salary writer tạo nguồn500k rồi report300k/100k/100k; Finance tổng500k và payment hash không đổi. Kiểm scope, stale/mismatched intent, immutable revision, source drift, provenance, future period và audit trust. Fixtures rollback. Chưa tuyên bố native negative-payment qualification.
- `qualified-concurrency.log`: năm ca hai backend thật, quan sát Lock wait; cùng UUID một snapshot, khác UUID cùng expected một commit, revoke/HOLD khi chờ bị từ chối, source drift giữ nhất quán MVCC rồi đánh dấu stale. Financial fingerprint không đổi.
- `actual-producer-verification.json`: public Floor open→reserve→execute→checkout→pay thật trong TEST riêng. Đọc lại cùng khoản20197đ,12đ đủ proof và20185đ chưa phân bổ. Audit được bật tường minh cho reservation TEST này; không replay constructor hoặc trả thêm lương.
- `../k04-minute-dom/runtime-verification.json`: actual Main/AuthProvider/GoTrue/PostgREST, owner500k/300k/100k/100k, mất ACK rồi retry cùng intent, refresh/reopen cùng bản, viewport320/375/414/768. Payment fingerprint giữ nguyên. Không stub Auth.
- `../k04-minute-scope-dom/runtime-verification.json`: accountant đăng nhập `/accountant`→Báo cáo, đọc cùng bản, không gọi capture; foreign CLB403/42501. Thu hồi quyền làm thẻ đang mở ẩn số liệu khoảng5giây rồi phục hồi TEST membership. Payment fingerprint trước=sau. WebSocket503 trong hai harness K04, không dùng làm bằng chứng Realtime hay tải.
-40 targeted tests/6files PASS; targeted ESLint PASS, full `tsc -b` và Vite build PASS, catalog/control/credential guards PASS. Native scripts kiểm loopback, database prefix và TEST datadir trước khi chạy. Các lượt lỗi được giữ riêng, không tính PASS.

## Rollback và mức hoàn tất

Rollback bằng tắt consumer/capture gate, giữ nguyên snapshots và chứng từ. Không xóa lịch sử hay tính lại tiền để rollback. Chưa merge/apply DB/deploy/bật cờ production. Không sửa migration ledger production, không ghi secret ra artifact.

K04 đạt local slice trong môi trường đã nêu; chưa đạt PRODUCTION COMPLETE hoặc toàn bộ Goal0–6/E01–E10. Vẫn cần cùng fixture xuyên Cashier/Floor/FNB/lương/Series,200 mẫu mỗi thao tác với6 nhân sự, hai revenue writers1/s mỗi bên trong20phút, reconnect, CRM/Satellite, backup/restore và release manifest sáu lớp trước owner GO và live verification. K04 standalone fixture không thay thế các yêu cầu này.
