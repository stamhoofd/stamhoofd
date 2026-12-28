// test should always be imported first
import { setup, test } from '../test-fixtures/ios.js';
setup();

// other imports
import { expect } from '@playwright/test';
import { Order } from '@stamhoofd/models';
import { TestUtils } from '@stamhoofd/test-utils';
import { WorkerData } from '../helpers/index.js';
import { createPhoneWebshop } from '../helpers/phoneWebshop.js';

/**
 * Places one order in Safari on iOS with the real keyboard. The steps and checks are in `ios/SafariTests`, this test only
 * makes the webshop and checks the order.
 */
test.describe('Webshop order on iOS', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    test('keeps the field and the button above the keyboard in every step', async ({ iPhone }) => {
        const { webshop, url } = await createPhoneWebshop();
        await iPhone.runTest('WebshopOrderTests/testKeepsTheFieldAndTheButtonAboveTheKeyboard', { WEBSHOP_URL: url });

        const orders = await Order.where({ webshopId: webshop.id });
        expect(orders).toHaveLength(1);
        expect(orders[0].number).not.toBeNull();
    });
});
