-- AlterTable
ALTER TABLE "posts" ADD COLUMN "include_clan_invite" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "app_settings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "clan_invite_url" TEXT,
    "clan_invite_prefix" TEXT NOT NULL DEFAULT 'Tham gia clan:',
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "app_settings_pkey" PRIMARY KEY ("id")
);
