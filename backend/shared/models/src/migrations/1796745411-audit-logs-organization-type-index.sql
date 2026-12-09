ALTER TABLE `audit_logs` ADD INDEX `organization_type_createdAt` (`organizationId`, `type`, `createdAt`), ALGORITHM=INPLACE, LOCK=NONE;
