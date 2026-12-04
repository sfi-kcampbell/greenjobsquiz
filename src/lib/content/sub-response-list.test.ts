import { describe, expect, it } from "vitest";
import { localizeContent, sourceFields } from "./localize";
import { subResponsesFor } from "./sub-response-list";
import { diffContent, type QuizContent } from "./versions";

const response = (id: number, title: string, subResponseIds: number[]) => ({
  id,
  title,
  excerpt: null,
  bodyHtml: "",
  ctaUrl: null,
  ctaLabel: null,
  color: null,
  position: id,
  weights: {},
  subResponseIds,
});

const content: QuizContent = {
  title: "Green Jobs",
  introHtml: "",
  scoring: { normalizePerCategory: true, runnersUpCount: 2, defaultResultId: null, subResponseLimit: 1 },
  categories: [],
  questions: [],
  responses: [response(1, "Social", [12, 10, 20, 11]), response(2, "Analyst", [11]), response(3, "Lonely", [])],
  groups: [
    { id: 7, name: "Jobs", position: 0 },
    { id: 8, name: "Clubs", position: 1 },
    { id: 9, name: "Empty", position: 2 },
  ],
  subResponses: [
    { id: 10, groupId: 7, title: "DJ", descriptionHtml: "<p>Music</p>", url: "https://example.org/dj", imageMediaId: null, imageAlt: null, imageAlign: "top", position: 0 },
    { id: 11, groupId: 7, title: "Sales", descriptionHtml: null, url: null, imageMediaId: null, imageAlt: null, imageAlign: "top", position: 1 },
    { id: 12, groupId: 7, title: "Teacher", descriptionHtml: null, url: null, imageMediaId: null, imageAlt: null, imageAlign: "top", position: 2 },
    { id: 20, groupId: 8, title: "Drama club", descriptionHtml: null, url: null, imageMediaId: null, imageAlt: null, imageAlign: "top", position: 0 },
  ],
  translations: { es: { "group:7:name": "Empleos", "subresponse:10:title": "Pinchadiscos" } },
};

describe("subResponsesFor", () => {
  it("lists groups in group order and items in the response's order, leaving out empty groups", () => {
    expect(subResponsesFor(content, 1)).toEqual([
      {
        group: "Jobs",
        items: [
          { title: "Teacher", descriptionHtml: null, url: null, image: null, imageAlign: "top" },
          { title: "DJ", descriptionHtml: "<p>Music</p>", url: "https://example.org/dj", image: null, imageAlign: "top" },
          { title: "Sales", descriptionHtml: null, url: null, image: null, imageAlign: "top" },
        ],
      },
      { group: "Clubs", items: [{ title: "Drama club", descriptionHtml: null, url: null, image: null, imageAlign: "top" }] },
    ]);
  });

  it("limits each group (runners-up), with 0 meaning none", () => {
    expect(subResponsesFor(content, 1, 1).map((g) => [g.group, g.items.map((x) => x.title)])).toEqual([
      ["Jobs", ["Teacher"]],
      ["Clubs", ["Drama club"]],
    ]);
    expect(subResponsesFor(content, 1, 0)).toEqual([]);
    expect(subResponsesFor(content, 3)).toEqual([]);
    expect(subResponsesFor(content, 99)).toEqual([]);
  });

  it("shares items between responses (many-to-many)", () => {
    expect(subResponsesFor(content, 2)[0].items.map((x) => x.title)).toEqual(["Sales"]);
  });

  it("translates group names and items, falling back to English", () => {
    const es = subResponsesFor(localizeContent(content, "es"), 1);
    expect(es[0].group).toBe("Empleos");
    expect(es[0].items.map((x) => x.title)).toEqual(["Teacher", "Pinchadiscos", "Sales"]);
    expect(sourceFields(content).filter((f) => f.kind === "group" || f.kind === "subresponse").map((f) => f.key)).toEqual([
      "group:7:name",
      "subresponse:10:title",
      "subresponse:10:descriptionHtml",
      "subresponse:11:title",
      "subresponse:12:title",
      "group:8:name",
      "subresponse:20:title",
      "group:9:name",
    ]);
  });
});

describe("diffContent for sub-responses", () => {
  it("lists added, edited, removed, renamed, reordered and re-linked items", () => {
    const next = structuredClone(content);
    next.groups[0].name = "Careers";
    next.subResponses[0].title = "Radio DJ";
    next.subResponses = next.subResponses.filter((x) => x.id !== 20);
    next.subResponses.push({ id: 30, groupId: 8, title: "Chess club", descriptionHtml: null, url: null, imageMediaId: null, imageAlt: null, imageAlign: "top", position: 1 });
    next.responses[1].subResponseIds = [11, 12];
    next.scoring.subResponseLimit = 2;
    expect(diffContent(content, next)).toEqual([
      "Changed scoring settings",
      "Changed the sub-responses for response “Analyst”",
      "Renamed group “Jobs” to “Careers”",
      "Edited sub-response “Radio DJ”",
      "Added sub-response “Chess club”",
      "Removed sub-response “Drama club”",
    ]);
    const swapped = structuredClone(content);
    swapped.subResponses = [swapped.subResponses[1], swapped.subResponses[0], ...swapped.subResponses.slice(2)];
    expect(diffContent(content, swapped)).toEqual(["Reordered sub-responses"]);
  });
});

describe("sub-response images", () => {
  const withImage = structuredClone(content);
  withImage.subResponses[0] = { ...withImage.subResponses[0], imageMediaId: "11111111-1111-4111-8111-111111111111", imageAlt: "A DJ booth", imageAlign: "left" };
  withImage.translations.es = {
    ...withImage.translations.es,
    "subresponse:10:imageMediaId": "22222222-2222-4222-8222-222222222222",
    "subresponse:10:imageAlt": "Una cabina de DJ",
  };

  it("includes the image, its alt text and alignment", () => {
    const dj = subResponsesFor(withImage, 1)[0].items.find((x) => x.title === "DJ")!;
    expect(dj).toMatchObject({
      image: { url: "/media/11111111-1111-4111-8111-111111111111", alt: "A DJ booth" },
      imageAlign: "left",
    });
    expect(subResponsesFor(withImage, 1)[0].items.find((x) => x.title === "Sales")!.image).toBeNull();
  });

  it("lets a language use its own image and alt text, keeping the alignment", () => {
    const es = subResponsesFor(localizeContent(withImage, "es"), 1)[0].items.find((x) => x.title === "Pinchadiscos")!;
    expect(es).toMatchObject({ image: { url: "/media/22222222-2222-4222-8222-222222222222", alt: "Una cabina de DJ" }, imageAlign: "left" });
    const fr = subResponsesFor(localizeContent(withImage, "fr"), 1)[0].items.find((x) => x.title === "DJ")!;
    expect(fr.image!.url).toBe("/media/11111111-1111-4111-8111-111111111111");
  });

  it("offers the image and its alt text for translation only when there is an image", () => {
    const keys = sourceFields(withImage).filter((f) => f.key.startsWith("subresponse:10:")).map((f) => [f.field, Boolean(f.image)]);
    expect(keys).toEqual([
      ["title", false],
      ["descriptionHtml", false],
      ["imageMediaId", true],
      ["imageAlt", false],
    ]);
    expect(sourceFields(content).some((f) => f.field.startsWith("image"))).toBe(false);
  });

  it("counts an image change as an edit", () => {
    expect(diffContent(content, withImage)).toEqual(["Edited sub-response “DJ”", "Updated Spanish translations (2)"]);
  });
});

