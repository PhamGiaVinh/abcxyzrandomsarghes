import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FloorTableRosterIndex } from "../../src/components/ops/shared/FloorTableRosterIndex";

afterEach(cleanup);

describe("FloorTableRosterIndex", () => {
  it("replaces the old table glyph with a direct roster entry for every table", () => {
    const onOpen = vi.fn();

    render(
      <FloorTableRosterIndex
        onOpen={onOpen}
        tables={[
          {
            id: "table-2",
            tableNumber: 2,
            tableName: "Bàn 2",
            occupiedSeatNumbers: [1, 4, 9],
            maxSeats: 9,
            status: "running",
            controlMode: "manual",
          },
          {
            id: "table-30",
            tableNumber: 30,
            tableName: "Bàn 30",
            occupiedSeatNumbers: [],
            maxSeats: 9,
            status: "open",
            controlMode: "tracker",
          },
        ]}
      />,
    );

    expect(screen.getAllByTestId("floor-table-roster-card")).toHaveLength(2);
    expect(screen.getByRole("button", { name: /Bàn 2, 3\/9 ghế, Manual Floor/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Bàn 30, 0\/9 ghế, Live Tracker/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Bàn 30/i }));
    expect(onOpen).toHaveBeenCalledWith("table-30");
  });

  it("updates the occupied positions even at the same count and uses the current opener", () => {
    const table = { id: "a", tableName: "East", tableNumber: 4, occupiedSeatNumbers: [1], maxSeats: 9,
      status: "running" as const, controlMode: "manual" as const };
    const previous = vi.fn(), current = vi.fn();
    const view = render(<FloorTableRosterIndex tables={[table]} onOpen={previous} />);
    const seats = () => screen.getByTestId("floor-table-roster-card").querySelectorAll('[aria-hidden="true"] > span');
    expect(seats()[0]).toHaveClass("bg-primary");
    const moved = { ...table, occupiedSeatNumbers: [3] };
    view.rerender(<FloorTableRosterIndex tables={[moved]} onOpen={previous} />);
    expect(seats()[0]).not.toHaveClass("bg-primary");
    expect(seats()[2]).toHaveClass("bg-primary");
    view.rerender(<FloorTableRosterIndex tables={[moved]} onOpen={current} />);
    fireEvent.click(screen.getByTestId("floor-table-roster-card"));
    expect(previous).not.toHaveBeenCalled();
    expect(current).toHaveBeenCalledWith("a");
    const paused = { ...moved, tableNumber: 5, tableName: "West", controlMode: "tracker" as const,
      maxSeats: 6, status: "paused" as const };
    view.rerender(<FloorTableRosterIndex tables={[paused]} onOpen={current} />);
    expect(screen.getByRole("button", { name: /Bàn 5, 1\/6 ghế, Live Tracker, Tạm dừng/ })).toHaveTextContent("West");
    expect(seats()).toHaveLength(6);
  });
});
