import { describe, expect, it } from "vitest";
import { parseVoiceCommand } from "./parser";
import { interpretWager } from "./wager";
import { speakChips, promptClips } from "./dealerPrompt";
import { SpeechQueue } from "./speechQueue";

const command = (s: string) => parseVoiceCommand(s, { spokenAmountUnit: 1, amountUnitConfirmed: true })!;
const read = (s: string, pot = 40_000, max = 200_000) => interpretWager(command(s), pot, max);
const event = (transcript: string, providerEventId = "1") => ({
  transcript, providerEventId, isFinal: true, capturedAt: new Date().toISOString(),
});

describe("Wager interpretation", () => {
  it("limits contextual repairs to unambiguous shorthand and impossible digit errors", () => {
    expect(read("seat seven rate 8000",2100,28900)).toBe(8000);
    expect(read("seat 7 raise 80000",2100,28900)).toBe(8000);
    expect(read("raise 30000",2100,28900)).toBe(3000);
    expect(read("raise 30000",2100,60000)).toBe(30000);
    expect(read("bet 30")).toBe(30_000);
    expect(read("bet ba mươi")).toBe(30_000);
    expect(read("bet 30 chip")).toBe(30);
    expect(read("raise 160.000", 800, 29_300)).toBe(1_600);
    expect(read("raise 160000", 800, 200_000)).toBe(160_000);
    expect(read("raise 160 nghìn", 800, 29_300)).toBe(160_000);
    expect(read("raise 400k", 800, 29_300)).toBe(400_000);
    expect(read("raise 1600", 800, 29_300)).toBe(1_600);
    expect(read("bet 30", 40_000, 30_000)).toBe(30);
    expect(read("bet 30", 0)).toBe(30);
    expect(read("call 30")).toBe(30);
  });
  it("reads chip groups in Vietnamese", () => {
    expect(speakChips(160_000)).toBe("một trăm sáu mươi nghìn");
    expect(speakChips(1_600)).toBe("một nghìn sáu trăm");
    expect(speakChips(2_015_001)).toBe("hai triệu không trăm mười lăm nghìn không trăm lẻ một");
  });
  it("can play each seat and all amount groups without inventing partial speech", () => {
    for (let seat = 1; seat <= 10; seat++) {
      expect(promptClips("Ghế "+seat+", vui lòng đọc lại hành động.")).toHaveLength(2);
    }
    expect(promptClips("Ghế 4 bet một trăm sáu mươi nghìn. Dealer, đúng chưa?"))
      .toEqual(["ghế bốn","cược","một trăm","sáu mươi","nghìn","đúng chưa"]);
    for (const amount of [1, 21, 105, 555, 1_600, 12_345_678, 4_003_018_035, 1_020_000_000_701]) {
      expect(promptClips("Ghế 10 raise lên "+speakChips(amount)+". Dealer, đúng chưa?").join(" "))
        .toBe("ghế mười tố lên "+speakChips(amount)+" đúng chưa");
    }
    expect(promptClips("Ghế 4 bet ???")).toEqual([]);
  });
  it("only cancels selected unsent errors and leaves uncertain writes locked", () => {
    const q = new SpeechQueue();
    q.receive(event("seat 4 raise 400k seat 4 raise 1600 call"));
    const id = q.take()!.event.providerEventId;
    q.reject(id, "amount");
    q.cancelErrors(new Set([id, q.items[1].event.providerEventId]));
    expect(q.items.map(s => s.text)).toEqual(["seat 4 raise 1600", "call"]);
    q.resume();
    const second = q.take()!.event.providerEventId;
    q.reject(second, "network", true);
    q.cancelErrors(new Set([second]));
    expect(q.items).toHaveLength(2);
    expect(q.take()).toBeUndefined();
  });
});
