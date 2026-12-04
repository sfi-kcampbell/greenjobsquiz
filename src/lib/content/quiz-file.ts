/**
 * A quiz as one self-contained JSON file: settings, categories, questions,
 * answers, responses, weights and the images they use (base64). Database ids
 * are replaced by keys, so a file imports cleanly into any deployment.
 * Duplicating a quiz is export → import on the same database.
 *
 * Import treats the file as untrusted: it's validated with the editors' own
 * limits, rich text is sanitized again and images go through storeMedia (so
 * SVG and oversized images are still refused).
 */
import { and, asc, eq, inArray, isNull, like } from "drizzle-orm";
import { z } from "zod";
import type { Database, Executor } from "@/lib/db/create";
import {
  answers,
  answerWeights,
  categories,
  media,
  questions,
  quizzes,
  results,
  resultSubResponses,
  resultWeights,
  subResponseGroups,
  subResponses,
  translations,
} from "@/lib/db/schema";
import { DEFAULT_LOCALE, EXTRA_LOCALES, isLocale } from "@/lib/i18n/locales";
import { MediaError, mediaUrl, storeMedia, UUID_PATTERN } from "@/lib/media/media";
import { sanitizeRichText } from "@/lib/sanitize/rich-text";
import { ContentError } from "./errors";
import { translationKey, type TranslationKind } from "./localize";
import { listGroups, listSubResponses } from "./sub-responses";
import { hashText } from "./translations";
import {
  categoryInput,
  customCssInput,
  MAX_ANSWERS,
  MAX_QUESTIONS,
  MAX_RESPONSES,
  MAX_SUB_RESPONSE_GROUPS,
  MAX_SUB_RESPONSES,
  MAX_SUB_RESPONSES_PER_RESPONSE,
  quizDeliveryInput,
  responseDetailsInput,
  SLUG_MAX,
  SLUG_PATTERN,
  slugify,
  IMAGE_ALIGNS,
  subResponseInput,
} from "./validation";

export const QUIZ_FILE_FORMAT = "pltq-quiz";
export const QUIZ_FILE_VERSION = 1;
/**
 * Import limit. Vercel refuses request bodies over 4.5 MB, so a file with
 * large images may need them made smaller before it can be imported.
 */
export const QUIZ_FILE_MAX_BYTES = 4 * 1024 * 1024;
const MAX_CATEGORIES = 30;
const MAX_IMAGES = 60;

const MEDIA_REF = /\/media\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/g;

/* --------------------------------- Schema -------------------------------- */

const key = z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/i, "Keys must be short identifiers.");
const html = z.string().max(20_000).nullable();
const weights = z.record(key, z.number().min(-5).max(5));
/** An item's translations: locale → field → text ("" = use the original language; older files have none). */
const itemTranslations = z
  .record(z.string().regex(/^[a-z]{2}$/), z.record(z.string().max(40), z.string().max(50_000)))
  .default({});

