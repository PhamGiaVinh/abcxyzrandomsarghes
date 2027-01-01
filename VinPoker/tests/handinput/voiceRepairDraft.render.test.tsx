import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { RepairDraft } from "@/components/cashier/tournament-live/handinput/RepairDraft";
import type { StandaloneHandInput } from "@/components/cashier/tournament-live/handinput/useStandaloneHandInput";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() } } }));

function setup(lastStreet = "preflop") {
  const hook = {
    buttonSeat: 5, blindSbSeat: 7, blindBbSeat: 8, sbAmount: 100, bbAmount: 200,
    players: [4,5,7,8].map(n => ({ player_id: "p"+n, seat_number: n, starting_stack: 30000 })),
    actions: ([[7,"post_sb",100],[8,"post_bb",200],[4,"raise",400],[5,"fold",0],[7,"call",300]] as const)
      .map(([n,action_type,amount],i) => ({ player_id: "p"+n, seat_number:n, action_type, amount,
        street: i===4 ? lastStreet : "preflop", action_order:i+1 })),
    communityCards: [], playerHoleCards: {}, availableTables: [], playerName: String,
    maxSeats: 9, submitEdit: vi.fn(),
  };
  render(<RepairDraft hook={hook as unknown as StandaloneHandInput} voice={{ street:"preflop", seat:5, type:"call" }} />);
  return hook;
}

it("jumps to G7's later Call without changing its SB contribution or dropping G5's draft", () => {
  const hook=setup();
  const jump=screen.getByRole("button",{ name:/Kiểm tra bước #5 · G7 · call 300/i });
  fireEvent.click(jump);
  expect(screen.getByRole("button",{ name:/#5 · preflop · G7/ })).toHaveFocus();
  expect(screen.getByLabelText("Chip thêm")).toHaveValue(300);
  expect(screen.getByRole("button",{ name:/#4 · preflop · G5 · call 400/ })).toBeInTheDocument();
  expect(hook.submitEdit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Bỏ thay đổi trong bản nháp"));
  expect(screen.queryByText(/Kiểm tra bước #5 · G7/)).toBeNull();
});

it("does not suggest a similar action from another street", () => {
  setup("flop");
  expect(screen.queryByText(/Kiểm tra bước #5 · G7/)).toBeNull();
});
