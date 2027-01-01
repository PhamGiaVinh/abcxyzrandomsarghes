import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import Work from "./OwnerSupportDayWork";
import { verifyWork } from "./ownerWorkEvidence";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
const id = crypto.randomUUID(), sample = crypto.randomUUID();
const scope = { club: "a", day: "2026-12-01", revision: 1 };
const base = { ...scope, from: "2026-11-01", until: "2026-11-30" };
const row = {
  id,
  locale: "vi",
  kind: "faq",
  complexity: 1,
  handling: 60,
  rework: 40,
  n: 2,
  samples: [sample, crypto.randomUUID()],
  median: 75.5,
  saved: -24.5,
};
const report = { ...base, cases: [row], savedSeconds: -24.5 };
beforeEach(() => rpc.mockReset());
function open() {
  render(<Work {...scope} ids={[id]} />);
  fireEvent.click(screen.getByText(/Thời gian tiết kiệm/));
  fireEvent.click(screen.getByText("Đối chiếu thời gian"));
}
const gap = { ...row, kind:"ride", locale:"ja", complexity:3, samples:null, n:null, median:null, saved:null };
it("groups missing baselines and keeps the chosen evidence on declined confirmation and retry",async()=>{
  const reference=crypto.randomUUID();
  const cases=[gap,{...gap,id:crypto.randomUUID()},{...gap,id:crypto.randomUUID(),locale:"en"},
    {...gap,id:crypto.randomUUID(),complexity:2},{...gap,id:crypto.randomUUID(),kind:"room"}, {...row,id:crypto.randomUUID()}];
  const data={...base,cases,savedSeconds:null};
  rpc.mockResolvedValueOnce({data}).mockRejectedValueOnce(Error("offline"))
    .mockResolvedValueOnce({data:true}).mockResolvedValueOnce({data});
  const confirm=vi.spyOn(window,"confirm").mockReturnValueOnce(false).mockReturnValue(true);
  try {
    render(<Work {...scope} ids={cases.map(c=>c.id)}/>);
    fireEvent.click(screen.getByText(/Thời gian tiết kiệm/));
    fireEvent.click(screen.getByText("Đối chiếu thời gian"));
    const add=await screen.findByText("Bổ sung mẫu · Xe · ja · Phức tạp · 2 phiếu");
    expect(screen.getAllByText(/^Bổ sung mẫu ·/)).toHaveLength(4);
    fireEvent.click(add);
    for(const [name,value] of [["locale","ja"],["kind","ride"],["level","3"],["reference",""],["date",""],["seconds",""]]){
      expect((document.querySelector('[name="'+name+'"]') as HTMLInputElement).value).toBe(value);
    }
    for(const [label,value] of [["Mã phiếu gốc (UUID)",reference],["Ngày làm thủ công","2026-11-14"],
      ["Tổng giây thực làm, kể cả sửa lại","150"]]) fireEvent.change(screen.getByLabelText(label),{target:{value}});
    const save=screen.getByText("Lưu số đo");
    fireEvent.click(save);
    expect(confirm.mock.calls[0][0]).toContain("Xe · ja · Phức tạp");
    expect(confirm.mock.calls[0][0]).toContain("2026-11-14 · 150 giây");
    expect(rpc).toHaveBeenCalledTimes(1);
    fireEvent.click(save);
    await screen.findByRole("alert");
    fireEvent.click(save);
    await screen.findByText(/Đã lưu số đo/);
    expect(rpc.mock.calls[1]).toEqual(rpc.mock.calls[2]);
    expect(rpc.mock.calls[1][1]).toMatchObject({p_id:reference,p_locale:"ja",p_kind:"ride",p_complexity:3,p_seconds:150,p_rework:null});
  } finally {confirm.mockRestore();}
});
it("shows missing baseline groups read-only on a pinned morning receipt",async()=>{
  rpc.mockResolvedValueOnce({data:{...base,cases:[gap],savedSeconds:null}});
  render(<Work {...scope} ids={[id]} pinned/>);
  fireEvent.click(screen.getByText(/Thời gian tiết kiệm/));
  await screen.findByText("Xe · ja · Phức tạp · 1 phiếu");
  expect(screen.queryByText(/^Bổ sung mẫu/)).toBeNull();
  expect(screen.queryByText("Lưu số đo")).toBeNull();
  expect(rpc).toHaveBeenCalledTimes(1);
});
it("retains negative effort and invalidates on reference period change", async () => {
  rpc.mockResolvedValueOnce({ data: report });
  open();
  await screen.findByText(/Tốn thêm 24,5/);
  expect(screen.getByText(sample)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Mẫu từ ngày"), {
    target: { value: "2026-11-02" },
  });
  expect(screen.queryByText(sample)).toBeNull();
});
it("charges follow-up work without a second manual baseline", async () => {
  const previous=crypto.randomUUID();
  const follow={...row,previous,saved:-100};
  rpc.mockResolvedValueOnce({data:{...report,cases:[follow],savedSeconds:-100}});
  open();
  await screen.findByText("Tốn thêm 100 giây");
  expect(screen.getByText("Tiếp nối phiếu "+previous+" · Chỉ trừ thời gian xử lý và sửa lại.")).toBeTruthy();
  for (const invalid of [{...follow,previous:id},{...follow,saved:row.saved}])
    expect(()=>verifyWork({...report,cases:[invalid],savedSeconds:invalid.saved},{...scope,ids:[id]},base.from,base.until)).toThrow();
});

