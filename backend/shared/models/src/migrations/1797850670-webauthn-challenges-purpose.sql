ALTER TABLE `webauthn_challenges`
ADD COLUMN `purpose` varchar(36) NOT NULL DEFAULT 'passkey-registration';
