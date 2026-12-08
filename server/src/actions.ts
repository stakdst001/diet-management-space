// Actions for ダイエット管理.
//
// The screen is view-only: records are written exclusively by the user's
// own Muse through these actions, following the standing instructions
// stored in the space (getStandingInstructions):
//   - a numeric reply to the daily weight question -> addWeight
//   - a meal photo -> estimate and addMeal (photo attached as a blob)
//   - after EVERY weight report and EVERY meal report is recorded, the
//     chat_graph_report standing instruction applies: the user's Muse
//     presents a widget in chat with the same combined graph as this
//     space (dual axis, goal lines, today's figures, PFC, legend,
//     readout), rebuilt from this space's latest records at that moment
//   - the calorie-goal hearing -> setCalorieGoal
//   - the weight-question time heard in the tutorial -> setWeightQuestionTime
//     (stored on the setup state, read back via getSetupStatus; the
//     destination's askDailyWeight schedule is set to that time)
// askDailyWeight is the scheduled refresh: it wakes the user's agent
// at the saved question time to ask for today's weight when it is not
// yet recorded.
// Setup state gates everything: until the first-run tutorial is
// completed (getSetupStatus / completeSetup), the daily entry points
// start the tutorial instead of normal operation.

import {
  defineAction,
  z,
  type ActionsModule,
  type BlobClient,
  type Ctx,
} from "@hatch/space-sdk";
import { and, asc, desc, eq, gte, lte } from "drizzle-orm";
import * as schema from "./schema";

const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD");

const mealShape = z.object({
  id: z.number(),
  date: z.string(),
  slot: z.enum(["朝", "昼", "夜", "間食"]),
  food: z.string(),
  kcal: z.number(),
  proteinG: z.number(),
  fatG: z.number(),
  carbG: z.number(),
  memo: z.string(),
  hasVegetable: z.boolean(),
  hasProtein: z.boolean(),
  photoUrl: z.string().nullable(),
});

const exerciseShape = z.object({
  id: z.number(),
  date: z.string(),
  kind: z.string(),
  minutes: z.number(),
});

const weightShape = z.object({
  id: z.number(),
  date: z.string(),
  kg: z.number(),
});

const okResponse = z.object({ ok: z.literal(true) });

type MealRow = typeof schema.meals.$inferSelect;
type ExerciseRow = typeof schema.exercises.$inferSelect;
type WeightRow = typeof schema.weights.$inferSelect;

async function toMeal(
  blobs: BlobClient,
  row: MealRow,
): Promise<z.infer<typeof mealShape>> {
  return {
    id: row.id,
    date: row.date,
    slot: row.slot,
    food: row.food,
    kcal: row.kcal,
    proteinG: row.proteinG,
    fatG: row.fatG,
    carbG: row.carbG,
    memo: row.memo,
    hasVegetable: row.hasVegetable === 1,
    hasProtein: row.hasProtein === 1,
    photoUrl: row.photoBlobKey ? await blobs.getUrl(row.photoBlobKey) : null,
  };
}

function toExercise(row: ExerciseRow): z.infer<typeof exerciseShape> {
  return { id: row.id, date: row.date, kind: row.kind, minutes: row.minutes };
}

function toWeight(row: WeightRow): z.infer<typeof weightShape> {
  return { id: row.id, date: row.date, kg: row.kg };
}

const mealInput = {
  date: dateString,
  slot: z.enum(["朝", "昼", "夜", "間食"]),
  food: z.string().trim().min(1).max(200),
  kcal: z.number().int().min(0).max(100000),
  proteinG: z.number().min(0).max(10000),
  fatG: z.number().min(0).max(10000),
  carbG: z.number().min(0).max(10000),
  memo: z.string().max(500),
  hasVegetable: z.boolean(),
  hasProtein: z.boolean(),
  // Optional meal photo (e.g. the photo the user sent their Muse, which
  // estimated this meal from it). JPEG or PNG only; stored in ctx.blobs.
  photo: z
    .object({ dataBase64: z.string().min(1), mimeType: z.string() })
    .optional(),
};

async function storeMealPhoto(
  blobs: BlobClient,
  photo: { dataBase64: string; mimeType: string },
): Promise<string> {
  if (photo.mimeType !== "image/jpeg" && photo.mimeType !== "image/png") {
    throw new Error("写真はJPEGまたはPNG形式で送ってください");
  }
  const bytes = new Uint8Array(Buffer.from(photo.dataBase64, "base64"));
  const key = `meal-photos/${crypto.randomUUID()}`;
  await blobs.put(key, bytes, { contentType: photo.mimeType });
  return key;
}

/* ------------------------- Calorie goal (Mifflin) ------------------------ */

const sexEnum = z.enum(["男性", "女性"]);
const activityEnum = z.enum([
  "ほとんど運動しない",
  "軽い運動",
  "中程度の運動",
  "活発",
]);
type ActivityLevel = z.infer<typeof activityEnum>;

const ACTIVITY_FACTORS: Record<ActivityLevel, number> = {
  "ほとんど運動しない": 1.2,
  "軽い運動": 1.375,
  "中程度の運動": 1.55,
  "活発": 1.725,
};

