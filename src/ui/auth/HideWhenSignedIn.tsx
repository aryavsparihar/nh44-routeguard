"use client";

import type { ReactNode } from "react";
import { useSignedIn } from "./useSignedIn";

// Shows its children to signed-out visitors only (for "create an account"
// prompts on cached pages). While Clerk is still loading, they stay.
export function HideWhenSignedIn({ children }: { children: ReactNode }) {
  return useSignedIn() === true ? null : children;
}
