# E08 — hàng đợi nghiên cứu và packet trên DB đầy đủ

CRITICAL BUILD; một writer trên `codex/series-research-runtime`, parent Draft1840/334e534e3. Chủ CLB ghi dự đoán TEST; server lưu snapshot và đóng băng packet tham chiếu. CSV nhập muộn không được đổi các bản đã lưu. Gói này không đổi model, tiền hoặc quyền server; không merge/apply/deploy/bật flag production.

## Lỗi và thay đổi

- Hàng đợi prospective có consumer nhưng bị khóa literal false. Gate build mới chỉ mở khi hai giá trị khớp chính xác preview/preview hoặc production/production; thiếu/lệch/truthy đều OFF. Hai tên được định nghĩa ở đây: `VITE_SERIES_PROSPECTIVE_RESEARCH_COHORT_V1` và `VITE_SERIES_RESEARCH_ENV`. Chỉ dùng preview trong UAT local; production vẫn cần owner GO. Không đặt config lên dịch vụ ngoài.
- P1 có sẵn: SeriesDecisionLogAdmin redirect chủ về trang chủ trước khi owner lookup xong. Chờ cả rolesLoading và auth loading, có trạng thái chờ; tài khoản đã xác minh không có quyền vẫn bị từ chối.
- Packet request/table/hash đã có contract mili giây, nhưng create/freeze so với schedule Postgres còn micro giây. Migration mới375 chỉ chuẩn hóa schedule trong hai phép đối chiếu. Không đổi contract client hoặc sửa lịch/snapshot cũ.
- Getter dùng formatter strict cho schedule và frozen_at do server sinh còn micro giây, làm màn chốt lỗi. Migration mới376 chuẩn hóa riêng hai giá trị DTO; request validator, scoring và availability checks không đổi.

375/376 pin full function-definition hash, owner, raw ACL, SECURITY DEFINER và search_path trước cả nhánh cài/lặp lại; kiểm lại sau replacement. Không sửa migration cũ, không thay bảng hoặc backfill. Source chỉ được apply production theo runbook và owner gate.

## Bằng chứng hiện có

- Gate/roles/kernel/provenance/RPC/DecisionRoom:178tests/8files PASS; lint7files PASS. Role race có RED→GREEN. Chuẩn hóa mili giây của predictor/hash giữ nguyên.
- Actual Main/native GoTrue/PostgREST trên full-schema clone riêng `vinpoker_e08_full374_20261201`, prefix3791; không dùng synthetic D2B schema bootstrap.
- Actual UI: thiếu lịch sử xác minh báo rõ0giải, không bịa engine forecast; dự đoán nhập tay lưu100, identity=false. Không coi đây là engine/model qualification.
- Actual wrapper→RPC trước375 từ chối canonical request; cùng request sau375 tạo/freeze thành công. Native375/376 apply, idempotent replay, drift owner/anon grants trước và sau hash đều PASS; transaction lỗi không để thay đổi một phần, dữ liệu cũ byte-identical.
- Actual DecisionRoom đọc packet frozen; retry trả cùng ID; sai1ms bị từ chối; owner CLB khác403. Actual CSV nhập muộn9999entries không đổi packet hoặc bất kỳ snapshot cũ nào. Config TEST OFF làm queue biến mất và reader vẫn hoạt động.
- Native owner không sửa được snapshot/frozen packet; privileged write cũng không sửa được frozen packet. Mọi thử ghi nằm trong transaction rollback; fingerprints giữ nguyên.
- Full `tsc -b` cuối PASS (4096MiB heap); Vite build cuối PASS1m24s, chỉ còn cảnh báo Browserslist/dynamic import/chunk có sẵn.

Receipt ngoài repo: `D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/e08-full-schema-forecast/`. Hai snapshot TEST đã lưu, gồm ca thất bại, được giữ nguyên; không chạy lại constructor hoặc UI writer đã thành công.

## Rollback và phần còn lại

Bỏ cặp build config để dừng hàng đợi. Giữ reader376 tương thích với timestamp đã tồn tại khi rollback UI/writer; không khôi phục một reader đã biết không đọc được dữ liệu. Không xóa snapshot/packet/audit; thay đổi DB sau adoption cần forward migration đã review. Gói production phải có exact SHA, SQL hashes, preflight live, smoke và rollback evidence riêng.

E08 vẫn mở: CRM1/1/2/4 đang chờ định nghĩa tham dự; native-history/engine capture, actual/scoring, baseline ngoài mẫu, shadow và kill switch toàn model chưa qualify. CSV vẫn browser-local/untrusted, chưa chứng minh durable availability. Không tuyên bố đủ mẫu thật hoặc nâng model. FNB20min source334 vẫn có bằng chứng riêng; không gán phép đo đó cho exact bundle mới.