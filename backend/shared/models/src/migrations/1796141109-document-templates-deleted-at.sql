ALTER TABLE `document_templates`
ADD COLUMN `deletedAt` datetime NULL AFTER `updatedAt`;
