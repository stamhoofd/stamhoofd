-- The PermanentlyRejected decision no longer exists: a member who is not admitted has their record removed, and
-- nothing about the decision is kept. The decoders no longer accept the value, so a remaining row would break
-- loading the member. The document of such a row was already removed when the decision was made.
DELETE FROM `judicial_records` WHERE `reviewDecision` = 'PermanentlyRejected';
