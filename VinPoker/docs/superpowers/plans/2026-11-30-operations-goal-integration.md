# Nối các gói còn thiếu vào candidate Goal0–6

Mode CRITICAL: nhập lương, tiền đếm két và phân quyền ảnh. Một writer,
một nhánh `codex/operations-goal-integration`, kế thừa Draft #1831/#1830.
Chưa cho phép merge, apply DB, production deploy hoặc bật cờ.

Rà soát độc lập cho thấy bằng chứng của các packet riêng chưa áp dụng cho
runtime8b vì các file tương ứng còn khác bản đã nghiệm thu. Phạm vi tích hợp:

- L08/L10 từ `e1076e4dc9e533e0ef5f2db71c233104522f3f6c` và predecessor32a83:
  nhận số tiền hợp lệ trong giới hạn integer thực, xác nhận từng kết quả đã lưu,
  giữ lựa chọn và comparison của intent chưa rõ kết quả, không ghi lại phần thành công.
- A1 từ `5d9a6beefa5f7f8d4e4cc51ead2af9295113fcc3`: ô trống/không hợp lệ không
  được hiểu là đếm0; số0 nhập tường minh hợp lệ; cancel không đóng ca/ghi tiền.
- R03 từ `c70d0c09` và7145309d4: quyền vào media theo CLB hiện tại,
  phản hồi ảnh cũ không tràn sang giải/người/phiên mới.

Chỉ lấy các file có trong packet tương ứng; không merge toàn bộ lịch sử branch.
L08 HTTP CI dùng đúng artifact Nov19 được recovery ở46372830526, xác minh
provenance/metadata và checksum bằng helper đã có; không dùng artifact hết hạn,
không bỏ guard hoặc thay snapshot mới tùy ý.

## Xác minh

Trước tích hợp source:119 regression tests có57 FAIL và62 PASS, gồm cả ô tiền
trống và phản hồi đọc ảnh muộn. Sau lấy source đã review:119/119 PASS, không có
unhandled error. React test mock vẫn có các cảnh báo act/DOM đã thấy trong packet;
không dùng chúng làm bằng chứng browser hoặc hosted.

Tiếp tục typecheck/build cả candidate, HTTP/native L08, Cashier parent và media
receiver thực; kiểm tra CI đúng SHA và giữ nguyên phạm vi của từng bằng chứng.
Không đóng E01/E07 hoặc goal tổng chỉ từ component tests.

Nguồn kế hoạch tổng: attachment `43b064a8-2395-4a46-86c8-4743c84fdb23/pasted-text-1.txt`,
SHA256 `9cc525c91f0101840edae09ad79992dfeea3d4198d905592c7e670eace0d8e00`.
Payroll fresh backup/restore, đầy đủ workload, hosted Auth/Realtime, chuỗi E02–E04,
E06, E08–E10, consumer deployment và owner GO vẫn còn phải hoàn tất.