const fileSchema = z
  .object({
    format: z.literal(QUIZ_FILE_FORMAT, { error: "This isn't a quiz file." }),
    version: z.literal(QUIZ_FILE_VERSION, { error: "This quiz file is from a newer version of the app." }),
    exportedAt: z.string().optional(),
    quiz: z.object({
      title: z.string().trim().min(1).max(120),
      slug: z.string().max(SLUG_MAX),
      introHtml: html,
      scoringMethod: z.enum(["cosine", "weighted_sum"]),
      normalizePerCategory: z.boolean(),
      runnersUpCount: z.number().int().min(0).max(5),
      subResponseLimit: z.number().int().min(0).max(20).default(3),
      layout: z.enum(["stepped", "single_page"]),
      layoutTemplate: z.enum(["default", "canvas"]),
      deliveryMode: z.enum(["hosted", "headless"]),
      headlessBaseUrl: z.string().max(500).nullable(),
      allowSkip: z.boolean(),
      showProgress: z.boolean(),
      retakeAllowed: z.boolean(),
      autoAdvance: z.boolean(),
      resultHeadline: z.string().max(300).nullable(),
      customCss: z.string(),
      defaultResponse: key.nullable(),
      banner: z
        .object({ image: z.string(), alt: z.string().max(300), altTranslations: z.record(z.string(), z.string().max(300)).default({}) })
        .nullable(),
      /** Languages offered besides English. */
      languages: z.array(z.string().max(10)).max(20).default([]),
      translations: itemTranslations,
    }),
    categories: z
      .array(
        z.object({
          key,
          name: z.string(),
          abbr: z.string(),
          color: z.string(),
          importance: z.number(),
          description: z.string().max(2000).nullable(),
          translations: itemTranslations,
        }),
      )
      .max(MAX_CATEGORIES),
    questions: z
      .array(
        z.object({
          title: z.string().trim().min(1).max(300),
          helpHtml: html,
          type: z.enum(["single", "multi"]),
          minSelect: z.number().int().min(1).max(MAX_ANSWERS),
          maxSelect: z.number().int().min(1).max(MAX_ANSWERS),
          required: z.boolean(),
          splitMulti: z.boolean(),
          /** Older files: one column. */
          columns: z.number().int().min(1).max(3).default(1),
          /** Older files have no part: their questions are scored. */
          part: z.enum(["pre", "scored", "post"]).default("scored"),
          answers: z
            .array(z.object({ label: z.string().trim().min(1).max(200), bodyHtml: html, weights, translations: itemTranslations }))
            .max(MAX_ANSWERS),
          translations: itemTranslations,
        }),
      )
      .max(MAX_QUESTIONS),
    responses: z
      .array(
        z.object({
          key,
          title: z.string(),
          excerpt: z.string().nullable(),
          bodyHtml: html,
          ctaUrl: z.string().nullable(),
          ctaLabel: z.string().nullable(),
          /** #rrggbb or null (older files have none). */
          color: z.string().nullable().default(null),
          weights,
          /** Keys of the sub-responses it lists, in order. */
          subResponses: z.array(key).max(MAX_SUB_RESPONSES_PER_RESPONSE).default([]),
          translations: itemTranslations,
        }),
      )
      .max(MAX_RESPONSES),
    subResponseGroups: z
      .array(z.object({ key, name: z.string().trim().min(1).max(60), translations: itemTranslations }))
      .max(MAX_SUB_RESPONSE_GROUPS)
      .default([]),
    subResponses: z
      .array(
        z.object({
          key,
          group: key,
          title: z.string().trim().min(1).max(120),
          descriptionHtml: html,
          url: z.string().max(2000).nullable(),
          /** An image (a key into `images`), its alt text and alignment. Older files: none. */
          image: z
            .object({ image: z.string(), alt: z.string().max(300).nullable(), align: z.enum(IMAGE_ALIGNS).default("top") })
            .nullable()
            .default(null),
          translations: itemTranslations,
        }),
      )
      .max(MAX_SUB_RESPONSES)
      .default([]),
    images: z
      .record(
        z.string(),
        z.object({ contentType: z.string(), filename: z.string().nullable(), data: z.string() }),
      )
      .refine((r) => Object.keys(r).length <= MAX_IMAGES, `A quiz file can hold at most ${MAX_IMAGES} images.`),
  })
  .superRefine((f, ctx) => {
    const unique = (values: string[], what: string, path: string) => {
      if (new Set(values.map((v) => v.toLowerCase())).size !== values.length) {
        ctx.addIssue({ code: "custom", path: [path], message: `Two ${what} have the same name.` });
      }
    };
    unique(f.categories.map((c) => c.key), "categories", "categories");
    unique(f.categories.map((c) => c.name), "categories", "categories");
    unique(f.categories.map((c) => c.abbr), "category abbreviations", "categories");
    unique(f.responses.map((r) => r.key), "responses", "responses");
    const catKeys = new Set(f.categories.map((c) => c.key));
    const badWeight = [...f.questions.flatMap((q) => q.answers.map((a) => a.weights)), ...f.responses.map((r) => r.weights)]
      .some((w) => Object.keys(w).some((k) => !catKeys.has(k)));
    if (badWeight) ctx.addIssue({ code: "custom", path: ["categories"], message: "A weight refers to a category that isn't in the file." });
    unique(f.subResponseGroups.map((g) => g.key), "groups", "subResponseGroups");
    unique(f.subResponseGroups.map((g) => g.name), "groups", "subResponseGroups");
    unique(f.subResponses.map((x) => x.key), "sub-responses", "subResponses");
    const groupKeys = new Set(f.subResponseGroups.map((g) => g.key));
    if (f.subResponses.some((x) => !groupKeys.has(x.group))) {
      ctx.addIssue({ code: "custom", path: ["subResponses"], message: "A sub-response refers to a group that isn't in the file." });
    }
    const subKeys = new Set(f.subResponses.map((x) => x.key));
    if (f.responses.some((r) => r.subResponses.some((k) => !subKeys.has(k)))) {
      ctx.addIssue({ code: "custom", path: ["responses"], message: "A response lists a sub-response that isn't in the file." });
    }
    if (f.quiz.defaultResponse && !f.responses.some((r) => r.key === f.quiz.defaultResponse)) {
      ctx.addIssue({ code: "custom", path: ["quiz"], message: "The fallback response isn't in the file." });
    }
  });

