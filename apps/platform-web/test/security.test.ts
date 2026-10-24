import { describe, expect, test } from "bun:test";
import {
  PRODUCTION_CONTENT_SECURITY_POLICY,
  PRODUCTION_META_CONTENT_SECURITY_POLICY
} from "../src/platform/security-policy";

describe("Trusted Types security policy", () => {
  test("allows only the fixed Vue and offline-worker policies", () => {
    expect(PRODUCTION_CONTENT_SECURITY_POLICY).toContain(
      "require-trusted-types-for 'script'"
    );
    expect(PRODUCTION_CONTENT_SECURITY_POLICY).toContain(
      "trusted-types vue meshwork-offline-worker"
    );
    expect(PRODUCTION_CONTENT_SECURITY_POLICY).not.toContain(
      "trusted-types default"
    );
    expect(PRODUCTION_CONTENT_SECURITY_POLICY).not.toContain("trusted-types *");
    expect(PRODUCTION_CONTENT_SECURITY_POLICY).toContain("worker-src 'self'");
    expect(PRODUCTION_CONTENT_SECURITY_POLICY).not.toContain("worker-src *");
  });
});

describe("HTML security policy", () => {
  test("keeps browser-ignored directives out of meta and in headers", () => {
    expect(PRODUCTION_META_CONTENT_SECURITY_POLICY).not.toContain(
      "frame-ancestors"
    );
    expect(PRODUCTION_META_CONTENT_SECURITY_POLICY).toContain(
      "default-src 'self'"
    );
    expect(PRODUCTION_META_CONTENT_SECURITY_POLICY).toContain(
      "require-trusted-types-for 'script'"
    );
    expect(PRODUCTION_META_CONTENT_SECURITY_POLICY).toContain(
      "trusted-types vue meshwork-offline-worker"
    );
    expect(PRODUCTION_CONTENT_SECURITY_POLICY).toContain(
      "frame-ancestors 'none'"
    );
  });
});
