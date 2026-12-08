import { useCallback, useEffect, useState } from "react";

// Settings live on the device only (localStorage), per the request:
// font size, display mode, and background image are restored on next open.

export type ThemeMode = "ライト" | "ダーク" | "端末に合わせる";

export type BackgroundSetting =
  | { kind: "none" }
  | { kind: "preset"; id: string }
  | { kind: "upload"; dataUrl: string };

export interface ChartColorSet {
  id: string;
  name: string;
  // Light-mode ramp: line = the family's 500 step (a bright mid blue,
  // never the heavy 900-class shades), bars = the 300 step, goal = the
  // 200 step — line mid, bars pale, goal palest, in one hue.
  lineLight: string;
  barLight: string;
  goalLight: string;
  // Dark-mode ramp: unchanged from the per-series presets this set
  // selection replaces — the dark pairing was rated good as-is.
  lineDark: string;
  barDark: string;
  goalDark: string;
}

// Chart colors are chosen as a set (配色セット): one tap switches the
// weight line, the calorie bars, and the goal tone together. Sets
// follow the Digital Agency's dashboard design guidebook
// (ダッシュボードデザインの実践ガイドブック, 4.3 カラーパレット): for the
// key color Blue, chart series are picked from the DADS palette
// families Blue / Light Blue / Cyan / Green / Lime and their lightness
// steps. Every value below is an exact DADS primitive token (design
// tokens 2.1.0). In light mode each set is a single-hue ramp of
// 500 (line) / 300 (bars) / 200 (goal): the previous light default —
// Blue 900 for the line — read as dark and heavy on the white surface.
// The pale bars stay legible because every period's value is printed
// next to the chart (breakdown rows and today's total), per the
// guidebook's rule that a color area under 3:1 contrast is paired with
// a nearby numeric value. Dark-mode values are exactly the ones the
// former per-series presets used, so dark rendering does not change.
// The goal line itself is drawn in the neutral text color so it stays
// visible where it crosses the bars; goalLight / goalDark carry the
// set's palest step for the --chart-calorie-goal token.
export const CHART_COLOR_SETS: ChartColorSet[] = [
  { id: "blue", name: "ブルー", lineLight: "#4979f5", barLight: "#9db7f9", goalLight: "#c5d7fb", lineDark: "#4979f5", barDark: "#7096f8", goalDark: "#c5d7fb" },
  { id: "lightblue", name: "ライトブルー", lineLight: "#39abff", barLight: "#97d3ff", goalLight: "#c0e4ff", lineDark: "#57b8ff", barDark: "#97d3ff", goalDark: "#c0e4ff" },
  { id: "cyan", name: "シアン", lineLight: "#01b7d6", barLight: "#79e2f2", goalLight: "#99f2ff", lineDark: "#2bc8e4", barDark: "#79e2f2", goalDark: "#99f2ff" },
  { id: "green", name: "グリーン", lineLight: "#2cac6e", barLight: "#71c598", goalLight: "#9bd4b5", lineDark: "#51b883", barDark: "#71c598", goalDark: "#9bd4b5" },
  { id: "lime", name: "ライム", lineLight: "#8cc80c", barLight: "#ade830", goalLight: "#c0f354", lineDark: "#9ddd15", barDark: "#ade830", goalDark: "#c0f354" },
];

export function chartColorSet(id: string): ChartColorSet {
  return CHART_COLOR_SETS.find((s) => s.id === id) ?? (CHART_COLOR_SETS[0] as ChartColorSet);
}

/** Map a former per-series preset id (blue900, cyan700, …) to the
    color set of the same hue family, for settings migration. */
function setIdForLegacyPreset(presetId: unknown): string | null {
  if (typeof presetId !== "string") return null;
  if (presetId.startsWith("lightblue")) return "lightblue";
  if (presetId.startsWith("blue")) return "blue";
  if (presetId.startsWith("cyan")) return "cyan";
  if (presetId.startsWith("green")) return "green";
  if (presetId.startsWith("lime")) return "lime";
  return null;
}

export interface Settings {
  fontSizePercent: number; // 50–150, default 80
  themeMode: ThemeMode;
  background: BackgroundSetting;
  colorSetId: string;
}

export const DEFAULT_SETTINGS: Settings = {
  fontSizePercent: 80,
  themeMode: "端末に合わせる",
  background: { kind: "none" },
  colorSetId: "blue",
};

