import type { OwnerDailyDigestReport } from "./ownerDailyDigestReadAdapter";

import type { SupportDaySource as Daily } from "./OwnerSupportDay";

// PostgreSQL timestamps may differ within one JS millisecond.
function sameInstant(a:string,b:string) {
  const fraction = (s:string) => (s.match(/\.(\d+)/)?.[1] ?? "").replace(/0+$/,"");
  return Date.parse(a) === Date.parse(b) && fraction(a) === fraction(b);
}

export function matchesCrmSource(club:string, report:Daily) {
  const source = report.crmSource;
  return !source || (source.club === club && source.day === report.day &&
    source.revision === report.revision && sameInstant(source.readAt,report.generatedAt));
}

export default function OwnerDigestSources({club,report,digest}:{
  club:string; report:Daily; digest?:OwnerDailyDigestReport;
}) {
  const data = digest?.clubId === club && digest.reportDate === report.day ? digest : undefined;
  const snapshot = data?.snapshot;
  const source = report.crmSource;
  const status = !data ? "Chưa có nguồn tài chính và vận hành để đối chiếu"
    : !snapshot ? "Digest V1 thiếu mốc thời gian đối chiếu"
    : !source ? "Bản CSKH cũ thiếu mã nguồn"
    : snapshot.revision !== source.revision ? "CRM và Digest V2 khác phiên bản"
    : snapshot.timezone !== report.timezone ? "Khác múi giờ vận hành"
    : !sameInstant(snapshot.asOf,source.readAt) ? "Khác thời điểm dữ liệu"
    : data.freshnessState !== "FRESH" ? "Digest V2 thiếu một phần dữ liệu"
    : "Cùng kỳ và thời điểm đọc";
  return <details className="rounded-xl border border-white/15 px-3 text-sm [overflow-wrap:anywhere]">
    <summary className="cursor-pointer py-3">Đối chiếu nguồn · <span>{status}</span></summary>
    <dl className="space-y-2 pb-3">
      <div><dt className="font-semibold">CRM &amp; AI · Bản {report.revision}</dt>
        <dd>Tạo {report.generatedAt}</dd>
        <dd>{source ? <code>{source.club}/{source.day}/{source.revision}</code> : "Thiếu mã nguồn lịch sử"}</dd></div>
      <div><dt className="font-semibold">Tài chính &amp; Đối soát · Vận hành</dt>
        {data ? <>
          <dd>{snapshot ? "Digest V2 · Bản "+snapshot.revision+" · "+snapshot.timezone : "Digest V1"} · Tạo {data.generatedAt}</dd>
          <dd>{snapshot ? "Dữ liệu đến "+snapshot.asOf : "Thiếu thời điểm dữ liệu"}</dd>
          <dd><code>{data.digestId}</code></dd>
        </> : <dd>Thiếu báo cáo cùng CLB và ngày</dd>}</div>
    </dl>
    <p className="pb-3 text-white/75">Số liệu từng nguồn được trình bày riêng. Chưa ghép tỷ lệ hoặc tính đóng góp khi chưa đối chiếu nhóm khách và chứng từ.</p>
  </details>;
}
