import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { threadFrame, useThreadViewport } from "./useThreadScreen";

function Chat({ready = true}: {ready?: boolean}) {
  const root = useThreadViewport(ready);
  return <div ref={root} className={threadFrame} data-testid="frame">
    <div data-thread-history />
    <textarea aria-label="Message" defaultValue="Draft" />
    <button>Send</button>
  </div>;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function tablet() {
  const viewport = Object.assign(new EventTarget(), {height:820, offsetTop:0, scale:1});
  vi.stubGlobal("visualViewport", viewport);
  vi.stubGlobal("innerHeight", 820);
  vi.stubGlobal("innerWidth", 1180);
  return viewport;
}

it("fits the visible tablet viewport even when the keyboard arrives before focus and moves on scroll", () => {
  const viewport = tablet();
  render(<Chat/>);
  const frame = screen.getByTestId("frame");
  const input = screen.getByRole("textbox");
  viewport.height = 394;
  viewport.dispatchEvent(new Event("resize"));
  expect(frame).not.toHaveAttribute("data-thread-occluded");
  input.focus();
  expect(frame).toHaveAttribute("data-thread-occluded");
  viewport.offsetTop = 51;
  viewport.dispatchEvent(new Event("scroll"));
  expect(frame).toHaveStyle({"--thread-height":"394px", "--thread-top":"51px"});
  // Tapping send can blur the editor before the keyboard has finished closing.
  screen.getByRole("button").focus();
  expect(frame).toHaveAttribute("data-thread-occluded");
  viewport.height = 820;
  viewport.offsetTop = 0;
  viewport.dispatchEvent(new Event("resize"));
  expect(frame).not.toHaveAttribute("data-thread-occluded");
  expect(input).toHaveValue("Draft");
});

it("does not treat pinch zoom as a keyboard, and restores the frame on cleanup", () => {
  const viewport = tablet();
  const view = render(<Chat/>);
  const frame = screen.getByTestId("frame");
  screen.getByRole("textbox").focus();
  viewport.height = 410;
  viewport.scale = 2;
  viewport.dispatchEvent(new Event("resize"));
  expect(frame).not.toHaveAttribute("data-thread-occluded");
  viewport.scale = 1;
  viewport.dispatchEvent(new Event("resize"));
  expect(frame).toHaveAttribute("data-thread-occluded");
  view.rerender(<Chat ready={false}/>);
  viewport.dispatchEvent(new Event("resize"));
  expect(frame).not.toHaveAttribute("data-thread-occluded");
  expect(frame.style.getPropertyValue("--thread-height")).toBe("");
  expect(frame.style.getPropertyValue("--thread-top")).toBe("");
});
