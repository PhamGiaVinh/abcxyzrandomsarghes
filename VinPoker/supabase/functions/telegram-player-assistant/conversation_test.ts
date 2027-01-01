import { answerPublic, type Article } from "./publicKnowledge.ts";

// T001–T180 reserve 30 positions per locale in this order. These probes
// exercise the FAQ layer only. They do not certify live channel or UAT.
import { connectors, examples } from "./conversationExamples.ts";
for (
  const [group, [locale, price, flight, plane, play, airHint, eventHint]]
    of examples.entries()
) {
  const rows: Article[] = [
    ["start", play, "A", "12:00 UTC+7"],
    ["a", price, "A", "100 TEST"],
    ["b", price, "B", "200 TEST"],
    ["air", plane, "", "16:00 UTC+7"],
  ].map(([id, q, event, answer]) => ({
    id,
    locale,
    clubId: "A",
    visibility: "public",
    version: 1,
    approvedAt: 1,
    validFrom: 1,
    validUntil: 100,
    topic: event ? "schedule" : "transport",
    schedule: event
      ? { id: event, startTime: "2099-01-01T05:00:00Z" }
      : undefined,
    questions: id === "start" || id === "air" ? [q, flight] : [q],
    answer,
  }));
  Deno.test("joined public questions " + locale, async () => {
    const first = plane.replace(/[?？]$/u, "");
    const ask = (text: string, articles = rows) =>
      answerPublic({ text, locale, articles, clubId: "A", now: 5 });
    for (const separator of [connectors[group], ", ", "，", "、"]) {
      const text = first + separator + play;
      const result = await ask(text);
      if (result.needsStaff || result.text !== "16:00 UTC+7\n\n12:00 UTC+7" ||
        result.sources.map(row => row.id).join() !== "air,start") throw Error("joined " + separator);
      const whole = await ask(text, [...rows, { ...rows[3], id: "both", questions: [text], answer: "combined" }]);
      if (whole.text !== "combined") throw Error("whole alias should win");
    }
    const ambiguous = await answerPublic({
      text: price.replace(/[?？]$/u, "") + connectors[group] + flight,
      locale, articles: rows, clubId: "A", now: 5,
      select: async () => ({ indexes: [1], needsStaff: false }),
    });
    if (!ambiguous.needsStaff || ambiguous.sources.length) throw Error("ambiguous pair ranked");
    const numeric = await ask("12,500", rows.map((row, index) => ({
      ...row, questions: [String([12, 500, 14, 42][index])],
    })));
    if (!numeric.needsStaff || numeric.sources.length) throw Error("split amount");
    const repeated = await ask(first + connectors[group] + plane);
    if (repeated.needsStaff || repeated.sources.length !== 1) throw Error("duplicate source");
    const revoked = await ask(first + connectors[group] + play, rows.slice(1));
    if (!revoked.needsStaff || revoked.text.includes("12:00")) throw Error("stale match");
  });
  for (
    const [n, [text, expected, parent]] of [
      [price, eventHint, ""],
      [flight, airHint, "start"],
      [price, "100 TEST", "start"],
      [plane, "16:00 UTC+7", ""],
      [play + "\n" + plane, "12:00 UTC+7\n\n16:00 UTC+7", ""],
      [price, eventHint, "revoked"],
    ].entries()
  ) {
    const ticket = "T" + String(group * 30 + n + 1).padStart(3, "0");
    Deno.test(
      ticket + " " + locale + " " + text.replaceAll("\n", " "),
      async () => {
        const result = await answerPublic({
          text,
          locale,
          articles: rows,
          clubId: "A",
          now: 5,
          previous: parent
            ? { id: "start", version: parent === "start" ? 1 : 2 }
            : undefined,
        });
        if (result.needsStaff || result.locale !== locale) {
          throw Error("unnecessary escalation");
        }
        if ([0, 1, 5].includes(n)) {
          if (
            result.sources.length || !result.text.includes(expected) ||
            /TEST|UTC/.test(result.text)
          ) throw Error("wrong clarification");
        } else if (result.text !== expected) throw Error("wrong source");
      },
    );
  }

  for (
    const [n, mode] of [
      "exact",
      "stale",
      "duplicate name",
      "different club",
      "different language",
      "new topic",
    ].entries()
  ) {
    const ticket = "T" + String(group * 30 + n + 7).padStart(3, "0");
    Deno.test(ticket + " " + locale + " clarification " + mode, async () => {
      const input = { locale, clubId: "A", now: 5, articles: rows };
      const first = await answerPublic({ ...input, text: price });
      if (first.options?.length !== 2) throw Error("missing options");
      const pending = {
        clubId: mode === "different club" ? "B" : "A",
        locale: mode === "different language" ? "other" : locale,
        options: first.options.map((ref) => ({
          ...ref,
          name: ref.id === "b" || mode === "duplicate name"
            ? "Flight B"
            : "Flight A",
        })),
      };
      const result = await answerPublic({
        ...input,
        text: mode === "new topic" ? plane : "Flight B",
        pending,
        articles: mode === "stale"
          ? rows.map((row) => row.id === "b" ? { ...row, version: 2 } : row)
          : rows,
      });
      if (mode === "exact" || mode === "new topic") {
        if (
          result.text !== (mode === "exact" ? "200 TEST" : "16:00 UTC+7") ||
          result.needsStaff
        ) throw Error("bad follow-up");
      } else if (result.sources.length || result.text.includes("TEST")) {
        throw Error("unsafe context");
      }
    });
  }
  Deno.test(locale + " multi-question follow-up keeps only unambiguous context", async () => {
    const input = {
      locale, clubId: "A", now: 5, previous: { id: "start", version: 1 },
      articles: [...rows, { ...rows[2], id: "other", questions: ["Event B"], answer: "B time" }],
    };
    const result = await answerPublic({ ...input, text: price + "\n" + plane });
    if (result.needsStaff || result.text !== "100 TEST\n\n16:00 UTC+7" ||
      result.sources.map(s => s.id).join() !== "a,air") throw Error("lost event context");
    for (const text of [price + "\nEvent B", "Event B\n" + price, flight + "\n" + plane]) {
      const mixed = await answerPublic({ ...input, text });
      if (!mixed.needsStaff || mixed.text.includes("TEST")) throw Error("guessed event");
    }
    const stale = await answerPublic({
      ...input, previous: { id: "start", version: 2 }, text: price + "\n" + plane,
    });
    if (!stale.needsStaff || stale.text.includes("TEST")) throw Error("stale context");
  });
}