export type QuizFile = z.infer<typeof fileSchema>;

/* --------------------------------- Export -------------------------------- */

const mediaIdsIn = (texts: (string | null | undefined)[]) =>
  new Set(texts.flatMap((t) => [...(t ?? "").matchAll(MEDIA_REF)].map((m) => m[1])));

/** The quiz's current (not archived) content as a file. */
export async function exportQuiz(db: Executor, quizId: number): Promise<QuizFile> {
  const [quiz] = await db.select().from(quizzes).where(eq(quizzes.id, quizId)).limit(1);
  if (!quiz) throw new ContentError("not_found", "That quiz doesn't exist.");

  const cats = await db.select().from(categories).where(eq(categories.quizId, quizId)).orderBy(asc(categories.position), asc(categories.id));
  const qs = await db
    .select()
    .from(questions)
    .where(and(eq(questions.quizId, quizId), isNull(questions.archivedAt)))
    .orderBy(asc(questions.position), asc(questions.id));
  const ans = qs.length
    ? await db
        .select()
        .from(answers)
        .where(and(inArray(answers.questionId, qs.map((q) => q.id)), isNull(answers.archivedAt)))
        .orderBy(asc(answers.position), asc(answers.id))
    : [];
  const aw = ans.length ? await db.select().from(answerWeights).where(inArray(answerWeights.answerId, ans.map((a) => a.id))) : [];
  const rs = await db
    .select()
    .from(results)
    .where(and(eq(results.quizId, quizId), isNull(results.archivedAt)))
    .orderBy(asc(results.position), asc(results.id));
  const rw = rs.length ? await db.select().from(resultWeights).where(inArray(resultWeights.resultId, rs.map((r) => r.id))) : [];

  const trRows = await db.select().from(translations).where(eq(translations.quizId, quizId));
  /** An item's translations as locale → field → text. */
  const trOf = (kind: TranslationKind, id: number) => {
    const out: Record<string, Record<string, string>> = {};
    const prefix = `${kind}:${id}:`;
    for (const r of trRows) if (r.key.startsWith(prefix)) (out[r.locale] ??= {})[r.key.slice(prefix.length)] = r.text;
    return out;
  };

  const groups = await listGroups(db, quizId);
  const subs = await listSubResponses(db, quizId);
  const subLinks = rs.length
    ? await db.select().from(resultSubResponses).where(inArray(resultSubResponses.resultId, rs.map((r) => r.id))).orderBy(asc(resultSubResponses.position))
    : [];
  const groupKey = new Map(groups.map((g, i) => [g.id, `g${i + 1}`]));
  const subKey = new Map(subs.map((x, i) => [x.id, `s${i + 1}`]));

  const catKey = new Map(cats.map((c, i) => [c.id, `c${i + 1}`]));
  const respKey = new Map(rs.map((r, i) => [r.id, `r${i + 1}`]));
  const weightsOf = (rows: { categoryId: number; weight: number }[]) =>
    Object.fromEntries(rows.filter((w) => catKey.has(w.categoryId)).map((w) => [catKey.get(w.categoryId)!, w.weight]));

  const ids = mediaIdsIn([
    quiz.introHtml,
    ...qs.map((q) => q.helpHtml),
    ...ans.map((a) => a.bodyHtml),
    ...rs.map((r) => r.bodyHtml),
    ...subs.map((x) => x.descriptionHtml),
    quiz.customCss,
    ...trRows.map((r) => r.text),
  ]);
  if (quiz.bannerMediaId) ids.add(quiz.bannerMediaId);
  // Sub-response images, and the per-language images that replace them (stored as bare media ids).
  for (const x of subs) if (x.imageMediaId) ids.add(x.imageMediaId);
  for (const r of trRows) if (r.key.endsWith(":imageMediaId") && UUID_PATTERN.test(r.text)) ids.add(r.text);
  const files = ids.size
    ? await db
        .select({ id: media.id, contentType: media.contentType, filename: media.filename, bytes: media.bytes })
        .from(media)
        .where(inArray(media.id, [...ids]))
    : [];

  return {
    format: QUIZ_FILE_FORMAT,
    version: QUIZ_FILE_VERSION,
    exportedAt: new Date().toISOString(),
    quiz: {
      title: quiz.title,
      slug: quiz.slug,
      introHtml: quiz.introHtml || null,
      scoringMethod: quiz.scoringMethod,
      normalizePerCategory: quiz.normalizePerCategory,
      runnersUpCount: quiz.runnersUpCount,
      subResponseLimit: quiz.subResponseLimit,
      layout: quiz.layout,
      layoutTemplate: quiz.layoutTemplate,
      deliveryMode: quiz.deliveryMode,
      headlessBaseUrl: quiz.headlessBaseUrl,
      allowSkip: quiz.allowSkip,
      showProgress: quiz.showProgress,
      retakeAllowed: quiz.retakeAllowed,
      autoAdvance: quiz.autoAdvance,
      resultHeadline: quiz.resultHeadline,
      customCss: quiz.customCss,
      defaultResponse: quiz.defaultResultId ? (respKey.get(quiz.defaultResultId) ?? null) : null,
      banner:
        quiz.bannerMediaId && files.some((f) => f.id === quiz.bannerMediaId)
          ? { image: quiz.bannerMediaId, alt: quiz.bannerAlt ?? "", altTranslations: quiz.bannerAltTranslations }
          : null,
      languages: quiz.languages,
      translations: trOf("quiz", 0),
    },
    categories: cats.map((c) => ({
      key: catKey.get(c.id)!,
      name: c.name,
      abbr: c.abbr,
      color: c.color,
      importance: c.importance,
      description: c.description,
      translations: trOf("category", c.id),
    })),
    questions: qs.map((q) => ({
      title: q.title,
      helpHtml: q.helpHtml,
      type: q.type,
      minSelect: q.minSelect,
      maxSelect: q.maxSelect,
      required: q.required,
      splitMulti: q.splitMulti,
      columns: q.columns,
      part: q.part,
      answers: ans
        .filter((a) => a.questionId === q.id)
        .map((a) => ({
          label: a.label,
          bodyHtml: a.bodyHtml,
          weights: weightsOf(aw.filter((w) => w.answerId === a.id)),
          translations: trOf("answer", a.id),
        })),
      translations: trOf("question", q.id),
    })),
    responses: rs.map((r) => ({
      key: respKey.get(r.id)!,
      title: r.title,
      excerpt: r.excerpt,
      bodyHtml: r.bodyHtml || null,
      ctaUrl: r.ctaUrl,
      ctaLabel: r.ctaLabel,
      color: r.color,
      weights: weightsOf(rw.filter((w) => w.resultId === r.id)),
      subResponses: subLinks.filter((l) => l.resultId === r.id && subKey.has(l.subResponseId)).map((l) => subKey.get(l.subResponseId)!),
      translations: trOf("response", r.id),
    })),
    subResponseGroups: groups.map((g) => ({ key: groupKey.get(g.id)!, name: g.name, translations: trOf("group", g.id) })),
    subResponses: subs.map((x) => ({
      key: subKey.get(x.id)!,
      group: groupKey.get(x.groupId)!,
      title: x.title,
      descriptionHtml: x.descriptionHtml,
      url: x.url,
      image:
        x.imageMediaId && files.some((f) => f.id === x.imageMediaId)
          ? { image: x.imageMediaId, alt: x.imageAlt, align: x.imageAlign }
          : null,
      translations: trOf("subresponse", x.id),
    })),
    images: Object.fromEntries(
      files.map((f) => [f.id, { contentType: f.contentType, filename: f.filename, data: Buffer.from(f.bytes).toString("base64") }]),
    ),
  };
}

