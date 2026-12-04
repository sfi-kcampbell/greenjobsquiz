/**
 * Database schema. See SPEC.md → "Data model".
 *
 * Column names are written in camelCase here and mapped to snake_case in
 * Postgres by the `casing: "snake_case"` option (see client.ts and
 * drizzle.config.ts). Keep the two in sync.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  char,
  customType,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

/** Postgres bytea ↔ Node Buffer (Drizzle has no built-in binary type). */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/* -------------------------------------------------------------------------- */
/* Auth.js tables (shape required by @auth/drizzle-adapter)                    */
/* -------------------------------------------------------------------------- */

export const users = pgTable("auth_users", {
  id: text()
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text(),
  email: text().unique(),
  emailVerified: timestamp({ mode: "date" }),
  image: text(),
});

export const accounts = pgTable(
  "auth_accounts",
  {
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text().$type<"email" | "oauth" | "oidc" | "webauthn">().notNull(),
    provider: text().notNull(),
    providerAccountId: text().notNull(),
    refresh_token: text(),
    access_token: text(),
    expires_at: integer(),
    token_type: text(),
    scope: text(),
    id_token: text(),
    session_state: text(),
  },
  (t) => [primaryKey({ columns: [t.provider, t.providerAccountId] })],
);

export const sessions = pgTable("auth_sessions", {
  sessionToken: text().primaryKey(),
  userId: text()
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expires: timestamp({ mode: "date" }).notNull(),
});

export const verificationTokens = pgTable(
  "auth_verification_tokens",
  {
    identifier: text().notNull(),
    token: text().notNull(),
    expires: timestamp({ mode: "date" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.identifier, t.token] })],
);

/* -------------------------------------------------------------------------- */
/* Staff                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Admins only. Super Admins come from the SUPER_ADMINS env var and are never
 * stored, so this table can't grant or revoke Super Admin.
 */
export const staffUsers = pgTable("staff_users", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  email: text().notNull().unique(), // always stored lowercased
  name: text(),
  role: text().$type<"admin">().notNull().default("admin"),
  invitedBy: text(),
  disabledAt: timestamp({ withTimezone: true }),
  /** Temporary sign-in PIN (scrypt hash; the PIN itself is never stored). */
  pinHash: text(),
  pinSetAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
});

/* -------------------------------------------------------------------------- */
/* Authored content                                                            */
/* -------------------------------------------------------------------------- */

export const quizzes = pgTable(
  "quizzes",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    slug: text().notNull().unique(),
    title: text().notNull(),
    introHtml: text().notNull().default(""),
    status: text().$type<"draft" | "published">().notNull().default("draft"),
    publishedAt: timestamp({ withTimezone: true }),

    scoringMethod: text().$type<"cosine" | "weighted_sum">().notNull().default("cosine"),
    normalizePerCategory: boolean().notNull().default(true),
    runnersUpCount: smallint().notNull().default(2),
    /** Sub-responses each runner-up shows, per group (the best match shows all). */
    subResponseLimit: smallint().notNull().default(3),
    layout: text().$type<"stepped" | "single_page">().notNull().default("stepped"),
    allowSkip: boolean().notNull().default(false),
    showProgress: boolean().notNull().default(true),
    retakeAllowed: boolean().notNull().default(true),
    autoAdvance: boolean().notNull().default(false),
    deliveryMode: text().$type<"hosted" | "headless">().notNull().default("hosted"),
    headlessBaseUrl: text(),
    layoutTemplate: text().$type<"default" | "canvas">().notNull().default("default"),
    defaultResultId: integer().references((): AnyPgColumn => results.id, {
      onDelete: "set null",
    }),
    resultHeadline: text(),
    /** Image shown at the top of the quiz page, embed and result page. */
    bannerMediaId: uuid().references((): AnyPgColumn => media.id, { onDelete: "set null" }),
    bannerAlt: text(),
    /** Quiz CSS, after (so overriding) the site-wide CSS in settings. */
    customCss: text().notNull().default(""),
    /** Only people with a quiz code can start an attempt. */
    requireCode: boolean().notNull().default(false),
    /** Languages offered besides English (locale codes such as "es"). */
    languages: text().array().notNull().default(sql`'{}'::text[]`),
    /** The banner's alt text in other languages ({ es: "…" }). */
    bannerAltTranslations: jsonb().$type<Record<string, string>>().notNull().default({}),
    structureVersion: integer().notNull().default(1),

    createdBy: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("quizzes_runners_up_range", sql`${t.runnersUpCount} between 0 and 5`),
    check("quizzes_sub_response_limit_range", sql`${t.subResponseLimit} between 0 and 20`),
    check("quizzes_status_valid", sql`${t.status} in ('draft', 'published')`),
  ],
);

