import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  Check,
  Image as ImageIcon,
  Menu,
  MonitorSmartphone,
  Palette,
  RotateCcw,
  Type,
  X,
} from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from "react";
import { api, type ApiResponse } from "./api";
import { Button } from "./components/ui/button";
import { Slider } from "./components/ui/slider";
import {
  addDays,
  dayDiff,
  displayDate,
  fmtNum,
  lastDays,
  mondayOf,
  todayKey,
} from "./lib/dates";
import { cn } from "./lib/utils";
import {
  BACKGROUND_PRESETS,
  backgroundCss,
  CHART_COLOR_SETS,
  useSettings,
  type Settings,
} from "./settings";

// View-only screen: records are written exclusively by the user's Muse
// through the server actions. This page renders only aggregates — the
// graph block (latest weight, today's calorie total, dual-axis chart,
// granularity switch, and the PFC balance block) plus the metabolism
// estimates — and offers only display controls (graph granularity,
// settings panel). Individual meal and exercise records are never
// listed here; they exist solely as the data behind the aggregates.

type Meal = ApiResponse<typeof api, "getDay">["meals"][number];
type Weight = ApiResponse<typeof api, "listWeights">["weights"][number];

/* ----- PFC balance: nutrient definition (single source) ------------ */
/* One definition for the three nutrients: label, kcal-per-gram (for
   the energy-share calculation) and band colour. It drives both the
   single-band display for today and the per-day bands in the 1週間分
   block, so the two can never drift apart. No ideal-range numbers are
   held here — the current display is the plain 1-line band the user
   asked to restore, with no 目安 rows and no source note. */

const PFC_NUTRIENTS = [
  { key: "protein", label: "たんぱく質", kcalPerG: 4, color: "var(--pfc-protein)" },
  { key: "fat", label: "脂質", kcalPerG: 9, color: "var(--pfc-fat)" },
  { key: "carb", label: "炭水化物", kcalPerG: 4, color: "var(--pfc-carb)" },
] as const;

type PfcKey = (typeof PFC_NUTRIENTS)[number]["key"];

/** Energy share (%) of each nutrient, or nulls when nothing is
    recorded / the macro kcal total is zero. Shares are by energy
    (P×4 / F×9 / C×4), matching the % figures shown next to the grams. */
function pfcShares(
  grams: Record<PfcKey, number>,
  recorded: boolean,
): Record<PfcKey, number | null> {
  const macroKcal = PFC_NUTRIENTS.reduce(
    (s, n) => s + grams[n.key] * n.kcalPerG,
    0,
  );
  const out = {} as Record<PfcKey, number | null>;
  for (const n of PFC_NUTRIENTS) {
    out[n.key] =
      recorded && macroKcal > 0
        ? (grams[n.key] * n.kcalPerG * 100) / macroKcal
        : null;
  }
  return out;
}

/** One stacked PFC band: a single horizontal bar whose segments are
    sized by energy share. An empty track (no fill) means unrecorded. */
function PfcBand({
  shares,
  label,
  heightClass = "h-3.5",
}: {
  shares: Record<PfcKey, number | null>;
  label: string;
  heightClass?: string;
}) {
  return (
    <div
      className={`flex w-full overflow-hidden rounded-full bg-[var(--pfc-empty)] ${heightClass}`}
      role="img"
      aria-label={label}
    >
      {PFC_NUTRIENTS.map((n) => {
        const share = shares[n.key];
        return share !== null && share > 0 ? (
          <div
            key={n.key}
            style={{ width: `${share}%`, background: n.color }}
          />
        ) : null;
      })}
    </div>
  );
}

/* A heading that must stay on exactly one line. It renders at the
   natural text-base size — which follows the 文字の大きさ setting —
   and only when the full text would overflow its container does it
   shrink, by the measured overflow ratio, until it fits. It never
   wraps and never squeezes neighbouring elements: the measurement
   temporarily restores the natural size, reads the text width, and
   puts the scaled size back within the same frame. */
function FitHeading({ children }: { children: ReactNode }) {
  const boxRef = useRef<HTMLHeadingElement>(null);
  const spanRef = useRef<HTMLSpanElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const box = boxRef.current;
    const span = spanRef.current;
    if (!box || !span) return;
    const fit = () => {
      const prev = span.style.fontSize;
      span.style.fontSize = "";
      const full = span.offsetWidth;
      const avail = box.clientWidth;
      span.style.fontSize = prev;
      setScale(full > avail && avail > 0 ? avail / full : 1);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(box);
    window.addEventListener("resize", fit);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [children]);
  return (
    <h3 ref={boxRef} className="w-full overflow-hidden text-base font-bold">
      <span
        ref={spanRef}
        className="inline-block whitespace-nowrap"
        style={
          scale < 1 ? { fontSize: `calc(1rem * ${scale})` } : undefined
        }
      >
        {children}
      </span>
    </h3>
  );
}

/* A one-line row that never wraps: it renders at its natural size
   and shrinks by the measured overflow ratio only when it would not
   fit, exactly like FitHeading. Used for the PFC label line, which
   must stay on a single line at every 文字の大きさ setting. */
