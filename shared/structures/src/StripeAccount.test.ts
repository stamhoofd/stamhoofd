import { AutoEncoder, EncodeMedium, ObjectData } from '@stamhoofd/common-encoding';
import { PaymentMethod } from './PaymentMethod.js';
import { Requirements, StripeAccount, StripeMetaData } from '#StripeAccount.ts';
import { StripeRequirementError } from './StripeRequirementError.js';
import { Version } from './Version.js';

const createAccount = (options: {
    current_deadline?: number;
    future_deadline?: number;
    missingData?: boolean;
}): StripeAccount => {
    const account = new StripeAccount();
    const meta = new StripeMetaData();

    if (options.current_deadline) meta.requirements.current_deadline = options.current_deadline;
    if (options.future_deadline)
        meta.future_requirements.current_deadline = options.future_deadline;
    if (options.missingData) meta.requirements.currently_due = ['company.verification.document'];

    account.meta = meta;
    return account;
};

describe('StripeAccount', () => {
    [
        {
            type: 'current',
            options: {
                current_deadline: new Date().getTime(),
            },
        },
        {
            type: 'feature',
            options: {
                future_deadline: new Date().getTime(),
            },
        },
    ].forEach((testSet) => {
        test(`It shows an error with the details when there are missing details and a ${testSet.type} deadline`, () => {
            const account = createAccount({
                ...testSet.options,
                missingData: true,
            });

            expect(account.warning?.text).toContain('%Zg4');
            // One sentence after the other, each closed by one period
            expect(account.warning?.text).toMatch(/^%Zq7 %Zg4 [^.]+\.$/);
        });

        test(`It show an error without specifics when none are present for a ${testSet.type} deadline`, () => {
            const account = createAccount({
                ...testSet.options,
            });

            expect(account.warning?.text).not.toContain('%Zg4');
            // The translated sentence already ends with a period
            expect(account.warning?.text).toBe('%Zq7');
        });
    });
});

describe('StripeAccount missing payment methods', () => {
    test('The warning has no stray spaces without missing data', () => {
        const account = createAccount({});
        account.meta.charges_enabled = true;

        expect(account.warning?.text).toBe('%ni');
    });

    test('The warning lists the missing data as a separate sentence', () => {
        const account = createAccount({ missingData: true });
        account.meta.charges_enabled = true;

        expect(account.warning?.text).toMatch(/^%ni %Zg4 \S[^.]*\.$/);
    });
});

describe('Stripe pending verification', () => {
    const document = 'person_123.verification.document';

    const createReviewedAccount = (requirements: Partial<Requirements>) =>
        StripeAccount.create({
            id: 'id',
            accountId: 'acct_123',
            meta: StripeMetaData.create({
                details_submitted: true,
                charges_enabled: true,
                capabilities: new Map([['card_payments', 'pending']]),
                requirements: Requirements.create(requirements),
            }),
        });

    test('shows an info message instead of an error while Stripe reviews the data', () => {
        const account = createReviewedAccount({ pending_verification: [document] });
        expect(account.isPendingVerification).toBe(true);
        expect(account.warning?.type).toBe('info');
    });

    test('shows an info message when only future requirements are reviewed', () => {
        const account = createReviewedAccount({});
        account.meta.future_requirements.pending_verification = [document];
        expect(account.warning?.type).toBe('info');
    });

    test('keeps the error when a verification failed while another one is pending', () => {
        // Stripe lists a requirement as both due and pending in this case
        const account = createReviewedAccount({
            pending_verification: [document],
            currently_due: [document],
            current_deadline: 1800000000,
        });
        expect(account.isPendingVerification).toBe(false);
        expect(account.warning?.type).toBe('error');
        expect(account.warning?.text).toContain('%Zg4');
    });

    test.each(['past_due', 'currently_due', 'eventually_due'] as const)(
        'keeps the error when other data is %s',
        (list) => {
            const account = createReviewedAccount({
                pending_verification: [document],
                [list]: ['company.phone'],
            });
            expect(account.isPendingVerification).toBe(false);
            expect(account.warning?.type).toBe('error');
        },
    );

    test.each(['requirements.pending_verification', 'under_review'])(
        'is pending when the account is disabled because of %s',
        (disabled_reason) => {
            const account = createReviewedAccount({
                pending_verification: [document],
                disabled_reason,
            });
            expect(account.isPendingVerification).toBe(true);
        },
    );

    test.each(['rejected.fraud', 'platform_paused', 'listed'])(
        'is not pending when the account is disabled because of %s',
        (disabled_reason) => {
            const account = createReviewedAccount({
                pending_verification: [document],
                disabled_reason,
            });
            expect(account.isPendingVerification).toBe(false);
            expect(account.warning?.type).toBe('error');
        },
    );

    test('is not pending when the onboarding is not finished', () => {
        const account = createReviewedAccount({ pending_verification: [document] });
        account.meta.details_submitted = false;
        expect(account.isPendingVerification).toBe(false);
    });

    test('decodes data without pending_verification', () => {
        const requirements = Requirements.decode(new ObjectData({}, { version: Version }));
        expect(requirements.pending_verification).toEqual([]);
    });
});