it("accepts chained follow-ups only for distinct staff tickets", () => {
  const second = crypto.randomUUID(), third = crypto.randomUUID();
  const next = { ...row, id:second, previous:id, saved:-100 };
  const last = { ...next, id:third, previous:second };
  const cases = [last, next, row];
  const context = { ...scope, ids:[id,second,third] };
  const data = { ...report, cases, savedSeconds:-224.5 };
  expect(verifyWork(data,context,base.from,base.until).cases).toEqual(cases);
  for (const ticket of [id, second, third]) {
    expect(()=>verifyWork(data,{...context,verified:{[ticket]:"882:1"}},base.from,base.until)).toThrow();
  }
  for (const invalidCases of [[{...last, previous:id},next,row],[last,{...next,previous:third},row]]) {
    const invalid = { ...data, cases:invalidCases };
    expect(()=>verifyWork(invalid,context,base.from,base.until)).toThrow();
  }
});

it("rejects totals without rework", async () => {
  rpc.mockResolvedValueOnce({ data: { ...report, savedSeconds: 15.5 } });
  open();
  await screen.findByRole("alert");
});
it("retains source identity for retry after lost save and reloads matched report", async () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  try {
    rpc.mockResolvedValueOnce({
      data: {
        ...base,
        cases: [{ ...row, samples: null, n: null, median: null, saved: null }],
        savedSeconds: null,
      },
    })
      .mockRejectedValueOnce(Error("offline")).mockResolvedValueOnce({
        data: true,
      }).mockResolvedValueOnce({ data: report });
    open();
    await screen.findByText("Chưa đủ số đo để ước tính");
    fireEvent.click(screen.getByText("Thêm mẫu trước khi dùng AI"));
    for (
      const [label, value] of [["Mã phiếu gốc (UUID)", sample], [
        "Ngày làm thủ công",
        "2026-11-15",
      ], ["Tổng giây thực làm, kể cả sửa lại", "91"]]
    ) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    fireEvent.click(screen.getByText("Lưu số đo"));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByText("Lưu số đo"));
    await screen.findByText(/Tốn thêm 24,5/);
    expect(rpc.mock.calls[1]).toEqual(rpc.mock.calls[2]);
    expect(rpc.mock.calls[1][1]).toMatchObject({
      p_id: sample,
      p_reference_day: "2026-11-15",
      p_seconds: 91,
      p_rework: null,
    });
  } finally {
    confirm.mockRestore();
  }
});

it("reads the accepted Telegram calculation independently of the live dates and disables editing", async () => {
  rpc.mockResolvedValueOnce({ data: report });
  render(<Work {...scope} ids={[id]} />);
  fireEvent.click(screen.getByText(/Thời gian tiết kiệm/));
  fireEvent.change(screen.getByLabelText("Mẫu từ ngày"), { target: { value: "2026-11-08" } });
  fireEvent.click(screen.getByText("Xem số liệu bản tin Telegram"));
  await screen.findByText(/Tốn thêm 24,5/);
  expect(screen.getByText(/Telegram · 2026-11-01 đến 2026-11-30/)).toBeTruthy();
  expect(screen.queryByText("Thêm mẫu trước khi dùng AI")).toBeNull();
  expect(rpc).toHaveBeenCalledWith("assistant_effort_receipt", {
    p_club: scope.club, p_day: scope.day, p_revision: 1,
  });
  rpc.mockResolvedValueOnce({ data: null });
  fireEvent.click(screen.getByText("Xem số liệu bản tin Telegram"));
  await screen.findByText(/Chưa có số liệu bản tin/);
  expect(screen.queryByText(sample)).toBeNull();
});
it("rejects an effort receipt from a different revision", async () => {
  rpc.mockResolvedValueOnce({ data: { ...report, revision: 2 } });
  render(<Work {...scope} ids={[id]} />);
  fireEvent.click(screen.getByText(/Thời gian tiết kiệm/));
  fireEvent.click(screen.getByText("Xem số liệu bản tin Telegram"));
  await screen.findByRole("alert");
  expect(screen.queryByText(sample)).toBeNull();
});

