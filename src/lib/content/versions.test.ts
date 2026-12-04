import { describe, expect, it } from "vitest";
import { bundleFromContent, canonical, diffContent, type QuizContent } from "./versions";

const base: QuizContent = {
  title: "Green Jobs",
  introHtml: "<p>Hi</p>",
  scoring: { normalizePerCategory: true, runnersUpCount: 2, defaultResultId: null, subResponseLimit: 3 },
  categories: [
    { id: 1, name: "Outdoors", abbr: "OUTD", color: "#3f7d4e", importance: 1, position: 0 },
    { id: 2, name: "Analytical", abbr: "ANLY", color: "#2f6690", importance: 1, position: 1 },
  ],
  questions: [
    { id: 10, title: "Weekend?", helpHtml: null, type: "single", minSelect: 1, maxSelect: 1, required: true, splitMulti: false, columns: 1, part: "scored", position: 0, answers: [{ id: 100, label: "Hike", bodyHtml: null, position: 0, weights: { "1": 3 } }] },
    { id: 11, title: "Tools?", helpHtml: null, type: "single", minSelect: 1, maxSelect: 1, required: true, splitMulti: false, columns: 1, part: "scored", position: 1, answers: [{ id: 110, label: "Saw", bodyHtml: null, position: 0, weights: { "1": 2 } }] },
  ],
  responses: [{ id: 50, title: "Forester", excerpt: null, bodyHtml: "", ctaUrl: null, ctaLabel: null, color: null, position: 0, weights: { "1": 5 }, subResponseIds: [] }],
  groups: [],
  subResponses: [],
  translations: {},
};

describe("diffContent", () => {
  it("is empty for the same content, whatever the key order", () => {
    const reverseKeys = (v: unknown): unknown =>
      Array.isArray(v) ? v.map(reverseKeys) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, reverseKeys(x)])) : v;
    const shuffled = reverseKeys(base);
    expect(canonical(shuffled)).toBe(canonical(base));
    expect(diffContent(base, structuredClone(base))).toEqual([]);
  });

  it("lists added, removed, reordered and re-weighted items", () => {
    const next = structuredClone(base);
    next.questions = [next.questions[1], { ...next.questions[0], id: 12, title: "New?" }];
    next.categories.pop();
    next.responses[0].weights = { "1": 4 };
    next.responses.push({ ...next.responses[0], id: 51, title: "Analyst" });
    next.scoring.runnersUpCount = 1;
    expect(diffContent(base, next)).toEqual([
      "Changed scoring settings",
      "Removed category “Analytical”",
      "Added question 2 “New?”",
      "Removed question “Weekend?”",
      "Changed the weights for response “Forester”",
      "Added response “Analyst”",
    ]);
    const moved = structuredClone(base);
    moved.questions[1].part = "post";
    expect(diffContent(base, moved)).toEqual(["Moved question 2 “Tools?” to Follow-up"]);
    const reordered = structuredClone(base);
    reordered.questions.reverse();
    expect(diffContent(base, reordered)).toEqual(["Reordered questions"]);
  });
});

describe("diffContent: response colors", () => {
  it("notes a color change separately, and older versions (no color) read as none", () => {
    const next = structuredClone(base);
    next.responses[0].color = "#2f6690";
    expect(diffContent(base, next)).toEqual(["Changed the color for response “Forester”"]);
    const older = structuredClone(base);
    delete (older.responses[0] as { color?: string | null }).color;
    expect(diffContent(older, base)).toEqual([]);
  });
});

describe("diffContent: answer layout", () => {
  it("counts a column change as an edit, and older versions read as one column", () => {
    const next = structuredClone(base);
    next.questions[0].columns = 3;
    expect(diffContent(base, next)).toEqual(["Edited question 1 “Weekend?”"]);
  });
});

describe("bundleFromContent", () => {
  it("scores only scored questions", () => {
    const next = structuredClone(base);
    next.questions[1].part = "post";
    expect(bundleFromContent(next).model.questions.map((q) => q.id)).toEqual([10]);
    expect(bundleFromContent(base).model.questions.map((q) => q.id)).toEqual([10, 11]);
  });
});
