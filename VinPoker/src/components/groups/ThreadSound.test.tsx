import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ThreadSound } from "./ThreadSound";
import { isQuiet } from "@/lib/threadSound";
import { FEATURES } from "@/lib/featureFlags";
import { toast } from "sonner";

vi.mock("@/lib/featureFlags", () => ({ FEATURES: {chatInboxSummary:true,chatThreadSound:true} }));
vi.mock("react-i18next", () => ({useTranslation:()=>({t:(key:string)=>key})}));
vi.mock("sonner", () => ({toast:{error:vi.fn()}}));
const thread = {actor:"a",space:"booking",id:"1"} as const;
afterEach(()=>{cleanup();vi.restoreAllMocks();localStorage.clear();Object.assign(FEATURES,{chatThreadSound:true});});

it("isolates actor, room and space and handles cross-tab changes",()=>{
  render(<ThreadSound {...thread}/>);
  fireEvent.click(screen.getByRole("button",{name:"threadSound.mute"}));
  expect(isQuiet(thread)).toBe(true);
  expect(isQuiet({...thread,actor:"b"})).toBe(false);
  expect(isQuiet({...thread,id:"2"})).toBe(false);
  expect(isQuiet({...thread,space:"group"})).toBe(false);
  expect(screen.getByRole("button",{name:"threadSound.enable"})).toBeVisible();
  localStorage.clear();
  fireEvent(window,new Event("storage"));
  expect(screen.getByRole("button",{name:"threadSound.mute"})).toBeVisible();
});
it("shows a failure when storage is blocked",()=>{
  vi.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{throw Error();});
  render(<ThreadSound {...thread}/>);
  fireEvent.click(screen.getByRole("button"));
  expect(toast.error).toHaveBeenCalledWith("threadSound.failed");
  expect(isQuiet(thread)).toBe(false);
});
it("ignores saved preferences on rollback",()=>{
  localStorage.setItem("vbacker:quiet:v1:a:booking:1","1");
  Object.assign(FEATURES,{chatThreadSound:false});
  render(<ThreadSound {...thread}/>);
  expect(screen.queryByRole("button")).toBeNull();
  expect(isQuiet(thread)).toBe(false);
});
