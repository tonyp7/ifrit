import { describe, expect, it, vi } from "vitest";

import { downloadBlob, isIos, type DownloadEnvironment } from "@/lib/download";

const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
const MAC_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15";
const WINDOWS_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0";
const ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/130.0.0.0 Mobile";

function fakeEnv(overrides: Partial<DownloadEnvironment> = {}) {
  const saved: { blob: Blob; filename: string }[] = [];
  const shared: File[][] = [];
  const env: DownloadEnvironment = {
    userAgent: IPHONE_UA,
    platform: "iPhone",
    maxTouchPoints: 5,
    canShare: () => true,
    share: async ({ files }) => {
      shared.push(files);
    },
    saveDirectly: (blob, filename) => saved.push({ blob, filename }),
    ...overrides,
  };
  return { env, saved, shared };
}

const pdf = new Blob(["%PDF"], { type: "application/pdf" });

describe("isIos", () => {
  it("recognises an iPhone and an iPod", () => {
    expect(isIos({ userAgent: IPHONE_UA, platform: "iPhone", maxTouchPoints: 5 })).toBe(true);
    expect(isIos({ userAgent: "iPod touch", platform: "iPod", maxTouchPoints: 5 })).toBe(true);
  });

  it("recognises an iPad that identifies itself as a Mac", () => {
    expect(isIos({ userAgent: MAC_UA, platform: "MacIntel", maxTouchPoints: 5 })).toBe(true);
  });

  it("does not take a real Mac, Windows or Android for iOS", () => {
    expect(isIos({ userAgent: MAC_UA, platform: "MacIntel", maxTouchPoints: 0 })).toBe(false);
    expect(isIos({ userAgent: WINDOWS_UA, platform: "Win32", maxTouchPoints: 0 })).toBe(false);
    expect(isIos({ userAgent: ANDROID_UA, platform: "Linux armv8l", maxTouchPoints: 5 })).toBe(
      false,
    );
  });
});

describe("downloadBlob", () => {
  it("shares the file under the given name on an iPhone", async () => {
    const { env, saved, shared } = fakeEnv();
    await downloadBlob(pdf, "august-2026_jane-doe.pdf", env);
    expect(shared).toHaveLength(1);
    expect(shared[0][0].name).toBe("august-2026_jane-doe.pdf");
    expect(shared[0][0].type).toBe("application/pdf");
    expect(saved).toEqual([]);
  });

  it("shares on an iPad that reports a Mac user agent", async () => {
    const { env, saved, shared } = fakeEnv({
      userAgent: MAC_UA,
      platform: "MacIntel",
      maxTouchPoints: 5,
    });
    await downloadBlob(pdf, "report.pdf", env);
    expect(shared).toHaveLength(1);
    expect(saved).toEqual([]);
  });

  it.each([
    ["a Mac", MAC_UA, "MacIntel", 0],
    ["Windows", WINDOWS_UA, "Win32", 0],
    ["Android", ANDROID_UA, "Linux armv8l", 5],
  ])("saves directly on %s without sharing", async (_name, userAgent, platform, touch) => {
    const share = vi.fn();
    const { env, saved } = fakeEnv({ userAgent, platform, maxTouchPoints: touch, share });
    await downloadBlob(pdf, "report.pdf", env);
    expect(share).not.toHaveBeenCalled();
    expect(saved).toEqual([{ blob: pdf, filename: "report.pdf" }]);
  });

  it("saves directly when the device cannot share the file", async () => {
    const share = vi.fn();
    const { env, saved } = fakeEnv({ canShare: () => false, share });
    await downloadBlob(pdf, "report.pdf", env);
    expect(share).not.toHaveBeenCalled();
    expect(saved).toHaveLength(1);
  });

  it("saves directly when the browser has no share support", async () => {
    const { env, saved } = fakeEnv({ canShare: undefined, share: undefined });
    await downloadBlob(pdf, "report.pdf", env);
    expect(saved).toHaveLength(1);
  });

  it("does nothing more when the share sheet is dismissed", async () => {
    const { env, saved } = fakeEnv({
      share: async () => {
        throw new DOMException("dismissed", "AbortError");
      },
    });
    await downloadBlob(pdf, "report.pdf", env);
    expect(saved).toEqual([]);
  });

  it("falls back to saving when the browser refuses the share sheet", async () => {
    const { env, saved } = fakeEnv({
      share: async () => {
        throw new DOMException("no gesture", "NotAllowedError");
      },
    });
    await downloadBlob(pdf, "report.pdf", env);
    expect(saved).toEqual([{ blob: pdf, filename: "report.pdf" }]);
  });

  it("falls back to saving on any other share failure", async () => {
    const { env, saved } = fakeEnv({
      share: async () => {
        throw new Error("boom");
      },
    });
    await downloadBlob(pdf, "report.pdf", env);
    expect(saved).toHaveLength(1);
  });
});
