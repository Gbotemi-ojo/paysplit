export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const API_BASE = import.meta.env.VITE_API_URL ?? "";

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { skipRefreshRetry?: boolean } = {},
): Promise<T> {
  const { skipRefreshRetry, ...init } = options;
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
    credentials: "include",
  });

  if (res.status === 401 && !skipRefreshRetry && !path.includes("/auth/")) {
    const refreshRes = await fetch(`${API_BASE}/api/v1/auth/refresh`, {
      method: "POST",
      credentials: "include",
    });
    if (refreshRes.ok) {
      return apiFetch<T>(path, { ...options, skipRefreshRetry: true });
    }
  }

  const data = (await res.json().catch(() => ({}))) as {
    error?: { code?: string; message?: string; details?: unknown };
  };

  if (!res.ok) {
    throw new ApiError(
      res.status,
      data.error?.code ?? "REQUEST_FAILED",
      data.error?.message ?? `Request failed (${res.status})`,
      data.error?.details,
    );
  }

  return data as T;
}
