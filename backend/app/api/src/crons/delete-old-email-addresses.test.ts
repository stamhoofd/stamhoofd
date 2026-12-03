import { Email, EmailAddress } from '@stamhoofd/email';
import { v4 as uuidv4 } from 'uuid';

const DAY = 24 * 60 * 60 * 1000;

describe('cron.delete-old-email-addresses', () => {
    async function createAddress(options: { lastAttemptAt: Date }) {
        const address = await EmailAddress.getOrCreate(uuidv4() + '@example.org', null);
        address.hardBounce = true;
        address.lastAttemptAt = options.lastAttemptAt;
        await address.save();

        return address;
    }

    test('deletes addresses we did not try to email for 2 years', async () => {
        const now = new Date();
        const old = await createAddress({ lastAttemptAt: new Date(now.getTime() - 2 * 366 * DAY) });
        const recent = await createAddress({ lastAttemptAt: new Date(now.getTime() - 700 * DAY) });

        await EmailAddress.deleteNotAttemptedForTwoYears(now);

        expect(await EmailAddress.getByID(old.id)).toBeUndefined();
        expect(await EmailAddress.getByID(recent.id)).toBeDefined();
    });

    test('counts the addresses it would delete without deleting them', async () => {
        const now = new Date();
        await EmailAddress.deleteNotAttemptedForTwoYears(now);
        const old = await createAddress({ lastAttemptAt: new Date(now.getTime() - 2 * 366 * DAY) });
        await createAddress({ lastAttemptAt: new Date(now.getTime() - 700 * DAY) });

        expect(await EmailAddress.countNotAttemptedForTwoYears(now)).toBe(1);

        expect(await EmailAddress.getByID(old.id)).toBeDefined();
    });

    test('a new address counts as attempted now', async () => {
        const address = await EmailAddress.getOrCreate(uuidv4() + '@example.org', null);

        expect(address.lastAttemptAt).not.toBeNull();
    });

    test('a blocked address is kept as long as we keep trying to email it', async () => {
        const now = new Date();
        const address = await createAddress({
            lastAttemptAt: new Date(now.getTime() - 2 * 366 * DAY),
        });

        // Blocked: nothing is sent
        Email.send({
            from: { email: 'info@example.org' },
            to: [{ email: address.email }],
            subject: 'Subject',
            text: 'Text',
        });
        await Email.wait();

        await EmailAddress.deleteNotAttemptedForTwoYears(now);

        const saved = await EmailAddress.getByID(address.id);
        expect(saved).toBeDefined();
        expect(saved!.lastAttemptAt!.getTime()).toBeGreaterThan(now.getTime() - DAY);
    });
});
