ALTER TABLE meals ADD COLUMN photo_blob_key TEXT;
--> statement-breakpoint
CREATE TABLE standing_instructions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  body TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE calorie_goal (
  id INTEGER PRIMARY KEY,
  target_kcal INTEGER NOT NULL,
  bmr_kcal REAL NOT NULL,
  tdee_kcal REAL NOT NULL,
  age INTEGER NOT NULL,
  sex TEXT NOT NULL,
  height_cm REAL NOT NULL,
  activity_level TEXT NOT NULL,
  activity_factor REAL NOT NULL,
  setting_weight_kg REAL NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
INSERT INTO standing_instructions (key, body, sort) VALUES ('daily_weight_question', '毎日朝に、その日の体重がこのスペース（ダイエット管理）にまだ記録されているか確認する。記録されていなければ、利用者に「今日の体重はどれくらいですか」と質問するメッセージを送る。すでにその日の体重が記録されていれば、質問しない。利用者が質問に答えたら、答えが数値として読める場合は、その数値（kg）をその日の体重として、このスペースの体重記録に追加する。答えが数値として読めない場合は、記録せず、もう一度たずねる。', 1);
--> statement-breakpoint
INSERT INTO standing_instructions (key, body, sort) VALUES ('meal_photo_estimation', '食事の写真が送られてきたら、写真から料理名と推定カロリー、推定PFC（たんぱく質・脂質・炭水化物）を見積もり、その食事としてこのスペースの食事記録に追加する。朝・昼・夜・間食のどれかは、送られた時刻から推定し、判断できない場合は利用者に確認する。推定であることは「カロリー（目安）」として扱い、正確な値のように扱わない。写真は、その食事記録に添付して残す。', 2);
--> statement-breakpoint
INSERT INTO standing_instructions (key, body, sort) VALUES ('calorie_goal_setting', '目標摂取カロリーを設定するときは、次の手順で行う。1. 利用者に、年齢、性別、身長、現在の体重、活動量を質問する。活動量は段階で聞く（ほとんど運動しない／軽い運動／中程度の運動／活発）。2. 基礎代謝をミフリン式（Mifflin-St Jeor）で計算する：男性は 10×体重kg＋6.25×身長cm－5×年齢＋5、女性は 10×体重kg＋6.25×身長cm－5×年齢－161。3. 1日の消費カロリーの目安を、基礎代謝×活動量の係数で計算する（ほとんど運動しない 1.2、軽い運動 1.375、中程度の運動 1.55、活発 1.725）。4. 計算した基礎代謝と消費カロリーの目安を利用者に示し、目標摂取カロリーをいくらにするか確認する。極端に低い値（基礎代謝を大きく下回る値など）が選ばれた場合は、そのまま保存せず、見直しを促す。5. 確認が取れた目標摂取カロリーを、基礎代謝・消費カロリーの目安・聞き取ったプロフィール（年齢、性別、身長、活動量）と一緒に、このスペースに保存する。6. 体重の記録が更新されたら、基礎代謝と消費カロリーの目安は最新の体重で計算し直して表示してよい。目標摂取カロリー自体は、利用者と確認し直すまで変えない。', 3);
