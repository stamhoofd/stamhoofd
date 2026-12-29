import { AndroidPhone } from '../helpers/AndroidPhone.js';
import { getFailure, removeEarlierFailure } from '../helpers/PhoneFailure.js';
import { test as base } from './base.js';

export { setup } from './base.js';

/** Runs the test in an Android emulator, in a browser (*.android.spec.ts) or in our own app (*.android-app.spec.ts). */
export const test = base.extend<{ phone: AndroidPhone }>({
    // eslint-disable-next-line no-empty-pattern
    phone: async ({}, use, testInfo) => {
        const app = testInfo.project.name === 'android-app' ? 'com.stamhoofd.stamhoofd' : process.env.PLAYWRIGHT_ANDROID_BROWSER!;
        const phone = await AndroidPhone.connect(app);
        let failure: string | null = 'The phone did not start';
        try {
            await phone.start();
            await use(phone);
            failure = getFailure(testInfo);
        } finally {
            try {
                if (failure !== null) {
                    // Never hide why the test failed
                    await phone.saveDiagnostics(failure, name => testInfo.outputPath(name)).catch(console.error);
                } else {
                    await removeEarlierFailure(testInfo);
                }
            } finally {
                await phone.close();
            }
        }
    },
});
