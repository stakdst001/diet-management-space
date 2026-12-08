INSERT INTO standing_instructions (key, body, sort) VALUES ('chat_graph_report', '体重と食事の報告のたびに、チャットにグラフを出すこと。利用者が体重を報告したとき（毎日の体重質問への回答を含む）も、食事を報告したとき（食事の写真を送ったときを含む）も、その報告をこのスペースに記録した後、必ず毎回、チャットにグラフをウィジェットで出すこと。出すグラフは、このスペースのグラフと同一の構成とすること：左軸が体重（kg）の折れ線、右軸が摂取カロリー（kcal）の棒の二軸グラフで、目標摂取カロリーの点線（右軸）と、目標体重が保存されている場合は目標体重の破線（左軸）を含み、今日の体重・今日のカロリー合計・今日のPFCバランス・凡例・選択中の期間の読み出し行を添えること。期間は、このスペースの初期表示と同じ「日」とすること。グラフの数値は、出す直前にこのスペース自身の最新の記録（listWeights、getAllMeals、getCalorieGoal）から作り直すこと。前回出したグラフや古い数値を使い回してはいけない。体重の軸の範囲は、表示する値と目標体重を合わせたリストの最小値から1kg引いて整数へ切り下げた値から、最大値に1kg足して整数へ切り上げた値までとし、目盛りは1kg刻みとすること。カロリーの軸は下端を0とし、上端は棒と目標線の最大値を切り上げた値とすること。記録だけしてグラフを出さずに終わってはいけない。', 5);
--> statement-breakpoint
UPDATE standing_instructions SET body = body || '・体重と食事の報告時のグラフ表示：chat_graph_report の指示に従う（体重の記録後も食事の記録後も、毎回、チャットにこのスペースと同じグラフをウィジェットで出す）。' WHERE key = 'how_to_operate';
--> statement-breakpoint
UPDATE standing_instructions SET body = body || '記録した後は、chat_graph_report の指示に従い、チャットにこのスペースと同じグラフをウィジェットで出すこと。' WHERE key = 'daily_weight_question';
--> statement-breakpoint
UPDATE standing_instructions SET body = body || '記録した後は、chat_graph_report の指示に従い、チャットにこのスペースと同じグラフをウィジェットで出すこと。' WHERE key = 'meal_photo_estimation';
--> statement-breakpoint
UPDATE standing_instructions SET body = replace(body, '画面は見るだけであること。以上を、利用者に簡潔に案内する。', '体重や食事を報告するたびに、チャットにこのスペースと同じグラフが出ること。画面は見るだけであること。以上を、利用者に簡潔に案内する。') WHERE key = 'transplant_setup';
