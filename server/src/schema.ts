// Drizzle schema for the diet records.
//
// Tables, all keyed by a local calendar date string (YYYY-MM-DD) so
// "today" and week grouping never depend on timestamps:
//   meals     — one row per food entry in a slot (朝/昼/夜/間食);
//               photo_blob_key optionally points at the meal photo in
//               ctx.blobs (attached by the user's Muse, shown read-only)
//   exercises — one row per exercise entry (kind + minutes only)
//   weights   — one row per recorded weight (optional)
//   standing_instructions — the persistent instructions this space
//               carries so the Muse of whoever receives the space can
//               read and follow them (overall operation map, daily
//               weight question, meal-photo estimation, calorie-goal
//               setting procedure, dummy-data cleanup, and the rule
//               that every weight / meal report is answered in chat
//               with a widget showing this space's same combined
//               graph, rebuilt from the latest records)
//   calorie_goal — at most one row (id = 1): the confirmed daily intake
//               target plus the BMR / TDEE estimates and the profile
//               they were calculated from
//   Every record table carries is_dummy: rows seeded as dummy data
//   (seedDummyData) are flagged 1 so clearDummyData can remove exactly
//   those rows before real use begins; real records are always 0.
//   setup_state — at most one row (id = 1): whether the first-run
//   tutorial (transplant_setup instruction) has been completed at
//   this installation, plus the daily weight-question time (HH:MM)
//   heard in that tutorial. Starts incomplete (completed = 0) on a
//   fresh transplant; completeSetup flips it only after the dummy
//   data is gone, a real goal (incl. target weight) is saved, and
//   the weight-question time is saved.

import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const meals = sqliteTable("meals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  date: text("date").notNull(),
  slot: text("slot", { enum: ["朝", "昼", "夜", "間食"] }).notNull(),
  food: text("food").notNull(),
  kcal: integer("kcal").notNull().default(0),
  proteinG: real("protein_g").notNull().default(0),
  fatG: real("fat_g").notNull().default(0),
  carbG: real("carb_g").notNull().default(0),
  memo: text("memo").notNull().default(""),
  hasVegetable: integer("has_vegetable").notNull().default(0),
  hasProtein: integer("has_protein").notNull().default(0),
  isDummy: integer("is_dummy").notNull().default(0),
  photoBlobKey: text("photo_blob_key"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const exercises = sqliteTable("exercises", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  date: text("date").notNull(),
  kind: text("kind").notNull(),
  minutes: integer("minutes").notNull().default(0),
  isDummy: integer("is_dummy").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const weights = sqliteTable("weights", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  date: text("date").notNull(),
  kg: real("kg").notNull(),
  isDummy: integer("is_dummy").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const standingInstructions = sqliteTable("standing_instructions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  key: text("key").notNull().unique(),
  body: text("body").notNull(),
  sort: integer("sort").notNull().default(0),
});

export const setupState = sqliteTable("setup_state", {
  id: integer("id").primaryKey(),
  completed: integer("completed").notNull().default(0),
  completedAt: integer("completed_at", { mode: "timestamp_ms" }),
  // Daily weight-question time (HH:MM, 24h) heard in the first-run
  // tutorial and saved via setWeightQuestionTime; null until saved.
  // The destination's askDailyWeight schedule is set to this time.
  weightQuestionTime: text("weight_question_time"),
});

export const calorieGoal = sqliteTable("calorie_goal", {
  id: integer("id").primaryKey(),
  targetKcal: integer("target_kcal").notNull(),
  // Confirmed target weight (kg), heard and saved together with the
  // calorie target; null while no target weight has been set.
  targetWeightKg: real("target_weight_kg"),
  bmrKcal: real("bmr_kcal").notNull(),
  tdeeKcal: real("tdee_kcal").notNull(),
  age: integer("age").notNull(),
  sex: text("sex", { enum: ["男性", "女性"] }).notNull(),
  heightCm: real("height_cm").notNull(),
  activityLevel: text("activity_level", {
    enum: ["ほとんど運動しない", "軽い運動", "中程度の運動", "活発"],
  }).notNull(),
  activityFactor: real("activity_factor").notNull(),
  settingWeightKg: real("setting_weight_kg").notNull(),
  isDummy: integer("is_dummy").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
