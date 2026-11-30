# F&B giữ nguồn giải khi đổi bàn

CRITICAL BUILD. Tiếp nối Draft1836 `d2c187bee9b4596df29c0ba141bde314f54f5a16`; chưa duyệt production. Goal0–6/E01–E10 vẫn ACTIVE.

## Thay đổi

Đơn F&B trước đây chỉ lưu table/player refs. Tra lại bàn hiện tại sau khi đổi giải sẽ phân bổ sai lịch sử. Migration373 ghi snapshot nguồn riêng, bất biến, trong cùng transaction INSERT order. Khi bật capture cho CLB, counter và QR guest dùng chung trigger; một SELECT MVCC mới trong AFTER INSERT VOLATILE xác minh toàn bộ canonical club/session/table/entry/seat. Không thêm khóa Floor/QR. Close đã commit trước capture không được nhận phiên cũ; capture trước close giữ nguồn đã ghi.

Nguồn thiếu, mâu thuẫn, legacy, gateOFF hoặc isolation chưa xác minh được giữ ở “Chưa phân bổ”. Comp API chỉ có nhãn bàn, không có canonical UUID: không đoán giải. Không backfill bằng bàn hiện tại. Schema chưa có quan hệ tournament→series authoritative, nên `series_id=NULL` và hiển thị giới hạn này.

Reader mới `fnb_get_source_attribution_v1` giữ scope FNB hoặc accountant của đúng CLB. Không mở writer cho accountant. Snapshot/helper private không có raw client grants. Bốn nhánh sale/refund/comp-sale/comp-cancel được trích thành helper dùng thực tế bởi cả reader mới và report cũ; giữ nguyên thời điểm ghi nhận, inclusive range và giá vốn đã lưu. Không sửa tiền thu/hoàn, giá, chip hoặc quyền lợi người chơi.

Hai cờ mới mặc định OFF: server `fnb_settings.source_snapshot_enabled=false`, frontend `VITE_FNB_SOURCE_ATTRIBUTION_V1` chỉ bật với chuỗi `true`. Không cho client raw update kích hoạt capture. Báo cáo lazy-load consumer khi bật cờ, kiểm tra DTO, key theo actor/session/club/range, bỏ phản hồi cũ khi đổi scope và ẩn số liệu khi đọc lỗi/mất quyền. Phân bổ đã nằm trong tổng F&B, không cộng lần hai.

SQL SHA256: `345e669f4c9b409b8effe88489a483512aec4b482368c14185e4a151f8e6d618`. Guard exact4 predecessor definitions/owners/ACL và tên đối tượng mới. CLI scaffold đã tạo trước khi chuyển vào checked free slot373; không sửa migration cũ. Catalog pin source-only, protected registry10 reservations giữ nguyên.

## Bằng chứng local

Root bằng chứng: `D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/`.

- `fnb-source-bank-journey/runtime-verification.json`: actual Main/Ops/AuthProvider, GoTrue, PostgREST; fixture2005 nhận bank100k, mất ACK, reload đọc đúng request, SePay về rồi association-only. Một khoản thu/movement/entry/seat/settlement; actual bank ID được bind đúng trong fixture. Không replay fixture2004 hoặc sửa lịch sử.
- `fnb-source-journey/runtime-verification.json`: cùng fixture Cashier2005, UI tạo100k+50k ở Tour1,80k Tour2,20k walk-in. Đơn50k còn pending khi public Floor đóng bàn trốngB và mở lại cho Tour2; HOLD rồi UI thu/hoàn50k. Snapshot nguồn trước=sau. UI Kitchen ship3 đơn; X200k/COGS90k/contribution110k, tồn7, buy-in fingerprint giữ nguyên. Player đã seated ở bànA không bị sửa.
- `fnb-source-y-journey/runtime-verification.json`: owner Y riêng, UI tạo/pay/ship70k, COGS30k/contribution40k, tồn4. Actual-session HTTP đọc X bị403/42501; chiều X→Y được xác minh riêng qua native public reader. Bốn widths320/375/414/768 không overflow/pageErrors/external requests.
- `fnb-source-dom/` và `fnb-source-y-dom/`: actual Main đọc lại chính các chứng từ, assert từng ô doanh thu/COGS/compCOGS/contribution của từng nhóm và tổng trên DOM. Hash financial cohort trước=sau. Không tạo lại đơn/payment/stock.
- `fnb-common-journey/source373-combined-verification.json`: bind5 receipts gốc, source hashes khớp hiện tại,9 installed definitions/owners/ACL, SQL SHA và test flags. Giữ nguyên X receipt `PASS_X_ONLY` và dẫn Y PASS riêng. Auth/REST/browser đã dừng sau mỗi lượt.
- Native core/fresh replay: X200k/Y70k, HOLD, retry, immutable source, gateOFF không backfill, raw activation deny, accountant grant/revoke, anonymous và signed-in nonstaff QR guest, comp unallocated đều PASS. Các fixture bổ sung trong transaction rollback.
- `source373-native-edges.log`: table và player hợp lệ nhưng mâu thuẫn không fallback vào bàn; guest REPEATABLE READ ghi unallocated/isolation_unverified. `source373-guard-verification.json`: ACL drift và new-name collision bị từ chối, rollback giữ nguyên DB TEST.
- `source373-advisory-concurrency.json` và `source373-capture-before-close.json`: hai backend thật, quan sát advisory wait thật, kiểm cả hai thứ tự close/capture. Không lấy elapsed diagnostic làm bài tải.
- `source373-parity-verification.json`:12 full JSON reports của F01 returned/consumed/comp/netzero qua3 ngày bằng nhau trước/sau full373 trên clone. Orders/items/paid snapshots giữ nguyên; không sửa paid_at để giả cross-day. Original qualified DB giữ nguyên; cluster5547 đã dừng lại.
- `source373-regression-final.log`:37 tests/5files PASS; targeted lint và Vite PASS. Typecheck freeze và CI phải kiểm tra live khi chốt PR. Read-only independent audit PASS trong phạm vi source/native/runtime.

## HOLD, rollback và phần còn lại

HOLD server gate=false dừng capture mới; tắt frontend flag để ẩn consumer. Giữ snapshots, financial rows và helper/reader đã qualified. Không DROP source table hoặc backfill từ trạng thái bàn hiện tại. Nếu restore: tắt capture trigger trong lúc nạp dữ liệu lịch sử rồi khôi phục exact saved snapshots theo runbook được duyệt. Không tự thực hiện production rollback/apply.

Đây là LOCAL E2E COMPLETE cho frozen F&B source v1, USER-VISIBLE:YES local TEST, PRODUCTION:NOT_LIVE. Realtime service chưa được cung cấp trong harness; chưa chứng minh các ngưỡng tải, reconnect,200 mẫu/6 nhân sự hoặc2 writers1/s20min. Series mapping, salary500k→300/100/100, CRM, Satellite, backup/restore, manifest sáu lớp, exact owner GO và live verification vẫn thuộc goal tổng. CI không thay các bằng chứng còn thiếu. Không auto-merge PR critical này.
