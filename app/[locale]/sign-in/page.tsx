import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { EmailCodeSignIn } from "@/src/ui/auth/EmailCodeSignIn";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth");
  return { title: t("heading"), robots: { index: false } };
}

// Our own sign-in page (proxy.ts sends signed-out visitors here). Clerk's
// browser library comes from the layout.
export default async function SignInPage() {
  const t = await getTranslations("auth");
  return (
    <section className="flex flex-col gap-3">
      <h1 className="text-2xl font-bold">{t("heading")}</h1>
      <p>{t("intro")}</p>
      <EmailCodeSignIn />
      <p className="text-sm text-secondary">
        {t("privacyNote")}{" "}
        <Link href="/terms" className="underline">
          {t("termsLink")}
        </Link>
        {" · "}
        <Link href="/privacy" className="underline">
          {t("privacyLink")}
        </Link>
      </p>
    </section>
  );
}
