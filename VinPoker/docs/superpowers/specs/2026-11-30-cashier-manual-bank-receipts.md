# Chuyển khoản đã nhận, chờ đối soát

Owner đã chốt trực tiếp30/11/2026: Cashier ghi phiếu đã nhận chuyển khoản trước khi SePay có sự kiện. Bank API xác minh về, người có quyền ghép vào đúng phiếu; chỉ thêm liên kết, không thu lần hai. Tiền mặt là khoản riêng. BUILD CRITICAL; không phải production GO.

## Luồng người dùng và invariants

- Trong đúng đăng ký/tour/CLB ở quầy, chọn tài khoản nhận đang hoạt động của CLB, nhập VND đã thực nhận, mã giao dịch ngân hàng bắt buộc và ghi chú tùy chọn. Server chốt giá, remaining, actor và account scope. Phiếu ghi rõ “Đã nhận chuyển khoản · chờ đối soát”, không gọi là SePay verified. Tiền đủ thì reuse canonical paid-seating, không tự quyết ghế/chip tại client.
- Chưa có bất kỳ bank_transactions row nào vẫn ghi được đúng một receipt/movement. Không tạo sự kiện ngân hàng giả. Tổng thu/applied tăng đúng số tiền; không ảnh hưởng két tiền mặt.
- Khi bank API-verified đến: worker giữ giao dịch có receipt chưa đối soát để người có quyền xem/ghép, không tạo movement/surplus mới. Old manual-confirm path cũng từ chối thêm thu khi có receipt chờ đối soát.
- Chỉ ghép khi club/account/registration reference, mã chứng từ vật lý và số tiền khớp chính xác; đọc snapshot token trước xác nhận. Mã vật lý được bỏ whitespace/viết hoa, so với txn_ref hoặc provider_txn_id do API xác minh. Token chứa cả hai mã ngân hàng và mã receipt. V0 ghép một transfer đủ số tiền vào một phiếu. Mismatch/foreign/ambiguous không tự phân bổ, vẫn ở trạng thái cần đối soát.
- Ghép chỉ cập nhật association/audit và bank matched; movement, entry, fee snapshot, wages và doanh thu gốc không sửa. Có thể đối soát chứng từ lịch sử sau khi tour kết thúc/hoàn tiền; không mở lại tour/tiền/bài.
- Actor/request/intent được giữ trước gửi, bound receipt trả về; unknown→read/retry cùng UUID. Hai tab/hai Cashier, lost response và revoke khi chờ lock không được tạo hai khoản hoặc lộ tenant. Cancel chỉ đóng request chưa ghi; không hủy khoản đã nhận.

## Backend seam và triển khai BUILD

Migration371 do CLI scaffold mới tạo, chuyển version sau370 sau kiểm collision. Không sửa migration cũ. New tables ở floor_private, RLS bật, không raw client grants. Public caller-bound resolve/read APIs; private mutation functions SECURITY DEFINER với empty search_path, explicit ACL. Existing movement nhận nullable manual_receipt FK với composite identity; chỉ nới bank shape cho receipt server tạo, không thay lịch sử hoặc immutable trigger.

Own server setting mặc địnhOFF cho mới ghi receipt; authenticated không tự bật bằng raw table update. Reconcile/read existing receipts vẫn phải có lối khi HOLD mới ghi. Worker/manual-confirm patch phải guard exact predefinition/ACL trước khi thêm protection; preserve all prior validation. Existing waiting-seat retry và cashflow/refund/source readers cần kiểm tra trên dữ liệu mới, không giả tương thích chỉ vì tsc xanh.

Lock order reconcile: request→bank→registration→manual receipt; record: request→physical reference advisory→registration→tour→account. Current authority rechecked sau lock waits và trước commit. Unique(account_number,bank_reference) giữ danh tính khoản thực nhận giữa nhiều thu ngân. Retry khác UUID cùng physical reference chỉ trả receipt gốc nếu cùng scope/registration/amount; không đổi người ghi/thời điểm gốc. Phiếu cũ vẫn khôi phục/ghép khi HOLD. One effective bank association và one movement/manual receipt enforced bằng unique/FK. Journal requests riêng giữ terminal outcomes.

Record intent có đúng 11 trường: version, operation, actor_id, club_id, tournament_id, registration_id, bank_account_id, bank_reference, amount, note, request_id. Reconcile có đúng 8 trường, không mang amount hoặc movement mới. Reader get_cashier_manual_bank_workspace_v1(uuid,uuid,uuid) kiểm club/bank/registration của caller; trả as_of và tổng pending toàn CLB từ server, receipt đang chọn, danh sách tài khoản và các match token. Lỗi/loading khác số 0. Partial50k đã ghép vẫn cho thu remaining50k bằng bank hoặc cash qua writer hiện hữu, không nhầm settlement mới thành legacy payment.

UI flag VITE_CASHIER_MANUAL_BANK_RECEIPTS_V1 mặc định OFF; server gate manual_bank_receipts_enabled mặc định false và client không được tự bật. Unknown cash/manual bank cùng dùng Web Lock và chặn chéo journal theo actor/club. Không tự retry writer sau timeout: đọc receipt trước, chỉ gửi lại cùng UUID sau server xác nhận unknown. Panel nằm trong chi tiết Cashier trên mobile; SePay mở một dialog đối chiếu cho giao dịch đang chọn; Finance hiển thị tổng pending all-periods riêng, không cộng lại doanh thu.

## Verify và cổng release

RED native public seam trước SQL, rồi actual GoTrue/PostgREST/Main writer→receiver. Bắt buộc: no bank row before receipt;100k→bank verified→explicit link→duplicate giữ one100k/one link, full fee/prize snapshot; double-click/concurrency/retry/payload conflict, foreign IDs/expired permissions, bad amount/rounding, waiting-seat progression, refund/history compatibility, old writers fail closed, old/new finance readers and rollback HOLD. Không dùng native legacy unverified-webhook probe như proof UI trước bank.

Current prod/native worker/manual-confirm/helper hashes match metadata preflight. Cashflow definition differs between production and qualified native stack: production52e01a2505c215daee561bc31bec419c, native df88ce23a1ea0e832402e0fe51867375. Không tự coi chúng giống nhau; verify cả report/rollback boundaries. Mọi schema/deploy/flag production chỉ sau manifest, backup/restore, rollback evidence và exact owner GO.
