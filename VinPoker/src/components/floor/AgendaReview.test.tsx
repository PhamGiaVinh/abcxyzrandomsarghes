import {fireEvent, render, screen, waitFor} from "@testing-library/react";
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {AgendaReview, agendaEnabled} from "./AgendaReview";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({supabase:{rpc}}));
const club=crypto.randomUUID(), staff=crypto.randomUUID(), manager=crypto.randomUUID();
const zone="Asia/Ho_Chi_Minh";
const rows=[{club_id:club, name:"Flight TEST", start_time:"2032-03-30T13:00:00.000Z",
  game_type:"nlh" as const, starting_stack:20000, buy_in:1500000, location:"B"}];
const flags={club_id:club,zone,owner:true,viewer:manager};
const draft={...flags,id:crypto.randomUUID(),actor:staff,revision:2,rows,expired:false,
  source:"parse-tournament-schedule",audience:"club_calendar",expires_at:"2032-03-30T10:00:00Z",
  decision:null,reviewer:null,receipt:null};
const approved={...draft,decision:"approve",reviewer:manager};
const props={club,viewer:manager,rows:[],disabled:false,onPublished:vi.fn()};
beforeEach(()=>{rpc.mockReset();props.onPublished.mockReset();});
afterEach(()=>{vi.unstubAllEnvs();vi.restoreAllMocks()});

it("defaults off and only enables the selected club",()=>{
  vi.stubEnv("VITE_ASSISTANT_AGENDA_CLUBS","");
  expect(agendaEnabled(club)).toBe(false);
  vi.stubEnv("VITE_ASSISTANT_AGENDA_CLUBS",club);
  expect(agendaEnabled(club)).toBe(true);
  expect(agendaEnabled(crypto.randomUUID())).toBe(false);
});
it("submits one draft with a deadline, never a native batch",async()=>{
  const data={...flags,viewer:staff,owner:false,revision:0};
  rpc.mockResolvedValueOnce({data}).mockImplementationOnce(async (_,args)=>({data:{...draft,id:args.p_id,revision:1}}))
    .mockResolvedValueOnce({data:{...draft,...data,revision:1}});
  render(<AgendaReview {...props} rows={rows} viewer={staff}/>);
  const expiry=await screen.findByLabelText(/Hạn duyệt/);
  fireEvent.change(expiry,{target:{value:"2032-03-29T10:00"}});
  const send=screen.getByRole("button",{name:/Gửi duyệt/});
  fireEvent.click(send);fireEvent.click(send);
  await screen.findByText("Flight TEST");
  expect(rpc.mock.calls.map(x=>x[0])).toEqual(["assistant_tour_agenda","assistant_propose_agenda","assistant_tour_agenda"]);
  expect(rpc.mock.calls[1][1]).toMatchObject({p_club:club,p_expected:0,p_rows:rows});
  expect(screen.queryByRole("button",{name:/Duyệt bản/})).toBeNull();
});
it("reviews only the stored version and reconciles an uncertain publication without replay",async()=>{
  rpc.mockResolvedValueOnce({data:draft}).mockResolvedValueOnce({data:approved})
    .mockResolvedValueOnce({data:approved}).mockRejectedValueOnce(Error("lost"));
  vi.spyOn(window,"confirm").mockReturnValue(true);
  render(<AgendaReview {...props}/>);
  fireEvent.click(await screen.findByRole("button",{name:/Duyệt bản/}));
  const publish=await screen.findByRole("button",{name:/Công bố bản/});
  expect(rpc.mock.calls[1][1]).toEqual({p_club:club,p_id:draft.id,p_revision:2,p_action:"approve"});
  fireEvent.click(publish);fireEvent.click(publish);
  await screen.findByRole("alert");
  expect(props.onPublished).not.toHaveBeenCalled();
  expect(screen.queryByText("Flight TEST")).toBeNull();
  rpc.mockResolvedValueOnce({data:{...approved,receipt:{ok:true,actor_id:manager,request_id:draft.id,count:1,
    tournaments:[{ok:true,tournament_id:crypto.randomUUID(),club_id:club}]}}});
  fireEvent.click(screen.getByRole("button",{name:/Tải lại/}));
  await screen.findByText(/Đã công bố/);
  expect(rpc.mock.calls.filter(([,p])=>p.p_action==="publish")).toHaveLength(1);
  expect(screen.queryByRole("button",{name:/Công bố bản/})).toBeNull();
});
it("clears the old scope and hides expired or inconsistent approval controls",async()=>{
  rpc.mockResolvedValueOnce({data:{...approved,expired:true}}).mockResolvedValueOnce({data:approved});
  const view=render(<AgendaReview {...props}/>);
  await screen.findByText("Flight TEST");
  expect(screen.queryByRole("button",{name:/Công bố bản/})).toBeNull();
  view.rerender(<AgendaReview {...props} club={crypto.randomUUID()}/>);
  expect(screen.queryByText("Flight TEST")).toBeNull();
  await waitFor(()=>expect(screen.getByRole("alert")).toBeInTheDocument());
  expect(screen.queryByText("Flight TEST")).toBeNull();
});
it("does not display an unconfirmed receipt or a foreign agenda row",async()=>{
  rpc.mockResolvedValueOnce({data:{...approved,receipt:{ok:true,count:1}}})
     .mockResolvedValueOnce({data:{...draft,rows:[{...rows[0],club_id:crypto.randomUUID()}]}});
  render(<AgendaReview {...props}/>);
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button",{name:/Tải lại/}));
  await screen.findByRole("alert");
  expect(screen.queryByText("Flight TEST")).toBeNull();
  expect(screen.queryByText(/Đã công bố/)).toBeNull();
});
