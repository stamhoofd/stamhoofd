// Defines STAMHOOFD before @stamhoofd/structures is evaluated, so Version runs at ReleasedVersion + 1
import '@stamhoofd/test-utils/environment';

import { Column, Database } from '@stamhoofd/node-database';
import { Version } from '@stamhoofd/structures/Version.js';
import { TestUtils } from '@stamhoofd/test-utils';

Error.stackTraceLimit = 100;
process.env.TZ = 'UTC';

Column.setJSONVersion(Version);

afterAll(async () => {
    await Database.end();
});

TestUtils.setup();
