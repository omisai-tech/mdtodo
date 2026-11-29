import type { ErrorBody } from "../../shared/models";
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export async function request<T>(
  path: string,
  options?: RequestInit,
): Promise<T> {
  const response = await fetch(path, {
    ...options,
    credentials: "same-origin",
    cache: "no-store",
  });
  if (!response.ok) {
    let error: ErrorBody;
    try {
      error = (await response.json()) as ErrorBody;
    } catch {
      throw new ApiError(
        response.status,
        "HTTP_ERROR",
        `Server returned HTTP ${response.status}.`,
      );
    }
    throw new ApiError(response.status, error.error.code, error.error.message);
  }
  return response.json() as Promise<T>;
}
