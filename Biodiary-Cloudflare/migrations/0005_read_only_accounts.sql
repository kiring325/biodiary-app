-- 見学専用アカウント。1 にすると閲覧だけができ、投稿・コメント・いいね・プロフィール変更などは断る。
ALTER TABLE accounts ADD COLUMN read_only INTEGER NOT NULL DEFAULT 0;
