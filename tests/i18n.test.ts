import { describe, expect, it } from "vitest";
import { getLocale, resolveLocale, setLocale, t } from "../src/i18n";

describe("Internationalization (i18n)", () => {
  it("resolves locale tags and falls back to en-US", () => {
    expect(resolveLocale("en-US")).toBe("en-US");
    expect(resolveLocale("en_us")).toBe("en-US");
    expect(resolveLocale("en")).toBe("en-US");
    expect(resolveLocale("fr-FR")).toBe("en-US");
    expect(resolveLocale(undefined)).toBe("en-US");
  });

  it("translates keys and interpolates parameters in en-US", () => {
    setLocale("en-US");
    expect(getLocale()).toBe("en-US");
    expect(t("plugin.name")).toBe("R2 Post-Quantum Sync");
    expect(
      t("notice.syncCompleted", { uploaded: 3, downloaded: 2, deleted: 1 })
    ).toBe("Sync complete: 3 uploaded, 2 downloaded, 1 deleted.");
  });
});
