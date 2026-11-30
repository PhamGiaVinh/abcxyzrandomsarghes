# Cashier / SePay — tích hợp scope hiện tại

CRITICAL Draft, base Media0dc223bb6 / PR1833, chưa production GO.

Tích hợp K01head14533b495 và Cashier scope/history8245e2dd0 vào bộ source tổng. Gán quyền hiện tại do server; liên kết từ tour B giữ đúng CLB/giao dịch B; màn toàn CLB chỉ xuất hiện khi chọn rõ. Thu hồi A loại bỏ hàng/hộp thoại A và giữ B; journal A không bị xóa để giả hoàn tất. Xuất lịch sử xác minh lại quyền ngay trước tải file, loại các dòng bị thu hồi.

Giữ nguyên A1 parseCashCount, handlers cash intent, Payroll/L08/L10 và Media. Hai pending SQL nhập nguyên bản, chưa promote/apply production:

- `20261119094202_sepay_cashier_settlement_scope_v1.sql`: f19f47ebe1ee7c2bc2b50fb0898335a721eefb1c3dcb2741d4fd766b83d3cc76 (LF).
- `20261126215845_cashier_club_scoped_staking_reads_v1.sql`: f6b2d4e6bed99cdf50ecc6d0f56467c1c928ec55a7423e550abf66225c3e96b0 (LF).

`sepayScopedHandoff` chỉ bật bởi VITE_SEPAY_SCOPED_HANDOFF_V1=true, mặc định OFF. Đây không phải quyền flip production.

## Đã xác minh

- 218 test/6 files PASS; tsc-b PASS; Vite build PASS. Lint targeted0errors/2warnings ref-generation, actionlint2workflows PASS; diffcheck PASS. Di chuyển một eslint comment về đúng RPC line, không đổi runtime.
- Actual Main/AuthProvider/GoTrue/PostgREST K01 PASS trên clone riêng vinpoker_ops_cashier_integration_20261130. Live revokeA4536ms, B vẫn đọc/mở hộp thoại được, journal được giữ, không money writer. History runtime PASS: header A bị thu hồi, B còn quyền; hai workbook chứa đúng B, cached admin không cấp quyền; row/financial fingerprints không đổi.
- Independent source integration review PASS. Workbench chỉ nhập links/helper/import SePay, không nhập lại parser cũ.
- Native manual-bank probe gọi writer công khai thật, actual webhook handler với SQL transport và API-ingest fixture: one100k/one settlement/one entry/one receipt, original rake20k/collected100k giữ nguyên sau APIverify/duplicate/retry. Lần đầu chỉ lệch report asOf; giữ failure, sửa so sánh observationclock và resume trên chính chứng từ, không tạo payment khác.

## Giới hạn quan trọng

Probe native manual-bank có webhook chưa xác minh trước manual confirm. Màn SePay hiện chỉ liệt kê API-verified transfers, nên proof này KHÔNG chứng minh capability UI “ghi đã nhận trước khi có bất kỳ sự kiện SePay nào”. E10f đầy đủ còn thiếu.

Owner ngày30/11 đã chốt luồng bổ sung: Cashier ghi phiếu chuyển khoản đã nhận/chờ đối soát; người có quyền ghép bank API-verified vào đúng phiếu, chỉ bổ sung liên kết, không thêm thu; duplicate inert. Tiền mặt là khoản riêng. Đây là logic được duyệt cho BUILD tiếp theo, chưa production GO. Không tuyên bố goal tổng hoặc release complete.

Evidence: D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/ gồm cashier-integration-regression.log, cashier-integration-typecheck.json, cashier-integration-build.json, cashier-integrated-browser/k01-verification.json, cashier-integrated-browser/history/runtime-verification.json, cashier-manual-bank-native.json và failure gốc được giữ riêng.

Rollback nguồn dùng flagOFF giữ public readers/receipt; mọi thay đổi DB/RLS giữ owner gate, dữ liệu/nhật ký không xóa. Gói mới manual-bank phải có guard, test retry/concurrency/rounding/conservation, compatibility/HOLD và rollback evidence trước finalGO.
