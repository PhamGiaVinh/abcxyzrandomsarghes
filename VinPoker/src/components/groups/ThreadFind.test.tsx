import { createRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ThreadFind } from "./ThreadFind";

it("navigates only loaded text inside this thread without marking anything on typing", () => {
  const history = createRef<HTMLDivElement>();
  const rows = [{ id: "1", content: "Đổi bàn" }, { id: "2", content: "doi ban", kind: "image" }, { id: "3", content: "ĐỔI BÀN" }];
  const view = (scope: string, messages = rows) => <>
    <div data-find-id="3">Other thread</div>
    <div className="relative"><ThreadFind key={scope} history={history} messages={messages} /></div>
    <div ref={history}>{messages.map(m => <div key={m.id} data-find-id={m.id}>{m.id}</div>)}</div>
  </>;
  const { rerender } = render(view("a"));
  const jump = vi.fn();
  history.current!.querySelectorAll("div").forEach(el => { el.scrollIntoView = jump; });
  fireEvent.click(screen.getByRole("button"));
  const input = screen.getByRole("searchbox");
  fireEvent.change(input, { target: { value: "doi ban" } });
  expect(jump).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(jump).toHaveBeenCalledTimes(1);
  expect(screen.getByText("3")).toHaveAttribute("data-found");
  expect(screen.getByText("Other thread")).not.toHaveAttribute("data-found");
  rerender(view("a", [...rows, {id:"4", content:"Đổi bàn"}]));
  fireEvent.keyDown(input, { key: "Enter" });
  expect(screen.getByText("1")).toHaveAttribute("data-found");
  expect(screen.getByText("3")).not.toHaveAttribute("data-found");
  fireEvent.keyDown(input, { key: "Escape" });
  expect(screen.getByText("1")).not.toHaveAttribute("data-found");
  fireEvent.click(screen.getByRole("button"));
  expect(screen.getByRole("searchbox")).toHaveValue("");
  rerender(view("b", []));
  expect(screen.queryByRole("searchbox")).toBeNull();
});