function FitOneLine({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const spanRef = useRef<HTMLSpanElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const box = boxRef.current;
    const span = spanRef.current;
    if (!box || !span) return;
    const fit = () => {
      const prev = span.style.fontSize;
      span.style.fontSize = "";
      const full = span.scrollWidth;
      const avail = box.clientWidth;
      span.style.fontSize = prev;
      setScale(full > avail && avail > 0 ? avail / full : 1);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(box);
    window.addEventListener("resize", fit);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [children]);
  return (
    <div ref={boxRef} className={`w-full overflow-hidden ${className}`}>
      <span
        ref={spanRef}
        className="inline-flex items-center whitespace-nowrap"
        style={scale < 1 ? { fontSize: `calc(1em * ${scale})` } : undefined}
      >
        {children}
      </span>
    </div>
  );
}

/* Today's PFC balance — the restored 1-line form. One stacked band
   sized by energy share, with all three nutrient labels on a single
   line underneath (name, grams, %). The grams come from today's meals
   only (the same rows behind 今日のカロリー合計); when today has no
   meal record the figures read "—" and the band carries no fill —
   past days never leak in. There are deliberately no per-nutrient
   rows, no ideal-range (目安) rows and no source note in this block:
   that multi-row form is what the user asked to revert. */
function PfcBalanceBlock({
  protein,
  fat,
  carb,
  recorded,
}: {
  protein: number;
  fat: number;
  carb: number;
  recorded: boolean;
}) {
  const grams: Record<PfcKey, number> = { protein, fat, carb };
  const shares = pfcShares(grams, recorded);
  const bandLabel = recorded
    ? PFC_NUTRIENTS.map(
        (n) =>
          `${n.label} ${fmtNum(grams[n.key])}g ${shares[n.key] !== null ? `${Math.round(shares[n.key] ?? 0)}%` : "—"}`,
      ).join(" ")
    : "PFCバランス 未記録";
  return (
    <div className="mt-4 border-t border-[var(--border)] pt-3">
      <FitHeading>今日のバランス</FitHeading>
      <div className="mt-2">
        <PfcBand shares={shares} label={bandLabel} heightClass="h-4" />
      </div>
      <FitOneLine className="mt-2 text-sm">
        {PFC_NUTRIENTS.map((n, i) => (
          <span
            key={n.key}
            className="inline-flex items-center"
            style={i > 0 ? { marginLeft: "1em" } : undefined}
          >
            <span
              className="mr-1 inline-block h-3 w-3 shrink-0 rounded-full"
              style={{ background: n.color }}
              aria-hidden
            />
            <span>{n.label}</span>
            <span className="ml-1 font-bold">
              {recorded ? `${fmtNum(grams[n.key])}g` : "—"}
            </span>
            <span className="ml-1">
              {recorded && shares[n.key] !== null
                ? `${Math.round(shares[n.key] ?? 0)}%`
                : "—"}
            </span>
          </span>
        ))}
      </FitOneLine>
    </div>
  );
}

/* 1週間分 — the restored last-7-days display. This is a separate
   block from the chart: the chart's per-period readout / breakdown
   list was deleted earlier and stays deleted. Here each of the last
   7 days (today included) is one compact row — date, one PFC band,
   calorie total — with no dish names or other meal details. Days
   with no meal record show an empty band and "—", never a borrowed
   or 0-kcal figure. The whole block hides when none of the 7 days
   has a meal record, so the zero-record state stays tidy. */
function WeeklyPfcBlock({ meals }: { meals: Meal[] }) {
  const today = todayKey();
  const days = lastDays(today, 7);
  const byDay = new Map<string, ReturnType<typeof sumPfc> & { count: number }>();
  for (const m of meals) {
    const cur = byDay.get(m.date) ?? {
      kcal: 0,
      protein: 0,
      fat: 0,
      carb: 0,
      count: 0,
    };
    cur.kcal += m.kcal;
    cur.protein += m.proteinG;
    cur.fat += m.fatG;
    cur.carb += m.carbG;
    cur.count += 1;
    byDay.set(m.date, cur);
  }
  const rows = [...days].reverse().map((date) => {
    const d = byDay.get(date);
    const recorded = !!d && d.count > 0;
    const grams: Record<PfcKey, number> = {
      protein: d?.protein ?? 0,
      fat: d?.fat ?? 0,
      carb: d?.carb ?? 0,
    };
    return {
      date,
      recorded,
      kcal: d?.kcal ?? 0,
      grams,
      shares: pfcShares(grams, recorded),
    };
  });
  if (!rows.some((r) => r.recorded)) return null;
  return (
    <div className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <h3 className="text-base font-bold">1週間分</h3>
      <div className="mt-2 divide-y divide-[var(--border)]">
        {rows.map((r) => (
          <div key={r.date} className="flex items-center gap-3 py-2">
            <span className="w-11 shrink-0 text-sm font-bold">
              {displayDate(r.date)}
            </span>
            <div className="min-w-0 flex-1">
              <PfcBand
                shares={r.shares}
                label={
                  r.recorded
                    ? `${displayDate(r.date)} PFCバランス ${Math.round(r.kcal)}kcal`
                    : `${displayDate(r.date)} 食事未記録`
                }
                heightClass="h-3"
              />
            </div>
            <span className="w-20 shrink-0 text-right text-sm whitespace-nowrap">
              {r.recorded ? (
                <>
                  <span className="font-bold">{Math.round(r.kcal)}</span>
                  <span className="ml-0.5">kcal</span>
                </>
              ) : (
                "—"
              )}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function sumPfc(meals: Meal[]) {
  return meals.reduce(
    (acc, m) => ({
      kcal: acc.kcal + m.kcal,
      protein: acc.protein + m.proteinG,
      fat: acc.fat + m.fatG,
      carb: acc.carb + m.carbG,
    }),
    { kcal: 0, protein: 0, fat: 0, carb: 0 },
  );
}

/* ------------------------------ Shared blocks --------------------------- */

function LoadingBlock() {
  return (
    <div className="mt-3 space-y-3" aria-hidden>
      <div className="h-24 animate-pulse rounded-[var(--radius)] bg-[var(--surface-alt)]" />
      <div className="h-24 animate-pulse rounded-[var(--radius)] bg-[var(--surface-alt)]" />
    </div>
  );
}

function ErrorBlock({ onRetry }: { onRetry: () => void }) {
  return (
    <button
      type="button"
      onClick={onRetry}
      aria-label="今日"
      className="mt-3 flex min-h-24 w-full cursor-pointer items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] text-[var(--dim)] focus-visible:outline-[3px] focus-visible:outline-[var(--focus)]"
    >
      <AlertCircle className="h-8 w-8" aria-hidden />
    </button>
  );
}

/* ------------- Section: metabolism estimates (BMR / TDEE) -------------- */
/* Today's calorie total, the target intake, and the latest weight are
   shown only once — in the graph block at the top of the page. This
   section therefore carries only the two figures that appear nowhere
   else: 基礎代謝 and 消費カロリーの目安. When no goal is saved it
   renders nothing at all. */

function GoalSection() {
  const goalQuery = useQuery({
    queryKey: ["calorie-goal"],
    queryFn: () => api.getCalorieGoal({}),
  });
  const goal = goalQuery.data?.goal ?? null;

  if (goalQuery.isPending) {
    return (
      <section
        className="mt-8 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
        aria-hidden
      >
        <div className="h-16 animate-pulse rounded bg-[var(--surface-alt)]" />
      </section>
    );
  }
  if (goalQuery.isError) {
    return <ErrorBlock onRetry={() => goalQuery.refetch()} />;
  }
  if (!goal) {
    return null;
  }

  return (
    <section className="mt-8 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <dl className="space-y-2">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-base">基礎代謝</dt>
          <dd className="text-lg font-bold">
            {Math.round(goal.bmrKcal)}
            <span className="ml-1 text-sm font-normal">kcal／日</span>
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-base">消費カロリーの目安</dt>
          <dd className="text-lg font-bold">
            {Math.round(goal.tdeeKcal)}
            <span className="ml-1 text-sm font-normal">kcal／日</span>
          </dd>
        </div>
      </dl>
    </section>
  );
}

/* ---------------------------- Section: graphs --------------------------- */

type Granularity = "日" | "週" | "月";
const GRANULARITIES: Granularity[] = ["日", "週", "月"];

interface CombinedDatum {
  start: string;
  label: string;
  weight: number | null;
  kcal: number;
  protein: number;
  fat: number;
  carb: number;
  /** True when the period has at least one meal record — separates
      "no meal recorded" from a recorded 0 kcal. */
  hasMeal: boolean;
}

function CombinedChart({
  data,
  goalKcal,
  goalWeightKg,
  todayStart,
  selectedStart,
  onSelect,
  fontSizePercent,
}: {
  data: CombinedDatum[];
  goalKcal: number | null;
  goalWeightKg: number | null;
  /** Period key of the period containing today (emphasised). */
  todayStart: string;
  selectedStart: string | null;
  onSelect: (start: string) => void;
  fontSizePercent: number;
}) {
  if (data.length === 0) return null;
  const weightVals = data
    .map((d) => d.weight)
    .filter((v): v is number => v !== null);
  // The weight axis range comes from a list combining the displayed
  // aggregated values (daily values / weekly averages / monthly
  // averages, per the current granularity) with the target weight
  // when one is set, so the target line always falls inside the
  // range. When there are no weight records but a target weight is
  // set, the target alone seeds the range so its line can still be
  // drawn.
  const rangeVals =
    goalWeightKg !== null ? [...weightVals, goalWeightKg] : weightVals;
  const hasWeight = rangeVals.length > 0;
  // Weight (left): the min / max of the combined list (displayed
  //   values plus the target weight) with ±1 kg of headroom, rounded
  //   outward to whole kilograms — min − 1 kg floored to an integer,
  //   max + 1 kg ceiled to an integer — and ticks every 1 kg
  //   (dummy data: values 62.8–63.8 plus target 60 → list min 60,
  //   max 63.8 → range 59–65, ticks 59/60/61/62/63/64/65, so the
  //   1 kg swing of the trend spans about a sixth of the plot
  //   height). The narrow range is deliberate: with the former
  //   ±5 kg / 5 kg-step rule the trend read as a flat line. Ticks
  //   are always whole kilograms, never fractional steps.
  //   Calories (right): unchanged — 0 at the bottom, top = the
  //   maximum (bars and goal line) rounded up through the
  //   1 / 2 / 2.5 / 5 step series (a 2047 maximum becomes 0–2500
  //   in 500 steps).
  const INTERVALS = 5;
  const niceStep = (raw: number) => {
    const pow = Math.pow(10, Math.floor(Math.log10(raw)));
    const norm = raw / pow;
    const mult =
      norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
    return mult * pow;
  };
  let wMin = 0;
  let wMax = 1;
  const wStep = 1;
  if (hasWeight) {
    const lo = Math.min(...rangeVals);
    const hi = Math.max(...rangeVals);
    wMin = Math.floor(lo - 1);
    wMax = Math.ceil(hi + 1);
    if (wMax <= wMin) wMax = wMin + wStep;
  }
  const calRaw = Math.max(...data.map((d) => d.kcal), goalKcal ?? 0, 1);
  const calStep = niceStep(calRaw / INTERVALS);
  const calMax = calStep * INTERVALS;

  const W = 340;
  const PL = 38;
  const PR = 44;
  const PT = 24;
  // Chart label sizes follow the 文字の大きさ setting (relative to its
  // 80% default, clamped to 0.75–1.5×) so the graph stays readable at
  // large text sizes; the bottom padding grows with the labels. The
  // bottom padding is kept to the minimum the rotated date labels
  // need, so the legend and the granularity switch sit directly
  // under the labels with no dead space. The viewBox height
  // therefore depends on the setting only, never on the
  // granularity, so switching 日／週／月 never resizes the chart.
  const fs = Math.min(1.5, Math.max(0.75, fontSizePercent / 80));
  const PB = 34 + Math.round((fs - 1) * 24);
  const plotW = W - PL - PR;
  const plotH = 152;
  const H = PT + plotH + PB;
  const n = data.length;
  const cx = (i: number) =>
    n === 1 ? PL + plotW / 2 : PL + (i / (n - 1)) * plotW;
  const wy = (v: number) => PT + (1 - (v - wMin) / (wMax - wMin)) * plotH;
  const cy = (v: number) => PT + (1 - v / calMax) * plotH;
  const slotW = n === 1 ? plotW : plotW / Math.max(n - 1, 1);
  // Bars stay slim with wide gaps so the weight line is never buried.
  const barW = Math.max(3, Math.min(13, slotW * 0.38));
  const weightPts = data
    .map((d, i) =>
      d.weight !== null ? { i, x: cx(i), y: wy(d.weight) } : null,
    )
    .filter((p): p is { i: number; x: number; y: number } => p !== null);
  // Solid runs connect only neighbouring periods. A jump over one or
  // more periods with no weight record is bridged by a thin dashed
  // segment instead, so an unmeasured stretch never reads as measured.
  const runs: { x: number; y: number }[][] = [];
  const gaps: { x1: number; y1: number; x2: number; y2: number }[] = [];
  weightPts.forEach((p, k) => {
    const prev = k > 0 ? weightPts[k - 1] : undefined;
    if (prev && p.i === prev.i + 1) {
      runs[runs.length - 1]?.push(p);
    } else {
      if (prev) gaps.push({ x1: prev.x, y1: prev.y, x2: p.x, y2: p.y });
      runs.push([p]);
    }
  });
  // Weight ticks are the 1 kg integer steps spanning the range;
  // calorie ticks are the snapped steps. Both are round numbers.
  const wTicks = hasWeight
    ? Array.from(
        { length: Math.round((wMax - wMin) / wStep) + 1 },
        (_, i) => wMin + wStep * i,
      )
    : [];
  const cTicks = Array.from(
    { length: INTERVALS + 1 },
    (_, i) => calStep * i,
  );
  // Goal labels are chips — card-surface fill plus a border — so the
  // text stays readable wherever a bar, the trend line, or a point
  // passes behind it. The chip size is estimated from the label
  // text (full-width characters 1em, the rest 0.56em). Each chip
  // sits just above its goal line by default and flips below the
  // line when it would cross the plot's top edge; horizontally the
  // chips are inset 12 units from the plot edges so they clear the
  // first / last data points and their selection rings.
  const goalLabelFs = 10.5 * fs;
  const chipSize = (text: string) => {
    const w = [...text].reduce(
      (s, c) =>
        s + goalLabelFs * ((c.codePointAt(0) ?? 0) > 0x2000 ? 1 : 0.56),
      0,
    );
    return { w: w + 10, h: goalLabelFs + 7 };
  };
  const chipTop = (y: number, h: number) =>
    y - 4 - h < PT - 2 ? y + 4 : y - 4 - h;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-auto w-full"
      role="img"
      aria-label="体重とカロリー"
    >
      {/* Tick numbers and unit labels use the neutral text color —
          series colors appear only in the legend marks and the chart
          body itself, so the figures stay readable on any background. */}
      {wTicks.map((v, i) => (
        <text
          key={`w${i}`}
          x={PL - 6}
          y={wy(v) + 3}
          textAnchor="end"
          fontSize={9 * fs}
          fill="var(--text)"
        >
          {fmtNum(v)}
        </text>
      ))}
      {cTicks.map((v, i) => (
        <text
          key={`c${i}`}
          x={W - PR + 6}
          y={cy(v) + 3}
          fontSize={9 * fs}
          fill="var(--text)"
        >
          {Math.round(v)}
        </text>
      ))}
      {/* One continuous gridline set behind the bars; both axes share
          the same tick rows, so the lines never look broken. */}
      {cTicks.map((v, i) =>
        i > 0 ? (
          <line
            key={`g${i}`}
            x1={PL}
            y1={cy(v)}
            x2={W - PR}
            y2={cy(v)}
            stroke="var(--border)"
            strokeWidth="0.75"
            opacity="0.7"
          />
        ) : null,
      )}
      <text x={PL - 6} y={10} textAnchor="end" fontSize={10 * fs} fontWeight="bold" fill="var(--text)">
        kg
      </text>
      <text x={W - PR + 6} y={10} fontSize={10 * fs} fontWeight="bold" fill="var(--text)">
        kcal
      </text>
      <line x1={PL} y1={PT} x2={PL} y2={PT + plotH} stroke="var(--border)" strokeWidth="1" />
      <line x1={W - PR} y1={PT} x2={W - PR} y2={PT + plotH} stroke="var(--border)" strokeWidth="1" />
      <line x1={PL} y1={PT + plotH} x2={W - PR} y2={PT + plotH} stroke="var(--border)" strokeWidth="1" />
      {data.map((d, i) =>
        d.kcal > 0 ? (
          <rect
            key={d.start}
            x={cx(i) - barW / 2}
            y={cy(d.kcal)}
            width={barW}
            height={PT + plotH - cy(d.kcal)}
            fill="var(--chart-calorie)"
            opacity={
              d.start === todayStart || d.start === selectedStart ? 1 : 0.8
            }
            stroke={d.start === selectedStart ? "var(--text)" : "none"}
            strokeWidth="1"
            rx="2"
          />
        ) : null,
      )}
      {/* The two goal lines are both 2px but never confused: the
          calorie goal is a dotted line in the neutral text color
          (a pale same-hue line vanished wherever a bar crossed it,
          and the text color reads over bars in light and dark),
          while the target-weight line is a dashed line in the accent
          color — the dark step of the key hue, distinct from the
          weight trend line and the calorie bars in both modes.
          Each carries a chip label next to the axis its quantity
          belongs to: calorie at the right end, weight at the left
          end, each just above its line. */}
      {goalKcal !== null && goalKcal > 0 && (() => {
        const label = `目標 ${goalKcal} kcal`;
        const chip = chipSize(label);
        const gy = cy(goalKcal);
        const top = chipTop(gy, chip.h);
        const right = W - PR - 12;
        return (
          <>
            <line
              x1={PL}
              y1={gy}
              x2={W - PR}
              y2={gy}
              stroke="var(--text)"
              strokeWidth="2"
              strokeDasharray="0.1 5"
              strokeLinecap="round"
            />
            <rect
              x={right - chip.w}
              y={top}
              width={chip.w}
              height={chip.h}
              rx="3"
              fill="var(--surface)"
              stroke="var(--border-strong)"
              strokeWidth="0.75"
            />
            <text
              x={right - 5}
              y={top + chip.h / 2 + goalLabelFs * 0.35}
              textAnchor="end"
              fontSize={goalLabelFs}
              fontWeight="bold"
              fill="var(--text)"
            >
              {label}
            </text>
          </>
        );
      })()}
      {goalWeightKg !== null && (() => {
        const label = `目標 ${fmtNum(goalWeightKg)} kg`;
        const chip = chipSize(label);
        const gy = wy(goalWeightKg);
        const top = chipTop(gy, chip.h);
        const left = PL + 12;
        return (
          <>
            <line
              x1={PL}
              y1={gy}
              x2={W - PR}
              y2={gy}
              stroke="var(--accent)"
              strokeWidth="2"
              strokeDasharray="7 4"
            />
            <rect
              x={left}
              y={top}
              width={chip.w}
              height={chip.h}
              rx="3"
              fill="var(--surface)"
              stroke="var(--border-strong)"
              strokeWidth="0.75"
            />
            <text
              x={left + 5}
              y={top + chip.h / 2 + goalLabelFs * 0.35}
              fontSize={goalLabelFs}
              fontWeight="bold"
              fill="var(--text)"
            >
              {label}
            </text>
          </>
        );
      })()}
      {gaps.map((g, i) => (
        <line
          key={`gap${i}`}
          x1={g.x1}
          y1={g.y1}
          x2={g.x2}
          y2={g.y2}
          stroke="var(--chart-weight)"
          strokeWidth="2"
          strokeDasharray="4 3"
          opacity="0.55"
        />
      ))}
      {runs.map((run, i) =>
        run.length > 1 ? (
          <polyline
            key={`run${i}`}
            points={run.map((p) => `${p.x},${p.y}`).join(" ")}
            fill="none"
            stroke="var(--chart-weight)"
            strokeWidth="3"
          />
        ) : null,
      )}
      {weightPts.map((p, i) => {
        const d = data[p.i];
        const isToday = d?.start === todayStart;
        const isSelected = d?.start === selectedStart;
        return (
          <g key={i}>
            {(isToday || isSelected) && (
              <circle
                cx={p.x}
                cy={p.y}
                r="8.5"
                fill="none"
                stroke={isToday ? "var(--chart-weight)" : "var(--text)"}
                strokeWidth="1.5"
              />
            )}
            <circle
              cx={p.x}
              cy={p.y}
              r={isToday ? 5 : 4}
              fill="var(--chart-weight)"
              stroke="var(--surface)"
              strokeWidth="1.5"
            />
          </g>
        );
      })}
      {/* Every period gets its date label — no thinning. Labels are
          small and rotated 45° so all of them stay readable. */}
      {data.map((d, i) => (
        <text
          key={`x-${d.start}`}
          x={cx(i)}
          y={PT + plotH + 8}
          fontSize={8.5 * fs}
          fill={d.start === todayStart ? "var(--text)" : "var(--dim)"}
          fontWeight={d.start === todayStart ? "bold" : undefined}
          textAnchor="end"
          transform={`rotate(-45 ${cx(i)} ${PT + plotH + 8})`}
        >
          {d.label}
        </text>
      ))}
      {/* Transparent per-period hit areas: tapping anywhere in a
          period's column selects it, and the readout under the chart
          shows that period's exact values. */}
      {data.map((d, i) => {
        const x0 = i === 0 ? PL : (cx(i - 1) + cx(i)) / 2;
        const x1 = i === n - 1 ? W - PR : (cx(i) + cx(i + 1)) / 2;
        return (
          <rect
            key={`hit-${d.start}`}
            x={x0}
            y={PT}
            width={x1 - x0}
            height={plotH}
            fill="transparent"
            style={{ cursor: "pointer" }}
            onClick={() => onSelect(d.start)}
          />
        );
      })}
    </svg>
  );
}


interface PeriodDatum {
  /** Period start date key (the day itself / the Monday / the 1st). */
  start: string;
  label: string;
  value: number;
  protein: number;
  fat: number;
  carb: number;
}

function monthLabel(monthKey: string): string {
  const m = Number(monthKey.split("-")[1] ?? 1);
  return `${m}月`;
}

/** Days of the period that have elapsed by `today` (the divisor for
    per-day averages in 週 / 月 mode). */
function elapsedDays(kind: "週" | "月", start: string, today: string): number {
  let end: string;
  if (kind === "週") {
    end = addDays(start, 6);
  } else {
    const [y = 1970, m = 1] = start.split("-").map(Number);
    const last = new Date(y, m, 0).getDate();
    end = `${start.slice(0, 7)}-${String(last).padStart(2, "0")}`;
  }
  const capped = end < today ? end : today;
  return Math.max(dayDiff(start, capped) + 1, 1);
}

function aggregateWeights(weights: Weight[], g: Granularity): PeriodDatum[] {
  const sorted = [...weights].sort((a, b) => a.date.localeCompare(b.date));
  if (g === "日") {
    return sorted.map((w) => ({
      start: w.date,
      label: displayDate(w.date),
      value: w.kg,
      protein: 0,
      fat: 0,
      carb: 0,
    }));
  }
  const groups = new Map<string, { sum: number; count: number }>();
  for (const w of sorted) {
    const key = g === "週" ? mondayOf(w.date) : `${w.date.slice(0, 7)}-01`;
    const grp = groups.get(key) ?? { sum: 0, count: 0 };
    grp.sum += w.kg;
    grp.count += 1;
    groups.set(key, grp);
  }
  return [...groups.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([start, grp]) => ({
      start,
      label: g === "週" ? `${displayDate(start)}〜` : monthLabel(start.slice(0, 7)),
      value: grp.sum / grp.count,
      protein: 0,
      fat: 0,
      carb: 0,
    }));
}

function aggregateCalories(meals: Meal[], g: Granularity): PeriodDatum[] {
  const today = todayKey();
  const byDay = new Map<
    string,
    { kcal: number; protein: number; fat: number; carb: number }
  >();
  for (const m of meals) {
    const d = byDay.get(m.date) ?? { kcal: 0, protein: 0, fat: 0, carb: 0 };
    d.kcal += m.kcal;
    d.protein += m.proteinG;
    d.fat += m.fatG;
    d.carb += m.carbG;
    byDay.set(m.date, d);
  }
  const days = [...byDay.entries()].sort((a, b) =>
    a[0].localeCompare(b[0]),
  );
  if (g === "日") {
    return days.map(([date, d]) => ({
      start: date,
      label: displayDate(date),
      value: d.kcal,
      protein: d.protein,
      fat: d.fat,
      carb: d.carb,
    }));
  }
  const groups = new Map<
    string,
    { kcal: number; protein: number; fat: number; carb: number }
  >();
  for (const [date, d] of days) {
    const key = g === "週" ? mondayOf(date) : `${date.slice(0, 7)}-01`;
    const grp = groups.get(key) ?? { kcal: 0, protein: 0, fat: 0, carb: 0 };
    grp.kcal += d.kcal;
    grp.protein += d.protein;
    grp.fat += d.fat;
    grp.carb += d.carb;
    groups.set(key, grp);
  }
  return [...groups.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([start, grp]) => ({
      start,
      label: g === "週" ? `${displayDate(start)}〜` : monthLabel(start.slice(0, 7)),
      value: grp.kcal / elapsedDays(g, start, today),
      protein: grp.protein,
      fat: grp.fat,
      carb: grp.carb,
    }));
}

function GraphsSection({ fontSizePercent }: { fontSizePercent: number }) {
  const [granularity, setGranularity] = useState<Granularity>("日");
  const [selectedStart, setSelectedStart] = useState<string | null>(null);
  const weightList = useQuery({
    queryKey: ["weights"],
    queryFn: () => api.listWeights({}),
  });
  const allMeals = useQuery({
    queryKey: ["all-meals"],
    queryFn: () => api.getAllMeals({}),
  });
  const goalQuery = useQuery({
    queryKey: ["calorie-goal"],
    queryFn: () => api.getCalorieGoal({}),
  });

  const weights = weightList.data?.weights ?? [];
  const meals = allMeals.data?.meals ?? [];
  const goal = goalQuery.data?.goal ?? null;

  const weightData = aggregateWeights(weights, granularity);
  const calorieData = aggregateCalories(meals, granularity);

  const combinedMap = new Map<string, CombinedDatum>();
  for (const w of weightData) {
    combinedMap.set(w.start, {
      start: w.start,
      label: w.label,
      weight: w.value,
      kcal: 0,
      protein: 0,
      fat: 0,
      carb: 0,
      hasMeal: false,
    });
  }
  for (const c of calorieData) {
    const existing = combinedMap.get(c.start);
    if (existing) {
      existing.kcal = c.value;
      existing.protein = c.protein;
      existing.fat = c.fat;
      existing.carb = c.carb;
      existing.hasMeal = true;
    } else {
      combinedMap.set(c.start, {
        start: c.start,
        label: c.label,
        weight: null,
        kcal: c.value,
        protein: c.protein,
        fat: c.fat,
        carb: c.carb,
        hasMeal: true,
      });
    }
  }
  const combined = [...combinedMap.values()].sort((a, b) =>
    a.start.localeCompare(b.start),
  );

  const today = todayKey();
  const sortedWeights = [...weights].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
  // The top figure is today's weight specifically — never the latest
  // record standing in for it. When today has no weight record the
  // figure stays a placeholder instead of borrowing a past value.
  const todayWeight = sortedWeights.find((w) => w.date === today) ?? null;
  const prevWeight =
    [...sortedWeights].reverse().find((w) => w.date < today) ?? null;
  const weightDiff =
    todayWeight && prevWeight ? todayWeight.kg - prevWeight.kg : null;
  const prevIsYesterday = prevWeight
    ? prevWeight.date === addDays(today, -1)
    : false;
  const todayMeals = meals.filter((m) => m.date === today);
  // No meal recorded today yet is not the same as 0 kcal eaten:
  // the figure stays a placeholder until the first record exists.
  const todayKcal =
    todayMeals.length > 0
      ? todayMeals.reduce((s, m) => s + m.kcal, 0)
      : null;
  // The PFC balance block aggregates today's records only — the same
  // source rows as 今日のカロリー合計 — and never follows the
  // 日／週／月 switch. It sits inside the top figures card, under the
  // two figures; with no meal recorded today it shows "—" instead of
  // borrowing a past day's values.
  const todayPfc = sumPfc(todayMeals);

  // The period containing today (emphasised in the chart) and the
  // period whose exact values the readout under the chart shows: the
  // tapped period, falling back to today's period, then the latest.
  // In 週／月 mode the readout says so — weight is the recorded days'
  // average, calories the per-day average — so averages never
  // masquerade as daily measurements.
  const todayStart =
    granularity === "日"
      ? today
      : granularity === "週"
        ? mondayOf(today)
        : `${today.slice(0, 7)}-01`;
  const selected =
    combined.find((d) => d.start === selectedStart) ??
    combined.find((d) => d.start === todayStart) ??
    combined[combined.length - 1] ??
    null;
  const selectedWeight =
    selected === null || selected.weight === null
      ? "—"
      : granularity === "日"
        ? `${fmtNum(selected.weight)}kg`
        : `平均${fmtNum(selected.weight)}kg`;
  const selectedKcal =
    selected === null || !selected.hasMeal
      ? "食事未記録"
      : granularity === "日"
        ? `${Math.round(selected.kcal)}kcal`
        : `1日平均 ${Math.round(selected.kcal)}kcal`;

  const pending = weightList.isPending || allMeals.isPending;
  const isError = weightList.isError || allMeals.isError;

  return (
    <section>
      <h2 className="text-xl font-bold">グラフ</h2>

      {pending ? (
        <LoadingBlock />
      ) : isError ? (
        <ErrorBlock
          onRetry={() => {
            weightList.refetch();
            allMeals.refetch();
          }}
        />
      ) : (
        <>
          <div className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="flex items-center gap-1.5 text-sm font-bold">
                  <span className="h-3 w-3 rounded-full" style={{ background: "var(--chart-weight)" }} aria-hidden />
                  今日の体重
                </p>
                {todayWeight ? (
                  <>
                    <p className="mt-1">
                      <span className="text-3xl font-bold">{fmtNum(todayWeight.kg)}</span>
                      <span className="text-base">kg</span>
                    </p>
                    {weightDiff !== null && prevIsYesterday && (
                      <p className="mt-1 text-sm">
                        {`前日比：${weightDiff === 0 ? "0" : `${weightDiff > 0 ? "+" : "-"} ${fmtNum(Math.abs(weightDiff))}`}kg`}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="mt-1">
                    <span className="text-3xl font-bold">—</span>
                  </p>
                )}
              </div>
              <div>
                <p className="flex items-center gap-1.5 text-sm font-bold">
                  <span className="h-3 w-3 rounded-sm" style={{ background: "var(--chart-calorie)" }} aria-hidden />
                  今日のカロリー合計
                </p>
                <p className="mt-1">
                  <span className="text-3xl font-bold">
                    {todayKcal === null ? "—" : todayKcal}
                  </span>
                  <span className="ml-1 text-base">kcal</span>
                </p>
                {goal && (
                  <p className="mt-1 text-sm text-[var(--dim)]">
                    目標摂取カロリー {goal.targetKcal} kcal
                  </p>
                )}
              </div>
            </div>
            <PfcBalanceBlock
              protein={todayPfc.protein}
              fat={todayPfc.fat}
              carb={todayPfc.carb}
              recorded={todayMeals.length > 0}
            />
          </div>

          {combined.length === 0 ? null : (
            <div className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
              <CombinedChart
                data={combined}
                goalKcal={goal?.targetKcal ?? null}
                goalWeightKg={goal?.targetWeightKg ?? null}
                todayStart={todayStart}
                selectedStart={selected?.start ?? null}
                onSelect={setSelectedStart}
                fontSizePercent={fontSizePercent}
              />
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-1 w-5 rounded-full" style={{ background: "var(--chart-weight)" }} aria-hidden />
                  体重（kg）
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-sm" style={{ background: "var(--chart-calorie)" }} aria-hidden />
                  カロリー（kcal）
                </span>
                {goal?.targetWeightKg != null && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-5 border-t-[3px] border-dashed" style={{ borderColor: "var(--accent)" }} aria-hidden />
                    目標体重
                  </span>
                )}
                {goal && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-5 border-t-[3px] border-dotted" style={{ borderColor: "var(--text)" }} aria-hidden />
                    目標摂取カロリー
                  </span>
                )}
              </div>
              <div
                className="mt-1 flex rounded-[var(--radius)] bg-[var(--surface-alt)] p-1"
                role="group"
                aria-label="グラフ"
              >
                {GRANULARITIES.map((g) => (
                  <button
                    key={g}
                    type="button"
                    aria-pressed={granularity === g}
                    onClick={() => setGranularity(g)}
                    className={cn(
                      "min-h-11 flex-1 cursor-pointer rounded-[6px] px-3 text-base font-bold focus-visible:outline-[3px] focus-visible:outline-[var(--focus)]",
                      granularity === g
                        ? "bg-[var(--surface)] text-[var(--text)] shadow"
                        : "text-[var(--dim)]",
                    )}
                  >
                    {g}
                  </button>
                ))}
              </div>
              {selected && (
                <p className="mt-2 text-sm" aria-live="polite">
                  <span className="font-bold">{selected.label}</span> 体重{" "}
                  {selectedWeight} ・ {selectedKcal}
                </p>
              )}
            </div>
          )}

          <WeeklyPfcBlock meals={meals} />
        </>
      )}
    </section>
  );
}


/* --------------------- Setup-incomplete safety banner ------------------ */
/* While the first-run tutorial has not been completed at this
   installation, a notice sits at the top of the page so the state is
   never mistaken for normal operation. When flagged dummy data is
   still present, the notice also says the figures on the page
   include dummy data, so dummy numbers are never mistaken for the
   user's real records. Once setup is complete the banner renders
   nothing at all. */

function SetupBanner() {
  const statusQuery = useQuery({
    queryKey: ["setup-status"],
    queryFn: () => api.getSetupStatus({}),
  });
  const status = statusQuery.data ?? null;
  if (!status || status.completed) return null;
  return (
    <div
      className="mb-4 rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--accent-soft)] p-4"
      role="status"
    >
      <p className="text-base font-bold">セットアップが完了していません</p>
      {status.hasDummyData && (
        <p className="mt-1 text-sm">
          表示されている数値にはダミーデータが含まれています
        </p>
      )}
    </div>
  );
}

/* ----------------------------- Settings panel --------------------------- */

function downscaleToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const maxSide = 1280;
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error("canvas unavailable"));
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("image load failed"));
    };
    img.src = url;
  });
}

