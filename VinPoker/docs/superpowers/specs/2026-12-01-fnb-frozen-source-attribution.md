# F&B giữ nguồn giải từ lúc tạo đơn

CRITICAL BUILD. Tiếp nối Draft1836 `d2c187bee9b4596df29c0ba141bde314f54f5a16`. Owner đã giao Goal0–6/E01–E10, gồm giữ nguồn giải khi đổi bàn và fixture X150k+80k+20k−50k=200k/Y70k. Đây là phân bổ báo cáo theo chứng từ; không đổi giá, thu/hoàn, quyền lợi nhân viên hoặc tổng tiền. Không production GO.

## Bằng chứng và phạm vi

372 đã sửa picker: canonical Floor session/active table/entry-seat hiện đúng dù legacy game_tables.status inactive. Actual Main trên cùng Cashier fixture đã tạo/pay100k→Kitchen→stock30k→report theo player/table, giữ nguyên buy-in. Order vẫn chỉ có raw table_ref/player_ref; không có nguồn tournament/series đóng băng. Không suy ra attribution đáng tin từ lookup bàn hiện tại.

Native fnb_get_report hiện có normalized definition MD5 `c0bf4dc05d64f951a551f5778a5d9ba9`; phải preflight production/read-only definition, owner và ACL trước chốt guard mới. Bốn recognition legs sale/refund/comp-sale/comp-cancel nằm trong source304, không có private helper phù hợp. private.club_customer_fnb_facts_v1 bỏ walk-in và trả current net, không dùng cho F01.

## Lát cắt nhỏ nhất

1. Migration forward mới sau372, CLI scaffold/collision check; chưa chốt tên RPC/table hoặc hash nếu chưa kiểm catalog. Private immutable source snapshot tạo trong cùng transaction INSERT order khi server gate của CLB bật. Gate mới mặc định false, client không tự bật qua raw update. Không backfill order cũ.
2. Capture canonical tuple nhất quán lúc order tạo: club, physical table, table session, tournament table, tournament/series, entry/player khi xác minh duy nhất, phiên bản nguồn, tên giải tại thời điểm đó và timestamp server. Source chỉ là metadata; không sửa order/paid_at/cost/entry/chip. Table/player được gửi nhưng mâu thuẫn phải unallocated; không bỏ qua player lỗi rồi tự gán theo bàn. Walk-in, thiếu/ambiguous/invalid hoặc historical import không có bằng chứng → explicit unallocated.
3. Guest QR và counter đã INSERT stable table_ref nên dùng chung capture seam, không cần V2 journal cho yêu cầu đổi bàn sau khi order đã tồn tại. Comp hiện chỉ có human label, không truyền UUID table/player: unallocated, tuyệt đối không đoán giải từ tên bàn. Giữ nguyên các journal/cancel fences hiện hữu.
4. Capture bằng một SELECT MVCC nhất quán trong AFTER INSERT VOLATILE, READ COMMITTED; không thêm tour/game/session locks vào luồng F&B/guest QR. Lưu capture timestamp và snapshot riêng vì created_at/statement_timestamp có thể có từ trước lúc chờ. Một tuple hợp lệ tại snapshot capture giữ nguyên sau move/close; close đã commit trước capture thì không dùng phiên cũ. Isolation khác explicit unallocated. Đây là freeze sau order đã tồn tại, không phải cam kết giữ lựa chọn từ trước khi request tới server. Không đổi legacy game_tables.status.
5. Trích helper recognition facts tối thiểu dùng chung cho report hiện hữu và reader attribution mới: order ID, recognition timestamp, leg, revenue, regular COGS, comp COGS và soft refs cần cho report cũ. Giữ đúng paid_at/cancelled_at, inclusive range contract, snapshot costs và fnb_cancel_cogs_reversal_v1. Hai consumer thực tế mới biện minh cho helper; không dựng platform phân bổ tổng quát.
6. Reader caller-bound LEFT JOIN source snapshot, giữ toàn bộ tiền ở unallocated nếu thiếu snapshot hoặc snapshot chưa xác minh (gồm order tạo khi gateOFF). Snapshot đã ghi vẫn giữ nguyên khi HOLD; không join parent hiện tại để đổi nguồn. Không lookup live để sửa nguồn sau đổi bàn hoặc đóng tour. Phân nhóm theo tournament/series snapshot và unallocated; tổng nhóm khớp report cũ. Contribution=revenue−regular COGS−comp COGS; không gọi contribution là lợi nhuận. Net-zero có activity khác không phát sinh; lỗi/loading khác zero.
7. Accountant chỉ được thêm trong scope reader như report304 đang làm, không đổi fnb_club_ids hoặc writer authority. Private tables RLS/no raw client grants; private helpers empty search_path/explicit ACL. Giữ grants/owner và auth của report cũ.
8. Consumer ngay trong báo cáo F&B/Finance: flag UI mới mặc định OFF, cùng CLB/date scope đã xác minh, reset khi actor/session/club/range đổi, bounded reads/retry rõ. Một bảng giải và chưa phân bổ; không cộng lại các dòng này vào tổng doanh thu. Không hiển thị chi tiết kỹ thuật cho operator nếu không giúp quyết định.

