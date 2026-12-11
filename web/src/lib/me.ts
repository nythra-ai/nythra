"use client";

import { useEffect, useState } from "react";
import type { MeResponse } from "@nythra/shared";
import { apiGet } from "./api";

let pending: Promise<boolean> | null = null;

/** Whether someone is signed in (null while checking). One /me request per page load. */
export function useSignedIn(): boolean | null {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  useEffect(() => {
    pending ??= apiGet<MeResponse>("/me").then((result) => (result.ok ? Boolean(result.data.user) : false));
    let live = true;
    void pending.then((value) => live && setSignedIn(value));
    return () => {
      live = false;
    };
  }, []);
  return signedIn;
}