/* --------------------------------- Import -------------------------------- */

/** Only the languages this app supports (besides English). */
const pickLocales = (map: Record<string, string>) =>
  Object.fromEntries(Object.entries(map).filter(([l, t]) => isLocale(l) && l !== DEFAULT_LOCALE && t.trim()));

/** Parses an uploaded file, with messages people can act on. */
export function parseQuizFile(text: string): QuizFile {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ContentError("invalid", "That file isn't a quiz export (it isn't valid JSON).");
  }
  const parsed = fileSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue.path.length ? ` (at ${issue.path.join(".")})` : "";
    throw new ContentError("invalid", `That quiz file can't be imported: ${issue.message}${where}`);
  }
  return parsed.data;
}

/** A free slug based on `wanted` ("green-jobs" → "green-jobs-copy", "green-jobs-copy-2", …). */
async function freeSlug(db: Executor, wanted: string, copy: boolean): Promise<string> {
  const base = (SLUG_PATTERN.test(wanted) ? wanted : slugify(wanted) || "quiz").slice(0, SLUG_MAX - 10);
  const taken = new Set(
    (await db.select({ slug: quizzes.slug }).from(quizzes).where(like(quizzes.slug, `${base}%`))).map((r) => r.slug),
  );
  const first = copy ? `${base}-copy` : base;
  if (!taken.has(first)) return first;
  for (let n = 2; ; n++) if (!taken.has(`${first}-${n}`)) return `${first}-${n}`;
}

