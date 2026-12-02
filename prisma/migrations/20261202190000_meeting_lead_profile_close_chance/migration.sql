BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE TYPE "MeetingLeadProfile" AS ENUM ('DECISION_MAKER', 'ADVISOR_OR_CHIEF', 'OTHER');
CREATE TYPE "MeetingCloseChance" AS ENUM ('HIGH', 'MEDIUM', 'LOW');

ALTER TABLE "meetings"
  ADD COLUMN "leadProfile" "MeetingLeadProfile",
  ADD COLUMN "leadProfileOther" TEXT,
  ADD COLUMN "closeChance" "MeetingCloseChance",
  ADD CONSTRAINT "meetings_lead_profile_other_check"
    CHECK ("leadProfileOther" IS NULL OR ("leadProfile" = 'OTHER' AND char_length("leadProfileOther") BETWEEN 2 AND 200));

COMMIT;
