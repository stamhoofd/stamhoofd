-- A user can have a pending challenge per purpose.
-- Existing rows are all passkey registrations.
ALTER TABLE `webauthn_challenges`
ADD COLUMN `purpose` varchar(32) NOT NULL DEFAULT 'passkey-registration' AFTER `userId`;
