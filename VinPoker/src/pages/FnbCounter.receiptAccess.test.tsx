import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import FnbCounter from "./FnbCounter";

const access = vi.hoisted(() => ({ cashier: true }));
vi.mock("@/hooks/useOperationalCapabilities", () => ({
  useOperationalCapabilities: () => ({ allows: () => true, hasFacet: () => access.cashier }),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "operator" }, session: null }) }));
vi.mock("@/hooks/useFnbClubs", () => ({ useFnbClubs: () => ({ clubs: [{ id: "club" }] }) }));
vi.mock("@/hooks/useFnbOrders", () => ({
  useFnbOrders: () => ({ data: [{ id: "paid-order", status: "paid", subtotal_vnd: 50000, items: [] }] }),
}));
vi.mock("@/hooks/useFnbLinkTargets", () => ({ useFnbLinkTargets: () => ({}) }));
vi.mock("@/hooks/useFnbCreateIntent", () => ({ useFnbCreateIntent: () => ({}) }));
vi.mock("@/lib/featureFlags", () => ({ FEATURES: { fnbModule: true, fnbCounter: true } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("@/components/fnb/OrderEntryPanel", () => ({ OrderEntryPanel: () => null }));
vi.mock("@/components/fnb/FnbConfirmPaymentDialog", () => ({ FnbConfirmPaymentDialog: () => null }));
vi.mock("@/components/fnb/ShiftReconciliationPanel", () => ({ ShiftReconciliationPanel: () => null }));
vi.mock("@/components/fnb/FnbReceiptDialog", () => ({
  FnbReceiptDialog: ({ orderId }: { orderId: string }) => <div role="dialog">{orderId}</div>,
}));

it("closes the receipt on cashier revocation and requires a fresh selection after restoration", () => {
  const client = new QueryClient();
  const counter = () => <QueryClientProvider client={client}><FnbCounter /></QueryClientProvider>;
  const { rerender } = render(counter());
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Đã thu" }), { button: 0 });
  const open = () => screen.getByRole("button", { name: "fnbReceipt.open" });
  fireEvent.click(open());
  expect(screen.getByRole("dialog")).toHaveTextContent("paid-order");
  access.cashier = false;
  rerender(counter());
  expect(open()).toBeDisabled();
  expect(screen.queryByRole("dialog")).toBeNull();
  access.cashier = true;
  rerender(counter());
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(open());
  expect(screen.getByRole("dialog")).toHaveTextContent("paid-order");
});
