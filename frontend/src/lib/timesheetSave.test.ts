import i18next from "i18next";
import { afterEach, describe, expect, it } from "vitest";

import en from "../../public/locales/en/timesheet.json";
import fr from "../../public/locales/fr/timesheet.json";
import zh from "../../public/locales/zh-CN/timesheet.json";
import { applySaveResult, lockedRefusalMessage } from "@/lib/timesheetSave";
import type { TimeEntry, TimeEntryUpsertResult } from "@/types/timesheet";

function stored(hours: string, isLocked: boolean): TimeEntry {
  return {
    id: "e",
    service_line_id: "l",
    service_line_name: "Line",
    project_id: "p",
    project_name: "Project",
    date: "2026-10-01",
    hours,
    is_locked: isLocked,
  };
}

function result(over: Partial<TimeEntryUpsertResult>): TimeEntryUpsertResult {
  return {
    service_line_id: "l",
    date: "2026-10-01",
    ok: false,
    entry: null,
    error: null,
    ...over,
  };
}

// The grid as it is when a save is answered: it already holds what was typed.
const typed = { c: { hours: "3", is_locked: false } };

describe("applySaveResult", () => {
  it("shows the saved value on success", () => {
    const saved = result({ ok: true, entry: stored("3.00", false) });
    expect(applySaveResult(typed, "c", saved, "8")).toEqual({
      c: { hours: "3", is_locked: false },
    });
  });

  it("empties the cell after a successful delete", () => {
    expect(applySaveResult(typed, "c", result({ ok: true }), "8")).toEqual({});
  });

  it("shows what is stored, locked, when the day is locked", () => {
    // Corrected to 6 before being locked: not what this screen had on focus.
    const refused = result({ error: "locked", entry: stored("6.00", true) });
    expect(applySaveResult(typed, "c", refused, "8")).toEqual({
      c: { hours: "6", is_locked: true },
    });
  });

  it("leaves a locked day without hours empty, like any other", () => {
    const refused = result({ error: "locked", entry: stored("0.00", true) });
    expect(applySaveResult(typed, "c", refused, "")).toEqual({
      c: { hours: "", is_locked: true },
    });
  });

  it.each([
    ["a rejection", result({ error: "not_eligible" })],
    ["a failed request", null],
  ])("puts back the value from before the edit after %s", (_name, outcome) => {
    expect(applySaveResult(typed, "c", outcome, "8")).toEqual({
      c: { hours: "8", is_locked: false },
    });
    expect(applySaveResult(typed, "c", outcome, "")).toEqual({});
  });
});

describe("lockedRefusalMessage", () => {
  const refused = result({ error: "locked", entry: stored("7.50", true) });

  async function translator(lng: string) {
    const instance = i18next.createInstance();
    await instance.init({
      lng,
      resources: { en: { t: en }, fr: { t: fr }, "zh-CN": { t: zh } },
      defaultNS: "t",
      keySeparator: false,
      nsSeparator: false,
      interpolation: { escapeValue: false },
    });
    return (key: string, values: Record<string, string>) => instance.t(key, values);
  }

  afterEach(async () => {
    await i18next.changeLanguage("en");
  });

  it.each([
    ["en", "Thu, Oct 1 is locked", "Your change was not saved. It stays at 7.5h."],
    ["fr", "Jour verrouillé : jeu. 1 oct.", "La valeur reste 7,5 h."],
    ["zh-CN", "10月1日周四 已锁定", "仍为 7.5 小时"],
  ])("names the day and the stored hours in %s", async (lng, title, description) => {
    // The date and the decimal mark follow the app's language, not the translator's.
    await i18next.changeLanguage(lng);

    const message = lockedRefusalMessage(await translator(lng), refused);

    expect(message.title).toBe(title);
    expect(message.description).toContain(description);
  });

  it("names the consultant on Reporting", async () => {
    const message = lockedRefusalMessage(await translator("en"), refused, "Aisha O'Neil");

    expect(message.title).toBe("Aisha O'Neil, Thu, Oct 1 is locked");
  });
});