export const categories = pgTable(
  "categories",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    quizId: integer()
      .notNull()
      .references(() => quizzes.id, { onDelete: "cascade" }),
    name: text().notNull(),
    abbr: text().notNull(),
    color: text().notNull().default("#4a7c59"),
    importance: numeric({ precision: 3, scale: 2, mode: "number" }).notNull().default(1),
    description: text(),
    position: integer().notNull().default(0),
  },
  (t) => [
    index("categories_quiz_position").on(t.quizId, t.position),
    // Names and abbreviations are matrix headers, so they must be unique per quiz.
    uniqueIndex("categories_quiz_name_ci").on(t.quizId, sql`lower(${t.name})`),
    uniqueIndex("categories_quiz_abbr_ci").on(t.quizId, sql`lower(${t.abbr})`),
    check("categories_abbr_length", sql`char_length(${t.abbr}) between 1 and 6`),
    check("categories_importance_range", sql`${t.importance} between 0 and 5`),
  ],
);

export const questions = pgTable(
  "questions",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    quizId: integer()
      .notNull()
      .references(() => quizzes.id, { onDelete: "cascade" }),
    title: text().notNull(),
    helpHtml: text(),
    type: text().$type<"single" | "multi">().notNull().default("single"),
    minSelect: smallint().notNull().default(1),
    maxSelect: smallint().notNull().default(1),
    /** How many columns the answers are shown in (1–3; phones always show one). */
    columns: smallint().notNull().default(1),
    required: boolean().notNull().default(true),
    splitMulti: boolean().notNull().default(false),
    imageUrl: text(),
    /** "pre": asked before the quiz, "post": a follow-up under the result. Neither is scored. */
    part: text().$type<"pre" | "scored" | "post">().notNull().default("scored"),
    position: integer().notNull().default(0),
    archivedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    index("questions_quiz_position").on(t.quizId, t.position),
    check("questions_part_valid", sql`${t.part} in ('pre', 'scored', 'post')`),
    check("questions_columns_range", sql`${t.columns} between 1 and 3`),
  ],
);

export const answers = pgTable(
  "answers",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    questionId: integer()
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    label: text().notNull(),
    bodyHtml: text(),
    imageUrl: text(),
    position: integer().notNull().default(0),
    archivedAt: timestamp({ withTimezone: true }),
  },
  (t) => [index("answers_question_position").on(t.questionId, t.position)],
);

/** Responses: the outcomes a quiz can recommend (e.g. Forester). */
export const results = pgTable(
  "results",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    quizId: integer()
      .notNull()
      .references((): AnyPgColumn => quizzes.id, { onDelete: "cascade" }),
    title: text().notNull(),
    bodyHtml: text().notNull().default(""),
    excerpt: text(),
    imageUrl: text(),
    ctaUrl: text(),
    ctaLabel: text(),
    /** Primary color (#rrggbb) for the result's box, headers, sub-response buttons and match bar; null = the default look. */
    color: text(),
    position: integer().notNull().default(0),
    archivedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    index("results_quiz_position").on(t.quizId, t.position),
    check("results_color_hex", sql`${t.color} is null or ${t.color} ~ '^#[0-9a-f]{6}$'`),
  ],
);

/** Sparse: zero weights are never stored. Range −5…+5. */
export const answerWeights = pgTable(
  "answer_weights",
  {
    answerId: integer()
      .notNull()
      .references(() => answers.id, { onDelete: "cascade" }),
    categoryId: integer()
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    weight: numeric({ precision: 4, scale: 2, mode: "number" }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.answerId, t.categoryId] }),
    index("answer_weights_category").on(t.categoryId),
    check("answer_weights_range", sql`${t.weight} between -5 and 5 and ${t.weight} <> 0`),
  ],
);

