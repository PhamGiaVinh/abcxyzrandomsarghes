import type { Article } from "./publicKnowledge.ts";

// Synthetic FAQ projections at time 50, shared by T461–T474.
export const faq: Article = {
  id: "hours",
  clubId: "A",
  locale: "vi",
  topic: "policy",
  visibility: "public",
  version: 2,
  approvedAt: 1,
  validFrom: 2,
  validUntil: 100,
  questions: ["Giờ mở cửa?"],
  answer: "Mở lúc 10 giờ",
};
export const sources: Article[][] = [
  [],
  [{ ...faq, approvedAt: null }],
  [{ ...faq, approvedAt: 51 }],
  [{ ...faq, validFrom: 51 }],
  [{ ...faq, validUntil: 50 }],
  [{ ...faq, validUntil: 49 }],
  [{ ...faq, visibility: "staff" }],
  [{ ...faq, clubId: "B" }],
  [{ ...faq, locale: "en" }],
  [{ ...faq, answer: " " }],
  [faq, { ...faq, version: 3, validUntil: 49 }],
  [faq, { ...faq, answer: "invented" }],
  [faq, { ...faq, id: "conflict", answer: "invented" }],
  [{ ...faq, questions: [" "] }],
];
