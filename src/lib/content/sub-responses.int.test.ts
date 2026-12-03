import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "@/lib/db/create";
import { storeMedia } from "@/lib/media/media";
import { getResultByShareToken, saveAnswers, submit } from "@/lib/public/sessions";
import { getPublishedQuiz } from "@/lib/public/structure";
import { resetTestDb, setupTestDb, teardownTestDb, TEST_DATABASE_URL } from "@/test/db";
import { createCategory, listCategories } from "./categories";
import { ContentError } from "./errors";
import { saveQuestion } from "./questions";
import { duplicateQuiz, exportQuiz } from "./quiz-file";
import { createQuiz, setQuizStatus, updateQuizScoring } from "./quizzes";
import { saveResponseRow, updateResponseDetails } from "./responses";
import {
  deleteGroup,
  deleteSubResponse,
  listSubResponses,
  reorderSubResponses,
  responseSubResponseIds,
  saveGroup,
  saveSubResponse,
  setResponseSubResponses,
} from "./sub-responses";
import { saveTranslations, setQuizLanguages } from "./translations";
import { questionInput, responseDetailsInput, subResponseInput } from "./validation";
import { draftChanges, publishVersion, readWorkingContent, restoreToDraft } from "./versions";

describe.skipIf(!TEST_DATABASE_URL)("content: sub-responses (Postgres)", () => {
  let db: Database;
  let quizId: number;
  let q1: number;
  let a: Record<string, number>;
  let forester: number, analyst: number;
  let jobs: number;
  let s: Record<string, number>;

  beforeAll(async () => {
    db = await setupTestDb();
  });
  afterAll(teardownTestDb);

  const item = (
    groupId: number,
    title: string,
    extra: { descriptionHtml?: string; url?: string; id?: number; imageMediaId?: string; imageAlt?: string; imageAlign?: string } = {},
  ) =>
    saveSubResponse(
      db,
      quizId,
      subResponseInput.parse({
        id: extra.id ?? null,
        groupId,
        title,
        descriptionHtml: extra.descriptionHtml ?? null,
        url: extra.url ?? "",
        imageMediaId: extra.imageMediaId ?? null,
        imageAlt: extra.imageAlt ?? null,
        imageAlign: extra.imageAlign ?? "top",
      }),
    );

  beforeEach(async () => {
    await resetTestDb();
    quizId = await createQuiz(db, { title: "Green Jobs", slug: "green-jobs" }, "a@example.org");
    const outd = await createCategory(db, quizId, { name: "Outdoors", abbr: "OUTD", color: "#3f7d4e", importance: 1 });
    const anly = await createCategory(db, quizId, { name: "Analytical", abbr: "ANLY", color: "#2f6690", importance: 1 });
    const r = await saveQuestion(
      db,
      quizId,
      questionInput.parse({
        id: null,
        title: "Weekend?",
        helpHtml: null,
        type: "single",
        required: true,
        splitMulti: false,
        minSelect: 1,
        maxSelect: 1,
        answers: [
          { key: "k0", id: null, label: "Hike", bodyHtml: null, weights: { [outd]: 3, [anly]: 1 } },
          { key: "k1", id: null, label: "Spreadsheet", bodyHtml: null, weights: { [anly]: 3 } },
        ],
      }),
    );
    q1 = r.questionId;
    a = { hike: r.answerIds.k0, sheet: r.answerIds.k1 };
    forester = await saveResponseRow(db, quizId, { id: null, title: "Forester", weights: { [outd]: 5 } });
    analyst = await saveResponseRow(db, quizId, { id: null, title: "Analyst", weights: { [anly]: 5 } });
    jobs = await saveGroup(db, quizId, { id: null, name: "Jobs" });
    s = {
      dj: await item(jobs, "DJ", { descriptionHtml: "<p>Play <strong>music</strong></p><script>x</script>", url: "https://example.org/dj" }),
      sales: await item(jobs, "Sales"),
      teacher: await item(jobs, "Teacher"),
      ranger: await item(jobs, "Ranger"),
    };
    await setQuizStatus(db, quizId, "published");
    await publishVersion(db, quizId, "a@example.org");
  });

  it("keeps group names unique, refuses to delete a group with items, and validates links", async () => {
    await expect(saveGroup(db, quizId, { id: null, name: "jobs" })).rejects.toMatchObject({ field: "name" });
    await expect(deleteGroup(db, quizId, jobs)).rejects.toBeInstanceOf(ContentError);
    const clubs = await saveGroup(db, quizId, { id: null, name: "Clubs" });
    await deleteGroup(db, quizId, clubs);
    expect(() => subResponseInput.parse({ id: null, groupId: jobs, title: "X", descriptionHtml: null, url: "ftp://x" })).toThrow();
    const other = await createQuiz(db, { title: "Other", slug: "other" }, "a@example.org");
    const otherGroup = await saveGroup(db, other, { id: null, name: "Jobs" }); // names are per quiz
    await expect(saveSubResponse(db, quizId, subResponseInput.parse({ id: null, groupId: otherGroup, title: "X", descriptionHtml: null, url: "" }))).rejects.toMatchObject({
      field: "groupId",
    });
  });

  it("links items to several responses, each in its own order, and deleting an item unlinks it", async () => {
    await setResponseSubResponses(db, quizId, forester, [s.teacher, s.dj, s.ranger]);
    await setResponseSubResponses(db, quizId, analyst, [s.sales, s.dj, s.teacher]);
    expect(await responseSubResponseIds(db, forester)).toEqual([s.teacher, s.dj, s.ranger]);
    const dj = (await listSubResponses(db, quizId)).find((x) => x.id === s.dj)!;
    expect(dj.usedBy.map((r) => r.title)).toEqual(["Forester", "Analyst"]);

    await expect(setResponseSubResponses(db, quizId, forester, [999999])).rejects.toBeInstanceOf(ContentError);
    await deleteSubResponse(db, quizId, s.dj);
    expect(await responseSubResponseIds(db, forester)).toEqual([s.teacher, s.ranger]);

    await reorderSubResponses(db, quizId, jobs, [s.ranger, s.teacher, s.sales]);
    expect((await listSubResponses(db, quizId)).map((x) => x.title)).toEqual(["Ranger", "Teacher", "Sales"]);
  });

  it("is a draft until published, then shows all for the best match and the limit for runners-up", async () => {
    await setResponseSubResponses(db, quizId, forester, [s.teacher, s.dj, s.ranger]);
    await setResponseSubResponses(db, quizId, analyst, [s.sales, s.dj, s.teacher]);
    await updateQuizScoring(db, quizId, { runnersUpCount: 2, subResponseLimit: 1, normalizePerCategory: true, defaultResultId: null });
    expect((await draftChanges(db, quizId))!.changes).toEqual([
      "Changed scoring settings",
      "Changed the sub-responses for response “Forester”",
      "Changed the sub-responses for response “Analyst”",
    ]);

    const take = async () => {
      const quiz = (await getPublishedQuiz(db, { id: quizId }))!;
      const first = await saveAnswers(db, quiz, { tokenHash: null, entries: [{ questionId: q1, answerIds: [a.hike] }] });
      return (await getResultByShareToken(db, (await submit(db, quiz, { tokenHash: first.tokenHash })).shareToken))!;
    };
    expect((await take()).match!.subResponses).toEqual([]); // not published yet

    await publishVersion(db, quizId, "a@example.org");
    const result = await take();
    expect(result.match!.title).toBe("Forester");
    expect(result.match!.subResponses).toEqual([
      {
        group: "Jobs",
        items: [
          { title: "Teacher", descriptionHtml: null, url: null, image: null, imageAlign: "top" },
          { title: "DJ", descriptionHtml: "<p>Play <strong>music</strong></p>", url: "https://example.org/dj", image: null, imageAlign: "top" },
          { title: "Ranger", descriptionHtml: null, url: null, image: null, imageAlign: "top" },
        ],
      },
    ]);
    expect(result.runnersUp[0]).toMatchObject({ title: "Analyst", subResponses: [{ group: "Jobs", items: [{ title: "Sales" }] }] });

    await updateQuizScoring(db, quizId, { runnersUpCount: 2, subResponseLimit: 0, normalizePerCategory: true, defaultResultId: null });
    await publishVersion(db, quizId, "a@example.org");
    const none = await take();
    expect(none.runnersUp[0].subResponses).toEqual([]);
    expect(none.match!.subResponses[0].items).toHaveLength(3);
  });

  it("gives runners-up their description and button, sanitized", async () => {
    await updateResponseDetails(
      db,
      quizId,
      analyst,
      responseDetailsInput.parse({
        title: "Analyst",
        excerpt: "Numbers!",
        bodyHtml: '<p>Work with <strong>data</strong> <a href="https://example.org/a">here</a></p><script>x</script>',
        ctaUrl: "https://example.org/analyst",
        ctaLabel: "Explore",
        weights: { [(await listCategories(db, quizId)).find((c) => c.name === "Analytical")!.id]: 5 },
      }),
    );
    await publishVersion(db, quizId, "a@example.org");
    const quiz = (await getPublishedQuiz(db, { id: quizId }))!;
    const first = await saveAnswers(db, quiz, { tokenHash: null, entries: [{ questionId: q1, answerIds: [a.hike] }] });
    const result = (await getResultByShareToken(db, (await submit(db, quiz, { tokenHash: first.tokenHash })).shareToken))!;
    const runner = result.runnersUp[0];
    expect(runner).toMatchObject({ title: "Analyst", excerpt: "Numbers!", ctaUrl: "https://example.org/analyst", ctaLabel: "Explore" });
    expect(runner.bodyHtml).toContain("<strong>data</strong>");
    expect(runner.bodyHtml).toContain('target="_blank"');
    expect(runner.bodyHtml).not.toContain("script");
  });

  it("translates group names and items on the result", async () => {
    await setResponseSubResponses(db, quizId, forester, [s.dj]);
    await saveTranslations(db, quizId, "es", [
      { key: `group:${jobs}:name`, text: "Empleos" },
      { key: `subresponse:${s.dj}:title`, text: "Pinchadiscos" },
    ], await readWorkingContent(db, quizId));
    await setQuizLanguages(db, quizId, ["es"], {});
    await publishVersion(db, quizId, "a@example.org");
    const quiz = (await getPublishedQuiz(db, { id: quizId }, { locale: "es" }))!;
    const first = await saveAnswers(db, quiz, { tokenHash: null, entries: [{ questionId: q1, answerIds: [a.hike] }] });
    const result = (await getResultByShareToken(db, (await submit(db, quiz, { tokenHash: first.tokenHash })).shareToken))!;
    expect(result.match!.subResponses).toEqual([{ group: "Empleos", items: [{ title: "Pinchadiscos", descriptionHtml: "<p>Play <strong>music</strong></p>", url: "https://example.org/dj", image: null, imageAlign: "top" }] }]);
  });

  it("restores a version's sub-responses, and carries them through export and duplicate", async () => {
    await setResponseSubResponses(db, quizId, forester, [s.teacher, s.dj]);
    await publishVersion(db, quizId, "a@example.org");
    // Change everything in the draft, then restore version 2.
    await deleteSubResponse(db, quizId, s.dj);
    await item(jobs, "Teacher (secondary)", { id: s.teacher });
    await saveGroup(db, quizId, { id: jobs, name: "Careers" });
    await restoreToDraft(db, quizId, 2);
    const restored = await readWorkingContent(db, quizId);
    expect(restored.groups.map((g) => g.name)).toEqual(["Jobs"]);
    expect(restored.subResponses.map((x) => x.title)).toEqual(["DJ", "Sales", "Teacher", "Ranger"]);
    expect(restored.responses.find((r) => r.id === forester)!.subResponseIds).toEqual([s.teacher, s.dj]);
    expect((await draftChanges(db, quizId))!.changes).toEqual([]);

    const file = await exportQuiz(db, quizId);
    expect(file.subResponseGroups).toEqual([{ key: "g1", name: "Jobs", translations: {} }]);
    expect(file.subResponses.map((x) => x.title)).toEqual(["DJ", "Sales", "Teacher", "Ranger"]);
    expect(file.responses.find((r) => r.title === "Forester")!.subResponses).toEqual(["s3", "s1"]);

    const copy = await duplicateQuiz(db, quizId, "a@example.org");
    const copied = await readWorkingContent(db, copy);
    const titleOf = (id: number) => copied.subResponses.find((x) => x.id === id)?.title;
    expect(copied.responses.find((r) => r.title === "Forester")!.subResponseIds.map(titleOf)).toEqual(["Teacher", "DJ"]);
    expect(copied.subResponses.find((x) => x.title === "DJ")).toMatchObject({ descriptionHtml: "<p>Play <strong>music</strong></p>", url: "https://example.org/dj" });
  });

  it("keeps an image with its alt text and position, with an optional image per language", async () => {
    const png = (w: number, h: number, salt: number) => {
      const b = new Uint8Array(40);
      b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
      new DataView(b.buffer).setUint32(16, w);
      new DataView(b.buffer).setUint32(20, h);
      b[39] = salt;
      return b;
    };
    const english = await storeMedia(db, { bytes: png(800, 600, 1), filename: "dj.png", quizId });
    const spanish = await storeMedia(db, { bytes: png(800, 600, 2), filename: "dj-es.png", quizId });
    await item(jobs, "DJ", { id: s.dj, descriptionHtml: "<p>Play music</p>", url: "https://example.org/dj", imageMediaId: english.id, imageAlt: "A DJ booth", imageAlign: "left" });
    await expect(item(jobs, "DJ", { id: s.dj, imageMediaId: "00000000-0000-4000-8000-000000000000" })).rejects.toMatchObject({ field: "imageMediaId" });
    expect(() => subResponseInput.parse({ id: null, groupId: jobs, title: "X", imageAlign: "middle" })).toThrow();

    await setResponseSubResponses(db, quizId, forester, [s.dj]);
    const content = await readWorkingContent(db, quizId);
    await saveTranslations(db, quizId, "es", [
      { key: `subresponse:${s.dj}:imageMediaId`, text: spanish.id },
      { key: `subresponse:${s.dj}:imageAlt`, text: "Una cabina de DJ" },
    ], content);
    await expect(saveTranslations(db, quizId, "es", [{ key: `subresponse:${s.dj}:imageMediaId`, text: "00000000-0000-4000-8000-000000000000" }], content)).rejects.toThrow(
      /no longer available/,
    );
    await setQuizLanguages(db, quizId, ["es"], {});
    await publishVersion(db, quizId, "a@example.org");

    const take = async (locale: string) => {
      const quiz = (await getPublishedQuiz(db, { id: quizId }, { locale }))!;
      const first = await saveAnswers(db, quiz, { tokenHash: null, entries: [{ questionId: q1, answerIds: [a.hike] }] });
      return (await getResultByShareToken(db, (await submit(db, quiz, { tokenHash: first.tokenHash })).shareToken))!;
    };
    const en = (await take("en")).match!.subResponses[0].items[0];
    expect(en).toMatchObject({ imageAlign: "left", image: { url: `/media/${english.id}`, alt: "A DJ booth", width: 800, height: 600 } });
    const es = (await take("es")).match!.subResponses[0].items[0];
    expect(es).toMatchObject({ imageAlign: "left", image: { url: `/media/${spanish.id}`, alt: "Una cabina de DJ", width: 800, height: 600 } });

    // Restore and copies keep the image, the position and the Spanish image.
    await item(jobs, "DJ", { id: s.dj, descriptionHtml: "<p>Play music</p>", url: "https://example.org/dj" });
    await restoreToDraft(db, quizId, 2);
    const restored = (await readWorkingContent(db, quizId)).subResponses.find((x) => x.id === s.dj)!;
    expect(restored).toMatchObject({ imageMediaId: english.id, imageAlt: "A DJ booth", imageAlign: "left" });

    const file = await exportQuiz(db, quizId);
    const dj = file.subResponses.find((x) => x.title === "DJ")!;
    expect(dj.image).toEqual({ image: english.id, alt: "A DJ booth", align: "left" });
    expect(Object.keys(file.images).sort()).toEqual([english.id, spanish.id].sort());
    const copy = await duplicateQuiz(db, quizId, "a@example.org");
    const copied = await readWorkingContent(db, copy);
    const cdj = copied.subResponses.find((x) => x.title === "DJ")!;
    expect(cdj).toMatchObject({ imageAlt: "A DJ booth", imageAlign: "left" });
    expect(cdj.imageMediaId).toBeTruthy();
    expect(copied.translations.es[`subresponse:${cdj.id}:imageMediaId`]).toBeTruthy();
    expect(copied.translations.es[`subresponse:${cdj.id}:imageAlt`]).toBe("Una cabina de DJ");
  });
});

