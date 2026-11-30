import {
  GUEST_WORKER_POLICY,
  PRODUCTION_CONTENT_SECURITY_POLICY,
  PRODUCTION_SECURITY_HEADERS
} from "./apps/platform-web/src/platform/security-policy";

const { "Content-Security-Policy": _documentPolicy, ...sharedHeaders } =
  PRODUCTION_SECURITY_HEADERS;

const documentHeaders = [
  {
    key: "Content-Security-Policy",
    value: PRODUCTION_CONTENT_SECURITY_POLICY
  }
];

export const config = {
  framework: null,
  installCommand: "bun install --frozen-lockfile",
  buildCommand: "bun run build",
  outputDirectory: "apps/platform-web/dist/spa",
  git: { deploymentEnabled: { release: false } },
  headers: [
    {
      source: "/(.*)",
      headers: Object.entries(sharedHeaders).map(([key, value]) => ({
        key,
        value
      }))
    },
    { source: "/", headers: documentHeaders },
    { source: "/index.html", headers: documentHeaders },
    {
      source: "/assets/guest-worker-:hash([a-zA-Z0-9_-]+)\\.js",
      headers: [{ key: "Content-Security-Policy", value: GUEST_WORKER_POLICY }]
    },
    {
      source: "/sw.js",
      headers: [
        ...documentHeaders,
        { key: "Cache-Control", value: "no-cache, must-revalidate" },
        { key: "Service-Worker-Allowed", value: "/" }
      ]
    }
  ]
};
