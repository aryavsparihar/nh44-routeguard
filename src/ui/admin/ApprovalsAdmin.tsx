"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import type { Locale } from "@/src/i18n/routing";
import type { ReviewUser } from "@/src/shared/api-types";
import { formatDate, isolate } from "@/src/shared/format";
import { sendJson, useApi, type ApiList } from "@/src/ui/api";
import { shownCards, type Decided } from "./approvals-list";
import { Field, Notice, buttonClass, inputClass, quietButtonClass, useErrorText } from "./common";

type Tab = "pending" | "rejected";

// TCU's queue (GET /api/v1/admin/users): every new account waits here until
// TCU approves it or turns it down with a reason (POST .../review). Both are
// written to the audit log by the tcu_review_user database function.
// The list reloads by itself every 20 s while the tab is open and when TCU
// comes back to the tab, so a request sent meanwhile shows up.
const REFRESH_MS = 20_000;
export function ApprovalsAdmin() {
  const t = useTranslations("admin.approvals");
  const [tab, setTab] = useState<Tab>("pending");
  const [rows, retry, refresh] = useApi<ApiList<ReviewUser>>(`/api/v1/admin/users?approval=${tab}`);
  // Cards TCU just decided stay on screen with the outcome (approvals-list.ts).
  const [decided, setDecided] = useState<ReadonlyMap<string, Decided>>(new Map());

  useEffect(() => {
    const again = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const timer = window.setInterval(again, REFRESH_MS);
    document.addEventListener("visibilitychange", again);
    window.addEventListener("focus", again);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("focus", again);
    };
  }, [refresh]);
  const chip =
    "min-h-11 rounded-full border border-border-strong px-4 text-sm font-bold aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-inverse";

  return (
    <div className="flex flex-col gap-3">
      <p>{t("intro")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label={t("show")} className="flex gap-2">
          {(["pending", "rejected"] as const).map((k) => (
            <button key={k} type="button" className={chip} aria-pressed={tab === k} onClick={() => {
                setTab(k);
                setDecided(new Map());
              }}
            >
              {t(`tab.${k}`)}
              {tab === k && rows.state === "ready" ? ` (${rows.value.data.length})` : ""}
            </button>
          ))}
        </div>
        <button type="button" className="min-h-11 px-2 text-sm underline" onClick={refresh}>
          {t("refresh")}
        </button>
      </div>
      <p className="text-sm text-secondary">{t("auto")}</p>
      {rows.state === "loading" && <p role="status">{t("loading")}</p>}
      {rows.state === "error" && (
        <div className="flex flex-col gap-2">
          <Notice kind="error">{t("loadError")}</Notice>
          <button type="button" className={quietButtonClass} onClick={retry}>
            {t("retry")}
          </button>
        </div>
      )}
      {rows.state === "ready" && rows.value.data.length === 0 && decided.size === 0 && (
        <p className="rounded-md bg-surface p-3">{tab === "pending" ? t("emptyPending") : t("emptyRejected")}</p>
      )}
      {rows.state === "ready" && (rows.value.data.length > 0 || decided.size > 0) && (
        <ul className="flex flex-col gap-3">
          {shownCards(rows.value.data, decided).map(({ user, done }, index) => (
            <li key={user.id}>
              <ReviewCard
                user={user}
                done={done}
                onDone={(text) => {
                  setDecided((old) => new Map(old).set(user.id, { user, index, text }));
                  refresh();
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ReviewCard({
  user,
  done,
  onDone,
}: {
  user: ReviewUser;
  done: string | null; // the outcome, once TCU has decided
  onDone: (text: string) => void;
}) {
  const t = useTranslations("admin.approvals");
  const tm = useTranslations("me");
  const tb = useTranslations("board");
  const locale = useLocale() as Locale;
  const errorText = useErrorText();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(decision: "approved" | "rejected") {
    setBusy(true);
    setError(null);
    const result = await sendJson<{ approval: string }>(
      "POST",
      `/api/v1/admin/users/${encodeURIComponent(user.id)}/review`,
      decision === "approved" ? { decision } : { decision, note: note.trim() },
    );
    setBusy(false);
    if (!result.ok) {
      setError(result.status === 409 ? t("already") : errorText(result.status));
      return;
    }
    onDone(decision === "approved" ? t("approvedDone") : t("rejectedDone"));
  }

  return (
    <article className="flex flex-col gap-2 rounded-lg border border-border bg-elevated p-3">
      <h2 className="flex flex-wrap items-baseline gap-x-2 font-bold">
        <bdi>{user.display_name ?? t("noName")}</bdi>
        <span className="text-sm font-normal text-secondary">{tm(`role.${user.role}`)}</span>
      </h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-secondary">{t("email")}</dt>
        <dd dir="ltr" className="break-all">
          {user.email ?? "–"}
        </dd>
        <dt className="text-secondary">{t("asked")}</dt>
        <dd>{isolate(formatDate(new Date(user.created_at), locale))}</dd>
        <dt className="text-secondary">{t("level")}</dt>
        <dd>{tb(`level.${user.verification_level}`)}</dd>
        <dt className="text-secondary">{t("userId")}</dt>
        <dd dir="ltr" className="font-mono text-xs">
          {user.id}
        </dd>
        {user.approval === "rejected" && user.review_note && (
          <>
            <dt className="text-secondary">{t("reason")}</dt>
            <dd>
              <bdi>{user.review_note}</bdi>
            </dd>
          </>
        )}
      </dl>
      {done && <Notice kind="ok">{done}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      {!done && !rejecting && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass} disabled={busy} onClick={() => void decide("approved")}>
            {busy ? t("saving") : t("approve")}
          </button>
          {user.approval === "pending" && (
            <button type="button" className={quietButtonClass} disabled={busy} onClick={() => setRejecting(true)}>
              {t("reject")}
            </button>
          )}
        </div>
      )}
      {!done && rejecting && (
        <div className="flex flex-col gap-2">
          <Field id={`note-${user.id}`} label={t("reasonLabel")} hint={t("reasonHint")} invalid={false}>
            <textarea
              id={`note-${user.id}`}
              rows={2}
              maxLength={500}
              className={`${inputClass} py-2`}
              value={note}
              aria-describedby={`note-${user.id}-hint`}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="min-h-12 rounded-md bg-high-fill px-4 font-bold text-inverse disabled:opacity-60"
              disabled={busy || !note.trim()}
              onClick={() => void decide("rejected")}
            >
              {busy ? t("saving") : t("confirmReject")}
            </button>
            <button type="button" className={quietButtonClass} disabled={busy} onClick={() => setRejecting(false)}>
              {t("cancel")}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
