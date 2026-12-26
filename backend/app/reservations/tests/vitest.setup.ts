// Defines STAMHOOFD before @stamhoofd/structures is evaluated, so Version runs at ReleasedVersion + 1
import '@stamhoofd/test-utils/environment';

import { TestUtils } from '@stamhoofd/test-utils';
import { endReservationsDatabase, withReservationsDatabase } from '../src/database.js';

Error.stackTraceLimit = 100;
process.env.TZ = 'UTC';

aroundEach(withReservationsDatabase);

afterAll(async () => {
    await endReservationsDatabase();
});

TestUtils.setup();