/** Mifflin-St Jeor basal metabolic rate (kcal/day). */
function calcBmr(
  sex: "男性" | "女性",
  weightKg: number,
  heightCm: number,
  age: number,
): number {
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  return sex === "男性" ? base + 5 : base - 161;
}

const calorieGoalShape = z.object({
  targetKcal: z.number(),
  targetWeightKg: z.number().nullable(),
  bmrKcal: z.number(),
  tdeeKcal: z.number(),
  age: z.number(),
  sex: sexEnum,
  heightCm: z.number(),
  activityLevel: activityEnum,
  activityFactor: z.number(),
  basedOnWeightKg: z.number(),
});

const setGoalResponse = z.object({
  ok: z.literal(true),
  bmrKcal: z.number(),
  tdeeKcal: z.number(),
  targetWeightKg: z.number().nullable(),
});

const askWeightResponse = z.object({
  ok: z.literal(true),
  spawned: z.boolean(),
});

const seedResponse = z.object({
  ok: z.literal(true),
  seeded: z.boolean(),
  weights: z.number(),
  meals: z.number(),
  exercises: z.number(),
  goalSeeded: z.boolean(),
});

const clearResponse = z.object({
  ok: z.literal(true),
  meals: z.number(),
  exercises: z.number(),
  weights: z.number(),
  goalDeleted: z.boolean(),
});

const setupStatusResponse = z.object({
  completed: z.boolean(),
  weightQuestionTime: z.string().nullable(),
  hasDummyData: z.boolean(),
  dummyMeals: z.number(),
  dummyExercises: z.number(),
  dummyWeights: z.number(),
  dummyGoal: z.boolean(),
  hasRealGoal: z.boolean(),
  hasTargetWeight: z.boolean(),
});

/** Counts of the flagged dummy rows still present in this space. */
async function dummyCounts(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const meals = await db
    .select({ id: schema.meals.id })
    .from(schema.meals)
    .where(eq(schema.meals.isDummy, 1));
  const exercises = await db
    .select({ id: schema.exercises.id })
    .from(schema.exercises)
    .where(eq(schema.exercises.isDummy, 1));
  const weights = await db
    .select({ id: schema.weights.id })
    .from(schema.weights)
    .where(eq(schema.weights.isDummy, 1));
  const goalRows = await db
    .select({
      isDummy: schema.calorieGoal.isDummy,
      targetWeightKg: schema.calorieGoal.targetWeightKg,
    })
    .from(schema.calorieGoal)
    .where(eq(schema.calorieGoal.id, 1));
  const goal = goalRows[0];
  return {
    dummyMeals: meals.length,
    dummyExercises: exercises.length,
    dummyWeights: weights.length,
    dummyGoal: goal ? goal.isDummy === 1 : false,
    hasRealGoal: goal ? goal.isDummy === 0 : false,
    // A real goal row always carries its confirmed target kcal
    // (target_kcal is NOT NULL); the target weight is a separate
    // column, so completion checks it explicitly.
    hasTargetWeight: goal
      ? goal.isDummy === 0 && goal.targetWeightKg !== null
      : false,
  };
}

async function setupCompleted(ctx: Ctx): Promise<boolean> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select({ completed: schema.setupState.completed })
    .from(schema.setupState)
    .where(eq(schema.setupState.id, 1));
  return rows[0]?.completed === 1;
}

/** The saved daily weight-question time (HH:MM), or null when unset. */
async function savedWeightQuestionTime(ctx: Ctx): Promise<string | null> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select({ weightQuestionTime: schema.setupState.weightQuestionTime })
    .from(schema.setupState)
    .where(eq(schema.setupState.id, 1));
  return rows[0]?.weightQuestionTime ?? null;
}

