import type { Metadata } from "next";
import Link from "next/link";
import { ConfigWarning } from "@/components/config-warning";
import { AuditList } from "@/components/audit-list";
import { CssForm } from "@/components/css-form";
import { listAudit } from "@/lib/audit";
import { requireStaff } from "@/lib/auth/access";
import { StatusBadge } from "@/components/status-badge";
import { listResponses } from "@/lib/content/responses";
import { db } from "@/lib/db/client";
import { requestOrigin } from "@/lib/app-url";
import { getMediaMeta, mediaUrl } from "@/lib/media/media";
import { healthReport } from "@/lib/scoring/health";
import { updateQuizCssAction } from "../actions";
import { DuplicateQuizButton } from "../quiz-file-controls";
import { BannerForm } from "./banner-form";
import { CodesSection } from "./codes-section";
import { VersionsSection } from "./versions-section";
import { draftChanges, listVersions, readWorkingContent } from "@/lib/content/versions";
import { translationStatus } from "@/lib/content/translations";
import { EXTRA_LOCALES, LOCALE_NAMES_EN } from "@/lib/i18n/locales";
import { LanguagesForm } from "./languages-form";
import { codeDayValues } from "@/lib/content/quiz-code-rules";
import { listCodes, suggestCode } from "@/lib/content/quiz-codes";
import { loadBundle, loadQuiz } from "./load";
import { DeliveryForm, EmbedSnippet } from "./delivery-form";
import { PublishControl } from "./publish-control";
import { RespondentForm } from "./respondent-form";
import { ScoringForm } from "./scoring-form";
import { DeleteQuizForm, SettingsForm } from "./settings-form";

export async function generateMetadata({ params }: PageProps<"/admin/quizzes/[id]">): Promise<Metadata> {
  const quiz = await loadQuiz((await params).id);
  return { title: `${quiz.title} settings` };
}

