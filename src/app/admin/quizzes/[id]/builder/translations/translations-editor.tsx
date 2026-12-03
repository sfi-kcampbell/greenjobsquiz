"use client";

import { useMemo, useState } from "react";
import { RichTextEditor } from "@/components/rich-text-editor";
import { ACCEPTED_IMAGE_TYPES, uploadImage } from "@/components/upload-image";
import type { EditorField } from "@/lib/content/translations";
import { saveTranslationsAction } from "./actions";

type Field = EditorField & { draft: string; keepDraft: boolean };
type GroupState = { saving: boolean; message: string | null; error: string | null };

const plainInput = "w-full rounded-md border border-border bg-surface px-2 py-1.5";

/**
 * Each translatable text with its English beside it, grouped by quiz item and
 * saved per group (like the question cards). Empty means "show the English"
 * (still missing); "Use original language" keeps the English on purpose.
 */
export function TranslationsEditor({
  quizId,
  locale,
  languageName,
  initial,
}: {
  quizId: number;
  locale: string;
  languageName: string;
  initial: EditorField[];
}) {
  const [fields, setFields] = useState<Field[]>(() => initial.map((f) => ({ ...f, draft: f.translation, keepDraft: f.keepOriginal })));
  const [groups, setGroups] = useState<Record<string, GroupState>>({});
  const [onlyTodo, setOnlyTodo] = useState(false);

  const grouped = useMemo(() => {
    const out = new Map<string, Field[]>();
    for (const f of fields) out.set(f.group, [...(out.get(f.group) ?? []), f]);
    return [...out.entries()];
  }, [fields]);
  const done = fields.filter(isDone).length;
  const kept = fields.filter((f) => f.keepOriginal).length;
  const stale = fields.filter((f) => f.stale).length;

  const edit = (key: string, change: Partial<Pick<Field, "draft" | "keepDraft">>) =>
    setFields((fs) => fs.map((f) => (f.key === key ? { ...f, ...change } : f)));

  async function save(group: string, items: Field[]) {
    const changed = items.filter((f) => isDirty(f) || f.stale);
    setGroups((g) => ({ ...g, [group]: { saving: true, message: null, error: null } }));
    const res = await saveTranslationsAction(
      quizId,
      locale,
      changed.map((f) => (f.keepDraft ? { key: f.key, text: "", keepOriginal: true } : { key: f.key, text: f.draft })),
      group,
    );
    if (!res.ok) {
      setGroups((g) => ({ ...g, [group]: { saving: false, message: null, error: res.error ?? "Couldn't save these translations." } }));
      return;
    }
    // Keep unsaved edits in other groups; take the server's view of this one.
    const fresh = new Map(res.data.fields.map((f) => [f.key, f]));
    const mine = new Set(items.map((f) => f.key));
    setFields((fs) =>
      fs.map((f) => {
        const s = fresh.get(f.key);
        if (!s) return f;
        // A kept field's typed text stays in memory, so unticking brings it back.
        return mine.has(f.key)
          ? { ...s, draft: s.keepOriginal ? f.draft : s.translation, keepDraft: s.keepOriginal }
          : { ...s, draft: f.draft, keepDraft: f.keepDraft };
      }),
    );
    setGroups((g) => ({ ...g, [group]: { saving: false, message: res.data.message, error: null } }));
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <p role="status">
          {done} of {fields.length} texts translated into {languageName}
          {kept > 0 && ` (${kept} kept in English)`}
          {stale > 0 && `; ${stale} need${stale === 1 ? "s" : ""} review because the English changed`}.
        </p>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={onlyTodo} onChange={(e) => setOnlyTodo(e.target.checked)} />
          Only show texts that are missing or need review
        </label>
      </div>

      {grouped.map(([group, items]) => {
        const visible = onlyTodo ? items.filter((f) => !isDone(f) || f.stale) : items;
        if (visible.length === 0) return null;
        const state = groups[group];
        const dirty = items.some(isDirty);
        const needsReview = items.some((f) => f.stale);
        const id = `tr-${group.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`;
        return (
          <section key={group} aria-labelledby={id} className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 id={id} className="font-semibold">
                {group}
              </h3>
              <span className="text-sm text-muted">
                {items.filter(isDone).length} of {items.length} translated
              </span>
            </div>
            {visible.map((f) => {
              const inputId = `${id}-${f.key.replace(/[^a-z0-9]+/gi, "-")}`;
              return (
                <div key={f.key} className="grid gap-3 md:grid-cols-2">
                  <div className="flex flex-col gap-1 text-sm">
                    <span className="font-medium">{f.label} (English)</span>
                    {f.image ? (
                      // eslint-disable-next-line @next/next/no-img-element -- admin preview of the English image
                      <img src={`/media/${f.text}`} alt="" className="h-24 w-auto max-w-48 rounded-md border border-dashed border-border object-contain" />
                    ) : f.rich ? (
                      <div className="rich-text rounded-md border border-dashed border-border bg-background px-3 py-2" dangerouslySetInnerHTML={{ __html: f.text }} />
                    ) : (
                      <p className="rounded-md border border-dashed border-border bg-background px-2 py-1.5">{f.text}</p>
                    )}
                  </div>
                  <div className="flex flex-col gap-1 text-sm" lang={locale}>
                    <div className="flex flex-wrap items-center justify-between gap-2" lang="en">
                      {f.keepDraft ? (
                        <span className="flex flex-wrap items-center gap-2 font-medium">
                          {f.label} ({languageName})
                        </span>
                      ) : (
                        <label htmlFor={inputId} className="flex flex-wrap items-center gap-2 font-medium">
                          {f.label} ({languageName})
                          {f.stale && (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Needs review</span>
                          )}
                        </label>
                      )}
                      <label className="flex items-center gap-1.5 text-muted">
                        <input type="checkbox" checked={f.keepDraft} onChange={(e) => edit(f.key, { keepDraft: e.target.checked })} />
                        Use original language<span className="sr-only"> for {f.label}</span>
                      </label>
                    </div>
                    {f.keepDraft ? (
                      <p className="rounded-md border border-dashed border-border bg-background px-2 py-1.5 text-muted" lang="en">
                        Shown in English.
                      </p>
                    ) : f.image ? (
                      <TranslatedImage inputId={inputId} quizId={quizId} value={f.draft} onChange={(v) => edit(f.key, { draft: v })} languageName={languageName} />
                    ) : f.rich ? (
                      <RichTextEditor id={inputId} label={`${f.label} (${languageName})`} value={f.draft} onChange={(html) => edit(f.key, { draft: html })} quizId={quizId} />
                    ) : f.max > 300 ? (
                      <textarea id={inputId} value={f.draft} maxLength={f.max} rows={2} onChange={(e) => edit(f.key, { draft: e.target.value })} className={plainInput} />
                    ) : (
                      <input id={inputId} value={f.draft} maxLength={f.max} onChange={(e) => edit(f.key, { draft: e.target.value })} className={plainInput} />
                    )}
                  </div>
                </div>
              );
            })}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => save(group, items)}
                disabled={state?.saving || (!dirty && !needsReview)}
                className="rounded-md bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-strong disabled:opacity-40"
              >
                {state?.saving ? "Saving…" : needsReview && !dirty ? "Mark as reviewed" : "Save translations"}
                <span className="sr-only"> for {group}</span>
              </button>
              <p role="status" className={`text-sm ${state?.error ? "text-danger" : "text-brand"}`}>
                {state?.error ?? state?.message ?? ""}
              </p>
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** Translated, or kept in English on purpose (as saved). */
const isDone = (f: Field) => f.keepOriginal || Boolean(f.translation);
/** Unsaved: the text or the "Use original language" choice changed. */
const isDirty = (f: Field) => f.keepDraft !== f.keepOriginal || (!f.keepDraft && f.draft !== f.translation);

/** A language's own image (e.g. one with translated text in it); empty means the English image is used. */
function TranslatedImage({
  inputId,
  quizId,
  value,
  onChange,
  languageName,
}: {
  inputId: string;
  quizId: number;
  value: string;
  onChange: (mediaId: string) => void;
  languageName: string;
}) {
  const [upload, setUpload] = useState<{ busy?: boolean; error?: string }>({});
  return (
    <div className="flex flex-wrap items-start gap-3">
      {value ? (
        // eslint-disable-next-line @next/next/no-img-element -- admin preview of an uploaded image
        <img src={`/media/${value}`} alt="" className="h-24 w-auto max-w-48 rounded-md border border-border object-contain" />
      ) : (
        <p className="text-muted">Using the English image.</p>
      )}
      <div className="flex flex-col gap-1">
        <input
          id={inputId}
          type="file"
          accept={ACCEPTED_IMAGE_TYPES}
          aria-describedby={`${inputId}-status`}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            setUpload({ busy: true });
            try {
              onChange((await uploadImage(file, quizId)).id);
              setUpload({});
            } catch (error) {
              setUpload({ error: (error as Error).message });
            }
          }}
        />
        <p id={`${inputId}-status`} role="status" className={upload.error ? "text-danger" : "text-muted"}>
          {upload.busy ? "Uploading…" : (upload.error ?? "")}
        </p>
        {value && (
          <button type="button" onClick={() => onChange("")} className="w-fit text-brand underline underline-offset-4">
            Use the English image<span className="sr-only"> for {languageName}</span>
          </button>
        )}
      </div>
    </div>
  );
}

