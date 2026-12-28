import { AndroidPhone } from '../helpers/AndroidPhone.js';
import { getFailure } from '../helpers/PhoneFailure.js';
import { test as base } from './base.js';

export { setup } from './base.js';

/** Runs the test in a browser in an Android emulator (*.android.spec.ts). */
export const test = base.extend<{ phone: AndroidPhone }>({
    // eslint-disable-next-line no-empty-pattern
    phone: async ({}, use, testInfo) => {
        const phone = await AndroidPhone.connect(process.env.PLAYWRIGHT_ANDROID_BROWSER!);
        let failure: string | null = 'The browser did not start';
        try {
            await phone.start();
            await use(phone);
            failure = getFailure(testInfo);
        } finally {
            try {
                if (failure !== null) {
                    // Never hide why the test failed
                    await phone.saveDiagnostics(failure, name => testInfo.outputPath(name)).catch(console.error);
                }
            } finally {
                await phone.close();
            }
        }
    },
});