export const resultWeights = pgTable(
  "result_weights",
  {
    resultId: integer()
      .notNull()
      .references(() => results.id, { onDelete: "cascade" }),
    categoryId: integer()
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    weight: numeric({ precision: 4, scale: 2, mode: "number" }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.resultId, t.categoryId] }),
    index("result_weights_category").on(t.categoryId),
    check("result_weights_range", sql`${t.weight} between -5 and 5 and ${t.weight} <> 0`),
  ],
);

/* -------------------------------------------------------------------------- */
/* Telemetry                                                                   */
/* -------------------------------------------------------------------------- */

export const quizSessions = pgTable(
  "quiz_sessions",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    quizId: integer()
      .notNull()
      .references(() => quizzes.id, { onDelete: "cascade" }),
    /** HMAC-SHA256 of the visitor token. The raw token is never stored. */
    tokenHash: char({ length: 64 }).notNull(),
    attemptNo: smallint().notNull().default(1),
    status: text().$type<"in_progress" | "completed" | "abandoned">().notNull().default("in_progress"),
    currentIndex: smallint().notNull().default(0),
    answers: jsonb().$type<Record<string, number[]>>().notNull().default({}),
    revision: integer().notNull().default(1),
    submissionId: integer(),
    /** The quiz code the attempt started with, if any. */
    codeId: integer().references((): AnyPgColumn => quizCodes.id, { onDelete: "set null" }),
    /** The published version the attempt started on (null: before versions existed → latest). */
    versionId: integer().references((): AnyPgColumn => quizVersions.id, { onDelete: "set null" }),
    /** The language the respondent is using ("en", "es", …). */
    locale: text().notNull().default("en"),
    ipHash: char({ length: 64 }),
    startedAt: createdAt(),
    updatedAt: updatedAt(),
    expiresAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    // One attempt number per token per quiz; restart inserts MAX + 1.
    uniqueIndex("quiz_sessions_token_quiz_attempt").on(t.tokenHash, t.quizId, t.attemptNo),
    index("quiz_sessions_quiz_status").on(t.quizId, t.status),
    index("quiz_sessions_expires_at").on(t.expiresAt),
  ],
);

export const submissions = pgTable(
  "submissions",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    // Restrict: a quiz with submissions must be unpublished, not deleted.
    quizId: integer()
      .notNull()
      .references(() => quizzes.id, { onDelete: "restrict" }),
    sessionId: integer().references(() => quizSessions.id, { onDelete: "set null" }),
    tokenHash: char({ length: 64 }).notNull(),
    attemptNo: smallint().notNull(),
    resultId: integer().references(() => results.id, { onDelete: "set null" }),
    /** Snapshot: survives the result being renamed or deleted. */
    resultTitle: text(),
    rawSimilarity: numeric({ precision: 9, scale: 6, mode: "number" }),
    topCategoryId: integer(),
    /** Snapshots of weights and contributions at submit time. */
    scores: jsonb().notNull(),
    ranked: jsonb().notNull(),
    answers: jsonb().notNull(),
    /** Not-scored answers: "before the quiz" (at submit) and follow-ups (sent after the result). */
    extraAnswers: jsonb().notNull().default([]),
    shareTokenHash: char({ length: 64 }).unique(),
    codeId: integer().references((): AnyPgColumn => quizCodes.id, { onDelete: "set null" }),
    versionId: integer().references((): AnyPgColumn => quizVersions.id, { onDelete: "set null" }),
    shareExpiresAt: timestamp({ withTimezone: true }),
    /** The language the quiz was taken in (snapshots stay in English). */
    locale: text().notNull().default("en"),
    email: text(),
    questionsAnswered: smallint().notNull().default(0),
    durationSeconds: integer(),
    engineVersion: text().notNull(),
    suspect: boolean().notNull().default(false),
    ipHash: char({ length: 64 }),
    referrer: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index("submissions_quiz_created").on(t.quizId, t.createdAt),
    index("submissions_quiz_result").on(t.quizId, t.resultId),
    index("submissions_quiz_top_category").on(t.quizId, t.topCategoryId),
    index("submissions_email").on(t.email),
    uniqueIndex("submissions_session").on(t.sessionId),
    index("submissions_code").on(t.codeId),
  ],
);

