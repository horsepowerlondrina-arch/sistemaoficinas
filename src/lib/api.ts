export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly path: string) { super(message); this.name = "ApiError"; }
}
export const isSessionEndingError = (error: unknown) => error instanceof ApiError &&
  (error.status === 401 || (error.path === "/session" && error.status === 403 &&
    error.message === "O acesso operacional desta oficina está indisponível."));

export async function api<T = any>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(`/api${path}`, {
    credentials: "same-origin",
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw new Error(
      "O servidor está temporariamente indisponível. Tente novamente em instantes.",
    );
  const result = await response.json();
  if (!response.ok)
    throw new ApiError(result.error || "Não foi possível concluir.", response.status, path);
  return result;
}
export const send = (path: string, data: unknown, method = "POST") =>
  api(path, { method, body: JSON.stringify(data) });
