-- Everyone who was a member before this release is trusted. Members who are registered for three months are trusted
-- automatically, so only the recent ones need a row. Five months leaves room for a late release.
INSERT INTO `member_trusts` (`id`, `memberId`, `organizationId`, `status`, `reason`, `changedAt`, `changedBy`, `createdAt`, `updatedAt`)
SELECT UUID(), `recent`.`memberId`, `recent`.`organizationId`, 'Trusted', 'Existing', NOW(), NULL, NOW(), NOW()
FROM (
  SELECT DISTINCT `registrations`.`memberId`, `registrations`.`organizationId`
  FROM `registrations`
  JOIN `groups` ON `groups`.`id` = `registrations`.`groupId`
  WHERE `registrations`.`registeredAt` > NOW() - INTERVAL 5 MONTH
    AND `registrations`.`deactivatedAt` IS NULL
    AND `groups`.`type` = 'Membership'
) `recent`;
