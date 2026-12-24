-- CreateTable
CREATE TABLE "mezon_contacts" (
    "id" UUID NOT NULL,
    "username" TEXT NOT NULL,
    "mezon_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mezon_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fixed_alarms" (
    "id" UUID NOT NULL,
    "alarm_time" VARCHAR(5) NOT NULL,
    "repeat_days" JSONB NOT NULL DEFAULT '[]',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
    "contact_id" UUID,
    "target_mezon_user_id" TEXT NOT NULL,
    "target_username" TEXT NOT NULL,
    "note" TEXT,
    "is_enabled" BOOLEAN NOT NULL DEFAULT true,
    "last_triggered_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fixed_alarms_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "mezon_contacts_mezon_user_id_key" ON "mezon_contacts"("mezon_user_id");

-- CreateIndex
CREATE INDEX "mezon_contacts_username_idx" ON "mezon_contacts"("username");

-- CreateIndex
CREATE INDEX "fixed_alarms_alarm_time_idx" ON "fixed_alarms"("alarm_time");

-- CreateIndex
CREATE INDEX "fixed_alarms_is_enabled_idx" ON "fixed_alarms"("is_enabled");

-- AddForeignKey
ALTER TABLE "fixed_alarms" ADD CONSTRAINT "fixed_alarms_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "mezon_contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
