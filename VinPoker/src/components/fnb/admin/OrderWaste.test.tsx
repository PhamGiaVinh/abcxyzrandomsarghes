import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { OrderWaste } from "./OrderWaste";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
const props = { clubId: "club", orderId: "order", ingredientName: (id: string) => id };
const line = { line_id: "line", name: "Trà", qty: 2, refund_id: "receipt", refund_vnd: 60004,
  waste_cost: 10000, ingredients: [{ ingredient_id: "Sữa", qty: 2 }] };
const data = { club_id: "club", order_id: "order", lines: [line] };

it("distinguishes retained cost from refund and shows the frozen usage", async () => {
  rpc.mockResolvedValueOnce({ data });
  render(<OrderWaste {...props} />);
  expect(await screen.findByText(/2× Trà/)).toBeVisible();
  expect(screen.getByText(/Sữa/)).toHaveTextContent("2");
  expect(screen.getByText(/10\.000/)).toBeVisible();
  expect(screen.getByText(/60\.004/)).toBeVisible();
  expect(screen.getByText("receipt")).toBeVisible();
});

it.each([{...data,club_id:"other"},{...data,order_id:"other"},{...data,lines:[line,line]},
  {...data,lines:[{...line,waste_cost:null}]}])("rejects an inconsistent receipt", async bad => {
  rpc.mockResolvedValueOnce({data:bad});
  render(<OrderWaste {...props} />);
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByText("receipt")).toBeNull();
});
