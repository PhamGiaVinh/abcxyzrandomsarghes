# V11: chạy lại kiểm thử trên DB trống

Đọc `AGENTS.md`, `code.md` và `SHIP_AND_TEST.md` trước khi phát hành. Lệnh dưới đây chỉ chuẩn bị và kiểm TEST; không cho phép merge/apply/deploy production. Không chạy lại toàn bộ workload đã đạt chỉ để tạo thêm log.

## Bộ này kiểm gì

`club-expense-requests-runtime.mjs` tạo DB mới bằng `template0`; chạy migration Auth thật bằng lệnh `auth migrate`, sau đó mới `serve`; restore public schema đã chốt; apply đúng source migration V11 đang chờ. Không clone schema Auth của một phiên cũ và không tạo giả dòng `auth.sessions`.

Các ca: đăng ký/đăng nhập thật; xác nhận session nằm trong đúng DB mới; actor/CLB/anonymous; gửi trùng đồng thời; hai quyết định chủ cùng revision (một200, một409); hai xác nhận chi cùng intent (một60000); đọc receipt sau mất xác nhận; bảy suite SQL rollback-only; logout một session trong khi session khác vẫn tồn tại, cả sáu RPC phải từ chối session đã logout. Chốt fingerprint sổ trước/sau các ca rollback và logout.

Không thay cho kiểm SDK/browser, tải200 mẫu, schema tích hợp finance420, hosted gateway, backup/rollback hay owner UAT. Không gọi Daybreak. Không sửa hook hoặc required checks để chạy qua.

## Điều kiện bắt buộc

- Node22+; PostgreSQL17 thực sự lắng nghe loopback, `postgres` trong cluster TEST được sở hữu; thư mục data phải khớp giá trị khai báo. Không dùng port forward tới project thật. Không dùng `DATABASE_URL` production.
- Binary Linux amd64 đã định danh, chạy trực tiếp trên Linux hoặc qua WSL trên Windows. GoTrue2.198.0 SHA256 `4f8d02536bd885708ee14e9c28dff0a28929c12c1285042cee5f8439c23822b8`; PostgREST14.10 SHA256 `f7934270752251bf27cb0f2cb60b3adefcde484dec3cfb0b5cd3a9deda07a62c`. Giữ thư mục migrations đi cùng Auth. Runner không tự tải/cài binary.
- `live-public-schema.sql` đúng SHA256 `d23cfa75a7381453ba0d6216346f6460c816a3b1525ef5d47984c3a995ddc56a`. Dùng quy trình kiểm provenance hiện có ở `floor345-runtime-integration.yml`; không đổi sang snapshot khác khi artifact bị404. Đây không phải artifact35fc của CI cũ đang lỗi.
- DB đích chưa tồn tại; tên bắt đầu `vinpoker_ops_expense_`, chỉ chữ thường/số/underscore. Chọn tên mới cho mỗi lần kiểm có lý do. Thư mục evidence cũng mới. Giữ DB/log lỗi cũ; không drop/reset để chạy lại.