it("distinguishes missing staff time from missing reference samples without extrapolation",async()=>{
  const missingTime = {...row,id:crypto.randomUUID(),kind:null,complexity:null,handling:null,rework:null,
    n:null,samples:null,median:null,saved:null};
  const missingSample = {...row,id:crypto.randomUUID(),locale:"en",n:null,samples:null,median:null,saved:null};
  rpc.mockResolvedValueOnce({data:{...base,cases:[row,missingTime,missingSample],savedSeconds:null}});
  render(<Work {...scope} ids={[id,missingTime.id,missingSample.id]}/>);
  fireEvent.click(screen.getByText(/Thời gian tiết kiệm/));
  fireEvent.click(screen.getByText("Đối chiếu thời gian"));
  await screen.findByText("Đủ dữ liệu 1/3 phiếu");
  expect(screen.getByText("Thiếu thời gian xử lý và sửa lại · 1 phiếu")).toBeTruthy();
  expect(screen.getByText("Thiếu mẫu thủ công phù hợp · 1 phiếu")).toBeTruthy();
  expect(screen.queryByText(/Tốn thêm/)).toBeNull();
});

const second = crypto.randomUUID();
function verifyPair(patch: Record<string, unknown>) {
  const other = { ...row, id: second, ...patch };
  return verifyWork({
    ...base, cases: [row, other],
    savedSeconds: other.saved === null ? null : row.saved + other.saved,
  }, { ...scope, ids: [id, second] }, base.from, base.until);
}
it("allows reuse of the same reference group across cases regardless of sample order", () => {
  expect(verifyPair({ samples: [...row.samples].reverse(), handling: 20, saved: 15.5 }).savedSeconds).toBe(-9);
});
it.each([
  { locale: "en" },
  { kind: "ride" },
  { complexity: 2 },
  { samples: [sample, crypto.randomUUID()] },
  { n: null, samples: null, median: null, saved: null },
  { median: 76, saved: -24 },
  { locale: "ja", samples: [crypto.randomUUID()], n: 1 },
  { locale: "ja", samples: [crypto.randomUUID(), crypto.randomUUID()], median: 75.25, saved: -24.75 },
])("rejects inconsistent reference evidence %j", patch => {
  expect(() => verifyPair(patch)).toThrow();
});

const reference = { day: base.from, seconds: 60, kind: "faq", locale: "vi", complexity: 1 };
const sampleEvidence = {
  [sample]: reference,
  [row.samples[1]]: { ...reference, day: base.until, seconds: 91 },
};
it("shows the two source durations behind the frozen median", async () => {
  rpc.mockResolvedValueOnce({ data: { ...report, sampleEvidence } });
  render(<Work {...scope} ids={[id]} />);
  fireEvent.click(screen.getByText(/Thời gian tiết kiệm/));
  fireEvent.click(screen.getByText("Xem số liệu bản tin Telegram"));
  await screen.findByText("2026-11-01 · 60 giây");
  expect(screen.getByText("2026-11-30 · 91 giây")).toBeTruthy();
});
it.each([
  {},
  { ...sampleEvidence, [sample]: { ...reference, seconds: 59 } },
  { ...sampleEvidence, [sample]: { ...reference, locale: "en" } },
  { ...sampleEvidence, [sample]: { ...reference, day: "2026-11-31" } },
  { ...sampleEvidence, [sample]: { ...reference, day: "2026-10-31" } },
  { ...sampleEvidence, [crypto.randomUUID()]: reference },
])("rejects mismatched or incomplete source durations %#", evidence => {
  expect(() => verifyWork({ ...report, sampleEvidence: evidence },
    { ...scope, ids: [id] }, base.from, base.until)).toThrow();
});
