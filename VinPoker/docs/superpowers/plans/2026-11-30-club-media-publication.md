# Kế hoạch vertical slice Media CLB

Base `8b4a60e85f11894d5dea620109e45bfba81718f6`, branch
`codex/media-club-publication`, một writer. Spec:
`docs/superpowers/specs/2026-11-30-club-media-publication.md`.

1. Khóa preflight hiện có và tạo regression native cho allow/deny/idempotency,
   chạy RED trước SQL mới. Dùng DB clone mới, không sửa dữ liệu lương đã trả.
2. Scaffold migration forward mới bằng CLI, kiểm tra collision trước khi chọn
   version368 hoặc slot mới hơn. Guard object/role/storage-path baseline và ghi
   rollback HOLD; catalog pin exact hash, không sửa registry protected-nine.
3. Implement membership/RPC/posts/gallery RLS nhỏ nhất qua test native GREEN.
   Kiểm tra raw writes, giả actor, foreign IDs, role withdrawal và Tracker prefix.
4. Viết component regression cho scoped workspace/publish/withdrawal; RED rồi
   implement frontend theo token hiện tại, reuse selector và ảnh giải. Flag OFF.
   Gán Media CLB không gọi grant global role. UI owner không nhập UUID kỹ thuật.
5. Khởi chạy official native Storage đã kiểm digest ở loopback/thư mục mới,
   JWT RAM-only, file backend, tắt S3/queue/transforms/Logflare. Không tự refresh
   hash migration đã review. Kiểm actual login→publish/upload→public receiver,
   retry/lost-response và revoke qua API/Storage thật.
6. Full typecheck/build tuần tự, focused regression, independent read-only audit,
   Draft PR và CI exact head. Ghi rõ local/hosted và bằng chứng còn thiếu.

Không mở rộng publisher ngoài ứng dụng, không thay global CMS, không deploy,
apply production hay bật flag trong các bước BUILD này. Workload sáu actor của
goal tổng là gói khác, chưa được thay bằng các phép đọc lương chẩn đoán.