/**
 * Creates a new draft quiz from a file. Returns its id. `title` overrides the
 * file's title (Duplicate uses "Copy of …").
 */
export async function importQuiz(
  db: Database,
  file: QuizFile,
  opts: { createdBy: string; title?: string; copy?: boolean },
): Promise<number> {
  const fail = (message: string): never => {
    throw new ContentError("invalid", `That quiz file can't be imported: ${message}`);
  };
  // Re-check against the editors' own rules.
  const cats = file.categories.map((c) => {
    const parsed = categoryInput.safeParse(c);
    return parsed.success ? { ...c, ...parsed.data } : fail(`category "${c.name}": ${parsed.error.issues[0].message}`);
  });
  const responsesIn = file.responses.map((r) => {
    const parsed = responseDetailsInput.safeParse({ ...r, excerpt: r.excerpt ?? "", ctaUrl: r.ctaUrl ?? "", ctaLabel: r.ctaLabel ?? "", color: r.color ?? "", weights: {} });
    return parsed.success ? { ...r, ...parsed.data, weights: r.weights } : fail(`response "${r.title}": ${parsed.error.issues[0].message}`);
  });
  for (const q of file.questions) {
    if (q.type === "multi" && (q.maxSelect < q.minSelect || (q.answers.length > 0 && q.maxSelect > q.answers.length))) {
      fail(`question "${q.title}" has impossible selection limits.`);
    }
  }
  const css = customCssInput.safeParse(file.quiz.customCss);
  if (!css.success) fail(`the quiz CSS: ${css.error.issues[0].message}`);
  const delivery = quizDeliveryInput.safeParse({
    layout: file.quiz.layout,
    layoutTemplate: file.quiz.layoutTemplate,
    deliveryMode: file.quiz.deliveryMode,
    headlessBaseUrl: file.quiz.headlessBaseUrl ?? "",
  });
  if (!delivery.success) fail(`delivery: ${delivery.error.issues[0].message}`);

  // Images first (outside the transaction: each is its own deduplicated row).
  const mediaMap = new Map<string, string>();
  for (const [oldId, image] of Object.entries(file.images)) {
    try {
      const stored = await storeMedia(db, { bytes: Buffer.from(image.data, "base64"), filename: image.filename, createdBy: opts.createdBy });
      mediaMap.set(oldId, stored.id);
    } catch (error) {
      if (error instanceof MediaError) fail(`image ${image.filename ?? oldId}: ${error.message}`);
      throw error;
    }
  }
  const relink = (text: string | null) =>
    text === null ? null : text.replace(MEDIA_REF, (whole, id: string) => (mediaMap.has(id) ? mediaUrl(mediaMap.get(id)!) : whole));
  const rich = (text: string | null) => sanitizeRichText(relink(text));

  return db.transaction(async (tx) => {
    const slug = await freeSlug(tx, file.quiz.slug, Boolean(opts.copy));
    const banner = file.quiz.banner && mediaMap.get(file.quiz.banner.image);
    const [quiz] = await tx
      .insert(quizzes)
      .values({
        title: (opts.title ?? file.quiz.title).slice(0, 120),
        slug,
        introHtml: rich(file.quiz.introHtml) ?? "",
        scoringMethod: file.quiz.scoringMethod,
        normalizePerCategory: file.quiz.normalizePerCategory,
        runnersUpCount: file.quiz.runnersUpCount,
        subResponseLimit: file.quiz.subResponseLimit,
        layout: delivery.data!.layout,
        layoutTemplate: delivery.data!.layoutTemplate,
        deliveryMode: delivery.data!.deliveryMode,
        headlessBaseUrl: delivery.data!.headlessBaseUrl,
        allowSkip: file.quiz.allowSkip,
        showProgress: file.quiz.showProgress,
        retakeAllowed: file.quiz.retakeAllowed,
        autoAdvance: file.quiz.autoAdvance,
        resultHeadline: file.quiz.resultHeadline,
        customCss: relink(css.data!) ?? "",
        bannerMediaId: banner || null,
        bannerAlt: banner ? file.quiz.banner!.alt : null,
        bannerAltTranslations: banner ? pickLocales(file.quiz.banner!.altTranslations) : {},
        languages: EXTRA_LOCALES.filter((l) => file.quiz.languages.includes(l)),
        createdBy: opts.createdBy,
      })
      .returning({ id: quizzes.id });

    // Translations, matched to the new ids once each item exists.
    const trRows: (typeof translations.$inferInsert)[] = [];
    const addTr = (kind: TranslationKind, id: number, english: Record<string, string | null>, given: Record<string, Record<string, string>>) => {
      for (const [locale, fields] of Object.entries(given)) {
        if (!isLocale(locale) || locale === DEFAULT_LOCALE) continue;
        for (const [field, raw] of Object.entries(fields)) {
          const source = english[field];
          if (!source || !(field in english)) continue;
          // "" = the admin chose to keep the English.
          if (raw === "") {
            trRows.push({ quizId: quiz.id, locale, key: translationKey(kind, id, field), text: "", sourceHash: hashText(source) });
            continue;
          }
          // Images are media ids from the file: point them at the images just stored.
          const text =
            field === "imageMediaId"
              ? (mediaMap.get(raw) ?? null)
              : field.endsWith("Html")
                ? rich(raw)
                : raw.replace(/\s+/g, " ").trim();
          if (text) trRows.push({ quizId: quiz.id, locale, key: translationKey(kind, id, field), text, sourceHash: hashText(source) });
        }
      }
    };
    addTr("quiz", 0, { title: (opts.title ?? file.quiz.title).slice(0, 120), introHtml: rich(file.quiz.introHtml) }, file.quiz.translations);

    const catIds = new Map<string, number>();
    for (const [i, c] of cats.entries()) {
      const [row] = await tx
        .insert(categories)
        .values({ quizId: quiz.id, name: c.name, abbr: c.abbr, color: c.color, importance: c.importance, description: c.description, position: i })
        .returning({ id: categories.id });
      catIds.set(c.key, row.id);
      addTr("category", row.id, { name: c.name }, c.translations);
    }
    const weightRows = (w: Record<string, number>) =>
      Object.entries(w)
        .map(([k, v]) => ({ categoryId: catIds.get(k)!, weight: Math.round(v * 100) / 100 }))
        .filter((r) => r.weight !== 0);

    for (const [i, q] of file.questions.entries()) {
      const single = q.type === "single";
      const [row] = await tx
        .insert(questions)
        .values({
          quizId: quiz.id,
          title: q.title,
          helpHtml: rich(q.helpHtml),
          type: q.type,
          minSelect: single ? 1 : q.minSelect,
          maxSelect: single ? 1 : q.maxSelect,
          required: q.required,
          splitMulti: single || q.part !== "scored" ? false : q.splitMulti,
          columns: q.columns,
          part: q.part,
          position: i,
        })
        .returning({ id: questions.id });
      addTr("question", row.id, { title: q.title, helpHtml: rich(q.helpHtml) }, q.translations);
      for (const [j, a] of q.answers.entries()) {
        const [answer] = await tx
          .insert(answers)
          .values({ questionId: row.id, label: a.label, bodyHtml: rich(a.bodyHtml), position: j })
          .returning({ id: answers.id });
        addTr("answer", answer.id, { label: a.label, bodyHtml: rich(a.bodyHtml) }, a.translations);
        const w = q.part === "scored" ? weightRows(a.weights) : []; // only scored questions carry weights
        if (w.length) await tx.insert(answerWeights).values(w.map((x) => ({ ...x, answerId: answer.id })));
      }
    }

    const respIds = new Map<string, number>();
    for (const [i, r] of responsesIn.entries()) {
      const [row] = await tx
        .insert(results)
        .values({
          quizId: quiz.id,
          title: r.title,
          excerpt: r.excerpt,
          bodyHtml: rich(r.bodyHtml) ?? "",
          ctaUrl: r.ctaUrl,
          ctaLabel: r.ctaLabel,
          color: r.color,
          position: i,
        })
        .returning({ id: results.id });
      respIds.set(r.key, row.id);
      addTr(
        "response",
        row.id,
        { title: r.title, excerpt: r.excerpt, bodyHtml: rich(r.bodyHtml), ctaLabel: r.ctaLabel },
        r.translations,
      );
      const w = weightRows(r.weights);
      if (w.length) await tx.insert(resultWeights).values(w.map((x) => ({ ...x, resultId: row.id })));
    }
    // Sub-responses: groups, items, then each response's list.
    const groupIds = new Map<string, number>();
    for (const [i, g] of file.subResponseGroups.entries()) {
      const [row] = await tx.insert(subResponseGroups).values({ quizId: quiz.id, name: g.name, position: i }).returning({ id: subResponseGroups.id });
      groupIds.set(g.key, row.id);
      addTr("group", row.id, { name: g.name }, g.translations);
    }
    const subIds = new Map<string, number>();
    for (const [i, x] of file.subResponses.entries()) {
      const image = x.image && mediaMap.get(x.image.image);
      const parsed = subResponseInput.safeParse({
        id: null,
        groupId: groupIds.get(x.group),
        title: x.title,
        descriptionHtml: rich(x.descriptionHtml),
        url: x.url ?? "",
        imageMediaId: image || null,
        imageAlt: image ? x.image!.alt : null,
        imageAlign: x.image?.align ?? "top",
      });
      if (!parsed.success) fail(`sub-response "${x.title}": ${parsed.error.issues[0].message}`);
      const v = parsed.data!;
      const [row] = await tx
        .insert(subResponses)
        .values({
          quizId: quiz.id,
          groupId: v.groupId,
          title: v.title,
          descriptionHtml: v.descriptionHtml,
          url: v.url,
          imageMediaId: v.imageMediaId,
          imageAlt: v.imageAlt,
          imageAlign: v.imageAlign,
          position: i,
        })
        .returning({ id: subResponses.id });
      subIds.set(x.key, row.id);
      addTr(
        "subresponse",
        row.id,
        { title: v.title, descriptionHtml: v.descriptionHtml, imageMediaId: v.imageMediaId, imageAlt: v.imageMediaId ? v.imageAlt : null },
        x.translations,
      );
    }
    const links = responsesIn.flatMap((r) =>
      [...new Set(r.subResponses)].map((k, position) => ({ resultId: respIds.get(r.key)!, subResponseId: subIds.get(k)!, position })),
    );
    if (links.length) await tx.insert(resultSubResponses).values(links);

    if (trRows.length) await tx.insert(translations).values(trRows);
    if (file.quiz.defaultResponse) {
      await tx.update(quizzes).set({ defaultResultId: respIds.get(file.quiz.defaultResponse) ?? null }).where(eq(quizzes.id, quiz.id));
    }
    return quiz.id;
  });
}

/** Duplicate = export → import as a draft named "Copy of …". */
export async function duplicateQuiz(db: Database, quizId: number, createdBy: string): Promise<number> {
  const file = await exportQuiz(db, quizId);
  return importQuiz(db, file, { createdBy, title: `Copy of ${file.quiz.title}`, copy: true });
}
