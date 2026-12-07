import { describe, expect, it } from "vitest";

import { isInvalidLocalIdentity } from "@/lib/loginIdentity";

describe("isInvalidLocalIdentity", () => {
  it.each(["a@b.co", "admin@localhost", "josé@exämple.com", "用户@例子.公司", "  Bob@X.com "])(
    "accepts %s",
    (identity) => {
      expect(isInvalidLocalIdentity(identity, false)).toBe(false);
    },
  );

  it.each([
    "john.doe",
    "@b.co",
    "a@",
    "a b@c.com",
    "John <a@b.co>",
    "a@@b.co",
    "a@b..co",
    "a@b.",
  ])("rejects %s", (identity) => {
    expect(isInvalidLocalIdentity(identity, false)).toBe(true);
  });

  it("leaves an SSO identity alone", () => {
    expect(isInvalidLocalIdentity("john.doe", true)).toBe(false);
  });
});
