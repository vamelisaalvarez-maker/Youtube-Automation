import { PermanentError } from "./errors";

export class HttpError extends Error {
  constructor(readonly status: number, readonly body: string, service: string) {
    super(`${service} answered ${status}: ${summarize(body)}`);
  }
}
function summarize(body: string) {
  try {
    const j = JSON.parse(body);
    return String(j.error?.message ?? j.error_description ?? j.detail?.message ?? j.detail ?? j.message ?? body).slice(0, 300);
  } catch {
    return body.slice(0, 300);
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type HttpOptions = RequestInit & { service: string; timeoutMs?: number; retries?: number; okStatuses?: number[] };

/** fetch with a timeout, and backoff on network errors, 429 and 5xx. Retries only idempotent calls unless told otherwise. */
export async function http(url: string, { service, timeoutMs = 30_000, retries, okStatuses = [], ...init }: HttpOptions): Promise<Response> {
  const attempts = (retries ?? (!init.method || init.method === "GET" ? 3 : 0)) + 1;
  for (let i = 1; ; i++) {
    let wait = Math.min(500 * 2 ** (i - 1), 8000) * (0.75 + Math.random() / 2);
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if (res.ok || okStatuses.includes(res.status)) return res;
      const body = await res.text();
      if (res.status === 401 || (res.status === 403 && !/rateLimitExceeded|backendError/.test(body))) {
        throw new PermanentError(new HttpError(res.status, body, service).message, { cause: new HttpError(res.status, body, service) });
      }
      const retryable = res.status === 429 || res.status === 403 || res.status >= 500;
      if (!retryable || i >= attempts) throw new HttpError(res.status, body, service);
      const after = Number(res.headers.get("retry-after"));
      if (after > 0) wait = Math.min(after * 1000, 30_000);
    } catch (e) {
      if (e instanceof HttpError || e instanceof PermanentError) throw e;
      if (i >= attempts) throw new Error(`${service} could not be reached: ${e instanceof Error ? e.message : e}`, { cause: e });
    }
    await sleep(wait);
  }
}
export const httpJson = async <T>(url: string, o: HttpOptions) => (await (await http(url, o)).json()) as T;