// The storage key is deliberately environment-independent: it names
// the app, not any one installation, so a transplanted copy reads
// and writes its own device settings under the same key.
const STORAGE_KEY = "diet-management:settings:v1";

export const BACKGROUND_PRESETS: { id: string; css: string }[] = [
  {
    id: "preset-1",
    css: "linear-gradient(160deg, #e8f1fe 0%, #c2e5d1 55%, #fbf5e0 100%)",
  },
  {
    id: "preset-2",
    css: "linear-gradient(160deg, #f3e5f4 0%, #d9e6ff 55%, #dcf0ff 100%)",
  },
  {
    id: "preset-3",
    css: "linear-gradient(160deg, #ffeee2 0%, #fff0b3 55%, #e6f5ec 100%)",
  },
];

function loadSettings(): Settings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<Settings>;
    const fontSizePercent =
      typeof parsed.fontSizePercent === "number"
        ? Math.min(150, Math.max(50, parsed.fontSizePercent))
        : DEFAULT_SETTINGS.fontSizePercent;
    const themeMode: ThemeMode =
      parsed.themeMode === "ライト" ||
      parsed.themeMode === "ダーク" ||
      parsed.themeMode === "端末に合わせる"
        ? parsed.themeMode
        : DEFAULT_SETTINGS.themeMode;
    let background: BackgroundSetting = { kind: "none" };
    const bg = parsed.background as BackgroundSetting | undefined;
    if (bg?.kind === "preset" && typeof bg.id === "string") {
      background = { kind: "preset", id: bg.id };
    } else if (bg?.kind === "upload" && typeof bg.dataUrl === "string") {
      background = { kind: "upload", dataUrl: bg.dataUrl };
    }
    // Color selection is now by set. A stored set id is kept as-is.
    // Settings saved by the former per-series picker carry
    // weightColorId / calorieColorId instead: migrate to the set of
    // the weight line's hue family (the bars' family when only that
    // resolves), and fall back to the default ブルー set when neither
    // resolves, so the chart never renders with a broken pairing.
    const legacy = parsed as { colorSetId?: unknown; weightColorId?: unknown; calorieColorId?: unknown };
    const colorSetId = CHART_COLOR_SETS.some((s) => s.id === legacy.colorSetId)
      ? (legacy.colorSetId as string)
      : (setIdForLegacyPreset(legacy.weightColorId) ??
        setIdForLegacyPreset(legacy.calorieColorId) ??
        DEFAULT_SETTINGS.colorSetId);
    return { fontSizePercent, themeMode, background, colorSetId };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function resolveDark(mode: ThemeMode): boolean {
  if (mode === "ダーク") return true;
  if (mode === "ライト") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function backgroundCss(bg: BackgroundSetting): string | null {
  if (bg.kind === "none") return null;
  if (bg.kind === "upload") return `url("${bg.dataUrl}") center / cover no-repeat fixed`;
  const preset = BACKGROUND_PRESETS.find((p) => p.id === bg.id);
  return preset ? `${preset.css} fixed` : null;
}

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    window.matchMedia("(prefers-color-scheme: dark)").matches,
  );

  // Follow the device when the mode is 端末に合わせる.
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const dark =
    settings.themeMode === "ダーク"
      ? true
      : settings.themeMode === "ライト"
        ? false
        : systemDark;

  // Apply: root font size drives the whole rem-based type scale; the
  // data-theme attribute switches the DADS token set in theme.css.
  useEffect(() => {
    document.documentElement.style.fontSize = `${(16 * settings.fontSizePercent) / 100}px`;
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    const s = chartColorSet(settings.colorSetId);
    const root = document.documentElement.style;
    root.setProperty("--chart-weight", dark ? s.lineDark : s.lineLight);
    root.setProperty("--chart-calorie", dark ? s.barDark : s.barLight);
    root.setProperty(
      "--chart-calorie-goal",
      dark ? s.goalDark : s.goalLight,
    );
  }, [settings.fontSizePercent, settings.colorSetId, dark]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Storage full/blocked: settings simply won't persist this time.
    }
  }, [settings]);

  const update = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const reset = useCallback(() => {
    setSettings(DEFAULT_SETTINGS);
  }, []);

  return { settings, update, reset, dark };
}

export { resolveDark };
