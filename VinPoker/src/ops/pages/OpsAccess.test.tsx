import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import OpsLogin from "./OpsLogin";
import OpsAuthCallback from "./OpsAuthCallback";
import OpsForgotPassword from "./OpsForgotPassword";

const client = vi.hoisted(() => ({ auth: {
  getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
  resetPasswordForEmail: vi.fn().mockResolvedValue({ error: null }),
} }));
vi.mock("@/ops/auth/OpsAuthProvider", () => ({ useOpsAuth: () => ({ loading: true, user: null }) }));
vi.mock("@/integrations/supabase/SupabaseClientContext", () => ({ useSupabaseClient: () => client }));
afterEach(async () => { await i18n.changeLanguage("vi"); });

it.each(["vi","en","zh-CN","ja","ko","th"])("renders Ops access in %s and preserves recovery destinations", async lang => {
  await i18n.changeLanguage(lang);
  const labels = i18n.getResourceBundle(lang, "translation").opsAccess;
  expect(labels).toBeDefined();
  const view = render(<MemoryRouter><OpsLogin /></MemoryRouter>);
  expect(screen.getByRole("heading")).toHaveTextContent(labels.open);
  expect(screen.getByRole("link")).toHaveAttribute("href", "/auth?next=%2Fops");
  view.rerender(<MemoryRouter><OpsForgotPassword /></MemoryRouter>);
  expect(screen.getByText(labels.recover)).toBeVisible();
  const input = screen.getByRole("textbox");
  fireEvent.change(input, {target:{value:"ops@example.invalid"}});
  fireEvent.click(screen.getByRole("button",{name:labels.send}));
  expect(await screen.findByRole("status")).toHaveTextContent(labels.sent);
  expect(client.auth.resetPasswordForEmail).toHaveBeenLastCalledWith("ops@example.invalid", {
    redirectTo: window.location.origin + "/ops/auth/callback?next=%2Fops%2Faccount%3Fmode%3Dreset-password",
  });
  expect(screen.getByRole("link",{name:labels.back})).toHaveAttribute("href","/ops/login");
  view.rerender(<MemoryRouter><OpsAuthCallback /></MemoryRouter>);
  expect(await screen.findByRole("alert")).toHaveTextContent(labels.invalid);
  expect(screen.getByRole("button",{name:labels.back})).toBeVisible();
});
