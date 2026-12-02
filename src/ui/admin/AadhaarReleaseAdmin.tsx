"use client";

import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { sendJson } from "@/src/ui/api";
import { Field, Notice, buttonClass, inputClass, useErrorText } from "./common";

// One Aadhaar card, one account. When someone's check says their card is
// already used, the audit log names the account holding it ("Aadhaar card
// already used"). TCU frees it here with a written reason:
// POST /api/v1/admin/users/{id}/aadhaar-release (audited by the
// tcu_release_aadhaar database function).
export function AadhaarReleaseAdmin() {
  const t = useTranslations("admin.users.aadhaar");
  const ta = useTranslations("admin");
  const errorText = useErrorText();
  const [userId, setUserId] = useState("");
  const [reason, setReason] = useState("");
  const [bad, setBad] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const id = userId.trim();
    if (!/^user_[A-Za-z0-9]+$/.test(id)) {
      setBad(["id"]);
      setNotice({ kind: "error", text: errorText(422) });
      return;
    }
    setBusy(true);
    setNotice(null);
    const result = await sendJson<{ released: number; verification_level: string }>(
      "POST",
      `/api/v1/admin/users/${encodeURIComponent(id)}/aadhaar-release`,
      { reason },
    );
    setBusy(false);
    if (!result.ok) {
      setBad(result.fields);
      setNotice({ kind: "error", text: result.status === 404 ? t("notFound") : errorText(result.status) });
      return;
    }
    setBad([]);
    setReason("");
    setNotice({ kind: "ok", text: result.data.released > 0 ? t("done") : t("none") });
  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-3 rounded-lg border border-border bg-elevated p-3"
      noValidate
      aria-labelledby="aadhaar-release"
    >
      <h2 id="aadhaar-release" className="text-xl font-bold">
        {t("heading")}
      </h2>
      <p>{t("intro")}</p>
      <Field id="release-id" label={t("userId")} invalid={bad.includes("id")}>
        <input
          id="release-id"
          dir="ltr"
          autoComplete="off"
          spellCheck={false}
          className={`${inputClass} font-mono`}
          placeholder="user_"
          maxLength={64}
          value={userId}
          onChange={(e) => setUserId(e.target.value)}
          aria-invalid={bad.includes("id")}
        />
      </Field>
      <Field id="release-reason" label={t("reason")} invalid={bad.includes("reason")}>
        <textarea
          id="release-reason"
          rows={2}
          className={`${inputClass} py-2`}
          required
          maxLength={500}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          aria-invalid={bad.includes("reason")}
        />
      </Field>
      {notice && <Notice kind={notice.kind}>{notice.text}</Notice>}
      <div>
        <button type="submit" className={buttonClass} disabled={busy || reason.trim().length < 5}>
          {busy ? ta("saving") : t("save")}
        </button>
      </div>
    </form>
  );
}