## Verify trước khi đóng gói

- RED public seam trước implementation. Native/API actual Main writers cho X: hai order100k+50k tại Giải1,80k Giải2,20k walk-in; refund toàn order50k (không thêm partial-refund writer). Y riêng70k. Nhận diện từng chứng từ, source snapshots và stock movements.
- Đổi/reuse bàn sau khi order pending tồn tại, sau đó pay/refund: vẫn thuộc snapshot giải ban đầu. Walk-in/comp thiếu source và legacy order vẫn có đủ tiền/chi phí ở unallocated. Không sửa immutable historical rows hoặc paid_at để giả cross-day.
- Parity report cũ qua F01−70k/−100k/−30k, same-day net-zero, cross-day refund/comp cancel, boundaries/timezone. So cả topItems/byTable/byPlayer/count/status/dailyTrend khi trích helper, không chỉ tổng doanh thu.
- Membership revoke/read/export khi có consumer; foreign club/resource/ambiguous entry; gateOFF/raw activation deny; helper/table ACL và preimage drift refusal. Snapshot immutable, retry/double click không nhân source row hoặc income.
- Concurrency capture↔close/reuse cả hai chiều: capture trước giữ nguồn gốc; close commit trước capture không nhận phiên cũ. Chứng minh snapshot refresh sau advisory wait thực tế; không thêm khóa tour vào create flow. Confirm actual delete/retention writers trước chọn FK/delete guard, không làm hỏng guest abandon/cancel.
- Preserve raw failures, source/runtime fingerprints, exact source SHA, default flags, fixture/case ledger và rollback/HOLD. Build/test/native/actual UI rồi mới Draft PR/release evidence; CI không thay local proof.

## Rollback và giới hạn

HOLD gate=false dừng capture mới; giữ snapshots và qualified reader, missing source hiển thị unallocated. Không drop ledger/source table hoặc chạy backfill từ bàn hiện tại. Restore runbook phải ngăn trigger tạo nguồn giả khi nạp backup lịch sử, rồi khôi phục exact saved snapshots. Production chỉ sau backup/restore, manifest sáu lớp, exact owner GO và live verify.

Tài liệu này là kế hoạch implementation, chưa phải schema/RPC đã tồn tại hoặc chứng nhận E04/E06. Bài tải sáu nhân sự/200 mẫu, hai revenue writers1/s20min, phân bổ wage500k→300/100/100, CRM/Satellite/recovery và full production goal vẫn mở.

Preflight native/production: không có cột hoặc FK nối tournament→series; chỉ series_posts có series_id. Phiên bản này lưu series_id NULL/unknown, không ghép theo tên/ngày. Không thu nhỏ goal Series: quan hệ authoritative còn phải hoàn thiện ở gói kế tiếp. Native không có server DELETE fnb_orders; authenticated chỉ có SELECT, paid-line snapshots đã FK restrictive/immutable. Chọn source snapshot FK restrictive và immutable như lịch sử trả tiền hiện hữu; kiểm guest abandon/cancel giữ hành vi.