Nguồn binary: [Auth2.198.0](https://github.com/supabase/auth/releases/tag/v2.198.0), [PostgREST14.10](https://github.com/PostgREST/postgrest/releases/tag/v14.10). Binary tự build từ tag chưa tự động có cùng byte hash; không sửa pin để bỏ qua. Cần xác minh provenance và qualification riêng trước khi thay pin. Trên máy hiện tại đã có các binary/cache ở ví dụ dưới, không cần dựng thêm ERP/HR hay cài Docker để kiểm V11.

## Windows + WSL, từ thư mục VinPoker

Trước lệnh này, xác minh cluster TEST đang chạy tại port đã chọn. Không tự start một cluster không biết nguồn. Không restart một runner chỉ vì chưa thấy output; kiểm process/session đang chạy trước.

```powershell
node --test scripts/ops/club-expense-requests-runtime.test.mjs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$env:PGHOST='127.0.0.1'
$env:PGPORT='5588'
$env:PGUSER='postgres'
$env:EXPENSE_TEST_CLUSTER_DIRECTORY='/tmp/vinpoker-scheduled-source-20261205-v1/data'
$env:EXPENSE_TEST_DATABASE='vinpoker_ops_expense_portable_unique_run'
$env:EXPENSE_TEST_PSQL='D:/tools/PostgreSQL-17.11/bin/psql.exe'
$env:EXPENSE_TEST_AUTH_BINARY='/tmp/vinpoker-auth-v21980.QM5yMS/bin/auth'
$env:EXPENSE_TEST_AUTH_MIGRATIONS='/tmp/vinpoker-auth-v21980.QM5yMS/migrations'
$env:EXPENSE_TEST_REST_BINARY='/tmp/vinpoker-whole-tour-new.tWtJQQnW/postgrest.lZD1tP/postgrest'
$env:EXPENSE_TEST_SCHEMA_DIRECTORY='D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/v09-scheduled-arrivals/reviewed-schema'
$env:EXPENSE_TEST_OUTPUT_DIRECTORY='D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/v11-expense-approval/portable-unique-run'
$env:EXPENSE_TEST_AUTH_PORT='5610'
$env:EXPENSE_TEST_REST_PORT='5611'
node scripts/ops/club-expense-requests-runtime.mjs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
```

Các đường dẫn trên là cache hiện có trên máy owner, không là default trong code. Nếu cache thiếu, dừng ở đúng dependency đó; không gọi API production để bù dữ liệu.

## Linux

Khai báo cùng các biến bằng `export`. `EXPENSE_TEST_PSQL` trỏ tới `psql` Linux; schema/output phải là đường dẫn Linux; binary/migrations là đường dẫn Linux. Chạy cùng `node scripts/ops/club-expense-requests-runtime.mjs`. Nhánh Linux cần bằng chứng thực riêng trước khi báo đã đạt trên Linux/CI.

Workflow `.github/workflows/club-expense-requests-disposable.yml` chạy cùng runner trên Linux/Node22/PostgreSQL17 loopback. Nó lấy nguyên artifact d23c cùng provenance từ recovery run đã định danh, trích Auth từ image2.198.0 và PostgREST14.10 từ release, rồi đối chiếu byte hash trước khi chạy. Không cần `npm install`, không dùng credential production. Chỉ upload JSON proof đã lọc; không upload schema, Auth DB, secret hay log service. Chờ đúng run/SHA thành công trước khi ghi Linux/CI PASS. Workflow này không thay thế hoặc bỏ check artifact cũ35fc đang404.

## Đọc kết quả và tiếp tục

1. Chỉ báo đạt khi exit0, `expense-runtime.json` không có FAIL và toàn bộ stage dự kiến xuất hiện. Bốn test cấu hình không phải runtime PASS. `expense-progress.json` ghi PID/stage khi đang chạy, không chứng minh process còn sống hay đã đạt: phải kiểm handle/PID thực. Nếu host crash chưa có file kết quả cuối, giữ checkpoint và DB; không gọi là PASS hoặc tự reset.
2. Đối chiếu `sourceHead`, `runnerSha256`, `migrationSha256` với source thực đã commit. Nếu source lúc chạy chưa commit, lập receipt mapping blob/hash; không đổi raw artifact để giả chạy đúng SHA.
3. `PT409` là xung đột revision của ứng dụng; không dùng custom `40001` cho trường hợp này. PostgREST14 có thể lặp `40001` thay vì trả lỗi. Giữ mã native của lỗi isolation thực. [Supabase KB](https://supabase.com/kb/troubleshooting/high-cpu-and-infinite-transaction-retries-when-using-custom-error-codes-in-rpc-functions-77326b), [PostgREST custom HTTP errors](https://docs.postgrest.org/en/v14/references/errors.html#raise-errors-with-http-status-codes).
4. Runner giữ DB, dừng đúng Auth/REST process mà nó mở. Xác minh PID đã thoát. Cluster PostgreSQL do người điều khiển quản lý, runner không stop/drop nó. Nếu không cần kiểm tiếp, park đúng cluster đã xác minh.
5. Khi lỗi: giữ JSON, stage, source và DB. Sửa nguyên nhân nhỏ nhất. Ca source thay đổi cần kiểm lại lớp bị ảnh hưởng; không giả đạt dựa vào log cũ hoặc nới timeout.

Native SQL fixtures chỉ nhận DB prefix đúng và comment `vinpoker-expense-requests-disposable-v1`, do runner ghi sau khi xác minh cluster. Marker chỉ là chốt TEST, không phải quyền nghiệp vụ. Auth claims trong suite SQL lấy session thật do Auth đã tạo; chỉ nằm trong transaction rollback. Không sửa fixture guard để chạy trên project thật.
