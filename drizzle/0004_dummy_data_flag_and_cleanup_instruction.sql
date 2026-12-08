ALTER TABLE meals ADD COLUMN is_dummy INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE exercises ADD COLUMN is_dummy INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE weights ADD COLUMN is_dummy INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE calorie_goal ADD COLUMN is_dummy INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
INSERT INTO standing_instructions (key, body, sort) VALUES ('dummy_data_cleanup', 'このスペースには、見え方を確認するためのダミーデータが入っていることがある。ダミーデータの記録には、実データと区別するための印（isDummy フラグ）が付いている。本格的に使い始めるときは、最初に clearDummyData アクションを実行して、ダミーデータを全て消してから始めること。ダミーデータが残っている間は、それをその人の実データとして扱わない。目標カロリーもダミーの場合は一緒に消えるので、消した後に、あらためて目標カロリーの設定手順に従って設定し直すこと。', 4);
