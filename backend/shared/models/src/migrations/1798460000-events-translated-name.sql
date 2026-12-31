-- The default fills the new column for existing events. Version 0 with a plain string is a name without a language.
ALTER TABLE `events`
RENAME COLUMN `name` TO `searchIndex`,
ADD COLUMN `name` json NOT NULL DEFAULT (JSON_OBJECT('value', `searchIndex`, 'version', 0));
