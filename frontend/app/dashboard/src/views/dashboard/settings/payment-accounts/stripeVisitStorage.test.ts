import { Requirements, StripeAccount, StripeMetaData } from '@stamhoofd/structures';
import { StripeRequirementError } from '@stamhoofd/structures/StripeRequirementError.js';
import { expect, test } from 'vitest';
import { getOpenRequirements, saveStripeVisit, takeStripeVisit } from './stripeVisitStorage';

const document = 'person_123.verification.document';

function createAccount(details_submitted: boolean, errors: StripeRequirementError[] = []) {
    return StripeAccount.create({
        id: 'account',
        accountId: 'acct_123',
        meta: StripeMetaData.create({
            details_submitted,
            requirements: Requirements.create({ currently_due: [document], errors }),
        }),
    });
}

test('remembers what was open, until it is read once', async () => {
    await saveStripeVisit(createAccount(true));
    expect(await takeStripeVisit('account')).toEqual([document]);
    expect(await takeStripeVisit('account')).toBeNull();
});

test('everything is new after completing the form for the first time', async () => {
    await saveStripeVisit(createAccount(false));
    expect(await takeStripeVisit('account')).toEqual([]);
});

test('a requirement that is refused afterwards is new', () => {
    const error = StripeRequirementError.create({ code: 'verification_document_expired', reason: '', requirement: document });
    expect(getOpenRequirements(createAccount(true, [error]))).toEqual([document, document + ':verification_document_expired']);
});
