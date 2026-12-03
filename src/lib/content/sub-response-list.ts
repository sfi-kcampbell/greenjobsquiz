/**
 * The sub-responses a response shows, grouped under their group's name. Pure,
 * so the result page, Simulate and tests share it.
 */
import type { QuizContent } from "./versions";

export type SubResponseImage = { url: string; alt: string; width: number | null; height: number | null };
export type SubResponseItem = {
  title: string;
  descriptionHtml: string | null;
  url: string | null;
  /** Shown with the text when the item is opened ("/media/…"; sizes filled in by the result page). */
  image: SubResponseImage | null;
  /** Left/right sit beside the text on wider screens and move to the top on phones. */
  imageAlign: "left" | "right" | "top" | "bottom";
};
export type SubResponseList = { group: string; items: SubResponseItem[] }[];

/**
 * Groups in group order, items in the response's own order. `limit`: at most
 * this many per group (null: all). Empty groups are left out.
 */
export function subResponsesFor(content: QuizContent, responseId: number, limit: number | null = null): SubResponseList {
  const response = content.responses.find((r) => r.id === responseId);
  if (!response?.subResponseIds?.length || limit === 0) return [];
  const byId = new Map((content.subResponses ?? []).map((x) => [x.id, x]));
  const listed = response.subResponseIds.map((id) => byId.get(id)).filter((x) => x !== undefined);
  return (content.groups ?? [])
    .map((g) => {
      const items = listed.filter((x) => x.groupId === g.id).map((x) => ({
          title: x.title,
          descriptionHtml: x.descriptionHtml,
          url: x.url,
          image: x.imageMediaId ? { url: `/media/${x.imageMediaId}`, alt: x.imageAlt ?? "", width: null, height: null } : null,
          imageAlign: x.imageAlign ?? "top",
        }));
      return { group: g.name, items: limit === null ? items : items.slice(0, limit) };
    })
    .filter((g) => g.items.length > 0);
}