export default async function QuizSettingsPage({ params }: PageProps<"/admin/quizzes/[id]">) {
  const quiz = await loadQuiz((await params).id);
  const responses = await listResponses(db, quiz.id);
  const healthWarnings = healthReport((await loadBundle(quiz.id)).health).warningCount;
  // Relative, so previews link to themselves rather than to APP_URL.
  const apiUrl = `/api/v1/quizzes/${quiz.id}`;
  const pageUrl = `/quizzes/${quiz.slug}`;
  const staff = await requireStaff();
  const draft = await draftChanges(db, quiz.id);
  const versions = await listVersions(db, quiz.id);
  const recent = await listAudit(db, { superAdmin: staff.role === "super_admin", quizId: quiz.id, pageSize: 8 });
  const translated = await translationStatus(db, quiz.id, await readWorkingContent(db, quiz.id));
  // Offered languages with texts missing or needing review (a warning, not a block, on publish).
  const translationGaps = EXTRA_LOCALES.filter((l) => quiz.languages.includes(l) && translated[l].pending > 0).map((l) => ({
    language: LOCALE_NAMES_EN[l],
    missing: translated[l].total - translated[l].done,
    stale: translated[l].stale,
  }));
  const bannerMeta = quiz.bannerMediaId ? await getMediaMeta(db, quiz.bannerMediaId) : null;
  const banner = bannerMeta
    ? { mediaId: bannerMeta.id, url: mediaUrl(bannerMeta.id), alt: quiz.bannerAlt ?? "", width: bannerMeta.width, height: bannerMeta.height }
    : null;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <Link href="/admin/quizzes" className="text-sm text-muted hover:text-foreground">
          ← All quizzes
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold">{quiz.title}</h1>
          <StatusBadge status={quiz.status} />
        </div>
        <Link
          href={`/admin/quizzes/${quiz.id}/builder/categories`}
          className="w-fit text-brand underline underline-offset-4"
        >
          Open builder
        </Link>
      </div>

      <section aria-labelledby="details" className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4">
        <h2 id="details" className="font-semibold">
          Details
        </h2>
        <SettingsForm quizId={quiz.id} title={quiz.title} slug={quiz.slug} introHtml={quiz.introHtml} />
      </section>

      <section aria-labelledby="publishing" className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
        <h2 id="publishing" className="font-semibold">
          Publishing
        </h2>
        <ConfigWarning />
        <PublishControl
          quizId={quiz.id}
          status={quiz.status}
          healthWarnings={healthWarnings}
          apiUrl={apiUrl}
          pageUrl={pageUrl}
          latest={
            draft
              ? { number: draft.latest.number, publishedAt: draft.latest.publishedAt.toISOString(), publishedBy: draft.latest.publishedBy }
              : null
          }
          changes={draft?.changes ?? []}
          translationGaps={translationGaps}
        />
      </section>

      {versions.length > 0 && (
        <section aria-labelledby="versions" className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4">
          <h2 id="versions" className="font-semibold">
            Versions
          </h2>
          <VersionsSection
            quizId={quiz.id}
            versions={versions.map((v) => ({ ...v, publishedAt: v.publishedAt.toISOString() }))}
          />
        </section>
      )}

      <section aria-labelledby="delivery" className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4">
        <h2 id="delivery" className="font-semibold">
          Delivery
        </h2>
        <DeliveryForm
          quizId={quiz.id}
          slug={quiz.slug}
          values={{
            layout: quiz.layout,
            layoutTemplate: quiz.layoutTemplate,
            deliveryMode: quiz.deliveryMode,
            headlessBaseUrl: quiz.headlessBaseUrl,
          }}
        />
        {quiz.status === "published" && quiz.deliveryMode === "hosted" && (
          <EmbedSnippet origin={await requestOrigin()} slug={quiz.slug} title={quiz.title} />
        )}
      </section>

      <section aria-labelledby="languages" className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4">
        <h2 id="languages" className="font-semibold">
          Languages
        </h2>
        <LanguagesForm
          quizId={quiz.id}
          hasBanner={Boolean(banner)}
          rows={EXTRA_LOCALES.map((locale) => ({
            locale,
            offered: quiz.languages.includes(locale),
            ...translated[locale],
            bannerAlt: quiz.bannerAltTranslations[locale] ?? "",
          }))}
        />
      </section>

      <section aria-labelledby="banner" className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4">
        <h2 id="banner" className="font-semibold">
          Banner
        </h2>
        <BannerForm quizId={quiz.id} banner={banner} />
      </section>

      <section aria-labelledby="quiz-css" className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4">
        <h2 id="quiz-css" className="font-semibold">
          Quiz CSS (overrides the site-wide CSS)
        </h2>
        <CssForm
          id="quiz-css-input"
          label="Quiz CSS"
          action={updateQuizCssAction.bind(null, quiz.id)}
          css={quiz.customCss}
          hint="Styles for this quiz only, on its page, embed and shared results. They come after the site-wide CSS, so a rule here wins over the same rule there (unless that one uses !important). Admin pages are never affected."
          previewUrl={quiz.status === "published" ? pageUrl : null}
          submitLabel="Save quiz CSS"
        />
      </section>

      <section aria-labelledby="quiz-codes" className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4">
        <h2 id="quiz-codes" className="font-semibold">
          Quiz codes
        </h2>
        <CodesSection
          quizId={quiz.id}
          requireCode={quiz.requireCode}
          published={quiz.status === "published"}
          origin={await requestOrigin()}
          suggestion={suggestCode()}
          codes={(await listCodes(db, quiz.id)).map((c) => ({
            id: c.id,
            code: c.code,
            label: c.label,
            ...codeDayValues(c),
            status: c.status,
            started: c.started,
            finished: c.finished,
            reportToken: c.reportToken,
          }))}
        />
      </section>

      <section aria-labelledby="respondents" className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4">
        <h2 id="respondents" className="font-semibold">
          Respondent options
        </h2>
        <RespondentForm
          quizId={quiz.id}
          values={{ showProgress: quiz.showProgress, autoAdvance: quiz.autoAdvance, retakeAllowed: quiz.retakeAllowed }}
        />
      </section>

      <section aria-labelledby="scoring" className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4">
        <h2 id="scoring" className="font-semibold">
          Scoring
        </h2>
        <ScoringForm
          quizId={quiz.id}
          runnersUpCount={quiz.runnersUpCount}
          subResponseLimit={quiz.subResponseLimit}
          normalizePerCategory={quiz.normalizePerCategory}
          defaultResultId={quiz.defaultResultId}
          responses={responses.map(({ id, title }) => ({ id, title }))}
        />
      </section>

      <section aria-labelledby="copy" className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
        <h2 id="copy" className="font-semibold">
          Copy and export
        </h2>
        <p className="text-sm text-muted">
          Duplicate makes a draft copy here (no submissions). Export downloads the whole quiz, images included, as a{" "}
          <code>.quiz.json</code> file you can import on the Quizzes page, here or on another site.
        </p>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <DuplicateQuizButton
            quizId={quiz.id}
            title={quiz.title}
            className="rounded-md border border-border px-4 py-2 font-medium hover:bg-border/40 disabled:opacity-60"
          />
          <a href={`/api/admin/quizzes/${quiz.id}/export`} download className="rounded-md border border-border px-4 py-2 font-medium hover:bg-border/40">
            Export quiz file
          </a>
        </div>
      </section>

      <section aria-labelledby="recent" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="recent" className="font-semibold">
            Recent changes
          </h2>
          <Link href={`/admin/activity?quiz=${quiz.id}`} className="text-sm text-brand underline underline-offset-4">
            All activity for this quiz
          </Link>
        </div>
        <AuditList rows={recent.rows} showQuiz={false} />
      </section>

      <section aria-labelledby="danger" className="flex flex-col gap-3 rounded-lg border border-danger/30 bg-surface p-4">
        <h2 id="danger" className="font-semibold text-danger">
          Delete quiz
        </h2>
        <p className="text-sm text-muted">
          Deletes the quiz with all its categories, questions and responses. Quizzes with submissions
          can&apos;t be deleted.
        </p>
        <DeleteQuizForm quizId={quiz.id} title={quiz.title} />
      </section>
    </div>
  );
}
