// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import { expect } from '@playwright/test';
import { File, Image, RecordImageAnswer, RecordSettings, RecordTextAnswer, RecordType, Resolution, appToUri } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { createBelcotaxOrganization, createFiscalTemplate, loginAs, selectTab } from '../helpers/belcotax.js';
import { WorkerData } from '../helpers/index.js';

test.describe('A published fiscal template @belcotax-template', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        TestUtils.setPermanentEnvironment('singleOrganization', undefined);
    });

    test('the dashboard shows why its company number can not change', async ({ page }) => {
        const { organization, admin } = await createBelcotaxOrganization();
        const template = await createFiscalTemplate(organization, { updatesEnabled: true });

        // The editor only saves a template that is signed
        const answers = template.settings.fieldAnswers;
        for (const [id, value] of [['signature.name', 'Els Wouters'], ['signature.capacity', 'Voorzitter']]) {
            answers.set(id, RecordTextAnswer.create({ settings: RecordSettings.create({ id, type: RecordType.Text }), value }));
        }
        const file = new File({ id: 'signature', server: 'https://example.com', path: 'signature.png', size: 100 });
        answers.set('signature.image', RecordImageAnswer.create({
            settings: RecordSettings.create({ id: 'signature.image', type: RecordType.Image }),
            image: Image.create({ source: file, resolutions: [new Resolution({ file, width: 400, height: 200 })] }),
        }));
        await template.save();

        await loginAs({ page, user: admin });
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}`);
        await selectTab(page, 'documents');
        await page.getByText(template.settings.name).click();
        await page.locator('main').getByText('Wijzig de invulvelden en de instellingen van het document.').click();

        await page.locator('.st-input-box', { hasText: 'Ondernemingsnummer' }).locator('input:not([type=checkbox])').fill('0207451227');
        await page.getByRole('button', { name: 'Opslaan' }).click();

        await expect(page.getByText('Het ondernemingsnummer kan je enkel wijzigen zolang de fiscale attesten een klad zijn.')).toBeVisible();
    });
});
