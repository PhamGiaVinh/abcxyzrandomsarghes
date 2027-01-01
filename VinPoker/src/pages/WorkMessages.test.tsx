import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import WorkMessages from "./WorkMessages";

const context = vi.hoisted(() => ({
  session: {},
  source: "live",
  staff: { staffId: "first", userId: "me", clubId: "a", clubName: "A", status: "active" },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "me" }, session: context.session }) }));
vi.mock("@/hooks/staff/useStaffLink", () => ({ useStaffLink: () => context }));
vi.mock("@/hooks/dealer/useDealerLink", () => ({ useDealerLink: () => ({}) }));
vi.mock("@/components/dealer-app/DealerMessagesPanel", () => ({ DealerMessagesPanel: () => null }));
vi.mock("@/components/groups/ClubTasks", () => ({ TaskWorkspace: () => null }));
vi.mock("@/components/groups/WorkChat", () => ({ WorkChat: () => <input /> }));
vi.mock("@/lib/featureFlags", () => ({ FEATURES: { workChat: true } }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

afterEach(cleanup);
function page() {
  return <MemoryRouter><WorkMessages portal="staff" /></MemoryRouter>;
}
it("clears staff drafts across relinks, club switches and session changes", () => {
  const { rerender } = render(page());
  for (const change of [
    () => { context.staff.staffId = "second"; },
    () => { context.staff.clubId = "b"; },
    () => { context.session = {}; },
  ]) {
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "private" } });
    change();
    rerender(page());
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("");
  }
});
it.each([["cache", "me", "active"], ["live", "other", "active"], ["live", "me", "inactive"]])(
  "keeps chat hidden for %s / %s / %s",
  (source, userId, status) => {
    context.source = source;
    Object.assign(context.staff, { userId, status });
    render(page());
    expect(screen.queryByRole("textbox")).toBeNull();
  },
);
