// Delivers an already-fetched Blob to the user's device: used by the Reporting
// screen's export (see api/timeEntries.ts's exportTimesheetReport), invoice PDFs,
// the invoice template and project documents. Fetch + Blob, not a direct
// <a href>/window.location navigation, so a failed request can surface through this
// app's normal ApiError -> toast.error() convention instead of the browser replacing
// the whole app with a raw error response.

/** What the browser offers for delivering a file. Injected so the iOS gate and the
 * fallbacks can be tested without a browser. */
export interface DownloadEnvironment {
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
  /** Whether the device can share these files; absent on browsers without file sharing. */
  canShare?: (data: { files: File[] }) => boolean;
  /** Opens the system share sheet; absent on browsers without the Web Share API. */
  share?: (data: { files: File[] }) => Promise<void>;
  /** Saves the file directly, as a desktop browser does. */
  saveDirectly: (blob: Blob, filename: string) => void;
}

function saveWithAnchor(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// Read when a download starts, not when the module loads, so nothing touches `navigator`
// before it is needed.
export function browserEnvironment(): DownloadEnvironment {
  return {
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
    canShare: navigator.canShare?.bind(navigator),
    share: navigator.share?.bind(navigator),
    saveDirectly: saveWithAnchor,
  };
}

/**
 * iPhone, iPod and iPad. Since iPadOS 13 an iPad identifies itself as a Mac, so it is told
 * apart by its touch screen: a real Mac reports no touch points. Every browser on iOS runs
 * on WebKit, so this covers Chrome and Firefox there too.
 */
export function isIos(
  env: Pick<DownloadEnvironment, "userAgent" | "platform" | "maxTouchPoints">,
) {
  return (
    /iPhone|iPad|iPod/.test(env.userAgent) ||
    (env.platform === "MacIntel" && env.maxTouchPoints > 1)
  );
}

/**
 * On iOS the file goes to the share sheet under its own name: saving it through a hidden
 * `<a download>` makes Safari preview a PDF and name it after the blob URL (a random uuid),
 * ignoring the name the server chose. Everywhere else the file is saved directly.
 *
 * The share sheet is skipped, not failed, when it cannot be used: the file is fetched before
 * this runs, and iOS may refuse the sheet once the tap that started the fetch is no longer
 * fresh. A file under a generated name beats no file, so any failure except the user
 * dismissing the sheet falls back to saving directly.
 */
export async function downloadBlob(
  blob: Blob,
  filename: string,
  env: DownloadEnvironment = browserEnvironment(),
): Promise<void> {
  if (isIos(env) && env.share) {
    const file = new File([blob], filename, { type: blob.type });
    if (env.canShare?.({ files: [file] })) {
      try {
        await env.share({ files: [file] });
        return;
      } catch (err) {
        // Dismissing the sheet is the user's answer, not a failure.
        if (err instanceof DOMException && err.name === "AbortError") return;
      }
    }
  }
  env.saveDirectly(blob, filename);
}
