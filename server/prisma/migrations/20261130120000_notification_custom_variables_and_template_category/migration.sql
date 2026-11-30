-- Admin-managed template variables, and a category on templates.
--
-- Two independent additions that ship together because both are about giving
-- admins more control over template variables:
--
--   1. NotificationCustomVariable -- reusable {{name}} tokens an admin defines
--      in the UI with a fixed value, usable in the body of any mail template.
--   2. NotificationTemplate.category -- which audience a standalone template is
--      authored for, so the editor can offer the right variable palette before
--      the template is linked to an event.

-- 1. Template category -------------------------------------------------------

CREATE TYPE "NotificationTemplateCategory" AS ENUM ('CREATOR', 'BRAND', 'AGENCY', 'ORDER');

-- Nullable: the bundled/seeded templates take their variables from the event
-- they are named after and carry no category.
ALTER TABLE "NotificationTemplate"
  ADD COLUMN "category" "NotificationTemplateCategory";

-- 2. Admin-defined custom variables ------------------------------------------

CREATE TABLE "NotificationCustomVariable" (
  "id"              UUID         NOT NULL,
  "name"            TEXT         NOT NULL,
  "value"           TEXT         NOT NULL,
  "description"     TEXT,
  "updatedByUserId" UUID,
  "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"       TIMESTAMP(3) NOT NULL,

  CONSTRAINT "NotificationCustomVariable_pkey" PRIMARY KEY ("id")
);

-- The name is the {{token}}, so it must be unique across the set.
CREATE UNIQUE INDEX "NotificationCustomVariable_name_key"
  ON "NotificationCustomVariable" ("name");
