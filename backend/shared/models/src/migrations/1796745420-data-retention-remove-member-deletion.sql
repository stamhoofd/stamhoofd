-- Full deletion of members is no longer a term: members are anonymized per registration instead
DELETE FROM `data_retention_policies` WHERE `key` = 'memberDeletion';
