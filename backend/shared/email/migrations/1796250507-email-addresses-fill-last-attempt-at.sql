UPDATE `email_addresses`
SET `lastAttemptAt` = NOW()
WHERE `lastAttemptAt` IS NULL;
