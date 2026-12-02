import { StripeHelper } from './StripeHelper.js';

describe('StripeHelper.getInstance', () => {
    test('Reuses the client of an account, and uses a separate client per account', () => {
        const platform = StripeHelper.getInstance();
        const account = StripeHelper.getInstance('acct_1');

        expect(StripeHelper.getInstance()).toBe(platform);
        expect(StripeHelper.getInstance('acct_1')).toBe(account);
        expect(account).not.toBe(platform);
        expect(StripeHelper.getInstance('acct_2')).not.toBe(account);
    });

    test('Only replaces the oldest client when the cache is full', () => {
        const oldest = StripeHelper.getInstance('acct_oldest');
        const newest = StripeHelper.getInstance('acct_newest');
        for (let i = 0; i < 99; i++) {
            StripeHelper.getInstance('acct_fill_' + i);
        }

        expect(StripeHelper.getInstance('acct_newest')).toBe(newest);
        expect(StripeHelper.getInstance('acct_oldest')).not.toBe(oldest);
    });
});