describe('Stripe account problems', () => {
    const document = 'person_123.verification.document';

    const createProblemAccount = (
        requirements: Partial<Requirements>,
        meta: Partial<StripeMetaData> = {},
    ) =>
        StripeAccount.create({
            id: 'id',
            accountId: 'acct_123',
            meta: StripeMetaData.create({
                details_submitted: true,
                charges_enabled: true,
                payouts_enabled: true,
                capabilities: new Map([
                    ['card_payments', 'active'],
                    ['bancontact_payments', 'active'],
                    ['ideal_payments', 'active'],
                ]),
                requirements: Requirements.create(requirements),
                ...meta,
            }),
        });

    const createError = (code: string, requirement = document) =>
        StripeRequirementError.create({ code, reason: 'Reason by Stripe', requirement });

    test('has no warning when everything is in order', () => {
        const account = createProblemAccount({});
        expect(account.warning).toBeUndefined();
        expect(account.canCompleteData).toBe(false);
    });

    test('explains why Stripe refused data', () => {
        const account = createProblemAccount({
            currently_due: [document],
            errors: [createError('verification_document_expired')],
        });
        expect(account.warning?.type).toBe('error');
        expect(account.warning?.text).toContain('Het document is vervallen.');
        expect(account.warning?.text).not.toContain('Reason by Stripe');
        // Refused data is not missing
        expect(account.warning?.text).not.toContain('%Zg4');
        expect(account.canCompleteData).toBe(true);
    });

    test('lists missing data separately from refused data', () => {
        const account = createProblemAccount({
            currently_due: [document, 'external_account'],
            errors: [createError('verification_document_expired')],
        });
        expect(account.warning?.text).toContain('%Zg4 bankrekening.');
    });

    test('shows the explanation of Stripe for unknown error codes', () => {
        const account = createProblemAccount({
            currently_due: [document],
            errors: [createError('new_code')],
        });
        expect(account.warning?.text).toContain('Reason by Stripe');
    });

    test('shows the same refusal for multiple persons once', () => {
        const other = 'person_456.verification.document';
        const account = createProblemAccount({
            currently_due: [document, other],
            errors: [
                createError('verification_document_expired'),
                createError('verification_document_expired', other),
            ],
        });
        expect(account.warning?.text.match(/vervallen/g)).toHaveLength(1);
    });

    test.each([
        ['rejected.fraud', 'geweigerd'],
        ['listed', 'extra controle'],
        ['platform_paused', 'geblokkeerd'],
        ['action_required.requested_capabilities', 'geblokkeerd'],
        ['other', 'geblokkeerd'],
    ])('explains that the account is disabled because of %s', (disabled_reason, text) => {
        const account = createProblemAccount(
            { disabled_reason },
            { charges_enabled: false, payouts_enabled: false },
        );
        expect(account.warning?.type).toBe('error');
        expect(account.warning?.text).toContain(text);
        expect(account.isRejected).toBe(disabled_reason === 'rejected.fraud');
        expect(account.canCompleteData).toBe(false);
    });

    test.each(['requirements.pending_verification', 'under_review'])(
        'shows that Stripe is reviewing for %s without a list of requirements',
        (disabled_reason) => {
            const account = createProblemAccount({ disabled_reason }, { charges_enabled: false });
            expect(account.warning?.type).toBe('info');
        },
    );

    test.each([
        [false, false, 'geen online betalingen ontvangen'],
        [true, false, 'uitbetalingen zijn tot dan gepauzeerd'],
        [true, true, 'blijven intussen werken'],
    ])(
        'explains what works during a review (charges: %s, payouts: %s)',
        (charges_enabled, payouts_enabled, text) => {
            const account = createProblemAccount(
                { pending_verification: [document] },
                { charges_enabled, payouts_enabled },
            );
            expect(account.warning?.text).toContain(text);
        },
    );

    test('explains that some payment methods are not available during a review', () => {
        const account = createProblemAccount({ pending_verification: [document] });
        account.meta.capabilities.set('ideal_payments', 'pending');
        expect(account.warning?.type).toBe('info');
        expect(account.warning?.text).toContain('nog niet alle online betaalmethodes');
    });

    test.each(['requirements.pending_verification', 'under_review'])(
        'explains the review and the missing data when disabled because of %s',
        (disabled_reason) => {
            const account = createProblemAccount(
                { disabled_reason, eventually_due: ['external_account'] },
                { charges_enabled: false, payouts_enabled: false },
            );
            expect(account.warning?.type).toBe('warning');
            expect(account.warning?.text).toContain('geen online betalingen ontvangen');
            expect(account.warning?.text).toContain('bankrekening');
            expect(account.warning?.text).not.toContain('geen gegevens aan te vullen');
            expect(account.status.text).toBe('Wordt nagekeken door Stripe');
        },
    );

    test('does not mention other data under review when only refused data is pending', () => {
        const account = createProblemAccount({
            pending_verification: [document],
            currently_due: [document],
            errors: [createError('verification_document_expired')],
        });
        expect(account.warning?.text).not.toContain('andere gegevens');
    });

    test('does not ask to complete data of a rejected account', () => {
        const account = createProblemAccount(
            {
                disabled_reason: 'rejected.incomplete_verification',
                past_due: ['external_account'],
                currently_due: ['external_account'],
            },
            { charges_enabled: false, payouts_enabled: false },
        );
        expect(account.canCompleteData).toBe(false);
        expect(account.warning?.text).not.toContain('bankrekening');
        expect(account.status).toEqual({ text: 'Geweigerd door Stripe', type: 'error' });
    });

    test.each([
        [false, 'Online betalingen'],
        [true, 'Uitbetalingen'],
    ])('explains a stop without a known reason (charges: %s)', (charges_enabled, text) => {
        for (const disabled_reason of [null, 'new_reason']) {
            const account = createProblemAccount(
                { disabled_reason },
                { charges_enabled, payouts_enabled: false },
            );
            account.meta.capabilities.set('ideal_payments', 'pending');
            expect(account.warning?.type).toBe('warning');
            expect(account.warning?.text).toContain(text);
        }
    });

    test('a near deadline comes before inactive payment methods', () => {
        const account = createProblemAccount({});
        account.meta.capabilities.set('ideal_payments', 'inactive');
        const day = 24 * 60 * 60;
        const now = Math.floor(Date.now() / 1000);
        account.meta.future_requirements.current_deadline = now + 10 * day;
        expect(account.warning?.text).toContain('worden stopgezet');
        account.meta.future_requirements.current_deadline = now + 100 * day;
        expect(account.warning?.text).toContain('%nh');
    });

    test('does not count direct debit as a replacement for an inactive method', () => {
        const account = createProblemAccount({});
        account.meta.capabilities.set('sepa_debit_payments', 'active');
        account.meta.capabilities.set('ideal_payments', 'inactive');
        expect(account.warning?.type).toBe('error');
    });

    test('has a matching status', () => {
        const status = (
            requirements: Partial<Requirements>,
            charges_enabled: boolean,
            payouts_enabled: boolean,
            details_submitted = true,
        ) =>
            createProblemAccount(requirements, {
                charges_enabled,
                payouts_enabled,
                details_submitted,
            }).status.text;

        expect(status({}, true, true)).toBe('%Nf');
        expect(status({ eventually_due: ['external_account'] }, true, true)).toBe('%Ng');
        expect(status({ pending_verification: [document] }, true, false)).toBe('%Nh');
        expect(status({}, false, false, false)).toBe('%Ni');
        expect(status({ past_due: ['external_account'] }, false, true)).toBe('%Nj');
    });

    test('mentions other data under review next to data that needs action', () => {
        const account = createProblemAccount({
            pending_verification: [document],
            eventually_due: ['external_account'],
        });
        expect(account.warning?.type).toBe('warning');
        expect(account.warning?.text).toContain('ook nog andere gegevens aan het nakijken');
    });

    test.each([
        [false, 'online betalingen stopgezet'],
        [true, 'uitbetalingen stopgezet'],
    ])('shows an error when data is past due (charges: %s)', (charges_enabled, text) => {
        const account = createProblemAccount(
            { past_due: ['external_account'], disabled_reason: 'requirements.past_due' },
            { charges_enabled, payouts_enabled: false },
        );
        expect(account.warning?.type).toBe('error');
        expect(account.warning?.text).toContain(text);
    });

    test('has no warning before the onboarding is finished', () => {
        const account = createProblemAccount(
            { past_due: ['external_account'], disabled_reason: 'requirements.past_due' },
            { charges_enabled: false, payouts_enabled: false, details_submitted: false },
        );
        expect(account.warning).toBeUndefined();
        expect(account.canCompleteData).toBe(true);
    });

    test.each([
        ['pending', 'info'],
        ['inactive', 'error'],
    ] as const)('shows %s payment methods as %s', (status, type) => {
        const account = createProblemAccount({});
        account.meta.capabilities.set('bancontact_payments', status);
        expect(account.warning?.type).toBe(type);
    });
});

