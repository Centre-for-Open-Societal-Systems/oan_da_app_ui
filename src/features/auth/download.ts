import { ApiError, currentCsrfToken } from "@/lib/api";
import { downloadBlob } from "@/lib/download";
import { useAuthStore } from "@/store/useAuthStore";
import { getAccessToken } from "./session";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** The filename from a Content-Disposition header, else `fallback`. */
export const filenameOf = (disposition: string | null, fallback: string) => {
  const m = disposition?.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  return m ? decodeURIComponent(m[1]) : fallback;
};

/**
 * A file a DA Services route sends as raw bytes (not the JSON envelope), with its name from Content-Disposition.
 * `path` is the DA Services path ("/da-services/…"). An error answer comes back as JSON and is thrown with its message.
 */
export async function fetchAuthFile(path: string, fallbackName: string, accept = "*/*"): Promise<{ blob: Blob; name: string }> {
  const headers: Record<string, string> = { Accept: `${accept}, application/json` };
  // An IAM session's credentials are its cookies (the /v1 proxy adds the Bearer); other sessions send their token.
  if (useAuthStore.getState().tokens?.provider !== "iam") {
    const token = await getAccessToken();
    if (!token) throw new ApiError("Your session has ended. Please sign in again.", 401);
    headers.Authorization = `Bearer ${token}`;
  }
  const csrf = currentCsrfToken();
  if (csrf) headers["X-CSRF-Token"] = csrf;

  let res: Response;
  try {
    res = await fetch(`/v1${path}`, { headers });
  } catch {
    throw new ApiError("Could not reach the server. Check your connection and try again.", 0);
  }
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    const text = (key: string) => (data && typeof data === "object" && typeof data[key] === "string" ? (data[key] as string) : undefined);
    throw new ApiError(text("message") ?? `Could not get the file (${res.status}).`, res.status, undefined, text("code"));
  }
  // A route that does not know the file option answers with its JSON list (or a gateway with an HTML page). Saving that
  // under the file's name gives a file Excel cannot open, so it is refused here.
  const type = (res.headers.get("Content-Type") ?? "").toLowerCase();
  if (accept !== "*/*" && (type.includes("application/json") || type.includes("text/html"))) {
    throw new ApiError("The server did not send the file.", 415);
  }
  return { blob: await res.blob(), name: filenameOf(res.headers.get("Content-Disposition"), fallbackName) };
}

/** Saves such a file, e.g. an XLSX export. */
export async function downloadAuthFile(path: string, fallbackName: string, accept = XLSX): Promise<void> {
  const { blob, name } = await fetchAuthFile(path, fallbackName, accept);
  downloadBlob(blob, name);
}

/**
 * Opens such a file in `tab`, a window the caller opened during the click (so the browser does not block it); saves it
 * when there is no tab. The tab is closed when the file cannot be read.
 */
export async function openAuthFile(path: string, fallbackName: string, tab: Window | null): Promise<void> {
  let file: { blob: Blob; name: string };
  try {
    file = await fetchAuthFile(path, fallbackName);
  } catch (err) {
    tab?.close();
    throw err;
  }
  if (!tab) {
    downloadBlob(file.blob, file.name);
    return;
  }
  const url = URL.createObjectURL(file.blob);
  tab.location.href = url;
  // The tab has loaded the bytes long before this; freeing the URL earlier would blank a slow PDF viewer.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
