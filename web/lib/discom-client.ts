// Calls to the DISCOM routes from the browser. A session that has ended goes back to the sign-in page.
export type Answer<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

export async function discomCall<T>(path: string, body?: object, signal?: AbortSignal): Promise<Answer<T>> {
  try {
    const res = await fetch(`/api/discom/${path}`, {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      signal,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && data.error === "signed-out") window.location.assign("/discom/login");
    return res.ok ? { ok: true, data } : { ok: false, status: res.status, error: String(data.error ?? "") };
  } catch {
    return { ok: false, status: 0, error: "" };
  }
}
