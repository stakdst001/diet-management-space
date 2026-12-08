CREATE TABLE setup_state (
  id INTEGER PRIMARY KEY,
  completed INTEGER NOT NULL DEFAULT 0,
  completed_at INTEGER
);
--> statement-breakpoint
INSERT INTO setup_state (id, completed) VALUES (1, 0);
--> statement-breakpoint
UPDATE standing_instructions SET body = 'このスペース（ダイエット管理）を移植先で導入した直後に行う初回チュートリアル。セットアップ状態（getSetupStatus アクション）が未完了の間は、このチュートリアルを他の一切（毎日の体重質問を含む）より先に実行すること。手順は次のとおりで、全ての手順が終わるまでセットアップは未完了のままである。1. ダミーデータの削除：clearDummyData アクションで、印（isDummy フラグ）付きのダミーデータを一括削除する。これはチュートリアルの一部として必ず実行すること。ダミーは見え方を確認するためのデータなので、利用者の確認は不要である。2. 聞き取り：利用者に、年齢・性別・身長・現在の体重・活動量・目標体重を聞く。目標体重は必須の聞き取り項目であり、聞き漏らしてはならない。活動量は段階で聞く（ほとんど運動しない／軽い運動／中程度の運動／活発）。3. 目標の保存：基礎代謝（ミフリン式：男性は 10×体重kg＋6.25×身長cm－5×年齢＋5、女性は 10×体重kg＋6.25×身長cm－5×年齢－161）と推定消費カロリー（基礎代謝×活動量の係数：ほとんど運動しない 1.2、軽い運動 1.375、中程度の運動 1.55、活発 1.725）を計算して利用者に示し、目標摂取カロリーと目標体重を確認のうえ、setCalorieGoal アクションでこのスペース自身に保存する。極端な値が選ばれた場合は、そのまま保存せず見直しを促す（calorie_goal_setting の指示に従う）。4. 使い方の案内：毎朝の体重質問があること、食事は食べる前に写真を送ること、画面は見るだけであることを、利用者に簡潔に案内する。5. 完了の記録：ここまで全て終わったら、completeSetup アクションでセットアップ完了を記録する。完了条件は、ダミーデータが残っていないことと、目標（目標体重を含む）が保存されていることであり、completeSetup はこの条件を満たさない間は完了を記録しない。また導入時は、データの参照先がこのスペース（移植先）自身のテーブルとアクションだけであること、毎朝の体重質問（askDailyWeight アクションの定期実行）が移植先で有効になっていることも確認すること。' WHERE key = 'transplant_setup';
--> statement-breakpoint
UPDATE standing_instructions SET body = '日常運用の入口：何をする場合でも、最初に必ず getSetupStatus アクションでセットアップ状態を確認すること。未完了の場合は、他の一切（毎日の体重質問を含む）より先に、transplant_setup の初回チュートリアルを実行すること。セットアップ完了後に、通常の運用に入る。' || body WHERE key = 'how_to_operate';
--> statement-breakpoint
UPDATE standing_instructions SET body = 'ただし、セットアップが未完了（getSetupStatus アクションで確認）の場合は、通常の体重質問をせず、transplant_setup の初回チュートリアルを開始すること。セットアップ完了後の通常運用では、次のとおり行う。' || body WHERE key = 'daily_weight_question';
