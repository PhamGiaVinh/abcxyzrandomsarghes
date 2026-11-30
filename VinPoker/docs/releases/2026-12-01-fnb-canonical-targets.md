# F&B dùng bàn và người chơi của phiên Floor hiện hành

CRITICAL BUILD; base Draft #1835 head `6d880fe923ae35f84593c42be3e76d540c9c2025`. Không phải approval production.

## Lỗi và thay đổi

`floor_open_tournament_table_v3` tạo canonical session/active tournament table trên physical table available, không yêu cầu dealer assignment và không đổi legacy `game_tables.status`. Cashier đã xếp đúng entry/seat nhưng F&B280 yêu cầu legacy status active nên không hiện bàn/người chơi.

Migration mới372 pin exact predecessor `fnb_list_link_targets(uuid)` normalized definition MD5 `1355b19894cc94e6433200cf56fd159b`, owner postgres, ACL authenticated-only, STABLE/SECURITY DEFINER. Production/native metadata đọc-only khớp. Reader dùng canonical tournament session/table tuple và physical operational_status available; giữ nguyên predicate legacy active cho cash/vip, mọi kiểm tra club, unique open session, entry/player/seat/phiên bàn. Status DTO cho bàn tournament được suy từ canonical tuple, không ghi đè legacy state. Candidate universe và unavailable counts dùng cùng tập để không tạo số âm hoặc che invalid identity.

Không sửa writer, tiền, chip, order, inventory, RLS hay quyền caller. Chỉ thêm ARIA labels cho hai picker bàn/người chơi. CLI scaffold mới chuyển checked free forward slot372; không sửa migration cũ. Catalog pin là source-only, không sửa protected registry.

## Bằng chứng và giới hạn

Root `D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/`:

- `fnb-common-journey/targets-native-red.log` tái hiện bàn manual bị ẩn; `targets-native-green.log` và `targets372-fresh-native.log` PASS sau full372 replay trên TEST clone. Public create-tour→Floor-open→cashier-pay/seating là fixture trong transaction rollback. Maintenance không hiện và giữ unavailable count; seat sai session không hiện; foreign club bị từ chối. Không thêm dealer giả hoặc sửa legacy status để làm test xanh.
- Auditor read-only PASS thiết kế/source/native. Dealer Control không phải điều kiện trước khi Floor mở manual session theo source026/final contract; không cần quyết định nghiệp vụ mới.
- `fnb-common-journey/targets372-acl-drift-guard.json`: apply từ đúng predecessor nhưng ACL có thêm anon bị từ chối; thay đổi tạm và reader đã cài trước đó được giữ nguyên sau rollback transaction TEST.
- `fnb-common-journey/combined-verification.json`: actual Main/AuthProvider/GoTrue/PostgREST, đơn khách lẻ100k→bếp→kho30k→báo cáo. Chính CLB/owner/bộ dữ liệu đã ghi bank receipt ở1835, không replay buy-in. Một số lượt harness sai locator/fullscreen được giữ; resume chính paid/shipped order, không tạo lại payment hoặc stock-in.
- `fnb-linked-journey/runtime-verification.json`: sau372 actual Main chọn player của đúng Cashier entry, tạo/pay100k, kitchen ship, report byTable/byPlayer đúng100k. Cost snapshot giữ nguyên, ingredient stock từ4 xuống3; buy-in/entry content hash trước=sau `c593596cdd3bfa1535b1291afd69c576`. Handoff ghi exact IDs. Paid stage giữ riêng và resume cùng order sau lỗi locator tên khách không được render ở Kitchen. Bốn widths320/375/414/768 không overflow, pageErrors0, không external requests.
- `fnb-linked-journey/ui-regression.log`:39 tests/3files PASS; lint component, fresh tsc-b và Vite PASS. `build-results.json` ghi terminal build0 với heap2048MB; lượt build trước chủ động ngắt khi tiến trình khác chiếm RAM được giữ riêng. Không thay build config hoặc bỏ sourcemap để đạt. Catalog/control/credential guards PASS.
- `fnb-linked-journey/combined-verification.json` bind source hashes tại compile, SHA migration372, installed reader MD5/owner/ACL, cùng order qua paid stage và resumed ship/report, stock và snapshot. Không replay constructor/payment sau lỗi locator.

Đây là diagnostic cohort: walk-in100k + linked100k =200k, không thay thế fixture E06 bắt buộc X150k+80k+20k−50k/Y70k. Chưa có Realtime service hoặc workload đủ mẫu. Order hiện chỉ giữ raw table/player refs, chưa đóng băng nguồn tournament/series khi tạo; change-table attribution và fullE04/E06 còn mở. Không gọi PRODUCTION READY hoặc goal tổng complete.

## Rollback và production gate

Nếu cần rollback reader, dùng reviewed forward definition từ preflight, giữ toàn bộ order/stock/snapshots/ledger. Manual canonical tables sẽ lại unavailable trong F&B; không sửa lịch sử để giả tương thích. Apply/deploy vẫn cần exact manifest, backup/restore, tests và owner GO. Source-only hiện tại không thay live DB/Edge/frontend/flags hoặc migration ledger.

CAPABILITY: chọn bàn/người chơi hợp lệ từ manual Floor session để gọi món và theo dõi đơn trong ứng dụng local TEST. USER-VISIBLE:YES local. LOCAL E2E:PASS scoped flow. PRODUCTION:NOT_LIVE. FullGoal0–6/E01–E10 ACTIVE.
