# F&B: đăng ký đúng kênh Realtime đã công bố

CRITICAL BUILD, tiếp nối Draft1837 tại `f9f35263f49cb97238c07e4f7fa0ff6821d60059`. Không apply DB, đổi publication production, bật cờ hoặc deploy production.

## Lỗi và bản sửa

Card phân bổ nguồn đăng ký cả `fnb_orders` và `fnb_order_events` trong cùng channel. Định nghĩa publication production chỉ chứa bảng đầu. Trên dịch vụ Realtime thật, WebSocket/channel có thể báo `SUBSCRIBED` nhưng PostgreSQL sau đó trả `system:error` cho binding bảng audit. Vì vậy không thể dùng trạng thái channel làm bằng chứng CDC sẵn sàng.

Bỏ binding bảng audit chưa công bố. Giữ `fnb_orders` theo đúng CLB, actor và session hiện tại. Các writer thanh toán, món tặng, hủy/hoàn trong migration304 đều cập nhật order trong cùng transaction; metadata hoàn giá vốn cũng đã commit khi notification được đọc. Shipping hoàn tất cập nhật order trong235. Bốn nhánh nhận diện doanh thu/giá vốn373 vẫn có notification tương ứng. Không sửa writer, số tiền, reader, quyền hay migration.

## Bằng chứng

- Test mới thất bại trước sửa vì có thêm binding audit; sau sửa 18 test ở card/parser PASS.
- `D:/tools/vinpoker-realtime-test/realtime-smoke-verification.json`: đăng nhập GoTrue thật, hai tài khoản, WebSocket/Realtime/WAL và RLS thật. Chờ cả PostgreSQL `system:ok` và subscription server trước tạo đơn pending bằng public RPC. Owner nhận đúng một INSERT; tài khoản CLB khác không nhận. Hủy đơn qua public RPC; không có thanh toán hay đổi tồn kho. Binding hai bảng tái hiện `system:error` cho audit table. Đây là SDK smoke, không phải bài tải.
- `D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/fnb-source-realtime-dom/runtime-verification.json`: actual Main/AuthProvider, GoTrue, PostgREST và Realtime thật; chủ CLB đăng nhập, mở báo cáo. Assert mọi ô nhóm và tổng200k/COGS90k/contribution110k trên DOM, nhận PostgreSQL `system:ok` cho kênh source, không `system:error`, financial fingerprint trước=sau. Không stub WebSocket, không ghi chứng từ mới trong lượt DOM này.
- Full `tsc -b --pretty false` PASS; targeted ESLint và `git diff --check` PASS. Actual Main bundle5511 inputs chạy qua runtime trên; không chạy lại full Vite để tránh ghi thêm build lớn không cần thiết cho bản sửa subscription.
- Auditor chỉ đọc PASS: kiểm tra writer lifecycle và scope/cancellation/cleanup không đổi.

## Môi trường và giới hạn

Đã phục hồi nguyên fixture5548 sau đầy ổ; X200k/Y70k/bank100k và các fingerprints vẫn khớp. Realtime dùng bản sao riêng5549 với logical WAL, role/client ACL kế thừa. Replay đúng350/351 đã có trên production để khớp schema Tracker. Publication khớp **định nghĩa**31 bảng, tất cả `prattrs IS NULL`; không chuyển danh sách cột mở rộng thành danh sách cố định. Lượt dựng sai trước đó và các lượt test lỗi được lưu riêng, không tính PASS.

Runtime TEST: Docker29.10.1 riêng, image `supabase/realtime:v2.177.1` digest `sha256:d7592d8b5dc9dff915ffe4494b32b55cd3e3453f8a60a36ca24e0a97d46b600d`, plugin wal2json2.7-1 được kiểm SHA và trích riêng. Mọi listener được kiểm loopback; secret sinh trong RAM, log được che trước ghi. Image cache lỗi do đầy ổ được thay bằng data-root mới. TEST cần bootstrap `_realtime` và quyền ADMIN cho ba parent roles của backend `supabase_admin` (INHERIT/SET false), ghi rõ trong `realtime-bootstrap-role-delta.json`; không tuyên bố backend role parity với production. Client RLS không bị tắt. Đây không phải chứng minh phiên bản/năng lực production.

Rollback source: revert riêng bản sửa subscription nếu cần; không thay dữ liệu hay schema. Cờ capture/UI giữ mặc định OFF. Các dịch vụ Auth/REST/Realtime và browser của lượt thử được dừng sau chạy; cluster TEST và Docker riêng được giữ cho bài tải tiếp theo.

## Chưa hoàn tất

SOURCE và actualMain DOM/CDC registration đã được kiểm trong TEST. Chưa có phép đo click→DOM, 6 nhân sự/200 mẫu, hai writers1/s20 phút, reconnect hoặc công suất production. Chưa kết luận kênh mixed làm mất mọi thông báo của bảng hợp lệ; bằng chứng trực tiếp là PostgreSQL từ chối binding audit. Full Goal0–6/E01–E10, K04 lương, Series, CRM, Satellite, backup/restore, release manifest sáu lớp, owner GO và live verification vẫn còn mở. Không auto-merge gói critical này.
