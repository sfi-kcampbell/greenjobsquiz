# PLT Green Jobs Quiz

A personality-style quiz that recommends a response, such as a green career. The full product and technical spec is in [SPEC.md](SPEC.md).

**Stack:** Next.js 16 (App Router, TypeScript) on Vercel · Neon Postgres · Drizzle ORM · Auth.js magic-link sign-in via Resend.

## Status

- **Phase 0** (skeleton): database schema and migrations, staff sign-in, Super Admin / Admin roles, the admin shell and the Staff screen.
- **Phase 1** (Categories): the quiz list, quiz settings, the builder shell, and the Categories tab (add, edit, reorder, delete, suggested set).
- **Phase 2** (Questions): question cards with an answers × categories weight matrix (keyboard entry, row and column totals), rich-text answer details and help text, and drag-to-reorder for questions and answers.
- **Phase 3** (Responses): a responses × categories weight grid with live near-duplicate and no-weights warnings and "Normalize to 10", plus an editor per response (summary, rich description, call to action, and a Category Profile with live bars).
- **Phase 4** (Scoring): the scoring engine (`src/lib/scoring/engine.ts`, pure and fully unit-tested), the Simulate tab (answer as a respondent, see the ranked responses and category profile, and search for answers that produce a given response), the Health tab with its warning count on the tab, and scoring settings (runners-up, category balancing, fallback response) on the quiz settings page.
- **Phase 5** (Public API): publishing, and the `/api/v1` API for respondents: quiz structure (never weights), saved progress, restart, server-side scoring on submit, shareable result links, and attempt history.
- **Phase 6** (Quiz page): the public quiz page at `/quizzes/{slug}` (title, intro, questions one at a time, answers saved as they're picked, and the result with runners-up and a category profile), published quizzes listed on the home page, and an Introduction field in quiz settings. The page HTML is cached and holds no respondent data; editing the title, slug or intro, publishing, unpublishing or deleting a quiz refreshes it immediately. Direct database edits show up within 5 minutes.
- **Phase 7** (Full quiz flow): multi-select limits (nothing is disabled; going over the maximum shows a message straight away), a "Check your answers" review step with Change links, client-side checks that jump to the first unanswered required question, a "Welcome back — Resume / Start over" prompt, "Take it again" with earlier results listed under the result, and Respondent options in quiz settings (progress bar, auto-advance for single-choice questions, retakes).
- **Phase 8** (Accessibility): an axe-core audit of every respondent screen and the main admin screens (no violations), a keyboard-only run of the whole quiz, and fixes: auto-advance never fires on arrow keys, a missing answer on submit puts focus on that question's first answer, errors are attached to each input, off-site links in quiz content open in a new tab, bars and buttons stay visible in Windows High Contrast, and reduced motion removes the auto-advance delay. Screen-reader checklist below.
- **Phase 9** (Resilience): answers go through an outbox (`src/components/quiz/save-queue.ts`) that waits 250 ms to merge quick changes, sends one request at a time, retries at 1, 2, 4, 8, 16 and 30 seconds (honouring `Retry-After`) and only then shows "couldn't save — Retry". It's mirrored to `sessionStorage` so a reload loses nothing, sends anything unsaved with `sendBeacon` when the tab closes, flushes as soon as the connection comes back, and re-checks the session when the back button restores the page.
- **Phase 10** (Delivery): a `/quizzes` index; per-quiz Delivery settings (one question at a time or all on one page; Standard or Focused page template; hosted or headless, where headless quiz pages redirect to your front end); an embed (`/embed/{slug}` plus `public/embed.js`, which sizes the frame and passes on quiz events) with a copy-and-paste snippet in quiz settings; and Settings → "Embedding and API access" for which sites may embed quizzes and which may call the API from the browser.
- **Phase 11** (Print and share): the result screen has **Print**, **Copy link** (or **Share** on phones) and **Printable page**. Share links open `/quiz-result/{token}`, a standalone page that anyone with the link can see (never cached or indexed, and it sends no referrer). `?autoprint=1` opens the print dialog. A print stylesheet hides buttons and site chrome, prints black on white, keeps bar colours and percentages, and shows link addresses; the browser's "Save as PDF" makes the PDF. Clearing a submission's `share_token_hash` revokes its link (or use **Turn off share link** on the submission's page).
- **Phase 12** (Submissions, Super Admin only): a list of every finished attempt with filters (quiz, matched response, date range in UTC, search over email and response), sortable columns, paging, and single or bulk delete, with all of it kept in the URL; and a detail page with the respondent and timing, the ranking with each runner-up's gap to first place, the category profile (raw, normalized, max), and the answers with the weights and contributions stored at submit time. Deleting a submission lets that respondent start the quiz fresh.
- **Phase 13** (CSV export): from Submissions, **Long** (one row per answered question) or **Wide** (one row per attempt with raw and normalized scores per category; needs a quiz filter), using the list's filters and order. Files stream in batches of 500 with a UTF-8 BOM. Any text cell starting with `=`, `+`, `-`, `@`, tab or carriage return gets a leading `'`, so spreadsheets show it as text instead of running it as a formula; numbers stay numbers.
- **Images, banner and custom CSS**: an **Image** button in every rich-text editor (intro, question help, answer details, response descriptions), a **Banner** per quiz, and custom CSS site-wide (Settings, Super Admin) and per quiz (quiz settings), with the quiz's CSS overriding the site's. See "Images and custom CSS" below.
- **Copy, export, import and activity**: **Duplicate** a quiz as a draft (from the quiz list or its settings), **Export** a quiz with its images as a `.quiz.json` file and **Import** it here or on another site (always as a new draft), and an **Activity** log of who changed what. See "Copying quizzes and the activity log" below.
- **Quiz codes**: codes for mailers and classes with short links (`/q/CODE`), opening and closing dates, an option to require a code, starts and finishes per code, a Code filter and CSV column in Submissions, a private anonymous teacher summary, a QR code and a printable flyer. See "Quiz codes" below.
- **Share cards**: shared result links show a branded image card (best match, % match, top three categories) in link previews on social media, iMessage, Slack and Teams, and **Download image** saves it. The API returns its address as `shareImageUrl`.

- **Help**: an FAQ with step-by-step how-tos for staff at `/admin/help` (linked in the admin menu and on the Dashboard). Super Admin how-tos are grouped in one Super Admin section, hidden from Admins. The content lives in `src/app/admin/help/faq.tsx`; update it when a button or section name changes.
- **Drafts and versions**: edits are a draft until **Publish changes**; the public site serves published versions only, and people part-way through finish on the version they started. Quiz settings shows what's unpublished, keeps a version history, and can restore any version to the draft. See "Drafts and versions" below.

See the build order in SPEC.md for what comes next.

## Roles

- **Super Admin:** any email listed in `SUPER_ADMINS` (comma-separated). Checked on every request, never stored. Can do everything, including managing staff, Submissions and Settings.
- **Admin:** invited by a Super Admin on **Admin → Staff**. Can create and edit quizzes.

Anyone else is refused at sign-in. Disabling or removing an Admin signs them out immediately.

## Temporary PIN sign-in

Until Resend is configured, staff can sign in on `/sign-in` with their email plus a PIN (the **Sign in with PIN** card):

- **Admins** each get their own PIN. On **Staff**, a Super Admin clicks **Create PIN** next to the Admin. The PIN (like `ABCD-EFGH-JKMN`) is shown once to pass on; only an scrypt hash is stored. It keeps working until it's reset or revoked, or the Admin is disabled or removed. Resetting or revoking signs that Admin out everywhere. Case, spaces and dashes don't matter when typing it.
- **Super Admins** use the shared `SECRET_PIN` (set it in Vercel, at least 6 characters, and redeploy). It doesn't work for Admins, and an Admin's PIN doesn't work for a Super Admin.

The PIN card shows while `SECRET_PIN` is set or any active Admin has a PIN. PIN sessions last 12 hours. Attempts are limited to 5 per 15 minutes per IP address and 30 per 15 minutes overall, and a wrong PIN, an unknown email or an Admin without a PIN all get the same answer. **Before launch:** click **Revoke all PINs** on Staff, delete `SECRET_PIN` and redeploy; the PIN option disappears.

## Public API (`/api/v1`)

Used by the hosted quiz pages, the embed and any headless app. Only **published** quizzes are visible; drafts return 404.

| Method | Path | Notes |
|---|---|---|
| GET | `/quizzes` | Published quizzes |
| GET | `/quizzes/{id}`, `/quizzes/by-slug/{slug}` | Questions and answers (never weights). Cacheable, with ETag |
| GET | `/quizzes/{id}/session` | The respondent's progress. Creates nothing |
| PUT | `/quizzes/{id}/session/answer` | `{questionId, answerIds, clientRevision?, currentIndex?}`. The first one returns `sessionKey` and sets the `pltq_visitor` cookie |
| POST | `/quizzes/{id}/session/answers` | Batch (`sendBeacon`); accepts `sessionKey` in the body |
| POST | `/quizzes/{id}/session/restart` | New attempt; earlier ones are kept |
| POST | `/quizzes/{id}/submit` | `{email?}`. Scores on the server and returns the result and share link |
| POST | `/quizzes/{id}/follow-up` | `{answers: [{questionId, answerIds}]}`, after submitting. Saves the follow-up answers; sending again replaces them |
| GET | `/results/{token}` | A shared result |
| GET | `/quizzes/{id}/attempts` | The respondent's past attempts |

Respondents are identified by the `X-Quiz-Session` header (embeds and headless apps) or the `pltq_visitor` cookie (the hosted pages). Errors look like `{"error": {"code": "quiz_…", "message": "…"}}`.

**Required in production: `TOKEN_PEPPER`**, a long random value (for example `openssl rand -hex 32`). Respondent sessions and share links are stored as keyed hashes with it, so **never change it** once respondents have used the quiz.

**If you put a CDN in front of Vercel**, exclude `/api/v1/quizzes/*/session*`, `/api/v1/quizzes/*/submit`, `/api/v1/quizzes/*/attempts` and `/api/v1/results/*` from caching. A cached session response would show one visitor another's progress.

Cross-site API access (headless apps) is allowed only for origins listed in the `settings` table's `cors_origins`; a Settings screen for this comes later.

## Local development

Requires Node 22+ and a Postgres database (a Neon dev branch, or local Postgres 16).

```bash
npm install
cp .env.example .env        # fill in DATABASE_URL, AUTH_SECRET, SUPER_ADMINS
npm run db:migrate
npm run dev
```

Integration tests need a **separate, throwaway** Postgres database in `TEST_DATABASE_URL`. Every table in it is emptied between tests.

Open http://localhost:3000/admin and sign in with an email from `SUPER_ADMINS`. Without `AUTH_RESEND_KEY`, the sign-in link is printed in the terminal running `npm run dev`.

| Script | What it does |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Applies migrations, then builds (this is what Vercel runs) |
| `npm test` | Unit tests, plus integration tests when `TEST_DATABASE_URL` is set |
| `npm run test:int` | Integration tests only (needs `TEST_DATABASE_URL`) |
| `npm run typecheck` | Generates route types and runs `tsc` |
| `npm run lint` | ESLint |
| `npm run db:generate` | Creates a migration after editing `src/lib/db/schema.ts` |
| `npm run db:migrate` | Applies pending migrations |

## Deploying to Vercel

1. Import the repo into Vercel. `vercel.json` pins the framework to Next.js. In **Settings → Build and Deployment**, leave the Output Directory override off (an override set to `public` causes "No Output Directory named public").
2. Add the **Neon** integration from the Vercel Marketplace. It sets `DATABASE_URL` and `DATABASE_URL_UNPOOLED`, and can create a database branch for each preview deployment.
3. Set `AUTH_SECRET`, `SUPER_ADMINS`, `APP_URL`, `AUTH_RESEND_KEY` and `EMAIL_FROM` for Production (and Preview if you use it).
4. In Resend, verify the domain used in `EMAIL_FROM`.
5. Deploy. The build applies migrations before building, so the database is always current.

Without `AUTH_RESEND_KEY`, production can't send sign-in links and nobody can sign in.

## Screen-reader checklist (manual)

Automated checks can't hear what a screen reader says. Before launch, run the quiz once with
**NVDA + Firefox or Chrome** (Windows) and once with **VoiceOver + Safari** (Mac or iPhone):

1. On the quiz page, the title and introduction are read, then the **Start** button.
2. After Start, you hear "Question 1 of N" and the question; Tab reaches the answers and they are
   read as a radio group (or checkboxes) with the question as the group name.
3. Arrow keys move between radio answers without jumping to the next question, even with
   auto-advance on.
4. Ticking more than the maximum on a multi-select question reads the "You can choose up to…"
   message straight away.
5. On the review screen, each **Change** button says which question it changes.
6. If a required answer is missing when you submit, you land on that question's first answer and
   hear the error.
7. The result page reads the match, its percentage, the runners-up and each category's percentage.
8. With the screen zoomed to 200%, nothing is cut off and there's no sideways scrolling.

## Embedding a quiz

Copy the snippet from the quiz's settings page (Delivery section) into any web page:

```html
<iframe src="https://YOUR-SITE/embed/your-quiz" title="Your quiz" style="width:100%;border:0;min-height:480px" loading="lazy"></iframe>
<script src="https://YOUR-SITE/embed.js" async></script>
```

- The frame grows and shrinks to fit the quiz. The host page receives `quiz:answer`, `quiz:complete` and `quiz:restart` events on the `<iframe>` element, for analytics.
- Inside the frame, progress is tied to a key kept in the browser's local storage, because browsers block cookies in third-party frames.
- Settings → Sites allowed to embed limits which sites may show the frame (empty: any site). Changes take up to a minute to apply. Every other page can only be framed by this site itself.


## Images and custom CSS

**Images** (rich-text editors and the quiz banner):
- PNG, JPEG, WebP or GIF, up to 2 MB. The type is checked from the file's contents. SVG is refused, because it can carry scripts.
- Images are stored in Postgres (`media` table); the same file uploaded twice is stored once. They're served from `/media/{id}` with year-long `immutable` caching, so the database is read about once per image per CDN location.
- Alt text is asked for on insert; leave it empty for a decorative image.
- Rich text may only show this site's own `/media/…` images; anything else is removed when saved. The `/api/v1` responses give full image addresses (`https://…/media/…`) for headless front ends.
- Images that are no longer used aren't cleaned up yet (planned with Phase 14's retention work).

**Banner:** quiz settings → Banner. It's shown above the title on the quiz page, the embed and the shared result page, and is in the API as `quiz.banner` (`{ url, alt, width, height }` or `null`).

**Custom CSS:** Settings → "Site-wide CSS" (Super Admin) and quiz settings → "Quiz CSS". It applies to the quiz page, the embed and the shared result page, never to admin pages. The site-wide CSS comes first and the quiz's after it, so with equal specificity the quiz's rule wins (unless the site's uses `!important`). For safety, CSS can't contain `<`, `@import`, or `url()` addresses on other sites (`/media/…` and `data:` are fine). "Add element" inserts a ready-made rule for any of these stable classes (other class names are internal and may change):

| Element | Selector |
|---|---|
| Whole quiz | `.pltq-quiz` |
| Banner | `.pltq-banner` |
| Quiz title | `.pltq-title` |
| Introduction | `.pltq-intro` |
| Progress bar | `.pltq-progress` |
| Question | `.pltq-question` |
| Question title | `.pltq-question-title` |
| Question help | `.pltq-question-help` |
| Answer | `.pltq-answer` |
| Selected answer | `.pltq-answer[data-selected]` |
| Answer details | `.pltq-answer-details` |
| Error message | `.pltq-error` |
| Buttons | `.pltq-button` |
| Primary button | `.pltq-button--primary` |
| Review screen | `.pltq-review` |
| Result | `.pltq-result` |
| Response (best match) | `.pltq-response` |
| Response title | `.pltq-response-title` |
| Call-to-action button | `.pltq-cta` |
| Runners-up | `.pltq-runners-up` |
| Category profile | `.pltq-profile` |
| Category bar | `.pltq-bar` |
| Site header / footer | `.pltq-site-header`, `.pltq-site-footer` |

The list lives in `src/lib/content/css-hooks.ts`.

## Copying quizzes and the activity log

- **Duplicate** (quiz list or quiz settings → Copy and export) creates "Copy of …" as a draft at `{slug}-copy`, with its categories, questions, answers, responses, weights, settings, banner and CSS. Submissions and sessions are never copied.
- **Export** downloads `{slug}.quiz.json`: the whole quiz with its images embedded, and no database ids. **Import** (Quizzes page) turns a file into a new draft; nothing existing changes. Files are checked like the editors check input: rich text is cleaned again, images go through the same upload checks (no SVG, 2 MB each), and CSS through the same rules. Import files can be up to 4 MB (Vercel's request limit), so a quiz with several large images may need smaller images first.
- **Activity** (`/admin/activity`) lists who changed what and when, filterable by quiz, person, type and date (UTC). Each quiz's settings page shows its recent changes. Admins see quiz changes; Super Admins also see staff, settings and submission changes. PINs, CSS and respondent emails are never written to the log, only that they changed.

## Quiz codes

Quiz settings → **Quiz codes**:

- **Create a code** (4–20 letters and numbers, not case-sensitive; one is suggested) with an optional label (for example "Spring mailer" or "Ms Lee, period 3") and optional opening and closing dates (whole days, UTC). Codes are unique across all quizzes.
- **Short link:** `/q/CODE` opens the quiz with the code applied (headless quizzes go to your front end with `?code=`). Unknown, not-yet-open and closed codes get a friendly page instead. Embeds take `?code=` too, and headless front ends send `code` with the first answer (or a restart).
- **Require a code to start:** new attempts need a valid code; the quiz page shows a "Quiz code" box instead of Start. People already partway through can finish, and a retake keeps the code it started with.
- **Tracking:** each attempt and submission records its code. The codes list shows started and finished counts; Submissions has a Code filter and column, and both CSV exports have a "Quiz code" column. Deleting a code keeps the submissions.
- **Teacher link:** a private page (`/quiz-codes/report/…`) with counts, the share of each best match, and the average category profile, once 5 people have finished (so no one can be singled out). No names, emails or individual answers. Never cached or indexed. **New teacher link** stops the old one working.
- **QR code** (SVG download) and **Flyer**: a one-page printable flyer with the title, a short pitch (editable before printing), a large QR code and the short link. Print it or save it as a PDF from the browser.
- Code checks are rate-limited, so codes can't be guessed by trying many.

## Share cards

Each result's share link has a 1200×630 PNG card at `/quiz-result/{token}/card`, made on request with Next's `ImageResponse`:

- The card shows the quiz banner (PNG or JPEG; otherwise a green band with the quiz title), the best match and its percentage, the top three categories with their colours, and the site's name and address. Never emails, answers or anything else about the person.
- The share page's Open Graph and Twitter tags point at it, so pasted links unfurl with the card. **Download image** on the result screen and the printable page saves it (`{quiz}-result.png`).
- Like the share page, the card is never cached or indexed, and turning off a share link turns off its card too.
- Headless front ends get its address as `shareImageUrl` in submit and result responses.
- The card uses Geist (SIL Open Font License; `assets/fonts`).

## Drafts and versions

- **Drafts:** changes to a quiz's title, introduction, categories, questions, answers, responses, weights and scoring settings are a draft. The builder shows **Unpublished changes (n)**, and quiz settings → Publishing lists them. Try the draft in the Simulate tab.
- **Publish changes** saves the draft as the next numbered version (with an optional note) and makes it live. **Discard changes** puts the draft back to the live version.
- **Live straight away (no publish needed):** URL slug, banner, CSS, delivery and layout, respondent options (progress bar, auto-advance, retakes), require-a-code and quiz codes.
- **People part-way through** finish on the version they started (their questions and scoring don't change under them); new attempts get the latest version. Each submission records its version.
- **Shared results** show response text from the latest published version, never from an unpublished draft.
- **Versions** (quiz settings): number, date, who, note, how many finished on each, **View** (read-only, compared with the draft) and **Restore to draft** (then publish to make it live). Restoring brings back deleted questions, answers and responses with their original ids, and archives rather than deletes anything with submissions.
- **API:** `GET /api/v1/quizzes/{id}` serves the latest version (`quiz.version`); `?version=N` serves an older one, for attempts still on it. The session response includes `version`.
- Quizzes published before versions existed get version 1 automatically the first time they're loaded.

## Before-the-quiz and follow-up questions

- **When it's asked:** each question is one of the following.
  - **Before the quiz:** asked first, not scored. For example, grade or school.
  - **Scored:** the usual kind.
  - **Follow-up:** shown under the result, not scored. For example, "Was this useful?".
- **Not scored:** these questions have no weights, and they never affect the result, Simulate or Health.
- **In the API:** `quiz.questions` lists the "before" questions, then the scored ones, each with a `part`. `quiz.followUp` lists the follow-up questions. A headless app can ignore the follow-ups, or send them to `POST /quizzes/{id}/follow-up` after submitting. The session's `result.followUp` holds the answers already given.
- **Storage:** the answers are stored with the submission (`submissions.extra_answers`, plus `submission_answers` rows).
- **Admin views:** the submission page shows them in their own sections, and the CSV export has a **Part** column (long) or one column per question (wide).
- **Embeds:** sending follow-ups posts a `quiz:followup` event to the host page.

## Languages

- **Languages:** English is the source language. Each quiz can also be offered in Spanish and French (quiz settings → **Languages**).
- **Who translates what:**
  - **Admins** translate the quiz's text in the builder's **Translations** tab.
  - **Built-in text** (buttons and messages) comes translated, from `src/lib/i18n/messages/`. Have a native speaker review `es.ts` and `fr.ts` before announcing.
- **Publishing:** translations are part of the draft, so they go live with **Publish changes**.
- **Untranslated text:** anything untranslated shows in English.
- **Needs review:** if the English changes after a text was translated, it's flagged **Needs review**.
- **Choosing a language:**
  - The language comes from `?lang=` on `/quizzes/{slug}`, `/embed/{slug}` and `/q/{CODE}`; otherwise it follows the browser's `Accept-Language`.
  - A **Language** menu lets respondents switch; their answers are kept.
- **API:** quiz requests take `?lang=`. Responses include `quiz.locale` and `quiz.languages`.
- **Submissions and results:**
  - Submissions record `locale`. Their snapshots stay in English.
  - Shared results, the printable page and the share card use the language the quiz was taken in.
- **Adding a language:** add `src/lib/i18n/messages/{code}.ts` (typed against `en.ts`) and an entry in `src/lib/i18n/locales.ts`.

## Sub-responses

- **What they are:** items listed under responses, such as jobs under a personality type. They're grouped, and each group becomes a heading ("Jobs").
- **Setting them up:**
  - Admins set them up in the builder's **Sub-responses** tab (title, optional rich text, as in other text fields, and link).
  - They attach them on each response's page, in that response's own order. One item can belong to many responses.
- **What respondents see:**
  - The best match lists **all** of its sub-responses.
  - Runners-up list up to **Sub-responses shown for each runner-up, per group** (quiz settings → Scoring).
- **Publishing and translation:** sub-responses are versioned like other content, and translatable.
- **Opening details:** on the result, respondents click a runner-up to open its full description and button, and click a job to open its text and "Learn more" link. Printing shows everything opened.
- **API:** the result payload has `match.subResponses` and `runnersUp[].subResponses`, each a list of `{ group, items: [{ title, descriptionHtml, url }] }`.
- **Runner-up details in the API:** `runnersUp[]` also carries `bodyHtml`, `ctaUrl` and `ctaLabel`, which the result page shows when a runner-up is opened.

## Answer layout

- **Answer layout:** each question can show its answers in 1, 2 or 3 columns (question card → **Answer layout**). The default is 1.
- **Screen sizes:** phones always show one column. Two columns start at 640px wide, and three at 768px.
- **Publishing:** the setting is versioned like the rest of a question.
- **API:** public questions include `columns`.

## Sub-response images

- **The image:** each sub-response can have one, set in its card in the Sub-responses tab, along with alt text and a position: above, left of, right of or below the text.
- **Sizing:** left and right take half the width from 768px wide. On phones the image goes above the text.
- **Translations:** in the Translations tab, a language can have its own image and alt text. Otherwise the English image is shown.
- **Where it shows:** the image appears when a respondent opens the item on the result.
- **API:** items include `image` (`url`, `alt`, `width`, `height`) and `imageAlign`.

