# Media theo CLB — chuẩn bị gói review ngày 30/11/2026

Trạng thái: BUILD / CRITICAL, chưa production GO. Base source: Draft #1832,
`8b4a60e85f11894d5dea620109e45bfba81718f6`. Không promote riêng frontend
của nhánh này: source còn chứa các gói Payroll/operations ở các PR cha.
Release tổng phải chốt đúng dependencies, DB, frontend và flags cùng nhau.

Owner đã chốt: nhân sự Media được đăng ảnh và bài ngay trong CLB được phân công.
Gán Media theo CLB không cấp global Media, CMS toàn site hay quyền tiền/lương.
Owner/SA quản lý membership tại server; caller không tự khai author hoặc quyền.
Bài công bố và ảnh được đọc công khai trong đúng CLB/giải đã chọn.

## Thứ tự SQL và identity

Chỉ thêm ba migration mới; không sửa migration cũ, không replay archive.
Các SHA dưới đây chuẩn hóa CRLF thành LF, như checker và Git blob trên CI.

| Version | File | SHA-256 canonical LF |
|---|---|---|
| 20270128000368 | 20270128000368_club_registry_owner_status_authority_v1.sql | `ad05f84f69d1022e42e84c1c3007e1c83f8a8a246aef0bca034755c735043ec5` |
| 20270128000369 | 20270128000369_club_media_membership_posts_v1.sql | `ee6bb575286bbf795e9b2eabc63d06daf4edcaa9bd8d6e6fc9e7d0ca679c5941` |
| 20270128000370 | 20270128000370_club_media_storage_gallery_v1.sql | `bf78ba544bf3c57031028a5edcf594d53db0930e05c8e2105ca73c991ff431b8` |

368 chặn global Media/owner tự đổi owner/status của CLB qua raw UPDATE;
SA và service vẫn giữ đường hợp lệ, luật một CLB/chủ cũ vẫn được kiểm tra.
369 tạo membership, scope, publication và public reader. 370 thêm ảnh/bucket,
gallery, receipt RPC và giữ file đang được tham chiếu. Quyền được kiểm lại sau
chờ khóa; hai caller cùng intent nhận cùng bản đã lưu, không tạo dòng thứ hai.

Bucket tournament-photos còn phục vụ Tracker: gallery chỉ dùng hai segment,
Tracker seat-avatar vẫn dùng ba segment. Không cấp Media quyền xóa seat avatar.
Baseline Storage TEST có 52 policies; production có thêm sáu portrait policies.
370 nhận đúng một trong hai hash đã đọc và không sửa/xóa các policies hiện có.

## Bằng chứng hiện có

- Fresh 368→369→370 trên clone riêng: PASS; ba native SQL suites PASS.
  11 function definition/owner/ACL fingerprints khớp bản API đã chạy thật.
- 7 ca hai backend PostgreSQL với Lock được quan sát: PASS. Thu hồi quyền khi
  chờ advisory/object/metadata lock không cho ghi; DELETE đang chờ không xóa
  được ảnh vừa được công bố. Không thay lock/HTTP budgets để lấy PASS.
- Official GoTrue + PostgREST + Storage: 12 ca API PASS; sáu actor đăng ký và
  đăng nhập thật, Media một/hai CLB, Floor gallery-only, global Media không
  tự có quyền CLB, public post/image bytes, retry, revoke A giữ B, exact removal.
- Native giới hạn gallery: đủ100 từ chối101; gỡ một ảnh rồi retry cùng intent;
  retry receipt tại100 giữ đúng100 dòng. UI vẫn cho đổi giải/gỡ ảnh khác khi
  có intent đang chờ, không khóa operator tại ranh giới sức chứa.
- 101 component/contract/navigation/recovery tests PASS (11 files). Post và gallery giữ
  journal theo actor/phạm vi; reload không tạo ID khác. Public gallery phân
  biệt lỗi đọc với danh sách rỗng, hỗ trợ retry và chặn phản hồi sai giải/muộn.
- Independent backend và UI audit: không còn finding P1/P2 đã xác định trong
  phạm vi review. TypeScript và Vite build bản mới PASS. Actual Main browser journey 7 ca PASS; 10 ảnh ở 320/375/414/768px không tràn ngang, không page error.

Evidence nằm tại `D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/`:
`media-fresh-sql-replay.json`, `media-concurrency.json`,
`media-api/verification.json`, `media-gallery-capacity-native.log`,
`media-capacity-fix-regression.log`, `media-final-ui-regression.log`,
`media-typecheck-live-gallery.json`, `media-build-live-gallery.json`,
`media-browser/verification.json`, `media-browser/browser-verification.json`. Các probe native dùng TEST clone riêng,
không chạy lại constructor trên lương đã trả. Financial/global News fingerprint
trước và sau API khớp; credentials chỉ ở RAM, không nằm trong gói source.

## Lint và giới hạn chứng minh

Lint các file mới PASS. Lint toàn bộ file sửa báo 43 lỗi có sẵn; so sánh từng rule/source với base xác nhận không thêm lỗi. Không tắt rule để lấy xanh. Một catch rỗng mới đã thêm chú thích cho việc bỏ cache JSON hỏng, không đổi runtime.

Hai lượt harness trước timeout tại signup TEST được giữ lại. Probe Auth riêng trả 200; harness dùng Connection: close cho HTTP Node ở loopback WSL, sau đó toàn bộ API và 7 ca UI PASS với budget cũ. Không sửa client production hoặc nới thời gian thao tác.

## Cổng còn lại và rollback

`productionApproved=false`, `applyEnabled=false`.
`VITE_CLUB_MEDIA_PUBLICATION_V1` mặc định OFF; chỉ chuỗi `true` mới bật UI.
Bật ở local TEST để nghiệm thu không cấp quyền bật production.

Trước release: chốt head và CI, actual Main/responsive UAT, hosted matching TEST,
preflight metadata live, backup/restore, rollback evidence và owner GO của đúng
release tổng. Các workload sáu actor/200 mẫu và revenue writers của Goal0–6
vẫn là cổng riêng; 12 ca API ở đây không thay cho bài đo đó.

Rollback ưu tiên HOLD UI/publication actions và giữ nguyên dữ liệu công bố,
receipt, membership và guard hẹp. Không drop bài/ảnh hay phục hồi quyền rộng
để giả rollback. Bất kỳ forward fix hoặc apply/deploy/flag production nào đều
phải nằm trong runbook và GO riêng đã chốt; tài liệu này không thực thi gì.
