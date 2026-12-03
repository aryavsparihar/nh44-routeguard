"use client";

import { useAuth } from "@clerk/nextjs";

// Is someone signed in on this phone? true or false once Clerk's browser
// library has loaded, null until then (and on a build without Clerk keys).
// Pages are cached and the same for everyone, so anything that depends on
// the sign-in (the TCU desk button, the "create an account" card) asks
// here in the browser. The server still checks every request.
export function useSignedIn(): boolean | null {
  const { isLoaded, isSignedIn } = useAuth();
  return isLoaded ? Boolean(isSignedIn) : null;
}
