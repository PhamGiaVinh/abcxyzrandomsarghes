import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { ModeratorControl } from "./ModeratorControl";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
const revision = "11111111-1111-4111-8111-111111111111";
const next = "22222222-2222-4222-8222-222222222222";
beforeEach(() => { rpc.mockReset(); });
const open = () => fireEvent.click(screen.getByText("moderator.title"));
const control = <ModeratorControl actor="owner" admin="target" name="Minh"/>;

it.each([true,false])("confirms once against current delegation %s", async enabled => {
  rpc.mockResolvedValueOnce({ data: { enabled, revision } })
     .mockResolvedValueOnce({ data: { enabled: !enabled, revision: next } });
  render(control);
  expect(rpc).not.toHaveBeenCalled();
  open();
  const button = await screen.findByText(enabled ? "moderator.revoke" : "moderator.grant");
  expect(rpc).toHaveBeenCalledTimes(1);
  fireEvent.click(button);
  fireEvent.click(button);
  await screen.findByText("moderator.saved");
  expect(rpc).toHaveBeenCalledTimes(2);
  expect(rpc).toHaveBeenLastCalledWith("set_chat_moderator_v2", {
    p_actor:"owner",p_admin:"target",p_revision:revision,p_enabled:!enabled
  });
});

it("requires a fresh read after conflict", async () => {
  rpc.mockResolvedValueOnce({data:{enabled:false,revision}})
    .mockResolvedValueOnce({error:{code:"PT409"}})
    .mockResolvedValueOnce({data:{enabled:true,revision:next}});
  render(control);
  open();
  fireEvent.click(await screen.findByText("moderator.grant"));
  await screen.findByText("moderator.changed");
  expect(screen.queryByText("moderator.grant")).toBeNull();
  fireEvent.click(screen.getByText("moderator.reload"));
  await screen.findByText("moderator.revoke");
  expect(rpc.mock.calls[2][0]).toBe("moderator_access_v2");
});

it("rejects stale account responses", async () => {
  let finish!: (data:unknown) => void;
  rpc.mockImplementation(() => new Promise(resolve => { finish=resolve; }));
  const view=render(control);
  open();
  view.rerender(<ModeratorControl actor="other" admin="target" name="Minh"/>);
  await act(async () => finish({data:{enabled:true,revision}}));
  expect(screen.queryByRole("dialog")).toBeNull();
});
