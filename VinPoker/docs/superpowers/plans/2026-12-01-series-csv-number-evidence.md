# CSV Series: không biến ô sai thành số khác

Mode CRITICAL BUILD: số tiền và số entries CSV đi vào báo cáo/dự báo; không có writer tiền hoặc thay DB. Một writer, nhánh `codex/series-csv-number-evidence`, parent Draft1839/a89b657d1. Không merge/deploy production trong gói này.

Owner nhập CSV để xem Series Intelligence. Public seam là `parseSeriesCsv`, consumer là đường upload CSV hiện hữu. Hiện `1e3` trở thành13 và `abc1000` trở thành1000 vì parser xóa ký tự lạ. Đáp án: ô không đọc được phải làNULL, có lỗi theo cột và được ghi thiếu dữ liệu; số0 vẫn hợp lệ. Không tự đoán số mới.

Giữ chữ số nguyên và cách nhóm nghìn bằng dấu chấm/phẩy/khoảng trắng nhất quán. Từ chối exponent, phần thập phân, nhóm sai, ký tự/currency lẫn số và giá trị ngoài safe integer. Helper đọc số âm có dấu theo contract cũ; mapper các cột tiền/count không âm của Series phải từ chối số âm. Không đổi model, forecast, lịch sử native hoặc chính sách tham dự CRM.

- [x] Repro public parser trước sửa: `1e3`→13 thay vìNULL; bằng chứng riêng `series-csv-number-evidence/red.json`.
- [x] Regression public parser cho ô sai, số0, số nguyên/nghìn hợp lệ, precision và cột âm; sửa nhỏ nhất.
- [x] Targeted48tests/2files, ESLint2files, fulltsc-b (4096MiB heap) và Vitebuild1m23s PASS; actual CSV upload UI PASS. Các build chạy tuần tự sau khi lượt doanh thu đã dừng.
- [ ] Review, source-bound evidence và Draft PR/CI. Không coi bản sửa này là E08 hoàn tất.

Phạm vi: `csvImport.ts`, tests hiện hữu và release note. Rollback source riêng; không có migration/Edge/flag hoặc dữ liệu đã ghi. E08 còn cần quyết định mốc tham dự, gộp identity/parent-flight và durable CSV availability/frozen forecast runtime.

Kiểm chứng: 48 tests/2 files và ESLint hai file PASS. Actual Main/Auth/native REST upload CSV: bốn ô sai NULL + lỗi theo cột; số0 giữ nguyên; financial/forecast snapshots unchanged. Harness kiểm tra aria-expanded trước mở mục CSV, tránh đóng mục đang mở. Receipt ngoài repo: D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/series-csv-number-evidence/runtime-verification.json. Không có Realtime/load claim.
Giới hạn: các ô đã bị parser cũ biến đổi trong localStorage không có raw text để sửa tự động; cần xóa series CSV cũ và nạp lại file gốc. Không thay dữ liệu native.