function SettingsPanel({
  open,
  onClose,
  settings,
  update,
  reset,
  dark,
}: {
  open: boolean;
  onClose: () => void;
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  reset: () => void;
  dark: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    // Lock the background page while the panel is open so only the
    // panel itself scrolls; the previous values are restored on
    // close so normal page scrolling is unaffected.
    const prevBodyOverflow = document.body.style.overflow;
    const prevRootOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevRootOverflow;
    };
  }, [open, onClose]);

  const onPickFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const dataUrl = await downscaleToDataUrl(file);
      update({ background: { kind: "upload", dataUrl } });
    } catch {
      // Unreadable image: keep the current background.
    }
  };

  const bg = settings.background;
  const themeOptions = ["ライト", "ダーク", "端末に合わせる"] as const;

  return (
    <div
      className={cn("fixed inset-0 z-50", !open && "pointer-events-none")}
      aria-hidden={!open}
    >
      <div
        className={cn(
          "absolute inset-0 bg-[var(--overlay)] transition-opacity duration-300",
          open ? "opacity-100" : "opacity-0",
        )}
        onClick={onClose}
      />
      <aside
        className={cn(
          "absolute left-0 top-0 h-full max-h-full w-[86vw] max-w-xs overflow-y-auto overscroll-contain bg-[var(--surface)] shadow-xl transition-transform duration-300 [height:100dvh] [max-height:100dvh]",
          open ? "translate-x-0" : "-translate-x-full",
        )}
        style={{ WebkitOverflowScrolling: "touch", touchAction: "pan-y" }}
        aria-label="設定"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface)] p-4 pt-safe">
          <h2 className="text-lg font-bold">設定</h2>
          <Button
            variant="ghost"
            size="icon"
            aria-label="キャンセル"
            onClick={onClose}
          >
            <X className="h-5 w-5" aria-hidden />
          </Button>
        </div>

        <div className="border-b border-[var(--border)] p-4">
          <p className="flex items-center gap-2 text-base font-bold">
            <Type className="h-5 w-5" aria-hidden />
            文字の大きさ
          </p>
          <div className="mt-1 flex items-center gap-3">
            <Slider
              aria-label="文字の大きさ"
              min={50}
              max={150}
              step={5}
              value={[settings.fontSizePercent]}
              onValueChange={(v) => update({ fontSizePercent: v[0] ?? 80 })}
              className="flex-1"
              disabled={!open}
            />
            <span className="w-12 shrink-0 text-right text-base font-bold">
              {settings.fontSizePercent}%
            </span>
          </div>
        </div>

        <div className="border-b border-[var(--border)] p-4">
          <p className="flex items-center gap-2 text-base font-bold">
            <MonitorSmartphone className="h-5 w-5" aria-hidden />
            表示モード
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {themeOptions.map((mode) => (
              <Button
                key={mode}
                variant={settings.themeMode === mode ? "default" : "outline"}
                size="sm"
                onClick={() => update({ themeMode: mode })}
              >
                {mode}
              </Button>
            ))}
          </div>
        </div>

        <div className="border-b border-[var(--border)] p-4">
          <p className="flex items-center gap-2 text-base font-bold">
            <ImageIcon className="h-5 w-5" aria-hidden />
            背景画像
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {BACKGROUND_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                aria-label="背景画像"
                onClick={() =>
                  update({ background: { kind: "preset", id: preset.id } })
                }
                className={cn(
                  "h-12 w-12 cursor-pointer rounded-[var(--radius)] border border-[var(--border-strong)] focus-visible:outline-[3px] focus-visible:outline-[var(--focus)]",
                  bg.kind === "preset" &&
                    bg.id === preset.id &&
                    "outline-[3px] outline-[var(--accent)] outline-offset-2",
                )}
                style={{ background: preset.css }}
              />
            ))}
            {bg.kind === "upload" && (
              <span
                className="h-12 w-12 rounded-[var(--radius)] border border-[var(--border-strong)] outline-[3px] outline-[var(--accent)] outline-offset-2"
                style={{
                  background: `url("${bg.dataUrl}") center / cover no-repeat`,
                }}
                aria-hidden
              />
            )}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => fileRef.current?.click()}
            >
              <ImageIcon className="h-4 w-4" aria-hidden />
              画像を選ぶ
            </Button>
            <Button
              variant={bg.kind === "none" ? "default" : "outline"}
              size="sm"
              onClick={() => update({ background: { kind: "none" } })}
            >
              背景なし
            </Button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            aria-label="背景画像"
            onChange={onPickFile}
          />
        </div>

        <div className="border-b border-[var(--border)] p-4">
          <p className="flex items-center gap-2 text-base font-bold">
            <Palette className="h-5 w-5" aria-hidden />
            グラフの色
          </p>
          <p className="mt-3 text-sm font-bold">配色セット</p>
          <div className="mt-2 space-y-2">
            {CHART_COLOR_SETS.map((set) => {
              const selected = settings.colorSetId === set.id;
              const lineColor = dark ? set.lineDark : set.lineLight;
              const barColor = dark ? set.barDark : set.barLight;
              return (
                <button
                  key={set.id}
                  type="button"
                  aria-pressed={selected}
                  disabled={!open}
                  onClick={() => update({ colorSetId: set.id })}
                  className={cn(
                    "flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] px-3 py-2 text-left focus-visible:outline-[3px] focus-visible:outline-[var(--focus)]",
                    selected && "border-[var(--accent)] bg-[var(--accent-soft)]",
                  )}
                >
                  <span className="flex-1 text-base font-bold">{set.name}</span>
                  <span
                    className="h-1.5 w-8 shrink-0 rounded-full"
                    style={{ background: lineColor }}
                    aria-hidden
                  />
                  <span
                    className="h-5 w-5 shrink-0 rounded-[4px]"
                    style={{ background: barColor }}
                    aria-hidden
                  />
                  {selected && (
                    <Check className="h-5 w-5 shrink-0" aria-hidden />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-4 pb-12">
          <Button variant="outline" className="w-full" onClick={reset}>
            <RotateCcw className="h-5 w-5" aria-hidden />
            初期値に戻す
          </Button>
        </div>
      </aside>
    </div>
  );
}

/* ---------------------------------- App --------------------------------- */

export function App() {
  const { settings, update, reset, dark } = useSettings();
  const [panelOpen, setPanelOpen] = useState(false);

  const bgCss = backgroundCss(settings.background);

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      {bgCss && (
        <>
          <div
            className="fixed inset-0"
            style={{ background: bgCss }}
            aria-hidden
          />
          <div className="fixed inset-0 bg-[var(--scrim)]" aria-hidden />
        </>
      )}

      <div className="relative">
        <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--surface)] pt-safe">
          <div className="mx-auto flex max-w-3xl items-center gap-2 px-4 py-2">
            <Button
              variant="ghost"
              size="icon"
              aria-label="設定"
              onClick={() => setPanelOpen(true)}
              className="text-[var(--text)]"
            >
              <Menu className="h-6 w-6" aria-hidden />
            </Button>
            <h1 className="flex-1 text-xl font-bold">ダイエット管理</h1>
          </div>
        </header>

        <main className="mx-auto max-w-3xl px-4 py-5 pb-10">
          <SetupBanner />
          <GraphsSection fontSizePercent={settings.fontSizePercent} />
          <GoalSection />
        </main>
      </div>

      <SettingsPanel
        open={panelOpen}
        onClose={() => setPanelOpen(false)}
        settings={settings}
        update={update}
        reset={reset}
        dark={dark}
      />
    </div>
  );
}
