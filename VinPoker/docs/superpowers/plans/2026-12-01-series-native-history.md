# E08 — native actual promotion với timestamp do server sinh

CRITICAL BUILD; writer duy nhất, branch `codex/series-native-history`, parent frozen Draft1841/fe72d5901. Chủ CLB yêu cầu chốt số liệu giải TEST đã hoàn tất; RPC đọc đăng ký confirmed trên server và append một revision báo cáo. Khoản thu, lương, snapshot đã đóng băng và công thức đếm/prize contribution không đổi. Không apply production hoặc đổi flag live.

RED đã xác minh trên full-schema clone mới `vinpoker_e08_native_history_20261201` từ clone qualified375/376: giải TEST prefix3801,0 đăng ký, updated_at do server sinh có micro giây. Caller-bound public promotion bị `series_canonical_timestamp_not_millisecond_exact`;0 revision được commit. V_source_ts/v_now đã chuẩn hóa mili giây nhưng fingerprint formatter nhận thẳng event.updated_at/registration.updated_at còn micro giây.

- [x] Bổ sung fixture chỉ registration timestamp có micro giây và baseline cả hai mốc mili giây. Khóa đáp án0 hoặc1entry, prize100.000đ/fee10.000đ riêng, không coi fixture là tiền đã thu thực hoặc dữ liệu chất lượng model.
- [x] Migration mới377, không sửa375/376: chuẩn hóa riêng hai timestamp metadata trước formatter theo contract hiện hữu; pin definition/owner/ACL/security trước cài/lặp và sau thay. Không đổi count/sourceTime/availability/hash protocol hoặc quyền.
- [x] Native RED→GREEN, idempotency/concurrency phù hợp, foreign owner, drift guard/rollback, bản MS giữ fingerprint/revision cũ. Actual UI/RPC/reader full schema rồi source audit/Draft PR/required checks.

Giữ nguồn bằng chứng: `D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/e08-native-history/`. Không chạy lại constructor đã thành công; mọi UI tiền và native case chạy tuần tự theo RAM. Source-only frontend375/376 và FNB334 có bằng chứng riêng, không gán benchmark cho bundle mới.

Rollback: giữ các revision/audit đã ghi và compatible readers; dừng producer mới nếu cần, khôi phục exact function body trước377 chỉ qua runbook review. Không recompute số đã lưu hay xóa dữ liệu. E08 tổng còn engine/actual/scoring/late source/reconstruction/shadow/CRM; chỉ thiết kế lưu feature mới nếu có repro khả năng tái dựng thất bại.
## Kết quả scoped377

Migration SHA-256 `ae12c2bf45136e5c0f82d84ad77560063d6697ad1c1174c2bf0e24a5372ad9cc`; trước/sau function MD5 `85c297e2f9a460c5cfa45dab03967ac4` → `d730f585fb8ae714b075589f940fbbec`. Chỉ hai biểu thức timestamp metadata đổi. Đã apply riêng clone TEST, replay và drift owner/ACL trước/sau đều đạt.

`native-promotion-green.json`: baseline MS trả cùng revision/fingerprint; registration microsecond cho1 entry/prize100.000đ, fee10.000đ không cộng vào prize. Hai backend thật được quan sát chờ advisory lock, sau đó trả created/idempotent cùng một revision explicit zero. Foreign owner bị42501. Fingerprints tiền, đăng ký, kho, snapshot và packet gốc giữ nguyên.

`runtime-preview-verification.json`: actual Main/AuthProvider/Supabase client/native REST; owner bấm promotion3giải, cả3RPC200idempotent. DecisionRoom hiện0/1entry,0/100.000đ tương ứng, ảnh375px; không page/external error; services dừng. Registration là fixture lịch sử TEST, không chứng minh thu tiền qua Cashier hoặc model quality. Realtime ở harness này không được qualify.

Auditor chỉ đọc PASS scoped377. Catalog/control10/static promotion/credential guard/diff checks đạt. Lệnh promotion thiếu ledger đã được chạy lại đúng `--static`; không coi lỗi invocation đầu là PASS. Frontend không đổi so với fe72, tái dùng178tests8files/full tsc-b/Vite và7CI đã lưu của Draft1841; không tuyên bố đã chạy lại build frontend cho delta SQL/docs này.

SOURCE/LOCAL E2E scoped377 đạt; Draft PR/CI sẽ được ghi theo SHA sau commit. E08 tổng và production chưa hoàn tất.