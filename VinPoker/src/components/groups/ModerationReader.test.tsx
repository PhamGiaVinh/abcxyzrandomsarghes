import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { ModerationReader } from "./ModerationReader";

const rpc = vi.hoisted(() => vi.fn());
const probe = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: (name: string, args: Record<string,string>) =>
    args.p_before === "-infinity" ? probe(name, args) : rpc(name, args)
} }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
const page = Array.from({ length: 30 }, (_, i) => ({
  receipt: "11111111-1111-4111-8111-" + String(30-i).padStart(12, "0"),
  reported_at: "2026-12-20T00:00:01.123456+00:00", space: "dm",
  message: "22222222-2222-4222-8222-222222222222",
  reported_user: "33333333-3333-4333-8333-333333333333", reason: "privacy"
}));
const open = async () => fireEvent.click(await screen.findByText("moderation.title"));
beforeEach(() => { rpc.mockReset(); probe.mockReset().mockResolvedValue({ data: [] }); });

it("requests on demand, forwards the exact composite cursor and clears rows on denial", async () => {
  rpc.mockResolvedValueOnce({data:page}).mockResolvedValueOnce({error:{code:"42501"}});
  render(<ModerationReader actor="a"/>);
  expect(rpc).not.toHaveBeenCalled();
  await open();
  fireEvent.click(await screen.findByText("moderation.more"));
  expect(rpc).toHaveBeenLastCalledWith("chat_report_page_v1", {
    p_actor:"a",p_before:page[29].reported_at,p_receipt:page[29].receipt
  });
  await screen.findByText("moderation.denied");
  expect(screen.queryByText(page[0].receipt)).toBeNull();
});

it("discards late results on actor change", async () => {
  let finish!: (data: unknown) => void;
  rpc.mockImplementation(() => new Promise(resolve => { finish=resolve; }));
  const view=render(<ModerationReader actor="a"/>);
  await open();
  view.rerender(<ModerationReader actor="b"/>);
  await act(async () => finish({data:page}));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("clears on disconnect and rechecks permission on reconnect", async () => {
  rpc.mockResolvedValueOnce({data:page.slice(0,1)}).mockResolvedValueOnce({data:[]});
  render(<ModerationReader actor="a"/>);
  await open();
  await screen.findByText(page[0].receipt);
  fireEvent(window,new Event("offline"));
  expect(screen.queryByText(page[0].receipt)).toBeNull();
  fireEvent(window,new Event("online"));
  await screen.findByText("moderation.empty");
});

it("rejects unexpected private fields", async () => {
  rpc.mockResolvedValue({data:[{...page[0],reporter:"private"}]});
  render(<ModerationReader actor="a"/>);
  await open();
  await screen.findByText("moderation.failed");
  expect(screen.queryByText(page[0].receipt)).toBeNull();
});

it("retires the previous cursor and waits for manual retry after permission loss", async () => {
  rpc.mockResolvedValueOnce({data:page}).mockResolvedValueOnce({error:{code:"42501"}})
    .mockResolvedValueOnce({data:page.slice(0,1)});
  render(<ModerationReader actor="a"/>);
  await open();
  fireEvent.click(await screen.findByText("moderation.more"));
  await screen.findByText("moderation.denied");
  expect(screen.queryByText("moderation.latest")).toBeNull();
  expect(screen.queryByText("moderation.more")).toBeNull();
  fireEvent(window, new Event("online"));
  fireEvent(document, new Event("visibilitychange"));
  expect(rpc).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByText("moderator.reload"));
  await screen.findByText(page[0].receipt);
  expect(rpc).toHaveBeenCalledTimes(3);
  expect(rpc).toHaveBeenLastCalledWith("chat_report_page_v1", {
    p_actor:"a", p_before:null, p_receipt:null
  });
});

it("keeps the entry hidden until the current actor passes an empty-page check", async () => {
  let finish!: (data: unknown) => void;
  probe.mockImplementationOnce(() => new Promise(resolve => { finish=resolve; }))
    .mockResolvedValueOnce({error:{code:"42501"}});
  const view=render(<ModerationReader actor="a"/>);
  expect(screen.queryByRole("button")).toBeNull();
  view.rerender(<ModerationReader actor="b"/>);
  await act(async () => finish({data:[]}));
  expect(probe).toHaveBeenLastCalledWith("chat_report_page_v1", {
    p_actor:"b", p_before:"-infinity", p_receipt:"00000000-0000-0000-0000-000000000000"
  });
  expect(screen.queryByRole("button")).toBeNull();
  fireEvent(window,new Event("online"));
  await screen.findByText("moderation.title");
  expect(rpc).not.toHaveBeenCalled();
  fireEvent(window,new Event("offline"));
  expect(screen.queryByRole("button")).toBeNull();
});

it("rejects nonempty probes and removes a revoked entry on close", async () => {
  probe.mockResolvedValueOnce({data:page}).mockResolvedValueOnce({data:[]})
    .mockResolvedValue({error:{code:"42501"}});
  rpc.mockResolvedValue({error:{code:"42501"}});
  await act(async () => { render(<ModerationReader actor="a"/>); });
  expect(screen.queryByRole("button")).toBeNull();
  fireEvent(window,new Event("online"));
  await open();
  await screen.findByText("moderation.denied");
  await act(async () => { fireEvent.click(screen.getByText("chatReport.close")); });
  expect(screen.queryByRole("button")).toBeNull();
});
