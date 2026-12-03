"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { slug: "categories", label: "Categories" },
  { slug: "questions", label: "Questions" },
  { slug: "responses", label: "Responses" },
  { slug: "sub-responses", label: "Sub-responses" },
  { slug: "translations", label: "Translations" },
  { slug: "simulate", label: "Simulate" },
  { slug: "health", label: "Health" },
] as const;

/**
 * The builder's tabs. Health shows its warning count; Translations shows "!"
 * while an offered language has texts missing or needing review.
 */
export function BuilderTabs({ quizId, healthCount, translationsPending = 0 }: { quizId: number; healthCount: number; translationsPending?: number }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Builder" className="border-b border-border">
      <ul className="-mb-px flex flex-wrap gap-1">
        {TABS.map((tab) => {
          const href = `/admin/quizzes/${quizId}/builder/${tab.slug}`;
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <li key={tab.slug}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`inline-block border-b-2 px-4 py-2 text-sm font-medium ${
                  active
                    ? "border-brand text-foreground"
                    : "border-transparent text-muted hover:text-foreground"
                }`}
              >
                {tab.label}
                {tab.slug === "translations" && translationsPending > 0 && (
                  <span
                    className="ml-1.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-xs font-bold text-amber-800"
                    title={`${translationsPending} ${translationsPending === 1 ? "text needs" : "texts need"} translating or review`}
                  >
                    <span aria-hidden="true">!</span>
                    <span className="sr-only">
                      {" "}
                      ({translationsPending} {translationsPending === 1 ? "text needs" : "texts need"} translating or review)
                    </span>
                  </span>
                )}
                {tab.slug === "health" && healthCount > 0 && (
                  <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-800">
                    {healthCount}
                    <span className="sr-only"> {healthCount === 1 ? "warning" : "warnings"}</span>
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
