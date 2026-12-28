// test should always be imported first
import { setup, test } from '../test-fixtures/ios.js';
setup();

// other imports
import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { Order } from '@stamhoofd/models';
import { TestUtils } from '@stamhoofd/test-utils';
import { WorkerData } from '../helpers/index.js';
import { createPhoneWebshop } from '../helpers/phoneWebshop.js';

/**
 * Places one order in Safari on iOS with the real keyboard. The steps and checks are in `ios/SafariTests`, this test only
 * has the webshop and the screenshots.
 */
test.describe('Webshop order on iOS', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    test('keeps the field and the button above the keyboard in every step', async ({ iPhone }, testInfo) => {
        const { webshop, url } = await createPhoneWebshop();
        await iPhone.runTest('WebshopOrderTests/testKeepsTheFieldAndTheButtonAboveTheKeyboard', { WEBSHOP_URL: url });

        const orders = await Order.where({ webshopId: webshop.id });
        expect(orders).toHaveLength(1);
        expect(orders[0].number).not.toBeNull();

        // Only on the version of iOS that made the screenshots in the repository. See the README for how to approve a difference.
        if (process.env.PLAYWRIGHT_PHONE_SCREENSHOTS) {
            for (const name of ['product.png', 'customer.png', 'payment.png']) {
                expect.soft(await readFile(testInfo.outputPath(name))).toMatchSnapshot(name);
            }
        }
    });
});
