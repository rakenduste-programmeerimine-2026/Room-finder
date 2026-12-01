/**
 * The real `Semester` adapter (#20): GET /api/semester. Written by the backend
 * role with the user's permission (#20 Decisions: "Yes, write and plug in
 * (Recommended)"). The answer is not personal, so no session is needed.
 */
import type { UtcInstant } from "@/app/_lib/time/tallinn";
import type { Semester } from "./ports";

export function createSemesterAdapter(send: typeof fetch = (...args) => fetch(...args)): Semester {
  return {
    async nextStart() {
      const response = await send("/api/semester");
      const body = (await response.json().catch(() => null)) as { nextStart?: UtcInstant; error?: unknown } | null;
      if (!response.ok || typeof body?.nextStart !== "string") {
        throw new Error(typeof body?.error === "string" ? body.error : "Järgmise poolaasta algust ei õnnestunud laadida.");
      }
      return body.nextStart;
    },
  };
}
