import { mkdir } from 'node:fs/promises';
import { IPhone } from '../helpers/IPhone.js';
import { getFailure, removeEarlierFailure } from '../helpers/PhoneFailure.js';
import { test as base } from './base.js';

export { setup } from './base.js';

/** Runs the test in an iOS simulator, in Safari (*.ios.spec.ts) or in our own app (*.ios-app.spec.ts). */
export const test = base.extend<{ iPhone: IPhone }>({
    // eslint-disable-next-line no-empty-pattern
    iPhone: async ({}, use, testInfo) => {
        const folder = testInfo.outputPath();
        await mkdir(folder, { recursive: true });
        const iPhone = new IPhone(process.env.PLAYWRIGHT_IOS_DEVICE!, folder);
        await use(iPhone);
        const failure = getFailure(testInfo);
        if (failure !== null) {
            // Never hide why the test failed
            await iPhone.saveDiagnostics(failure).catch(console.error);
        } else {
            await removeEarlierFailure(testInfo);
        }
    },
});
