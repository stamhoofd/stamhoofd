-- Everyone who is a member at the time of this release is trusted
INSERT INTO `member_trusts` (`id`, `memberId`, `organizationId`, `status`, `reason`, `changedAt`, `changedBy`, `createdAt`, `updatedAt`)
SELECT UUID(), `current`.`memberId`, `current`.`organizationId`, 'Trusted', 'Existing', NOW(), NULL, NOW(), NOW()
FROM (
  SELECT DISTINCT `registrations`.`memberId`, `registrations`.`organizationId`
  FROM `registrations`
  JOIN `groups` ON `groups`.`id` = `registrations`.`groupId`
  JOIN `organizations` ON `organizations`.`id` = `registrations`.`organizationId`
  JOIN `registration_periods` ON `registration_periods`.`id` = `registrations`.`periodId`
  WHERE `registrations`.`registeredAt` IS NOT NULL
    AND `registrations`.`deactivatedAt` IS NULL
    AND `groups`.`type` = 'Membership'
    AND `groups`.`deletedAt` IS NULL
    AND (`registration_periods`.`endDate` >= NOW() OR `registration_periods`.`id` = `organizations`.`periodId`)
) `current`;
