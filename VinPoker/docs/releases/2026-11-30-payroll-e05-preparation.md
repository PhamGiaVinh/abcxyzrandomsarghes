# Payroll E05: chuẩn bị phát hành, chưa GO production

Gói này giữ nguyên runtime tại `8b10796dcb3f4e03e4da4ab6110a92833d655f9f`
(Draft PR #1830). Chỉ đưa 12 SQL pending đã kiểm thử vào catalog forward
`20270128000356`–`20270128000367`, sau head production đã quan sát là351.
Các slot352–355 thuộc PR khác; không đưa chúng vào gói này.

SQL mới giữ nguyên nội dung nguồn pending đã review, chỉ chuẩn hóa dòng trắng
cuối file thành một LF. Manifest lưu riêng hash pending gốc và hash forward;
helper kiểm tra cả hai và từ chối mọi khác biệt ngoài phép chuẩn hóa đó.
Mỗi file được scaffold
bằng Supabase CLI hiện có rồi đổi sang slot đã kiểm tra collision; không sửa
file migration cũ. Catalog toàn cục và manifest E05 ghi identity/hash chính xác, checker giữ nguyên.
Registry migration-control của gói protected-nine giữ nguyên10slot và thứ tự cũ;
không trộn reservation E05 vào registry mà runner lịch sử khóa toàn bộ thứ tự.

Manifest `scripts/ops/payroll-e05-release-manifest.json` khóa thứ tự và hash.
Helper `payroll-e05-release-plan.mjs` kiểm tra nội dung và tạo SQL đọc metadata;
không có đường apply, credential hoặc network. CI hiện có chạy thêm contract test
với quyền `contents: read`; không thêm environment, secret hay quyền ghi.

## Bằng chứng và giới hạn

- Local actual Main/AuthProvider + GoTrue + PostgREST trên runtime8b: checkin,
  duyệt/chốt5 triệu, checkout thiếu200 nghìn, duyệt bổ sung riêng, ghi chi200 nghìn
  bị mất phản hồi, phục hồi đúng chứng từ, không trả trùng; ba vai trò,15 kích thước.
- Diagnostic đọc nguồn:20 mẫu mỗi vai trò khi điều hướng tuần tự PASS. Chủ CLB
  đơn lẻ20 mẫu có p95 mở nguồn201ms. Đây chưa phải workload200 mẫu, hosted Auth,
  Realtime hay kết quả capacity production.
- Các lần đọc song song trước có timeout và một native process exit0xC0000409;
  giữ nguyên bằng chứng lỗi, chưa kết luận nguyên nhân hoặc tuyên bố đã sửa.
- Preflight production chỉ đọc qua CLI, project ref đã kiểm tra:38 hàm hiện có,
  21 bảng,146 constraints,596 triggers,362 ACL cột; ledger không có cả12 identity
  mới,12 identity pending cũ hoặc semantic name tương ứng.
- Fingerprint storage production `74e12a3bc8f4f5cc4abc3a1910307a92`, helper
  `dd62da07dc4d720445cbf5cbfe01c9e3`, adjustment guard chưa tồn tại: khớp đầu vào362.
  Không suy diễn rằng mọi guard trung gian của cả12 migration đã được nghiệm thu.
- Query metadata đầy đủ chạy được trên clone local với ledger fixture rỗng rõ ràng;
  clone này chỉ xác minh SQL collector, không được dùng làm baseline production.

Evidence riêng trên máy: `D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/`.
Không đưa token, row nghiệp vụ thật hoặc bản backup khách hàng vào repo.

## Cổng còn phải hoàn tất

1. Kết luận lỗi đọc lặp, chạy workload đủ mẫu và đối chiếu các ca E05/E10 còn thiếu.
2. Fresh backup mã hóa, restore tách biệt; thử toàn bộ12 bước trên baseline mới
   và đối chiếu guard trước/sau, cả tenant linkage và dữ liệu đã trả bất biến.
3. Chốt frontend/Edge/flag consumer manifest, hosted UAT và smoke/rollback cụ thể.
   Hai cờ Dealer Control invitations vẫn OFF ở cả frontend và backend; không
   phát hành invitation SQL/Edge cùng gói này. OFF không thu hồi lời mời đang chờ.
4. Review độc lập bản phát hành cuối, CI đúng SHA, rồi xin owner duyệt đúng gói
   merge/apply/deploy/flag. Phê duyệt recovery #1818 không cấp GO cho gói lương.

Nếu rollback: HOLD thao tác bổ sung mới, giữ reader tương thích và chứng từ đã ghi;
không nối các rollback cũ để mở lại quyền rộng hoặc xóa lịch sử chi tiền.
Goal0–6/E01–E10 vẫn mở; payroll local PASS không đóng các module khác.
