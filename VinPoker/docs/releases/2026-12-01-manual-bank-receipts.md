# Chuyển khoản đã nhận, chờ SePay — BUILD qualification

Owner chốt luồng trong chat: Cashier ghi khoản đã thực nhận trước khi có sự kiện ngân hàng; API xác minh về thì người có quyền ghép đúng phiếu, không thu lần hai. Gói này không phải phê duyệt production. Base: Draft #1834, commit `18d028032`; tiếp nối các gói Payroll, vận hành và Media trước đó.

## Capability

Cashier trong đúng CLB/tour/đăng ký chọn tài khoản nhận, nhập số tiền nguyên VND và mã giao dịch vật lý. Server kiểm quyền hiện tại, số còn thiếu, giá chốt, tài khoản và cổng riêng mặc định OFF. Phiếu ghi đã nhận/chờ đối soát; không tạo bank event giả. Đủ tiền sử dụng paid-seating hiện hữu. Hai người ghi cùng chứng từ nhận lại cùng phiếu gốc.

SePay API về: worker giữ pending, không thêm movement. Dialog đối soát chỉ ghép khi đúng tài khoản, số tiền, mã đăng ký và mã giao dịch vật lý. Liên kết thêm một settlement và audit; không thêm tiền/entry/ghế. Finance có tổng pending toàn CLB do server tính, khác loading/lỗi/zero. Unknown request giữ UUID, đọc lại trước retry; cash và bank dùng chung origin Web Lock và chặn journal chéo.

## Source và an toàn

- SQL mới `20270128000371_cashier_manual_bank_receipts_v1.sql`, SHA256 LF `66d00f56d95abfc656e60b15d839328fa1fde54cf7a4c20b147545f4639e98a4`. CLI scaffold mới, forward slot đã kiểm; không sửa migration cũ. Catalog source-only pin, không thay protected registry 10 reservations.
- Exact guard bốn definition/owner/ACL và movement shape trước patch. Private receipt/journal RLS, không cấp raw client quyền; public APIs caller-bound. Composite FK/unique/immutable guards giữ tiền và danh tính gốc. Kiểm quyền lại sau chờ khóa. Server không dùng user_metadata làm quyền.
- UI `VITE_CASHIER_MANUAL_BANK_RECEIPTS_V1` mặc định OFF; server `manual_bank_receipts_enabled` mặc định false. Chưa apply, merge, deploy Edge/frontend hoặc bật cờ production.

## Bằng chứng TEST

Evidence root: `D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/`.

- `pending-bank-final-regression.log`: 232 tests/7 files PASS. Fresh `tsc -b` và Vite build PASS; lint bốn file mới PASS, actionlint workflow PASS; catalog/control/credential guards PASS. Có cảnh báo React act trong test và chunk-size Vite; không coi đó là performance qualification.
- `pending-bank-final-fresh-replay.log`: full SQL trên clone TEST sạch. `pending-bank-hold-refund-native-final.log`: public RPC native, no-event→100k→worker HOLD→explicit association, một movement/entry/seat; partial50k→link→remaining bank/cash; wrong physical reference denied; gate/client activation/bad amounts/payload conflict; refund trước event rồi reconcile sau cancel không mở lại/thu thêm. Test transaction rollback.
- `pending-bank-concurrency.json`: ba ca qua backend độc lập: cùng physical reference chỉ một100k; hai reference cạnh tranh remaining chỉ một khoản; revoke Cashier trong actual advisory lock wait chặn writer.
- `pending-bank-browser/runtime-verification.json`: actual Main/Ops/AuthProvider, GoTrue/PostgREST/Supabase client. Browser ghi100k trước mọi bank row, chủ động mất phản hồi sau commit, reload đọc cùng UUID; event verified sau đó→explicit UI link, một100k/entry/seat/settlement. No page errors; 320/375/414/768 không overflow. Không có Realtime service trong harness, không dùng làm bằng chứng realtime/performance. Các lượt lỗi harness trước được giữ riêng; không chạy lại constructor trên fixture đã trả tiền.
- `pending-bank-browser/source-and-runtime-binding.json`: 13 source hashes không đổi sau runtime, gồm 8 hash lấy trước compile, 12 installed function definition/owner/ACL fingerprints. Fingerprint DB và binding bổ sung ghi sau run.
- `pending-bank-production-reader-compatibility.log`: definition Cashflow production `52e01a2505c215daee561bc31bec419c` chỉ được đưa vào transaction TEST để kiểm native receipt/link/partial/refund. Reader native `df88ce23a1ea0e832402e0fe51867375` kiểm riêng. Không thay definition production.
- Auditor độc lập read-only PASS sau sửa P1: token/parser trước đó thiếu physical reference; có native RED→GREEN giữ failure gốc. Không suy rộng review này thành release approval.

CI tại head `2ebe5a912` phát hiện hai test CashierDashboard không load được vì shared Cashflow import Ops Auth. Đây cũng là lỗi thật khi mở pending summary trong Main shell ở flagON. Đã bỏ phụ thuộc Ops Auth khỏi shared panel: Main và Ops tự truyền actor/session epoch từ provider tương ứng, child remount theo actor/epoch/CLB. `pending-bank-shell-import-red.log` giữ repro; `pending-bank-shell-context-green.log` 57 tests/5files PASS. Auditor read-only PASS delta. Runtime mới fixture2004 kiểm lại toàn luồng và Main report pending1→reconciled0; fixture2003 và bằng chứng phiên bản trước giữ ở `pending-bank-browser-2003/`. Boundary Main/Ops và money-boundary PASS. Không vá bằng cách thêm fake auth config vào CI hoặc bỏ test.

## HOLD / rollback và phần còn lại

HOLD server gate=false chặn receipt mới, giữ đọc/khôi phục/association cũ và worker protection. Native đã kiểm reconcile khi can_record=false/can_reconcile=true. Giữ schema/ledger/audit; không rollback về worker cũ hoặc xóa receipt. Nếu UI mới chưa đủ an toàn, giữ qualified reader/reconciliation cùng backend guards; không chỉ tắt frontend rồi để writer cũ ghi lại khoản thu.

Còn cần: duplicate/reconnect webhook đầy đủ, các consumer Satellite/Finance liên quan và workload tổng đủ mẫu; hosted UAT, backup/restore và manifest sáu lớp. CI historical pre03 artifact của parent #1834 đã hết hạn; không tự thay provenance, skip check hoặc tự miễn admission. Gói này giữ Draft, không gọi READY_FOR_PRODUCTION_APPLY.

CAPABILITY: bankless receipt và explicit bank link chạy được trên ứng dụng local TEST. USER-VISIBLE: YES local. LOCAL E2E: PASS luồng nêu trên. PRODUCTION: NOT_LIVE. Goal0–6/E01–E10 vẫn ACTIVE; workload sáu nhân sự/200 mẫu và hai revenue writers1/s20min chưa PASS, các module khác và release/live verification vẫn tiếp tục.
