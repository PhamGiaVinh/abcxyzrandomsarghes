import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { PostList } from "./PostList";

const h = vi.hoisted(() => ({ posts: vi.fn(), deliveries: vi.fn(), rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: h.rpc,
  from: (table: string) => ({
    select: () => ({
      eq: (_: string, club: string) => ({ order: () => ({ limit: () => h.posts(club) }) }),
      in: (_: string, ids: string[]) => {
        if (table !== "post_channel_status") throw Error("wrong table");
        return h.deliveries(ids);
      },
    }),
  }),
} }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: "vi" } }) }));

const row = (id: string, status = "sent") => ({
  club_id: "a", id, title: "Post " + id, body: "Example", channels: ["telegram"], status, compliance_status: "clean",
});
const view = (clubId = "a", refreshKey = 0) => <PostList clubId={clubId} refreshKey={refreshKey} onChanged={vi.fn()} />;
beforeEach(() => {
  h.posts.mockReset().mockResolvedValue({ data: [row("1")] });
  h.deliveries.mockReset().mockResolvedValue({ data: [] });
  h.rpc.mockReset();
});
it("separates failed post reads from an empty club, with a read-only retry", async () => {
  h.posts.mockRejectedValueOnce(Error("network")).mockResolvedValueOnce({ data: [] });
  render(view());
  expect(await screen.findByRole("alert")).toHaveTextContent("marketing.postsError");
  expect(screen.queryByText("marketing.list.empty")).toBeNull();
  fireEvent.click(screen.getByText("marketing.list.refresh"));
  expect(await screen.findByText("marketing.list.empty")).toBeVisible();
  expect(h.rpc).not.toHaveBeenCalled();
});
it("rejects foreign club rows before requesting their deliveries", async () => {
  h.posts.mockResolvedValueOnce({ data: [{...row("foreign"),club_id:"b"}] });
  render(view());
  await screen.findByRole("alert");
  expect(screen.queryByText("Post foreign")).toBeNull();
  expect(h.deliveries).not.toHaveBeenCalled();
});
it("retains valid posts but warns on unavailable delivery status", async () => {
  h.deliveries.mockResolvedValueOnce({ error: { code: "503" } });
  render(view());
  expect(await screen.findByText("Post 1")).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent("marketing.deliveryError");
  expect(screen.queryByText(/marketing.delivery[.]/)).toBeNull();
});
it("filters failures, blocked drafts and partial delivery without treating a sent post as failed", async () => {
  h.posts.mockResolvedValueOnce({data:[row("1"),row("2","failed"),{...row("3","draft"),compliance_status:"blocked"},row("4"),row("5","scheduled")]});
  h.deliveries.mockResolvedValueOnce({data:[{post_id:"1",channel:"telegram",status:"failed"}]});
  render(view());
  fireEvent.click(await screen.findByRole("button",{name:/marketing.attention.*3/}));
  for (const id of [1,2,3]) expect(screen.getByText("Post "+id)).toBeVisible();
  expect(screen.getByText("marketing.status.sent", { selector: "div" })).toBeVisible();
  expect(screen.queryByText("Post 4")).toBeNull();
  expect(screen.queryByText("Post 5")).toBeNull();
  expect(screen.getByText("marketing.list.publishNow").closest("button")).toBeDisabled();
  fireEvent.click(screen.getByRole("button",{name:/marketing.status.scheduled.*1/}));
  expect(screen.getByText("Post 5")).toBeVisible();
  expect(h.posts).toHaveBeenCalledTimes(1);
  expect(h.rpc).not.toHaveBeenCalled();
});
it("ignores a late read after the club changes", async () => {
  let resolve!:(value:unknown)=>void;
  h.posts.mockImplementationOnce(()=>new Promise(done=>{resolve=done})).mockResolvedValueOnce({data:[{...row("B"),club_id:"b"}]});
  const r=render(view());
  r.rerender(view("b"));
  await screen.findByText("Post B");
  await act(async()=>resolve({data:[row("A")]}));
  expect(screen.queryByText("Post A")).toBeNull();
  expect(screen.getByText("Post B")).toBeVisible();
  expect(h.deliveries).toHaveBeenCalledTimes(1);
});

it("reviews the full selected post without dispatching it and clears the preview when switching clubs", async () => {
  const body = "One\nTwo\nThree\n<em>Final line</em>";
  h.posts.mockResolvedValueOnce({ data: [
    row("1"), { ...row("2", "draft"), body, channels: ["telegram", "facebook"], created_at: "2026-12-29T08:00:00Z" },
  ] }).mockResolvedValueOnce({data:[]});
  const { rerender } = render(view());
  const open = (await screen.findAllByRole("button", { name: /marketing.list.review/ }))[1];
  fireEvent.click(open);
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent("Post 2");
  expect(dialog).toHaveTextContent("telegram, facebook");
  expect(dialog).toHaveTextContent("<em>Final line</em>");
  expect(dialog.querySelector("em")).toBeNull();
  expect(dialog.querySelector("time")).toHaveAttribute("datetime", "2026-12-29T08:00:00Z");
  expect(dialog).not.toHaveTextContent("marketing.list.publishNow");
  fireEvent.click(screen.getByRole("button", { name: "marketing.list.closeReview" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(open);
  expect(screen.getByRole("dialog")).toBeVisible();
  rerender(view("b"));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByText(/Final line/)).toBeNull();
  await screen.findByText("marketing.list.empty");
  expect(h.rpc).not.toHaveBeenCalled();
});
it("can review an untitled blocked post without presenting an invalid date", async () => {
  h.posts.mockResolvedValueOnce({data:[{...row("3","draft"), title:null, created_at:"bad",
    compliance_status:"blocked", compliance_flags:["review needed"]}]});
  render(view());
  fireEvent.click(await screen.findByRole("button", { name: /marketing.list.review/ }));
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveAccessibleName("marketing.list.review");
  expect(dialog).toHaveTextContent("review needed");
  expect(dialog.querySelector("time")).toBeNull();
  expect(h.rpc).not.toHaveBeenCalled();
});
