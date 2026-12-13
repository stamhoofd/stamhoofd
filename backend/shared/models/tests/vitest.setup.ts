// Defines STAMHOOFD before @stamhoofd/structures is evaluated, so Version runs at ReleasedVersion + 1
import '@stamhoofd/test-utils/environment';

import { Column, Database } from '@stamhoofd/node-database';
import { Request } from '@stamhoofd/node-endpoints';
import { EmailMocker } from '@stamhoofd/email';
import { Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { Platform } from '../src/models/Platform.js';

// Set version of saved structures
Column.setJSONVersion(Version);

// Automatically set endpoint default version to latest one (only in tests!)
Request.defaultVersion = Version;

console.log = vitest.fn();
afterAll(async () => {
    await Database.delete('DELETE FROM `users`');
    await Database.delete('DELETE FROM `tokens`');
    await Database.delete('DELETE FROM `users`');
    await Database.delete('DELETE FROM `registrations`');
    await Database.delete('DELETE FROM `payments`');
    await Database.delete('DELETE FROM `members`');
    await Database.update(
        'UPDATE registration_periods set organizationId = null, customName = ? where organizationId is not null',
        ['delete'],
    );
    await Database.delete('DELETE FROM `organizations`');
    await Database.delete('DELETE FROM `registration_periods` where customName = ?', ['delete']);
    await Database.delete('DELETE FROM `email_recipients`');
    await Database.delete('DELETE FROM `emails`');
    await Database.delete('DELETE FROM `email_addresses`');
    await Database.delete('DELETE FROM `encrypted_data`');
    await Database.delete('DELETE FROM `encryption_keys`');

    // Force reload Platform (membership organization id might be cleared)
    await Platform.clearCache();
    await Database.end();

    // Override default $t handlers
    TestUtils.loadEnvironment();
});

TestUtils.setup();
EmailMocker.infect();
