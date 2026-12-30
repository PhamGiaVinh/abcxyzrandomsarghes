import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { ReminderFilter, ReminderRow, useInboxReminders } from "./InboxReminders";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

function Panel({ actor = "me", enabled = true }) {
  const marks = useInboxReminders(enabled ? actor : undefined);
  const items = [{ id: "one" }, { id: "two" }];
  return <>
    <ReminderFilter marks={marks} space="dm" items={items} />
    {items.filter(row => marks.visible("dm", row.id)).map(row =>
      <ReminderRow key={row.id} marks={marks} space="dm" id={row.id} label={row.id}>
        <a href="#test">{row.id}</a>
      </ReminderRow>)}
  </>;
}

beforeEach(() => { rpc.mockReset().mockResolvedValue({ data: ["group:one"], error: null }); });

it("leaves links unchanged when disabled", () => {
  render(<Panel enabled={false}/>);
  expect(screen.getAllByRole("link")).toHaveLength(2);
  expect(screen.queryByRole("button")).toBeNull();
  expect(rpc).not.toHaveBeenCalled();
});

it("separates spaces, suppresses duplicate writes and refreshes from a second device", async () => {
  render(<Panel/>);
  const button = await screen.findByRole("button", { name: /mark.*one/ });
  expect(button.closest("a")).toBeNull();
  rpc.mockResolvedValueOnce({ data: ["dm:one"], error: null });
  fireEvent.click(button);
  fireEvent.click(button);
  await screen.findByRole("button", { name: /clear.*one/ });
  expect(rpc).toHaveBeenCalledTimes(2);
  expect(rpc).toHaveBeenLastCalledWith("chat_reminders_v1", { p_actor:"me", p_space:"dm", p_thread:"one", p_mark:true });
  fireEvent.click(screen.getByText(/reminders.only/));
  expect(screen.queryByText("two")).toBeNull();
  fireEvent.focus(window);
  await waitFor(() => expect(screen.queryByText("one")).toBeNull());
  fireEvent.click(screen.getByText(/reminders.only/));
  expect(screen.getAllByRole("link")).toHaveLength(2);
});

it("does not confirm failed writes or leak backend errors, retries by reading", async () => {
  render(<Panel/>);
  const button = await screen.findByRole("button", { name: /mark.*one/ });
  rpc.mockResolvedValueOnce({ error: "PRIVATE" });
  fireEvent.click(button);
  await screen.findByRole("alert");
  expect(screen.queryByText(/PRIVATE/)).toBeNull();
  fireEvent.click(screen.getByText("chatInbox.retry"));
  await screen.findByRole("button", { name: /mark.*one/ });
  expect(rpc).toHaveBeenLastCalledWith("chat_reminders_v1", {p_actor:"me"});
});

it("ignores a late result from the previous account", async () => {
  let finish!: (value: unknown) => void;
  rpc.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const panel = render(<Panel key="a"/>);
  panel.rerender(<Panel key="b" actor="other"/>);
  await screen.findByRole("button", { name: /mark.*one/ });
  finish({data:["dm:one"]});
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(screen.queryByRole("button", {name:/clear.*one/})).toBeNull();
});
