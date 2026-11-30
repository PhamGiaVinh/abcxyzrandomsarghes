# Tích hợp Cashier/SePay vào Goal0–6

Mode CRITICAL, một writer; branch codex/cashier-reconciliation-integration từ Media0dc223bb6 (Draft1833), cha1832/1831. Chưa cấp quyền merge/apply/deploy/flag production.

Phạm vi: khôi phục các capability đã được kiểm chứng ở K01head14533b495 và Cashier scope8245e2dd0 vào bộ source hiện tại. Giữ A1 parseCashCount strict, L08/L10 Payroll và Media. SePay scoped handoff mặc định OFF. Không đổi giá, số tiền, kết quả hoặc cách ghi nhận nghiệp vụ để làm test xanh.

1. Chọn đúng hooks/current membership, linked SePay reader, scope history/export và hai pending SQL nguyên bản. Chỉ nối link ở Workbench; không mang theo code tiền đầu/chốt ca cũ. PASS source integration và218 focusedtests.
2. tsc-b/build tuần tự trên máy RAM hạn chế. Đối chiếu dependency source/SQL live metadata; không suy diễn source hoặc fixture đã áp dụng thành production.
3. Clone native TEST hiện tại sang vinpoker_ops_cashier_integration_20261130 sau guard port5548/datadir. Reuse actual Main/AuthProvider/GoTrue/PostgREST K01 và history browser harness, fixture ID mới, kiểm A→B/pending journal/revoke/export. Không sửa fixture lương đã trả.
4. Chứng minh qua producer thật ca đã thu100k→bankmatch→duplicateevent. Đọc seam/contract hiện có trước khi quyết định cách ghép, không seed một journal thay bằng chứng producer. Nếu cần đổi chính sách tiền hoặc phân biệt một/two actual payments, chốt nghiệp vụ trước implementation.
5. Native SQL/RLS/adversarial checks theo dependency bị đổi; independent audit chỉ đọc; Draft PR/CI exacthead. Giữ các bằng chứng cũ còn khớp; không chạy lại toàn bộ không có lý do.

Goal tiếp theo còn Finance/F&B writer-chain và attribution, exact workload6actors/200mẫu/5s +2revenuewriters1/s20min, CRM forecast immutable-asof/1-1-2-4 và Satellite/E10; backup/restore, manifest/rollback, owner GO, production apply/deploy/liveverify.
