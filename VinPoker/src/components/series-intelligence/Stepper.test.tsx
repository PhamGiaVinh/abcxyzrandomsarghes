import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Stepper } from "./Stepper";
import { StepSection } from "./StepSection";

afterEach(() => vi.unstubAllGlobals());

it.each([true, false])("moves focus to the selected step and respects reduced motion %s", reduced => {
  vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
  render(<>
    <Stepper current={1} items={[
      {n:1, label:"Load", targetId:"load"},
      {n:6, label:"Log", targetId:"log"},
    ]}/>
    <StepSection n={6} id="log" title="Decisions"><p>List</p></StepSection>
  </>);
  const log = screen.getByRole("region", { name:"Decisions" });
  const scroll = vi.fn();
  log.scrollIntoView = scroll;
  expect(screen.getByRole("button", { name:/Load/ })).toHaveAttribute("aria-current", "step");
  fireEvent.click(screen.getByRole("button", { name:/Log/ }));
  expect(log).toHaveFocus();
  expect(scroll).toHaveBeenCalledWith({behavior:reduced ? "instant" : "smooth", block:"start"});
});