export const submissionAnswers = pgTable(
  "submission_answers",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    submissionId: integer()
      .notNull()
      .references(() => submissions.id, { onDelete: "cascade" }),
    // Denormalized so per-answer aggregates never need a join.
    quizId: integer().notNull(),
    questionId: integer().notNull(),
    answerId: integer().notNull(),
    questionTitle: text().notNull(),
    answerTitle: text().notNull(),
    position: smallint().notNull(),
  },
  (t) => [
    index("submission_answers_submission").on(t.submissionId),
    index("submission_answers_quiz_question").on(t.quizId, t.questionId),
    index("submission_answers_quiz_answer").on(t.quizId, t.answerId),
  ],
);

/* -------------------------------------------------------------------------- */
/* Infrastructure                                                              */
/* -------------------------------------------------------------------------- */

export const rateLimits = pgTable("rate_limits", {
  bucketKey: text().primaryKey(),
  tokens: numeric({ precision: 10, scale: 4, mode: "number" }).notNull(),
  refilledAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/** Single row (id = 1). */
export const settings = pgTable(
  "settings",
  {
    id: smallint().primaryKey().default(1),
    corsOrigins: text().array().notNull().default(sql`'{}'::text[]`),
    embedOrigins: text().array().notNull().default(sql`'{}'::text[]`),
    iframeHosts: text()
      .array()
      .notNull()
      .default(sql`'{youtube.com,youtube-nocookie.com,vimeo.com}'::text[]`),
    retentionDays: integer(),
    /** Site-wide CSS on every respondent-facing page (quiz CSS comes after it). */
    customCss: text().notNull().default(""),
    updatedAt: updatedAt(),
  },
  (t) => [check("settings_single_row", sql`${t.id} = 1`)],
);

/**
 * Uploaded images (rich text and banners), stored in Postgres. Bytes never
 * change under an id, so /media/{id} is cached as immutable. Deduplicated
 * by sha256.
 */
export const media = pgTable(
  "media",
  {
    id: uuid().primaryKey().defaultRandom(),
    quizId: integer().references((): AnyPgColumn => quizzes.id, { onDelete: "set null" }),
    contentType: text().$type<"image/png" | "image/jpeg" | "image/webp" | "image/gif">().notNull(),
    bytes: bytea().notNull(),
    byteSize: integer().notNull(),
    width: integer().notNull(),
    height: integer().notNull(),
    filename: text(),
    sha256: char({ length: 64 }).notNull().unique(),
    createdBy: text(),
    createdAt: createdAt(),
  },
  (t) => [index("media_quiz").on(t.quizId)],
);

/* -------------------------------------------------------------------------- */
/* Audit log                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Who changed what, and when. Never holds secrets (PINs), CSS bodies or
 * respondent emails: only that something changed.
 */
export const auditEvents = pgTable(
  "audit_events",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    at: timestamp({ withTimezone: true }).notNull().defaultNow(),
    actorEmail: text().notNull(),
    /** "quiz" events are visible to Admins; "staff", "settings" and "submissions" to Super Admins only. */
    scope: text().$type<"quiz" | "staff" | "settings" | "submissions">().notNull(),
    action: text().notNull(),
    quizId: integer().references(() => quizzes.id, { onDelete: "set null" }),
    /** The quiz's title when the event happened (survives renames and deletion). */
    quizTitle: text(),
    summary: text().notNull(),
    details: jsonb(),
  },
  (t) => [index("audit_events_at").on(t.at), index("audit_events_quiz_at").on(t.quizId, t.at), index("audit_events_actor").on(t.actorEmail)],
);

/* -------------------------------------------------------------------------- */
/* Quiz codes                                                                  */
/* -------------------------------------------------------------------------- */

/** Codes for mailers and classes: /q/{code}, a teacher summary, open/close dates. */
export const quizCodes = pgTable(
  "quiz_codes",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    quizId: integer()
      .notNull()
      .references(() => quizzes.id, { onDelete: "cascade" }),
    /** Upper case A–Z and 0–9, 4–20 characters; unique across all quizzes. */
    code: text().notNull().unique(),
    label: text(),
    opensAt: timestamp({ withTimezone: true }),
    closesAt: timestamp({ withTimezone: true }),
    /** Changing the salt changes the teacher link (and so revokes the old one). */
    reportSalt: text().notNull(),
    reportHash: char({ length: 64 }).notNull().unique(),
    createdBy: text(),
    createdAt: createdAt(),
    archivedAt: timestamp({ withTimezone: true }),
  },
  (t) => [index("quiz_codes_quiz").on(t.quizId), check("quiz_codes_format", sql`${t.code} ~ '^[A-Z0-9]{4,20}$'`)],
);

