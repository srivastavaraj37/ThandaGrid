import type { Instrumentation } from "next";

/** Every error a page or route did not catch: the team hears about it before a visitor has to tell us. */
export const onRequestError: Instrumentation.onRequestError = async (err, _request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { alertTeam } = await import("./lib/server/alert");
  await alertTeam(context.routePath, err instanceof Error ? err.name : "error");
};
