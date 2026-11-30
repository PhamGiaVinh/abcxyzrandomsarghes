# Media theo CLB: đăng trực tiếp, phạm vi server xác minh

Owner chốt ngày2026-11-30: “Được đăng ảnh và bài ngay trong CLB”.
Media được gán CLB nào thì đăng ở CLB đó; việc gán này không thêm global role
`media`, quyền CMS toàn site, quyền Marketing hoặc quyền tại CLB khác.

Production preflight chỉ đọc xác nhận `club_media`, `tournament_photos`,
`media_club_ids` và `is_club_floor_or_media` chưa có. `news_posts` hiện là CMS
toàn site, không có `club_id`. Dùng bảng mới `club_media_posts` cho bài CLB,
giữ nguyên dữ liệu và chính sách CMS cũ. Đây là đường đăng trong ứng dụng;
không nối publisher Telegram/Facebook hay dịch vụ gửi bài bên ngoài.

## Đường sử dụng tối thiểu

1. Super-admin gán Media theo CLB trên màn nhân sự hiện có, kể cả khi người đó
   không có global Media role. Server kiểm tra lại quyền người gán và CLB.
2. Media mở workspace, chọn một CLB từ scope đã xác minh. Đăng bài trực tiếp;
   màn công khai đọc đúng bài của CLB đó. UUID intent được giữ khi mất phản hồi,
   cùng intent trả lại cùng bản đã lưu; nội dung khác cùng ID bị từ chối.
3. Media/Floor quản lý ảnh giải thuộc CLB hợp lệ. Phản hồi đọc muộn, đổi actor,
   đổi phiên và đổi giải không đưa dữ liệu/nút của scope cũ trở lại.
4. Khi thu hồi membership, request mới bị từ chối tại DB/Storage. Workspace
   đang mở gỡ quyền trong lần kiểm tiếp theo; quyền CLB khác còn nguyên.

## Backend và dữ liệu

- Tạo mới `club_media` theo identity đã có trong client, với RLS và grant tối thiểu.
- Tạo mới `club_media_posts`, indexed theo `(club_id,published_at,id)`, cùng RPC
  publish/list caller-bound. Author, CLB và thời điểm công bố do server xác minh.
  Public chỉ đọc nội dung đã công bố của CLB được yêu cầu; không có raw write
  cho anon/authenticated. Không thêm lịch đăng, pipeline duyệt hoặc publisher ngoài.
- Tạo mới gallery metadata theo schema nguồn đã đọc, cùng helper caller-bound.
  Không replay các migration20261023/26 đã archive; không backfill ảnh đang có.
- Bucket `tournament-photos` đang được Tracker dùng cho
  `tourUUID/seat-avatars/fileUUID.ext`. Gallery dùng `tourUUID/fileUUID.ext`.
  Policy mới chỉ cấp quyền trên đường gallery hai segment; bảo toàn policy
  Tracker, không cấp Media quyền xóa seat avatar hoặc đổi ảnh roster.
- Ảnh/bài công khai là nội dung công khai; quyền xuất bản/sửa/xóa vẫn theo CLB.
  Không đổi policy của Finance, Payroll, Auth roles, global News hoặc bucket khác.

## Kiểm chứng và phát hành

Mode CRITICAL. Native PostgreSQL/Auth/PostgREST/Storage dùng DB và thư mục mới,
không dùng lại constructor trên fixture lương đã trả. Storage artifact native
v1.82.1-r0 từ `supabase/slim-services` đã đối chiếu archive/manifest/SBOM digest;
không chạy lại service đang dùng của PokerLab.

Ca bắt buộc: MediaA không có global role vẫn đăng A; B bị từ chối; hai người cùng
CLB; một người ở hai CLB; retry/mất phản hồi; request clubA/objectB; thay actor;
thu hồi A trong lúc màn mở nhưng B còn quyền; Floor chỉ thao tác gallery;
Tracker seat-avatar cũ vẫn chạy; payload/path sai bị chặn; public gallery/post
đọc được qua API thật. Tất cả deny cases giữ số dòng/tệp không đổi.

Frontend flag mới mặc định OFF. Trước production: exact SQL/hash/collision,
backup/restore, independent audit, hosted UAT, rollback giữ dữ liệu công bố,
owner GO đúng SHA/migration/flag. Chính sách đăng trực tiếp không tự cấp GO apply.
