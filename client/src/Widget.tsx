// Widget: glanceable view of today's totals — 今日の合計 kcal and the
// PFCバランス band — read through the same api/App query the main view uses.
// The host paints the widget surface and picks light/dark (hatch_theme in
// the fragment), so colors are chosen explicitly per scheme to stay
// readable on both host surfaces.

import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { fmtNum, todayKey } from "./lib/dates";
import { widgetSize } from "./spaceTarget";

const params = new URLSearchParams(window.location.hash.slice(1));
const dark = params.get("hatch_theme") === "dark";

const palette = dark
  ? {
      text: "#f2f2f2",
      dim: "#b3b3b3",
      track: "#4d4d4d",
      protein: "#7096f8",
      fat: "#ffd43d",
      carb: "#51b883",
      skeleton: "#4d4d4d",
    }
  : {
      text: "#1a1a1a",
      dim: "#767676",
      track: "#e6e6e6",
      protein: "#0031d8",
      fat: "#b78f00",
      carb: "#259d63",
      skeleton: "#e6e6e6",
    };

export function Widget() {
  const today = todayKey();
  const day = useQuery({
    queryKey: ["day", today],
    queryFn: () => api.getDay({ date: today }),
  });

  const meals = day.data?.meals ?? [];
  const kcal = meals.reduce((s, m) => s + m.kcal, 0);
  const protein = meals.reduce((s, m) => s + m.proteinG, 0);
  const fat = meals.reduce((s, m) => s + m.fatG, 0);
  const carb = meals.reduce((s, m) => s + m.carbG, 0);
  const total = protein + fat + carb;
  const large = widgetSize === "large";

  return (
    <div
      className="flex h-screen w-screen flex-col justify-center p-4"
      style={{ color: palette.text }}
    >
      <p className="text-sm font-bold">今日の合計</p>
      {day.isPending ? (
        <div
          className="mt-2 h-9 animate-pulse rounded"
          style={{ background: palette.skeleton }}
          aria-hidden
        />
      ) : (
        <>
          <p className="mt-1">
            <span className={large ? "text-4xl font-bold" : "text-3xl font-bold"}>
              {kcal}
            </span>
            <span className="ml-1 text-sm">kcal</span>
          </p>
          <p className="mt-3 text-sm font-bold">PFCバランス</p>
          <div
            className="mt-1.5 flex h-3.5 w-full overflow-hidden rounded-full"
            style={{ background: palette.track }}
            role="img"
            aria-label="PFCバランス"
          >
            {total > 0 && (
              <>
                <div style={{ width: `${(protein / total) * 100}%`, background: palette.protein }} />
                <div style={{ width: `${(fat / total) * 100}%`, background: palette.fat }} />
                <div style={{ width: `${(carb / total) * 100}%`, background: palette.carb }} />
              </>
            )}
          </div>
          {large && (
            <p className="mt-2 text-xs" style={{ color: palette.dim }}>
              たんぱく質 {fmtNum(protein)}g{"　"}脂質 {fmtNum(fat)}g{"　"}炭水化物{" "}
              {fmtNum(carb)}g
            </p>
          )}
        </>
      )}
    </div>
  );
}