describe('Stripe capabilities', () => {
    for (const version of [0, 209, Version]) {
        for (const medium of [EncodeMedium.Network, EncodeMedium.Database]) {
            const context = { version, medium };

            test(`preserves historical JSON at version ${version} for ${medium}`, () => {
                const payload = {
                    capabilities: { card_payments: 'active', ideal_payments: 'pending' },
                };
                const meta = StripeMetaData.decode(new ObjectData(payload, context));
                expect(meta.capabilities).toEqual(new Map(Object.entries(payload.capabilities)));
                expect(JSON.parse(JSON.stringify(meta.encode(context)))).toMatchObject(payload);
            });

            test(`preserves empty, omitted and undefined defaults at version ${version} for ${medium}`, () => {
                for (const payload of [{}, { capabilities: undefined }, { capabilities: {} }]) {
                    const meta = StripeMetaData.decode(new ObjectData(payload, context));
                    expect(meta.capabilities).toEqual(new Map());
                    expect(JSON.parse(JSON.stringify(meta.encode(context)))).toMatchObject({
                        capabilities: {},
                    });
                }
            });

            test(`preserves replacement patches at version ${version} for ${medium}`, () => {
                const original = StripeMetaData.create({
                    capabilities: new Map([
                        ['card_payments', 'active'],
                        ['ideal_payments', 'pending'],
                    ]),
                });
                for (const capabilities of [{}, { bancontact_payments: 'active' }]) {
                    const payload = { _isPatch: true, capabilities };
                    const patch = StripeMetaData.patchType().decode(
                        new ObjectData(payload, context),
                    );
                    expect(JSON.parse(JSON.stringify(patch.encode(context)))).toEqual(payload);
                    expect(original.patch(patch).capabilities).toEqual(
                        new Map(Object.entries(capabilities)),
                    );
                }
                const omitted = StripeMetaData.patchType().decode(new ObjectData({}, context));
                expect(original.patch(omitted).capabilities).toEqual(original.capabilities);
            });
        }
    }

    test('uses active capabilities only while charges are enabled', () => {
        const meta = StripeMetaData.create({
            charges_enabled: true,
            capabilities: new Map([
                ['card_payments', 'active'],
                ['bancontact_payments', 'pending'],
                ['ideal_payments', 'inactive'],
                ['sepa_debit_payments', 'active'],
            ]),
        });
        expect(meta.paymentMethods).toEqual([PaymentMethod.CreditCard, PaymentMethod.DirectDebit]);
        meta.charges_enabled = false;
        expect(meta.paymentMethods).toEqual([]);
    });

    test('isolates defaults and clones and preserves deepSet references', () => {
        const first = StripeMetaData.create({});
        const second = StripeMetaData.create({});
        expect(first.capabilities).not.toBe(second.capabilities);
        first.capabilities.set('card_payments', 'active');
        const clone = first.clone();
        expect(clone.capabilities).toEqual(first.capabilities);
        expect(clone.capabilities).not.toBe(first.capabilities);
        const reference = first.capabilities;
        first.deepSet(second);
        expect(first.capabilities).toBe(reference);
        expect(first.capabilities.size).toBe(0);
    });

    test('supports typed full replacement and incremental patches', () => {
        const original = StripeMetaData.create({
            capabilities: new Map([['card_payments', 'pending']]),
        });
        const replacement = StripeMetaData.patch({
            capabilities: new Map([['ideal_payments', 'active']]),
        });
        const replaced = original.patch(replacement);
        expect(replaced.capabilities).toEqual(new Map([['ideal_payments', 'active']]));
        const incremental = StripeMetaData.patch({});
        incremental.capabilities.set('ideal_payments', null);
        incremental.capabilities.set('card_payments', 'active');
        const context = { version: Version };
        const decoded = StripeMetaData.patchType().decode(
            new ObjectData(JSON.parse(JSON.stringify(incremental.encode(context))), context),
        );
        expect(replaced.patch(decoded).capabilities).toEqual(
            new Map([['card_payments', 'active']]),
        );
    });

    test('retains explicit empty capabilities when default omission is enabled', () => {
        const previous = AutoEncoder.skipDefaultValuesVersion;
        try {
            AutoEncoder.skipDefaultValuesVersion = 0;
            expect(StripeMetaData.create({}).encode({ version: Version })).toMatchObject({
                capabilities: {},
            });
        } finally {
            AutoEncoder.skipDefaultValuesVersion = previous;
        }
    });
});
