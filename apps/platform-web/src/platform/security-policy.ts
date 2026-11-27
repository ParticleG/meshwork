export const PRODUCTION_CONTENT_SECURITY_POLICY =
  "default-src 'self'; base-uri 'none'; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; font-src 'self'; media-src 'none'; connect-src 'self' https: http://127.0.0.1:* http://localhost:*; worker-src 'self'; manifest-src 'self'; require-trusted-types-for 'script'; trusted-types vue meshwork-offline-worker meshwork-guest-worker";

// Served on the runtime worker script, never on a document. Packages have no
// browser realm; only the trusted worker compiles WebAssembly.
export const GUEST_WORKER_POLICY =
  "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'";

export const PRODUCTION_META_CONTENT_SECURITY_POLICY =
  PRODUCTION_CONTENT_SECURITY_POLICY.split("; ")
    .filter(directive => !directive.startsWith("frame-ancestors "))
    .join("; ");

export const PRODUCTION_SECURITY_HEADERS = Object.freeze({
  "Content-Security-Policy": PRODUCTION_CONTENT_SECURITY_POLICY,
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Permissions-Policy":
    "camera=(), microphone=(), geolocation=(), payment=(), usb=()"
} as const);

export type ProductionSecurityHeaderName =
  keyof typeof PRODUCTION_SECURITY_HEADERS;

export function applyProductionSecurityHeaders(headers: Headers): Headers {
  for (const [name, value] of Object.entries(PRODUCTION_SECURITY_HEADERS)) {
    headers.set(name, value);
  }
  return headers;
}
