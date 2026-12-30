import { describe, expect, it } from "vitest";
import { bookingImageMatches } from "./bookingMedia";

const sender = "a364de8e-06b1-4428-a20d-ac614ec406e5";
const chat = "a0000000-0000-4000-8000-000000000001";
const file = "10000000-0000-4000-8000-000000000002.jpg";
const base = "https://fixture.invalid";
const legacy = base + "/storage/v1/object/public/chat-uploads/" + sender + "/" + chat + "/";
const privateRef = "private-chat:v1:" + sender + "/booking/" + chat + "/";
describe("booking image history", () => {
  it.each([legacy + file, legacy + "1770000000000.png", privateRef + file])("accepts a known writer format %s", value => {
    expect(bookingImageMatches(value, sender, chat, base)).toBe(true);
  });
  it.each([
    legacy.replace("fixture.invalid","other.invalid") + file, legacy + "../" + file,
    legacy + file + "?x=1", legacy + "1770000000000.svg", legacy + "a.jpg",
    privateRef + "1770000000000.png", privateRef.replace("/booking/", "/dm/") + file,
    privateRef + file + "#x", legacy + file + "/extra",
  ])("rejects unverified reference %s", value => {
    expect(bookingImageMatches(value, sender, chat, base)).toBe(false);
  });
  it.each([legacy + file, privateRef + file])("requires exact sender and chat %s", value => {
    expect(bookingImageMatches(value, null, chat, base)).toBe(false);
    expect(bookingImageMatches(value, chat, chat, base)).toBe(false);
    expect(bookingImageMatches(value, sender, sender, base)).toBe(false);
  });
});