export const Actions = {
  getDay: defineAction({
    description: "Returns the meals and exercises recorded for one date.",
    request: z.object({ date: dateString }),
    response: z.object({
      meals: z.array(mealShape),
      exercises: z.array(exerciseShape),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const mealRows = await db
        .select()
        .from(schema.meals)
        .where(eq(schema.meals.date, args.date))
        .orderBy(asc(schema.meals.id));
      const exerciseRows = await db
        .select()
        .from(schema.exercises)
        .where(eq(schema.exercises.date, args.date))
        .orderBy(asc(schema.exercises.id));
      return {
        meals: await Promise.all(
          mealRows.map((row) => toMeal(ctx.blobs, row)),
        ),
        exercises: exerciseRows.map(toExercise),
      };
    },
  }),

  getRange: defineAction({
    description:
      "Returns meals between two dates (inclusive) plus all weight records, for the week view.",
    request: z.object({ from: dateString, to: dateString }),
    response: z.object({
      meals: z.array(mealShape),
      weights: z.array(weightShape),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const mealRows = await db
        .select()
        .from(schema.meals)
        .where(
          and(
            gte(schema.meals.date, args.from),
            lte(schema.meals.date, args.to),
          ),
        )
        .orderBy(asc(schema.meals.date), asc(schema.meals.id));
      const weightRows = await db
        .select()
        .from(schema.weights)
        .orderBy(asc(schema.weights.date), asc(schema.weights.id));
      return {
        meals: await Promise.all(
          mealRows.map((row) => toMeal(ctx.blobs, row)),
        ),
        weights: weightRows.map(toWeight),
      };
    },
  }),

  getAllMeals: defineAction({
    description:
      "Returns every meal record, oldest date first, for the history graphs.",
    request: z.object({}),
    response: z.object({ meals: z.array(mealShape) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const mealRows = await db
        .select()
        .from(schema.meals)
        .orderBy(asc(schema.meals.date), asc(schema.meals.id));
      return {
        meals: await Promise.all(
          mealRows.map((row) => toMeal(ctx.blobs, row)),
        ),
      };
    },
  }),

  addMeal: defineAction({
    description:
      "Adds one meal entry and returns its id. After recording a meal the user reported (including from a photo), follow the chat_graph_report standing instruction: present the space's combined graph as a widget in chat, rebuilt from the latest records — this applies every time, without exception.",
    request: z.object(mealInput),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const photoBlobKey = args.photo
        ? await storeMealPhoto(ctx.blobs, args.photo)
        : null;
      const result = await db
        .insert(schema.meals)
        .values({
          date: args.date,
          slot: args.slot,
          food: args.food,
          kcal: args.kcal,
          proteinG: args.proteinG,
          fatG: args.fatG,
          carbG: args.carbG,
          memo: args.memo,
          hasVegetable: args.hasVegetable ? 1 : 0,
          hasProtein: args.hasProtein ? 1 : 0,
          photoBlobKey,
        })
        .returning({ id: schema.meals.id });
      const inserted = result[0];
      if (!inserted) throw new Error("addMeal: insert returned no rows");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  updateMeal: defineAction({
    description: "Updates one meal entry by id.",
    request: z.object({ id: z.number().int().positive(), ...mealInput }),
    response: okResponse,
    handler: async (ctx, args): Promise<z.infer<typeof okResponse>> => {
      const db = ctx.db<typeof schema>();
      const patch: Partial<typeof schema.meals.$inferInsert> = {
        date: args.date,
        slot: args.slot,
        food: args.food,
        kcal: args.kcal,
        proteinG: args.proteinG,
        fatG: args.fatG,
        carbG: args.carbG,
        memo: args.memo,
        hasVegetable: args.hasVegetable ? 1 : 0,
        hasProtein: args.hasProtein ? 1 : 0,
      };
      if (args.photo) {
        patch.photoBlobKey = await storeMealPhoto(ctx.blobs, args.photo);
      }
      await db
        .update(schema.meals)
        .set(patch)
        .where(eq(schema.meals.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteMeal: defineAction({
    description: "Deletes one meal entry by id.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    handler: async (ctx, args): Promise<z.infer<typeof okResponse>> => {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select({ photoBlobKey: schema.meals.photoBlobKey })
        .from(schema.meals)
        .where(eq(schema.meals.id, args.id));
      await db.delete(schema.meals).where(eq(schema.meals.id, args.id));
      const key = rows[0]?.photoBlobKey;
      if (key) await ctx.blobs.delete(key);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addExercise: defineAction({
    description: "Adds one exercise entry (kind and minutes) and returns its id.",
    request: z.object({
      date: dateString,
      kind: z.string().trim().min(1).max(100),
      minutes: z.number().int().min(0).max(100000),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const result = await db
        .insert(schema.exercises)
        .values({ date: args.date, kind: args.kind, minutes: args.minutes })
        .returning({ id: schema.exercises.id });
      const inserted = result[0];
      if (!inserted) throw new Error("addExercise: insert returned no rows");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  updateExercise: defineAction({
    description: "Updates one exercise entry by id.",
    request: z.object({
      id: z.number().int().positive(),
      date: dateString,
      kind: z.string().trim().min(1).max(100),
      minutes: z.number().int().min(0).max(100000),
    }),
    response: okResponse,
    handler: async (ctx, args): Promise<z.infer<typeof okResponse>> => {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.exercises)
        .set({ date: args.date, kind: args.kind, minutes: args.minutes })
        .where(eq(schema.exercises.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteExercise: defineAction({
    description: "Deletes one exercise entry by id.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    handler: async (ctx, args): Promise<z.infer<typeof okResponse>> => {
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.exercises)
        .where(eq(schema.exercises.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addWeight: defineAction({
    description:
      "Adds one weight record (date and kg) and returns its id. After recording a weight the user reported (including a reply to the daily weight question), follow the chat_graph_report standing instruction: present the space's combined graph as a widget in chat, rebuilt from the latest records — this applies every time, without exception.",
    request: z.object({
      date: dateString,
      kg: z.number().min(1).max(1000),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const result = await db
        .insert(schema.weights)
        .values({ date: args.date, kg: args.kg })
        .returning({ id: schema.weights.id });
      const inserted = result[0];
      if (!inserted) throw new Error("addWeight: insert returned no rows");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  updateWeight: defineAction({
    description: "Updates one weight record by id.",
    request: z.object({
      id: z.number().int().positive(),
      date: dateString,
      kg: z.number().min(1).max(1000),
    }),
    response: okResponse,
    handler: async (ctx, args): Promise<z.infer<typeof okResponse>> => {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.weights)
        .set({ date: args.date, kg: args.kg })
        .where(eq(schema.weights.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteWeight: defineAction({
    description: "Deletes one weight record by id.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    handler: async (ctx, args): Promise<z.infer<typeof okResponse>> => {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.weights).where(eq(schema.weights.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  listWeights: defineAction({
    description: "Lists all weight records, newest date first.",
    request: z.object({}),
    response: z.object({ weights: z.array(weightShape) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.weights)
        .orderBy(desc(schema.weights.date), desc(schema.weights.id));
      return { weights: rows.map(toWeight) };
    },
  }),

  getStandingInstructions: defineAction({
    description:
      "Returns the standing instructions stored in this space. The Muse serving the user reads these and follows them: the first-run tutorial for a fresh installation (transplant_setup — run it before anything else while getSetupStatus reports setup uncompleted), how to ask for and record the daily weight, how to record a meal from a photo, how to set the calorie goal, and chat_graph_report — after every weight or meal report is recorded, present this space's combined graph as a widget in chat, rebuilt from the latest records. All instructions operate on this space's own data only.",
    request: z.object({}),
    response: z.object({
      instructions: z.array(
        z.object({ key: z.string(), body: z.string() }),
      ),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.standingInstructions)
        .orderBy(
          asc(schema.standingInstructions.sort),
          asc(schema.standingInstructions.id),
        );
      return {
        instructions: rows.map((row) => ({ key: row.key, body: row.body })),
      };
    },
  }),

  setCalorieGoal: defineAction({
    description:
      "Saves the confirmed daily calorie-intake goal and the confirmed target weight (kg). Call this only after hearing the user's age, sex, height, current weight, activity level and target weight in chat and confirming both targets with the user (see the calorie_goal_setting standing instruction). BMR (Mifflin-St Jeor) and the TDEE estimate are calculated here from the profile and stored together with the targets. When targetWeightKg is omitted, a previously saved target weight is kept.",
    request: z.object({
      targetKcal: z.number().int().min(1).max(100000),
      targetWeightKg: z.number().min(1).max(1000).optional(),
      age: z.number().int().min(1).max(150),
      sex: sexEnum,
      heightCm: z.number().min(50).max(300),
      activityLevel: activityEnum,
      weightKg: z.number().min(1).max(1000),
    }),
    response: setGoalResponse,
    handler: async (
      ctx,
      args,
    ): Promise<z.infer<typeof setGoalResponse>> => {
      const db = ctx.db<typeof schema>();
      const activityFactor = ACTIVITY_FACTORS[args.activityLevel];
      const bmrKcal = calcBmr(
        args.sex,
        args.weightKg,
        args.heightCm,
        args.age,
      );
      const tdeeKcal = bmrKcal * activityFactor;
      const existingRows = await db
        .select({ targetWeightKg: schema.calorieGoal.targetWeightKg })
        .from(schema.calorieGoal)
        .where(eq(schema.calorieGoal.id, 1));
      const targetWeightKg =
        args.targetWeightKg ?? existingRows[0]?.targetWeightKg ?? null;
      await db
        .insert(schema.calorieGoal)
        .values({
          id: 1,
          targetKcal: args.targetKcal,
          targetWeightKg,
          bmrKcal,
          tdeeKcal,
          age: args.age,
          sex: args.sex,
          heightCm: args.heightCm,
          activityLevel: args.activityLevel,
          activityFactor,
          settingWeightKg: args.weightKg,
          isDummy: 0,
        })
        .onConflictDoUpdate({
          target: schema.calorieGoal.id,
          set: {
            targetKcal: args.targetKcal,
            targetWeightKg,
            bmrKcal,
            tdeeKcal,
            age: args.age,
            sex: args.sex,
            heightCm: args.heightCm,
            activityLevel: args.activityLevel,
            activityFactor,
            settingWeightKg: args.weightKg,
            isDummy: 0,
          },
        });
      ctx.invalidateQueries();
      return { ok: true, bmrKcal, tdeeKcal, targetWeightKg };
    },
  }),

  getCalorieGoal: defineAction({
    description:
      "Returns the saved calorie goal, or goal: null when none is set. The BMR and TDEE values are recomputed from the latest recorded weight when one exists (the target itself never changes until it is re-confirmed with the user); basedOnWeightKg says which weight the returned estimates use.",
    request: z.object({}),
    response: z.object({ goal: calorieGoalShape.nullable() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const goalRows = await db
        .select()
        .from(schema.calorieGoal)
        .where(eq(schema.calorieGoal.id, 1));
      const goal = goalRows[0];
      if (!goal) return { goal: null };
      const latestWeights = await db
        .select()
        .from(schema.weights)
        .orderBy(desc(schema.weights.date), desc(schema.weights.id))
        .limit(1);
      const latest = latestWeights[0];
      const basedOnWeightKg = latest ? latest.kg : goal.settingWeightKg;
      const bmrKcal = latest
        ? calcBmr(goal.sex, latest.kg, goal.heightCm, goal.age)
        : goal.bmrKcal;
      const tdeeKcal = latest ? bmrKcal * goal.activityFactor : goal.tdeeKcal;
      return {
        goal: {
          targetKcal: goal.targetKcal,
          targetWeightKg: goal.targetWeightKg,
          bmrKcal,
          tdeeKcal,
          age: goal.age,
          sex: goal.sex,
          heightCm: goal.heightCm,
          activityLevel: goal.activityLevel,
          activityFactor: goal.activityFactor,
          basedOnWeightKg,
        },
      };
    },
  }),

  seedDummyData: defineAction({
    description:
      "Seeds the flagged dummy data (isDummy) used to preview how the space looks: 14 days of weights, 7 days of meals, a few exercises, and a dummy calorie goal with a dummy target weight (60.0 kg), in a relative date window ending tomorrow so the viewer's today is always covered. Does nothing when a current dummy window is already seeded; replaces a stale dummy window; never touches real records and never overwrites an existing real calorie goal. Runs against the shipped space; the recipient's Muse removes it all with clearDummyData before real use.",
    request: z.object({}),
    response: seedResponse,
    handler: async (ctx): Promise<z.infer<typeof seedResponse>> => {
      const db = ctx.db<typeof schema>();
      const keyFor = (offset: number): string => {
        const d = new Date();
        d.setDate(d.getDate() - offset);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      };
      // The seeded window ends tomorrow (keyFor(-1)), not today: the
      // server's calendar day and the viewer's local day can differ by
      // one (timezone), and the viewer's "today" must always fall on a
      // seeded day that has meals, an exercise, and a weight — otherwise
      // the page opens with today empty. If dummy rows already exist
      // but their window has gone stale (newest dummy date is not
      // keyFor(-1)), they are replaced with a fresh window; real
      // (non-dummy) rows and a real calorie goal are never touched.
      const expectedNewest = keyFor(-1);
      const existing = await db
        .select({ date: schema.weights.date })
        .from(schema.weights)
        .where(eq(schema.weights.isDummy, 1))
        .orderBy(desc(schema.weights.date))
        .limit(1);
      if (existing.length > 0) {
        if (existing[0]?.date === expectedNewest) {
          // The window is current; still make sure the dummy goal
          // carries its dummy target weight (60.0 kg) — a goal seeded
          // before target weights existed has none.
          await db
            .update(schema.calorieGoal)
            .set({ targetWeightKg: 60.0 })
            .where(
              and(
                eq(schema.calorieGoal.id, 1),
                eq(schema.calorieGoal.isDummy, 1),
              ),
            );
          return {
            ok: true,
            seeded: false,
            weights: 0,
            meals: 0,
            exercises: 0,
            goalSeeded: false,
          };
        }
        await db.delete(schema.meals).where(eq(schema.meals.isDummy, 1));
        await db
          .delete(schema.exercises)
          .where(eq(schema.exercises.isDummy, 1));
        await db.delete(schema.weights).where(eq(schema.weights.isDummy, 1));
        await db
          .delete(schema.calorieGoal)
          .where(eq(schema.calorieGoal.isDummy, 1));
      }
      const weightValues = [
        63.8, 63.6, 63.7, 63.4, 63.5, 63.2, 63.3, 63.1, 63.2, 63.0, 63.1,
        62.9, 63.0, 62.9,
      ];
      for (let i = 0; i < weightValues.length; i++) {
        await db.insert(schema.weights).values({
          date: keyFor(weightValues.length - 2 - i),
          kg: weightValues[i] ?? 63,
          isDummy: 1,
        });
      }
      type DummyMeal = {
        slot: "朝" | "昼" | "夜" | "間食";
        food: string;
        kcal: number;
        proteinG: number;
        fatG: number;
        carbG: number;
        hasVegetable: boolean;
        hasProtein: boolean;
      };
      const days: { offset: number; meals: DummyMeal[] }[] = [
        {
          offset: -1,
          meals: [
            { slot: "朝", food: "ご飯と目玉焼きと味噌汁", kcal: 520, proteinG: 20, fatG: 18, carbG: 65, hasVegetable: true, hasProtein: true },
            { slot: "昼", food: "親子丼", kcal: 680, proteinG: 32, fatG: 18, carbG: 92, hasVegetable: false, hasProtein: true },
            { slot: "夜", food: "焼き魚と煮物", kcal: 520, proteinG: 30, fatG: 16, carbG: 60, hasVegetable: true, hasProtein: true },
          ],
        },
        {
          offset: 5,
          meals: [
            { slot: "朝", food: "トーストとゆで卵", kcal: 430, proteinG: 16, fatG: 14, carbG: 55, hasVegetable: false, hasProtein: true },
            { slot: "昼", food: "うどんと天ぷら", kcal: 560, proteinG: 18, fatG: 16, carbG: 80, hasVegetable: false, hasProtein: true },
            { slot: "夜", food: "野菜炒めとご飯", kcal: 490, proteinG: 20, fatG: 15, carbG: 62, hasVegetable: true, hasProtein: true },
          ],
        },
        {
          offset: 4,
          meals: [
            { slot: "朝", food: "オートミールとヨーグルト", kcal: 500, proteinG: 18, fatG: 15, carbG: 70, hasVegetable: false, hasProtein: true },
            { slot: "昼", food: "唐揚げ定食", kcal: 640, proteinG: 30, fatG: 24, carbG: 72, hasVegetable: true, hasProtein: true },
            { slot: "夜", food: "麻婆豆腐とご飯", kcal: 510, proteinG: 22, fatG: 18, carbG: 60, hasVegetable: true, hasProtein: true },
          ],
        },
        {
          offset: 3,
          meals: [
            { slot: "朝", food: "シリアルと牛乳", kcal: 380, proteinG: 12, fatG: 8, carbG: 62, hasVegetable: false, hasProtein: true },
            { slot: "昼", food: "サラダチキンサンド", kcal: 520, proteinG: 28, fatG: 14, carbG: 55, hasVegetable: true, hasProtein: true },
            { slot: "夜", food: "鮭のホイル焼きとご飯", kcal: 490, proteinG: 26, fatG: 15, carbG: 58, hasVegetable: true, hasProtein: true },
          ],
        },
        {
          offset: 2,
          meals: [
            { slot: "朝", food: "パンとスクランブルエッグ", kcal: 540, proteinG: 20, fatG: 20, carbG: 66, hasVegetable: false, hasProtein: true },
            { slot: "昼", food: "ラーメン", kcal: 700, proteinG: 28, fatG: 26, carbG: 84, hasVegetable: false, hasProtein: true },
            { slot: "夜", food: "豚の生姜焼きとご飯", kcal: 540, proteinG: 30, fatG: 18, carbG: 60, hasVegetable: true, hasProtein: true },
          ],
        },
        {
          offset: 1,
          meals: [
            { slot: "朝", food: "ご飯と納豆と味噌汁", kcal: 460, proteinG: 18, fatG: 10, carbG: 70, hasVegetable: true, hasProtein: true },
            { slot: "昼", food: "パスタ", kcal: 580, proteinG: 20, fatG: 18, carbG: 78, hasVegetable: false, hasProtein: true },
            { slot: "夜", food: "鶏の照り焼きとサラダ", kcal: 480, proteinG: 30, fatG: 14, carbG: 52, hasVegetable: true, hasProtein: true },
          ],
        },
        {
          offset: 0,
          meals: [
            { slot: "朝", food: "ご飯と焼き鮭と味噌汁", kcal: 480, proteinG: 28, fatG: 12, carbG: 62, hasVegetable: true, hasProtein: true },
            { slot: "昼", food: "鶏むね肉のサラダとおにぎり", kcal: 620, proteinG: 38, fatG: 14, carbG: 80, hasVegetable: true, hasProtein: true },
            { slot: "夜", food: "豆腐ハンバーグと野菜炒め", kcal: 420, proteinG: 24, fatG: 14, carbG: 45, hasVegetable: true, hasProtein: true },
            { slot: "間食", food: "ヨーグルト", kcal: 90, proteinG: 6, fatG: 2, carbG: 12, hasVegetable: false, hasProtein: true },
          ],
        },
      ];
      let mealCount = 0;
      for (const day of days) {
        for (const m of day.meals) {
          await db.insert(schema.meals).values({
            date: keyFor(day.offset),
            slot: m.slot,
            food: m.food,
            kcal: m.kcal,
            proteinG: m.proteinG,
            fatG: m.fatG,
            carbG: m.carbG,
            memo: "",
            hasVegetable: m.hasVegetable ? 1 : 0,
            hasProtein: m.hasProtein ? 1 : 0,
            isDummy: 1,
          });
          mealCount += 1;
        }
      }
      const dummyExercises = [
        { offset: 4, kind: "ウォーキング", minutes: 30 },
        { offset: 2, kind: "筋トレ", minutes: 20 },
        { offset: 0, kind: "ウォーキング", minutes: 45 },
        { offset: -1, kind: "筋トレ", minutes: 20 },
      ];
      for (const ex of dummyExercises) {
        await db.insert(schema.exercises).values({
          date: keyFor(ex.offset),
          kind: ex.kind,
          minutes: ex.minutes,
          isDummy: 1,
        });
      }
      let goalSeeded = false;
      const goalRows = await db
        .select({ id: schema.calorieGoal.id })
        .from(schema.calorieGoal)
        .where(eq(schema.calorieGoal.id, 1));
      if (goalRows.length === 0) {
        const settingWeightKg = 62.9;
        const bmrKcal = calcBmr("女性", settingWeightKg, 160, 35);
        const activityFactor = ACTIVITY_FACTORS["軽い運動"];
        await db.insert(schema.calorieGoal).values({
          id: 1,
          targetKcal: 1600,
          targetWeightKg: 60.0,
          bmrKcal,
          tdeeKcal: bmrKcal * activityFactor,
          age: 35,
          sex: "女性",
          heightCm: 160,
          activityLevel: "軽い運動",
          activityFactor,
          settingWeightKg,
          isDummy: 1,
        });
        goalSeeded = true;
      }
      ctx.invalidateQueries();
      return {
        ok: true,
        seeded: true,
        weights: weightValues.length,
        meals: mealCount,
        exercises: dummyExercises.length,
        goalSeeded,
      };
    },
  }),

  clearDummyData: defineAction({
    description:
      "Deletes every dummy record (isDummy flag) — dummy meals, exercises, weights, and the dummy calorie goal — and returns how many were removed. Real records are never touched. The recipient's Muse runs this first when the user starts using the space for real (see the dummy_data_cleanup standing instruction).",
    request: z.object({}),
    response: clearResponse,
    handler: async (ctx): Promise<z.infer<typeof clearResponse>> => {
      const db = ctx.db<typeof schema>();
      const mealRows = await db
        .select({ id: schema.meals.id })
        .from(schema.meals)
        .where(eq(schema.meals.isDummy, 1));
      const exerciseRows = await db
        .select({ id: schema.exercises.id })
        .from(schema.exercises)
        .where(eq(schema.exercises.isDummy, 1));
      const weightRows = await db
        .select({ id: schema.weights.id })
        .from(schema.weights)
        .where(eq(schema.weights.isDummy, 1));
      const goalRows = await db
        .select({ id: schema.calorieGoal.id })
        .from(schema.calorieGoal)
        .where(
          and(
            eq(schema.calorieGoal.id, 1),
            eq(schema.calorieGoal.isDummy, 1),
          ),
        );
      await db.delete(schema.meals).where(eq(schema.meals.isDummy, 1));
      await db
        .delete(schema.exercises)
        .where(eq(schema.exercises.isDummy, 1));
      await db.delete(schema.weights).where(eq(schema.weights.isDummy, 1));
      if (goalRows.length > 0) {
        await db
          .delete(schema.calorieGoal)
          .where(eq(schema.calorieGoal.isDummy, 1));
      }
      ctx.invalidateQueries();
      return {
        ok: true,
        meals: mealRows.length,
        exercises: exerciseRows.length,
        weights: weightRows.length,
        goalDeleted: goalRows.length > 0,
      };
    },
  }),

  getSetupStatus: defineAction({
    description:
      "Returns this installation's setup state: whether the first-run tutorial is completed, the saved daily weight-question time (weightQuestionTime, HH:MM; null until the tutorial saves it via setWeightQuestionTime), whether flagged dummy data is still present, and whether a real confirmed goal is saved (hasRealGoal: target kcal; hasTargetWeight: target weight). A fresh transplant starts uncompleted. The Muse serving the user must check this first; while uncompleted, the tutorial (transplant_setup instruction) takes priority over all normal operation, including the daily weight question.",
    request: z.object({}),
    response: setupStatusResponse,
    handler: async (ctx): Promise<z.infer<typeof setupStatusResponse>> => {
      const counts = await dummyCounts(ctx);
      return {
        completed: await setupCompleted(ctx),
        weightQuestionTime: await savedWeightQuestionTime(ctx),
        hasDummyData:
          counts.dummyMeals > 0 ||
          counts.dummyExercises > 0 ||
          counts.dummyWeights > 0 ||
          counts.dummyGoal,
        ...counts,
      };
    },
  }),

  setWeightQuestionTime: defineAction({
    description:
      "Saves the daily weight-question time (HH:MM, 24-hour) heard from the user in the first-run tutorial (default 7:00 when the user has no preference). Stored on the setup state and readable via getSetupStatus (weightQuestionTime). After saving, set this space's askDailyWeight schedule to this time in the destination environment; if the schedule time cannot be changed there, tell the user it stays at the initial time (see the transplant_setup instruction).",
    request: z.object({
      time: z
        .string()
        .regex(
          /^([01]?\d|2[0-3]):[0-5]\d$/,
          "time must be HH:MM (24-hour)",
        ),
    }),
    response: z.object({
      ok: z.literal(true),
      weightQuestionTime: z.string(),
    }),
    handler: async (
      ctx,
      args,
    ): Promise<{
      ok: true;
      weightQuestionTime: string;
    }> => {
      const db = ctx.db<typeof schema>();
      const [hour = "0", minute = "00"] = args.time.split(":");
      const normalized = `${hour.padStart(2, "0")}:${minute}`;
      await db
        .insert(schema.setupState)
        .values({ id: 1, completed: 0, weightQuestionTime: normalized })
        .onConflictDoUpdate({
          target: schema.setupState.id,
          set: { weightQuestionTime: normalized },
        });
      ctx.invalidateQueries();
      return { ok: true, weightQuestionTime: normalized };
    },
  }),

  completeSetup: defineAction({
    description:
      "Records that the first-run tutorial is complete. Refuses (error) while any flagged dummy data remains, while no real calorie goal is saved (the confirmed target kcal, saved via setCalorieGoal), while that goal has no confirmed target weight, or while no weight-question time is saved (setWeightQuestionTime), so setup can never be marked complete before the tutorial's completion conditions are actually met. Call this only as the tutorial's final step.",
    request: z.object({}),
    response: okResponse,
    handler: async (ctx): Promise<z.infer<typeof okResponse>> => {
      const counts = await dummyCounts(ctx);
      if (
        counts.dummyMeals > 0 ||
        counts.dummyExercises > 0 ||
        counts.dummyWeights > 0 ||
        counts.dummyGoal
      ) {
        throw new Error(
          "ダミーデータが残っているため、セットアップを完了できません。先に clearDummyData でダミーデータを削除してください",
        );
      }
      if (!counts.hasRealGoal) {
        throw new Error(
          "目標摂取カロリーが保存されていないため、セットアップを完了できません。先に聞き取りを行い、利用者の確認が取れた目標摂取カロリーを setCalorieGoal で保存してください",
        );
      }
      if (!counts.hasTargetWeight) {
        throw new Error(
          "目標体重が保存されていないため、セットアップを完了できません。先に利用者に目標体重を確認し、setCalorieGoal で保存してください",
        );
      }
      if ((await savedWeightQuestionTime(ctx)) === null) {
        throw new Error(
          "体重を質問する時刻が保存されていないため、セットアップを完了できません。先に利用者に時刻を確認し、setWeightQuestionTime で保存してください",
        );
      }
      const db = ctx.db<typeof schema>();
      await db
        .insert(schema.setupState)
        .values({ id: 1, completed: 1, completedAt: new Date() })
        .onConflictDoUpdate({
          target: schema.setupState.id,
          set: { completed: 1, completedAt: new Date() },
        });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  askDailyWeight: defineAction({
    description:
      "Daily refresh at the saved weight-question time: wakes the user's agent. While setup is uncompleted it starts the first-run tutorial instead of the weight question; once setup is complete it checks whether today's weight is already recorded in this space and, only if it is not, asks the user for it in chat; after the reply is recorded, the woken agent presents the space's combined graph in chat per the chat_graph_report standing instruction. The schedule for this action is set to the weightQuestionTime saved in the tutorial (see getSetupStatus). Runs silently; never call this from the page.",
    request: z.object({}),
    response: askWeightResponse,
    handler: async (ctx): Promise<z.infer<typeof askWeightResponse>> => {
      const now = new Date();
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      const completed = await setupCompleted(ctx);
      const questionTime = await savedWeightQuestionTime(ctx);
      const message = completed
        ? [
            `あなたは、あなたが導入されているスペース「ダイエット管理」自身の毎日の担当です。この定期実行は、保存された体重質問時刻（${questionTime ?? "7:00"}）に定時で実行されています。参照・記録するのは、必ずこのスペース（移植先）自身のアクションとデータだけです。移植元や他のスペースのデータを参照してはいけません。次の手順で実行してください。`,
            "1. このスペースのアクション getStandingInstructions を呼び、key が daily_weight_question の恒常的な指示を読んでください。",
            "2. あなたのローカル日付で今日の日付（YYYY-MM-DD）を求め、このスペースのアクション listWeights で、このスペース自身の体重記録を確認し、今日の日付の体重がすでに記録されているか調べてください。",
            "3. すでに記録されている場合は、利用者に何も送らず、静かに終了してください。",
            "4. 記録されていない場合は、その恒常的な指示に従い、利用者に「今日の体重はどれくらいですか」と質問するメッセージを送ってください。利用者が数値で答えたら、その数値を今日の体重として addWeight アクションで記録してください。答えが数値として読めない場合は、記録せず、もう一度たずねてください。記録した後は、key が chat_graph_report の恒常的な指示に従い、最新の記録から作り直した、このスペースと同じグラフをウィジェットでチャットに出してください。",
          ].join("\n")
        : [
            "あなたは、あなたが導入されているスペース「ダイエット管理」自身の毎朝の担当です。参照・記録するのは、必ずこのスペース（移植先）自身のアクションとデータだけです。移植元や他のスペースのデータを参照してはいけません。",
            "このスペースのセットアップはまだ完了していません（getSetupStatus アクションで確認できます）。今日は通常の体重質問をせず、初回チュートリアルを開始してください。次の手順で実行してください。",
            "1. このスペースのアクション getStandingInstructions を呼び、key が transplant_setup の恒常的な指示（初回チュートリアル）を読んでください。",
            "2. その指示の手順どおりに進めてください：clearDummyData でダミーデータを一括削除し（利用者の確認は不要）、利用者に年齢・性別・身長・現在の体重・活動量・目標体重・毎日体重を質問する時刻を聞き（目標体重は必須。質問時刻は希望を聞き、指定がなければ初期値の7:00を提案して確認する）、基礎代謝と推定消費カロリーを示し、それらをもとにした目標摂取カロリーの案を提示して必ず利用者の確認を取り（目標摂取カロリーは必須の確認項目。利用者が希望値を述べればそれを尊重して採用し、極端な値の場合のみ理由を示して見直しを促す）、目標体重も確認のうえ、両方を setCalorieGoal で保存し、確認した質問時刻を setWeightQuestionTime で保存し、保存した時刻に合わせてこのスペースの askDailyWeight の定期実行の時刻をこの環境で設定してください（時刻を変更できない環境では、初期の時刻のままになる旨を利用者に伝えてください）。使い方の案内では、毎日の体重質問は設定した時刻に定時で届くこと、食事のたびに食べる前に写真を撮って送ること（写真から推定カロリーとPFCを見積もって記録すること）、体重や食事を報告するたびにチャットにこのスペースと同じグラフが出ることを明示してください。",
            "3. 全ての手順が終わったら、completeSetup アクションでセットアップ完了を記録してください。途中で終わった場合は完了を記録せず、セットアップ未完了のままにしてください（次回、続きから再開できます）。",
          ].join("\n");
      const result = await ctx.agent.spawnTask(message, {
        dedupeKey: `daily-weight-question:${today}`,
      });
      return { ok: true, spawned: result.ok };
    },
  }),
} satisfies ActionsModule;
