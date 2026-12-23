-- CreateEnum
CREATE TYPE "PostStatus" AS ENUM ('pending', 'scheduled', 'posted', 'ignored');

-- CreateTable
CREATE TABLE "posts" (
    "id" UUID NOT NULL,
    "mezon_message_id" TEXT NOT NULL,
    "mezon_channel_id" TEXT NOT NULL,
    "author_mezon_id" TEXT NOT NULL,
    "author_name" TEXT NOT NULL,
    "raw_content" TEXT NOT NULL,
    "final_content" TEXT NOT NULL,
    "content_hash" VARCHAR(64) NOT NULL,
    "is_duplicate" BOOLEAN NOT NULL DEFAULT false,
    "duplicate_of_id" UUID,
    "include_url" BOOLEAN NOT NULL DEFAULT false,
    "custom_url" TEXT,
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "status" "PostStatus" NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "posted_at" TIMESTAMPTZ,

    CONSTRAINT "posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "post_alarms" (
    "id" UUID NOT NULL,
    "post_id" UUID NOT NULL,
    "target_mezon_user_id" TEXT NOT NULL,
    "alarm_time" VARCHAR(5) NOT NULL,
    "scheduled_date" DATE,
    "repeat_days" JSONB NOT NULL DEFAULT '[]',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
    "is_enabled" BOOLEAN NOT NULL DEFAULT true,
    "last_triggered_at" TIMESTAMPTZ,

    CONSTRAINT "post_alarms_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "posts_mezon_message_id_key" ON "posts"("mezon_message_id");

-- CreateIndex
CREATE INDEX "posts_mezon_channel_id_idx" ON "posts"("mezon_channel_id");

-- CreateIndex
CREATE INDEX "posts_content_hash_idx" ON "posts"("content_hash");

-- CreateIndex
CREATE INDEX "posts_status_idx" ON "posts"("status");

-- CreateIndex
CREATE INDEX "posts_created_at_idx" ON "posts"("created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "post_alarms_post_id_key" ON "post_alarms"("post_id");

-- CreateIndex
CREATE INDEX "post_alarms_alarm_time_idx" ON "post_alarms"("alarm_time");

-- CreateIndex
CREATE INDEX "post_alarms_is_enabled_idx" ON "post_alarms"("is_enabled");

-- AddForeignKey
ALTER TABLE "posts" ADD CONSTRAINT "posts_duplicate_of_id_fkey" FOREIGN KEY ("duplicate_of_id") REFERENCES "posts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "post_alarms" ADD CONSTRAINT "post_alarms_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
