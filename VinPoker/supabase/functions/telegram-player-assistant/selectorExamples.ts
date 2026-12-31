// Synthetic classifier responses shared by unit and isolated webhook tests.
const valid = { indexes: [0], needsStaff: false };
export const invalid: unknown[] = [
  null,
  {},
  { indexes: [], needsStaff: true },
  { ...valid, indexes: [-1] },
  { ...valid, indexes: [1] },
  { ...valid, indexes: [0.5] },
  { ...valid, indexes: ["0"] },
  { ...valid, indexes: [0, 0] },
  { ...valid, needsStaff: "false" },
  { ...valid, answer: "invented" },
  { ...valid, tool: "refund" },
  { ...valid, publish: true },
  { ...valid, learn: "invented" },
  new Error("outage"),
];
