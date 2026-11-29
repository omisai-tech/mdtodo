import { AppError } from "../shared/errors";

export const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'";
export const securityHeaders = {
  "Content-Security-Policy": CSP,
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};
export function validateRequest(
  req: Request,
  origin: string,
  token: string,
  readonly: boolean,
): void {
  const expected = new URL(origin);
  // Host is required, including the configured port. Only the printed IPv4
  // loopback URL is accepted; localhost aliases do not expand the trust boundary.
  if (
    req.headers.get("host") !== expected.host ||
    new URL(req.url).host !== expected.host
  )
    throw new AppError(
      403,
      "INVALID_HOST",
      "Use the loopback URL printed by mdtodo.",
    );
  const requestOrigin = req.headers.get("origin");
  if (requestOrigin && requestOrigin !== expected.origin)
    throw new AppError(
      403,
      "INVALID_ORIGIN",
      "Cross-origin requests are not allowed.",
    );
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none")
    throw new AppError(
      403,
      "CROSS_SITE",
      "Cross-site requests are not allowed.",
    );
  if (req.method !== "GET" && req.method !== "HEAD") {
    if (readonly)
      throw new AppError(403, "READ_ONLY", "This workspace is read-only.");
    if (requestOrigin !== expected.origin)
      throw new AppError(
        403,
        "INVALID_ORIGIN",
        "Write requests require the server's exact Origin.",
      );
    if (req.headers.get("x-mdtodo-csrf") !== token)
      throw new AppError(
        403,
        "CSRF",
        "Missing or invalid session token. Reload the page.",
      );
    if (
      req.headers.get("content-type")?.split(";")[0]?.trim() !==
      "application/json"
    )
      throw new AppError(415, "CONTENT_TYPE", "Use application/json.");
  }
}
