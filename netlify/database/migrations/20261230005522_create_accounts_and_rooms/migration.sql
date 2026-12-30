CREATE TABLE "accounts" (
	"nick_key" text PRIMARY KEY,
	"nickname" text NOT NULL,
	"salt" text NOT NULL,
	"hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "saved_rooms" (
	"code" text PRIMARY KEY,
	"data" jsonb NOT NULL,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"token_hash" text PRIMARY KEY,
	"nick_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "sessions_nick_key_idx" ON "sessions" ("nick_key");--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_nick_key_accounts_nick_key_fkey" FOREIGN KEY ("nick_key") REFERENCES "accounts"("nick_key") ON DELETE CASCADE;