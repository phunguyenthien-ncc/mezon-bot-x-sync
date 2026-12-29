ALTER TABLE "app_settings"
  ADD COLUMN IF NOT EXISTS "social_footer_enabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "social_footer_text" TEXT NOT NULL DEFAULT '';
