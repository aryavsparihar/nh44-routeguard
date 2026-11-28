import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { TERMS_VERSION } from "@/src/shared/consent";
import { isolate } from "@/src/shared/format";

// The terms of use in three languages (decision 29 Nov 2026): what RouteGuard
// is and isn't, what users must not do with it, how the app limits misuse,
// and the limits on the team's responsibility. Every new account agrees to
// this version at onboarding (src/ui/me/MeScreen.tsx), and the database keeps
// which version and when (20261129010000_terms_acceptance.sql).

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("terms");
  return { title: t("title") };
}

const YOURS = ["yoursDecide", "yoursDrive", "yoursTruth", "yoursAccount"] as const;
const MISUSE = [
  "misuseFalse",
  "misuseHarm",
  "misuseTrack",
  "misuseImpersonate",
  "misusePeople",
  "misuseBreak",
] as const;
const LIMITS = ["limitsApproval", "limitsLocation", "limitsReports", "limitsAudit"] as const;

// Same public contact as the privacy notice: a GitHub issue, so no team
// member's personal email is published.
const CONTACT_URL = "https://github.com/aryavsparihar/nh44-routeguard/issues";

export default async function TermsPage() {
  const t = await getTranslations("terms");
  const privacy = await getTranslations("privacy");
  return (
    <article className="flex flex-col gap-3 [&_h2]:mt-3 [&_h2]:text-xl [&_h2]:font-semibold">
      <h1 className="text-2xl font-bold">{t("title")}</h1>
      <p className="text-sm text-secondary">{t("version", { version: isolate(TERMS_VERSION) })}</p>
      <p>{t("intro")}</p>

      <h2>{t("whatTitle")}</h2>
      <p>{t("what")}</p>

      <h2>{t("yoursTitle")}</h2>
      <ul className="list-disc ps-5">
        {YOURS.map((key) => (
          <li key={key}>{t(key)}</li>
        ))}
      </ul>

      <h2>{t("misuseTitle")}</h2>
      <ul className="list-disc ps-5">
        {MISUSE.map((key) => (
          <li key={key}>{t(key)}</li>
        ))}
      </ul>

      <h2>{t("limitsTitle")}</h2>
      <p>{t("limits")}</p>
      <ul className="list-disc ps-5">
        {LIMITS.map((key) => (
          <li key={key}>{t(key)}</li>
        ))}
      </ul>

      <h2>{t("actionTitle")}</h2>
      <p>{t("action")}</p>

      <h2>{t("liabilityTitle")}</h2>
      <p>{t("liability")}</p>

      <h2>{t("changesTitle")}</h2>
      <p>{t("changes")}</p>

      <h2>{t("contactTitle")}</h2>
      <p>
        {t("contact")}{" "}
        <a href={CONTACT_URL} target="_blank" rel="noopener noreferrer" className="underline">
          <bdi>github.com/aryavsparihar/nh44-routeguard/issues</bdi>
        </a>
      </p>

      <p className="font-bold">{privacy("emergency")}</p>
    </article>
  );
}
