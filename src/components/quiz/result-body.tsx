import type { Ref } from "react";
import type { ResultPayload } from "@/lib/public/sessions";
import { accent, MatchBar, RunnerUpCard, SubResponses } from "./result-details";
import { RichHtml } from "./rich-html";
import { messagesFor } from "@/lib/i18n";

/**
 * The result itself: best match, runners-up and the category profile (every
 * bar with its percentage as text). No hooks, so the interactive result screen
 * and the printable /quiz-result page share it.
 */
export function ResultBody({ result, headingRef }: { result: ResultPayload; headingRef?: Ref<HTMLHeadingElement> }) {
  // In the language the quiz was taken in.
  const m = messagesFor(result.locale);
  const { match } = result;
  const scores = Object.entries(result.scores).sort((a, b) => b[1].percent - a[1].percent);
  const look = match ? accent(match) : { className: "" };

  return (
    <>
      <section
        aria-labelledby="result-title"
        className={`pltq-response flex flex-col gap-4 rounded-xl border border-border bg-surface p-6 ${look.className}`}
        style={look.style}
      >
        <p className="text-sm font-medium uppercase tracking-wide text-muted">{m.bestMatch}</p>
        {match ? (
          <>
            <h2 id="result-title" ref={headingRef} tabIndex={-1} className="pltq-response-title text-3xl font-semibold focus:outline-none">
              {match.title}
            </h2>
            {match.percent !== null && !result.isFallback && (
              <div className="flex flex-col gap-1.5">
                <p className="text-lg">
                  <strong className="pltq-match-percent text-brand">{m.percentMatch(match.percent)}</strong>
                </p>
                <MatchBar percent={match.percent} className="max-w-sm" />
              </div>
            )}
            {result.isClose && (
              <p className="text-muted">{m.itWasClose}</p>
            )}
            {result.status === "insufficient_data" && (
              <p className="text-muted">{m.insufficientData}</p>
            )}
            <RichHtml html={match.bodyHtml} />
            {!match.bodyHtml && match.excerpt && <p>{match.excerpt}</p>}
            {match.ctaUrl && match.ctaLabel && (
              <p>
                <a
                  href={match.ctaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="pltq-cta inline-block rounded-md border border-transparent bg-brand px-5 py-2.5 font-medium text-white hover:bg-brand-strong"
                >
                  {match.ctaLabel}
                  <span className="sr-only">{m.opensInNewTab}</span>
                </a>
              </p>
            )}
            {match.subResponses?.length > 0 && <SubResponses lists={match.subResponses} locale={result.locale} />}
          </>
        ) : (
          <h2 id="result-title" ref={headingRef} tabIndex={-1} className="text-2xl font-semibold focus:outline-none">
            {m.noMatchFound}
          </h2>
        )}
      </section>

      {result.runnersUp.length > 0 && (
        <section aria-labelledby="runners-up" className="pltq-runners-up flex flex-col gap-3">
          <h3 id="runners-up" className="text-lg font-semibold">
            {m.alsoAGoodFit}
          </h3>
          <ul className="flex flex-col gap-3">
            {result.runnersUp.map((r) => (
              <RunnerUpCard key={r.resultId} runnerUp={{ ...r, subResponses: r.subResponses ?? [] }} locale={result.locale} />
            ))}
          </ul>
        </section>
      )}

      {scores.length > 0 && (
        <section aria-labelledby="profile" className="pltq-profile flex flex-col gap-3">
          <h3 id="profile" className="text-lg font-semibold">
            {m.yourProfile}
          </h3>
          <ul className="flex flex-col gap-3">
            {scores.map(([id, s]) => (
              <li key={id} className="flex flex-col gap-1">
                <span className="flex justify-between gap-2 text-sm">
                  <span className="font-medium">{s.label}</span>
                  <span className="tabular-nums text-muted">{s.percent}%</span>
                </span>
                <span aria-hidden className="pltq-bar meter-track block h-3 overflow-hidden rounded-full bg-border">
                  <span className="meter-fill block h-full rounded-full" style={{ width: `${s.percent}%`, backgroundColor: s.color }} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

    </>
  );
}
