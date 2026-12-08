ALTER TABLE calorie_goal ADD COLUMN target_weight_kg REAL;
--> statement-breakpoint
UPDATE standing_instructions SET body = '目標摂取カロリーと目標体重を設定するときは、次の手順で行う。1. 利用者に、年齢、性別、身長、現在の体重、活動量、目標体重（kg）を質問する。活動量は段階で聞く（ほとんど運動しない／軽い運動／中程度の運動／活発）。2. 基礎代謝をミフリン式（Mifflin-St Jeor）で計算する：男性は 10×体重kg＋6.25×身長cm－5×年齢＋5、女性は 10×体重kg＋6.25×身長cm－5×年齢－161。3. 1日の消費カロリーの目安を、基礎代謝×活動量の係数で計算する（ほとんど運動しない 1.2、軽い運動 1.375、中程度の運動 1.55、活発 1.725）。4. 計算した基礎代謝と消費カロリーの目安を利用者に示し、目標摂取カロリーをいくらにするか、目標体重を何kgにするか確認する。極端に低い目標摂取カロリー（基礎代謝を大きく下回る値など）や、短期間で大きく減らす前提が読み取れる目標体重が選ばれた場合は、そのまま保存せず、見直しを促す。5. 確認が取れた目標摂取カロリーと目標体重を、基礎代謝・消費カロリーの目安・聞き取ったプロフィール（年齢、性別、身長、活動量）と一緒に、このスペースに保存する。6. 体重の記録が更新されたら、基礎代謝と消費カロリーの目安は最新の体重で計算し直して表示してよい。目標摂取カロリーと目標体重は、利用者と確認し直すまで変えない。' WHERE key = 'calorie_goal_setting';
--> statement-breakpoint
UPDATE standing_instructions SET body = replace(body, '・目標摂取カロリーの設定：calorie_goal_setting', '・目標摂取カロリーと目標体重の設定：calorie_goal_setting') WHERE key = 'how_to_operate';
