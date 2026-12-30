// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import { TestUtils } from '@stamhoofd/test-utils';
import { JudicialRecordOrganizationScenario } from '../flows/JudicialRecordOrganizationScenario.js';
import { FakeFileStorage } from '../helpers/FakeFileStorage.js';
import { WorkerData } from '../helpers/index.js';

test.describe('Judicial record of an individual organization on a phone @judicial-record-organization', () => {
    const storage = new FakeFileStorage();

    test.beforeAll(async () => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        await storage.start();
    });

    test.afterAll(() => storage.stop());

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    test('a member delivers the extract their organization asks for', async ({ page }) => {
        const scenario = new JudicialRecordOrganizationScenario();
        await scenario.seed({ configured: true });
        await scenario.login(page, scenario.portalUser);

        await scenario.deliver(page);
    });
});