/* -------------------------------------------------------------------------- */
/* Versions                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Published versions of a quiz's content (title, intro, categories,
 * questions, answers, responses, weights, scoring settings). Admins edit the
 * working copy in the content tables; the public site serves versions only.
 */
export const quizVersions = pgTable(
  "quiz_versions",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    quizId: integer()
      .notNull()
      .references(() => quizzes.id, { onDelete: "cascade" }),
    number: integer().notNull(),
    content: jsonb().notNull(),
    publishedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    publishedBy: text(),
    note: text(),
  },
  (t) => [uniqueIndex("quiz_versions_quiz_number").on(t.quizId, t.number)],
);

/**
 * Admins' translations of quiz content (the working copy; published with
 * versions). `key` is "kind:id:field", e.g. "question:12:title" ("quiz:0:title"
 * for the quiz itself). `sourceHash` is the English text's hash when it was
 * translated, so the editor can flag translations whose English changed.
 */
export const translations = pgTable(
  "translations",
  {
    quizId: integer()
      .notNull()
      .references(() => quizzes.id, { onDelete: "cascade" }),
    locale: text().notNull(),
    key: text().notNull(),
    text: text().notNull(),
    sourceHash: char({ length: 16 }).notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.quizId, t.locale, t.key] })],
);

/** Groups of sub-responses (e.g. "Jobs"); shown as headings under a response. */
export const subResponseGroups = pgTable(
  "sub_response_groups",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    quizId: integer()
      .notNull()
      .references(() => quizzes.id, { onDelete: "cascade" }),
    name: text().notNull(),
    position: integer().notNull().default(0),
  },
  (t) => [uniqueIndex("sub_response_groups_quiz_name").on(t.quizId, sql`lower(${t.name})`)],
);

/**
 * Items listed under responses (e.g. jobs under a personality type), set up
 * once and attached to any number of responses.
 */
export const subResponses = pgTable(
  "sub_responses",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    quizId: integer()
      .notNull()
      .references(() => quizzes.id, { onDelete: "cascade" }),
    groupId: integer()
      .notNull()
      .references(() => subResponseGroups.id, { onDelete: "restrict" }),
    title: text().notNull(),
    /** Rich text, sanitized when saved. */
    descriptionHtml: text(),
    url: text(),
    /** Optional image shown with the text when the item is opened. */
    imageMediaId: uuid().references((): AnyPgColumn => media.id, { onDelete: "set null" }),
    imageAlt: text(),
    /** Where the image sits next to the text; left/right become top on phones. */
    imageAlign: text().$type<"left" | "right" | "top" | "bottom">().notNull().default("top"),
    position: integer().notNull().default(0),
  },
  (t) => [
    index("sub_responses_quiz_group").on(t.quizId, t.groupId, t.position),
    check("sub_responses_image_align_valid", sql`${t.imageAlign} in ('left', 'right', 'top', 'bottom')`),
  ],
);

/** Which sub-responses a response lists, in its own order (many-to-many). */
export const resultSubResponses = pgTable(
  "result_sub_responses",
  {
    resultId: integer()
      .notNull()
      .references(() => results.id, { onDelete: "cascade" }),
    subResponseId: integer()
      .notNull()
      .references(() => subResponses.id, { onDelete: "cascade" }),
    position: integer().notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.resultId, t.subResponseId] }), index("result_sub_responses_item").on(t.subResponseId)],
);
