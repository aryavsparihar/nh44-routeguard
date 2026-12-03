"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { useSignedIn } from "./auth/useSignedIn";
import { readTcuHint, saveTcuHint } from "./role-hint";
import { SignInLink } from "./SignInLink";

function subscribe(onChange: () => void) {
  window.addEventListener("rg:role", onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener("rg:role", onChange);
    window.removeEventListener("storage", onChange);
  };
}

// The header's "TCU desk" button, shown on every page once /me has seen an
// approved TCU account on this phone (src/ui/role-hint.ts), and only while
// that person is still signed in. A session that ended without the "Sign
// out" button (it expired, or someone signed out in another tab) clears the
// hint here. Hidden in the server-rendered page, which is the same for
// everyone.
export function TcuLink() {
  const t = useTranslations("header");
  const hint = useSyncExternalStore(subscribe, () => readTcuHint(), () => false);
  const signedIn = useSignedIn();

  useEffect(() => {
    if (signedIn === false && hint) saveTcuHint(false);
  }, [signedIn, hint]);

  if (!hint || signedIn !== true) return null;
  return (
    <SignInLink href="/admin" className="flex min-h-12 items-center rounded-md border border-border-strong px-2 text-sm font-bold">
      {t("tcu")}
    </SignInLink>
  );
}
