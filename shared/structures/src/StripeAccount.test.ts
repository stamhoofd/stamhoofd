import { readFileSync } from 'node:fs';
import { vi } from 'vitest';

import { AutoEncoder, EncodeMedium, ObjectData } from '@stamhoofd/common-encoding';
import { PaymentMethod } from './PaymentMethod.js';
import { Requirements, StripeAccount, StripeMetaData } from '#StripeAccount.ts';
import { StripeCapabilityProblem } from './StripeCapabilityProblem.js';
import { StripeRequirementError } from './StripeRequirementError.js';
import { Version } from './Version.js';

const dutchMessages = JSON.parse(
    readFileSync(new URL('../../locales/src/nl.json', import.meta.url), 'utf8'),
) as Record<string, string>;

// A new text is its own key until the release replaces it with an id
const getDutchMessage = (key: string) => dutchMessages[key] ?? key;

beforeEach(() => {
    vi.stubGlobal('$t', getDutchMessage);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

const createAccount = (options: {
    current_deadline?: number;
    future_deadline?: number;
    missingData?: boolean;
    laterData?: boolean;
}): StripeAccount => {
    const account = new StripeAccount();
    const meta = new StripeMetaData();

    if (options.current_deadline) meta.requirements.current_deadline = options.current_deadline;
    if (options.future_deadline)
        meta.future_requirements.current_deadline = options.future_deadline;
    if (options.missingData) meta.requirements.currently_due = ['company.verification.document'];
    if (options.laterData)
        meta.future_requirements.currently_due = ['company.verification.document'];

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
            data: { missingData: true },
            issueType: 'missing',
            hasDeadlineWithoutData: true,
        },
        {
            type: 'feature',
            options: {
                future_deadline: new Date().getTime(),
            },
            data: { laterData: true },
            issueType: 'later',
            // Then the account already meets the future requirements
            hasDeadlineWithoutData: false,
        },
    ].forEach((testSet) => {
        test(`It shows a warning and the missing details for a ${testSet.type} deadline`, () => {
            const account = createAccount({
                ...testSet.options,
                ...testSet.data,
            });

            expect(account.warning?.deadline).toBeInstanceOf(Date);
            expect(account.issues).toMatchObject([{ type: testSet.issueType }]);
        });

        test(`It has no issues when no data is missing for a ${testSet.type} deadline`, () => {
            const account = createAccount({
                ...testSet.options,
            });

            expect(!!account.warning?.deadline).toBe(testSet.hasDeadlineWithoutData);
            expect(account.issues).toEqual([]);
        });
    });
});

describe('StripeAccount missing payment methods', () => {
    test('The warning has no stray spaces without missing data', () => {
        const account = createAccount({});
        account.meta.charges_enabled = true;

        expect(account.warning?.text).toBe('Stripe heeft {methods} niet geactiveerd.');
    });

    test('The missing data is listed separately', () => {
        const account = createAccount({ missingData: true });
        account.meta.charges_enabled = true;
        account.meta.details_submitted = true;

        // More important than the payment methods that are not active
        expect(account.warning?.text).toContain('ontbreken nog gegevens');
        expect(account.warning?.text).toContain('Stripe heeft {methods} nog niet geactiveerd.');
        expect(account.issues).toMatchObject([{ type: 'missing' }]);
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
        expect(account.issues).toMatchObject([{ type: 'missing' }]);
    });

    test.each(['past_due', 'currently_due', 'eventually_due'] as const)(
        'still asks for action when other data is %s',
        (list) => {
            const account = createReviewedAccount({
                pending_verification: [document],
                [list]: ['company.phone'],
            });
            expect(account.isPendingVerification).toBe(false);
            expect(account.warning?.type).not.toBe('info');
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
                hadChargesEnabled: true,
                hadPayoutsEnabled: true,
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
        // Refused data is not listed as missing too
        expect(account.issues).toEqual([
            {
                title: 'Identiteitsbewijs van een persoon',
                description: expect.stringContaining('Het document is vervallen.'),
                type: 'refused',
                icon: 'user',
            },
        ]);
        expect(account.canCompleteData).toBe(true);
    });

    test.each([
        ['person_123.verification.document', 'identiteitsbewijs'],
        ['directors.verification.document', 'identiteitsbewijs'],
        ['person_123.verification.additional_document', 'adresbewijs'],
        ['person_123.documents.company_authorization.files', 'recent document'],
        ['company.verification.document', 'recent document'],
        ['documents.company_license.files', 'recent document'],
    ])('asks only for the right document when %s is expired', (requirement, text) => {
        const { description } = createError('verification_document_expired', requirement);
        const documents = ['identiteitsbewijs', 'adresbewijs', 'recent document'];
        expect(documents.filter((d) => description.includes(d))).toEqual([text]);
    });

    test('names the additional document of a person as proof of address', () => {
        for (const person of ['person_123', 'representative']) {
            const requirement = `${person}.verification.additional_document`;
            const account = createProblemAccount({ currently_due: [requirement] });
            expect(account.issues[0].title).toBe('Adresbewijs van een persoon');
        }
    });

    test('lists refused, missing and later data in that order', () => {
        const account = createProblemAccount({
            eventually_due: ['company.tax_id', 'external_account', document],
            currently_due: ['external_account', document],
            errors: [createError('verification_document_expired')],
        });
        expect(account.issues.map(({ title, type, icon }) => [title, type, icon])).toEqual([
            ['Identiteitsbewijs van een persoon', 'refused', 'user'],
            ['Bankrekening', 'missing', 'bank'],
            ['Ondernemingsnummer of KVK-nummer', 'later', 'company'],
        ]);
        expect(account.issues[2].description).toBeNull();
    });

    test('shows the explanation of Stripe for unknown error codes', () => {
        const account = createProblemAccount({
            currently_due: [document],
            errors: [createError('new_code')],
        });
        expect(account.issues[0].description).toBe('Reason by Stripe');
    });

    test.each([
        ['verification_document_fraudulent', true],
        ['verification_document_manipulated', true],
        ['verification_document_failed_other', true],
        ['verification_document_expired', false],
        ['invalid_url_website_empty', false],
        ['new_code', false],
    ])('asks to contact Stripe about %s: %s', (code, expected) => {
        const error = createError(code);
        expect(error.needsContactWithStripe).toBe(expected);
        expect(error.description.includes('contact op met Stripe')).toBe(expected);
    });

    test.each([
        ['rejected.unsupported_business', true],
        ['rejected.other', true],
        ['other', true],
        ['rejected.inactivity', false],
        ['paused.inactivity', false],
        ['platform_disabled', false],
        ['platform_paused', false],
        ['requirements.fields_needed', false],
    ])('asks to contact Stripe about a payment method with %s: %s', (disabled_reason, expected) => {
        const problem = StripeCapabilityProblem.create({ disabled_reason });
        expect(problem.needsContactWithStripe).toBe(expected);
        expect(problem.description?.includes('contact op met Stripe')).toBe(expected);
    });

    test('needs contact with Stripe only when an explanation asks for it', () => {
        const refuse = (code: string) =>
            createProblemAccount({ currently_due: [document], errors: [createError(code)] });
        expect(createProblemAccount({}).needsContactWithStripe).toBe(false);
        expect(refuse('verification_document_expired').needsContactWithStripe).toBe(false);
        expect(refuse('verification_document_manipulated').needsContactWithStripe).toBe(true);
        expect(
            createProblemAccount({ disabled_reason: 'rejected.fraud' }).needsContactWithStripe,
        ).toBe(true);

        const refuseMethod = (disabled_reason: string) =>
            createProblemAccount(
                {},
                {
                    capabilities: new Map([['ideal_payments', 'inactive']]),
                    capability_problems: new Map([
                        ['ideal_payments', StripeCapabilityProblem.create({ disabled_reason })],
                    ]),
                },
            );
        expect(refuseMethod('rejected.other').needsContactWithStripe).toBe(true);
        expect(refuseMethod('rejected.inactivity').needsContactWithStripe).toBe(false);
    });

    describe('when Stripe needs proof of the identity of a person', () => {
        // Stripe reports the same failed check on every field it used
        const fields = [
            'address.city',
            'address.line1',
            'dob.day',
            'dob.year',
            'first_name',
            'phone',
        ];
        const keys = fields.map((field) => `person_123.${field}`);
        const createIdentityAccount = (extra: string[] = [], meta: Partial<StripeMetaData> = {}) =>
            createProblemAccount(
                {
                    past_due: [...keys, ...extra],
                    currently_due: [...keys, ...extra],
                    eventually_due: [...keys, ...extra],
                    errors: keys.map((key) =>
                        createError('verification_failed_keyed_identity', key),
                    ),
                },
                { charges_enabled: false, payouts_enabled: false, ...meta },
            );

        test('lists one problem instead of every field', () => {
            const account = createIdentityAccount();
            expect(account.issues).toEqual([
                {
                    title: 'Identiteitsbewijs van een persoon',
                    description: expect.stringContaining('Upload een identiteitsbewijs'),
                    type: 'missing',
                    icon: 'user',
                },
            ]);
            expect(account.needsOnlyIdentityCheck).toBe(true);
            expect(account.warning?.text).toContain('identiteit van een persoon');
        });

        test('does not ask for the document again when the selfie is refused', () => {
            const account = createIdentityAccount();
            const selfie = 'person_123.verification.proof_of_liveness';
            account.meta.requirements.errors.push(
                createError('verification_selfie_unverified_other', selfie),
            );
            expect(account.issues).toEqual([
                expect.objectContaining({
                    title: 'Identiteitscontrole met een selfie',
                    description: expect.stringContaining('selfie niet goedkeuren'),
                    type: 'refused',
                }),
            ]);

            // Another person still has to upload a document
            account.meta.requirements.errors.push(
                createError('verification_failed_keyed_identity', 'person_456.first_name'),
            );
            expect(account.issues.map((i) => i.type)).toEqual(['refused', 'missing']);
        });

        test.each([
            // Stripe can report the check on the document itself
            ['verification_failed_keyed_identity', 'person_123.verification.document', null],
            ['verification_failed_keyed_match', 'company.verification.document', null],
            // Another document than the one of the identity
            [
                'verification_failed_keyed_identity',
                'person_123.first_name',
                'person_123.verification.additional_document',
            ],
        ])('asks for the document of %s on %s', (code, requirement, expired) => {
            const errors = [createError(code, requirement)];
            if (expired) {
                errors.unshift(createError('verification_document_expired', expired));
            }
            const account = createProblemAccount({
                currently_due: errors.map((e) => e.requirement),
                errors,
            });
            expect(account.issues.map((i) => i.type)).toEqual(
                expired ? ['refused', 'missing'] : ['missing'],
            );
        });

        test('still lists other missing data', () => {
            const account = createIdentityAccount(['external_account']);
            expect(account.issues.map((i) => i.title)).toEqual([
                'Identiteitsbewijs van een persoon',
                'Bankrekening',
            ]);
            expect(account.needsOnlyIdentityCheck).toBe(false);
            expect(account.warning?.text).toContain('ontbreken nog gegevens');
        });
    });

    test('lists a check that failed for several fields of the organization once', () => {
        const keys = ['company.name', 'company.tax_id', 'company.address.city'];
        const account = createProblemAccount({
            currently_due: keys,
            errors: keys.map((key) => createError('verification_failed_document_match', key)),
        });
        expect(account.issues).toMatchObject([
            { title: 'Gegevens van de vereniging', type: 'refused' },
        ]);
    });

    test('keeps the name of a field when only that field is refused', () => {
        const key = 'person_123.dob.day';
        const account = createProblemAccount({
            currently_due: [key],
            errors: [createError('invalid_dob_age_under_18', key)],
        });
        expect(account.issues.map((i) => i.title)).toEqual(['Geboortedatum van een persoon']);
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
        expect(account.issues).toHaveLength(1);
        expect(account.issues[0].description).toMatch(
            // $t doesn't fill in the count in these tests
            /[^.]\. Dit geldt voor \{count\} personen\.$/,
        );
    });

    test('shows for how many persons the same data is missing', () => {
        const account = createProblemAccount({
            currently_due: ['person_123.address.city', 'person_456.address.city'],
            eventually_due: ['person_123.phone', 'person_456.phone'],
        });
        expect(account.issues.map((i) => i.description)).toEqual([
            'Dit geldt voor {count} personen.',
            'Dit geldt voor {count} personen.',
        ]);
    });

    test('counts persons and not requirements', () => {
        const account = createProblemAccount({
            currently_due: ['person_123.address.city', 'person_123.address.line1', 'company.name'],
        });
        expect(account.issues.map((i) => i.description)).toEqual([null, null]);
    });

    test('shows for how many persons it is when Stripe gives no explanation', () => {
        const other = 'person_456.verification.document';
        const errors = [document, other].map((requirement) =>
            StripeRequirementError.create({ code: 'new_code', reason: '', requirement }),
        );
        const account = createProblemAccount({ currently_due: [document, other], errors });
        expect(account.issues.map((i) => i.description)).toEqual([
            'Dit geldt voor {count} personen.',
        ]);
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

        for (const [charges_enabled, payouts_enabled] of [
            [false, false],
            [true, false],
            [true, true],
        ]) {
            Object.assign(account.meta, { charges_enabled, payouts_enabled });
            expect(account.status?.type).toBe('error');
        }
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
        [true, false, 'geen uitbetalingen ontvangen'],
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

    test('does not mention a pause when everything works during a review', () => {
        const account = createProblemAccount({ pending_verification: [document] });
        expect(account.warning?.type).toBe('info');
        expect(account.warning?.text).not.toContain('Tot dan');
    });

    test.each(['requirements.pending_verification', 'under_review'])(
        'explains the review and the missing data when disabled because of %s',
        (disabled_reason) => {
            const account = createProblemAccount(
                { disabled_reason, currently_due: ['external_account'] },
                { charges_enabled: false, payouts_enabled: false },
            );
            expect(account.warning?.type).toBe('error');
            expect(account.warning?.text).toContain('geen online betalingen ontvangen');
            expect(account.warning?.text).toContain('ontbrekende gegevens');
            expect(account.warning?.text).not.toContain('Je hoeft niets te doen');
            expect(account.issues).toMatchObject([{ title: 'Bankrekening' }]);
            // Waiting doesn't help, so not only a review
            expect(account.status).toEqual({ text: 'Betalingen geblokkeerd', type: 'error' });
        },
    );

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
        expect(account.status).toEqual({ text: 'Geweigerd door Stripe', type: 'error' });
    });

    test.each([
        [false, 'Online betalingen'],
        [true, 'geen uitbetalingen'],
    ])('explains a stop without a known reason (charges: %s)', (charges_enabled, text) => {
        for (const disabled_reason of [null, 'new_reason']) {
            const account = createProblemAccount(
                { disabled_reason },
                { charges_enabled, payouts_enabled: false },
            );
            account.meta.capabilities.set('ideal_payments', 'pending');
            expect(account.warning?.type).toBe(charges_enabled ? 'warning' : 'error');
            expect(account.warning?.text).toContain(text);
        }
    });

    test('a near deadline comes before inactive payment methods', () => {
        const account = createProblemAccount({});
        account.meta.capabilities.set('ideal_payments', 'inactive');
        account.meta.future_requirements.currently_due = [document];
        const day = 24 * 60 * 60;
        const now = Math.floor(Date.now() / 1000);
        account.meta.future_requirements.current_deadline = now + 10 * day;
        expect(account.warning?.deadline).toBeInstanceOf(Date);
        account.meta.future_requirements.current_deadline = now + 100 * day;
        expect(account.warning?.text).toContain('niet geactiveerd');
    });

    test('a near deadline comes before a review', () => {
        const account = createProblemAccount({ disabled_reason: 'under_review' });
        const now = Math.floor(Date.now() / 1000);
        account.meta.future_requirements.currently_due = ['external_account'];
        account.meta.future_requirements.current_deadline = now + 100 * 24 * 60 * 60;
        expect(account.warning?.type).toBe('info');
        expect(account.status?.type).toBe('pending');

        account.meta.future_requirements.current_deadline = now + 10 * 24 * 60 * 60;
        for (const payouts_enabled of [true, false]) {
            account.meta.payouts_enabled = payouts_enabled;
            expect(account.warning).toMatchObject({ type: 'error', deadline: expect.any(Date) });
            expect(account.status?.type).toBe('error');
        }
    });

    test('keeps the deadline of future data that Stripe refused', () => {
        const account = createProblemAccount({ eventually_due: ['external_account'] });
        account.meta.future_requirements.currently_due = [document];
        account.meta.future_requirements.errors = [createError('verification_document_expired')];
        account.meta.future_requirements.current_deadline = 1_900_000_000;

        expect(account.warning).toMatchObject({ type: 'error', deadline: expect.any(Date) });
        // It is not the deadline of the bank account
        expect(account.laterDeadline).toBeNull();
    });

    describe('gives a warning, status and message for a payment method that agree', () => {
        const day = 24 * 60 * 60;
        const now = Math.floor(Date.now() / 1000);
        const stops = [
            { charges_enabled: true, payouts_enabled: true },
            { charges_enabled: true, payouts_enabled: false },
            { charges_enabled: false, payouts_enabled: false },
        ];
        const reasons = [null, 'under_review', 'requirements.past_due', 'listed', 'rejected.fraud'];
        const dueData: Partial<Requirements>[] = [
            {},
            { eventually_due: [document] },
            { currently_due: [document] },
            { currently_due: [document], current_deadline: now + 60 * day },
            { currently_due: [document], errors: [createError('verification_document_expired')] },
            { past_due: [document] },
            { pending_verification: [document] },
        ];
        const futureData: Partial<Requirements>[] = [
            {},
            { currently_due: ['external_account'], current_deadline: now + 10 * day },
            { currently_due: ['external_account'], current_deadline: now + 40 * day },
            { eventually_due: ['external_account'], current_deadline: now + 10 * day },
            { currently_due: ['external_account'], current_deadline: now + 100 * day },
            {
                currently_due: ['external_account'],
                current_deadline: now + 100 * day,
                errors: [createError('invalid_value_other', 'external_account')],
            },
        ];

        test.each(
            ['active', 'pending', 'inactive'].flatMap((capability) =>
                stops.flatMap((stop) => reasons.map((reason) => ({ capability, reason, ...stop }))),
            ),
        )(
            'reason $reason, charges $charges_enabled, payouts $payouts_enabled, iDEAL $capability',
            ({ capability, reason, ...stop }) => {
                for (const due of dueData) {
                    for (const future of futureData) {
                        const account = createProblemAccount(
                            { ...due, disabled_reason: reason },
                            { ...stop, future_requirements: Requirements.create(future) },
                        );
                        account.meta.capabilities.set(
                            'ideal_payments',
                            capability as 'active' | 'pending' | 'inactive',
                        );
                        const { warning, status } = account;
                        const state = JSON.stringify({ due, future, warning, status });

                        expect(!!warning, state).toBe(!!status);
                        expect(warning?.type === 'error', state).toBe(status?.type === 'error');
                        expect(warning?.type === 'warning', state).toBe(
                            status?.type === 'warning' ||
                                (status?.type === 'pending' &&
                                    status.text === 'Uitbetalingen gepauzeerd'),
                        );

                        const texts = [warning?.text];
                        if (capability !== 'active') {
                            const message = account.getUnavailableMessage(PaymentMethod.iDEAL);
                            texts.push(message.text);
                        }
                        if (warning?.deadline && account.laterDeadline) {
                            expect(warning.deadline.getTime(), state).toBeLessThanOrEqual(
                                account.laterDeadline.getTime(),
                            );
                        }
                        if (account.laterDeadline || warning?.deadline || account.hasUrgentIssues) {
                            for (const text of texts) {
                                expect(text ?? '', state).not.toContain('Je hoeft niets te doen');
                                expect(text ?? '', state).not.toContain('Intussen blijft');
                            }
                        }
                    }
                }
            },
        );
    });

    test('does not give the later deadline to data that is needed now', () => {
        const account = createProblemAccount({
            currently_due: [document],
            errors: [createError('verification_document_expired')],
        });
        account.meta.future_requirements.currently_due = [document];
        account.meta.future_requirements.current_deadline = 1_900_000_000;
        expect(account.laterDeadline).toBeNull();

        account.meta.future_requirements.currently_due = [document, 'external_account'];
        expect(account.warning?.type).toBe('error');
        expect(account.warning?.deadline).toBeUndefined();
        expect(account.laterDeadline).toEqual(new Date(1_900_000_000 * 1000));
    });

    test('does not count direct debit as a replacement for an inactive method', () => {
        const account = createProblemAccount({});
        account.meta.capabilities.set('sepa_debit_payments', 'active');
        account.meta.capabilities.set('ideal_payments', 'inactive');
        expect(account.warning?.onlyPaymentMethods).toBe(true);
    });

    test('shows the status of each payment method', () => {
        const account = createProblemAccount({});
        account.meta.capabilities.set('bancontact_payments', 'pending');
        account.meta.capabilities.set('ideal_payments', 'inactive');
        const statuses = () =>
            account.paymentMethodStatuses.map(({ method, type }) => [method, type]);

        expect(statuses()).toEqual([
            [PaymentMethod.Bancontact, 'pending'],
            [PaymentMethod.CreditCard, 'success'],
            [PaymentMethod.iDEAL, 'error'],
        ]);

        // An active capability can't be used while charges are disabled
        account.meta.charges_enabled = false;
        expect(statuses()[1]).toEqual([PaymentMethod.CreditCard, 'error']);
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
            }).status?.text;

        expect(status({}, true, true)).toBeUndefined();
        expect(status({ eventually_due: ['external_account'] }, true, true)).toBe(
            'Later aan te vullen',
        );
        expect(status({ currently_due: ['external_account'] }, true, true)).toBe('Actie nodig');
        expect(status({ pending_verification: [document] }, true, false)).toBe(
            'Wordt nagekeken door Stripe',
        );
        expect(status({}, true, false)).toBe('Uitbetalingen gepauzeerd');
        expect(status({}, false, false, false)).toBe('Onvolledig');
        expect(status({}, true, true, false)).toBe('Onvolledig');
        expect(status({ past_due: ['external_account'] }, false, true)).toBe(
            'Betalingen geblokkeerd',
        );
    });

    test('explains that everything keeps working when data is only needed later', () => {
        const account = createProblemAccount({ eventually_due: ['external_account'] });
        expect(account.warning?.type).toBe('warning');
        expect(account.warning?.text).toContain('Intussen blijft alles gewoon werken');

        account.meta.requirements.currently_due = ['company.tax_id'];
        expect(account.warning?.text).toContain('ontbreken nog gegevens');
    });

    test.each([
        [false, 'Online betalingen zijn momenteel niet actief'],
        [true, 'Je kan momenteel geen uitbetalingen ontvangen'],
    ])(
        'does not say that everything works during a stop when data is only needed later (charges: %s)',
        (charges_enabled, text) => {
            const account = createProblemAccount(
                { eventually_due: ['external_account'] },
                { charges_enabled, payouts_enabled: false },
            );
            account.meta.capabilities.set('ideal_payments', 'inactive');
            expect(account.warning?.text).toContain(text);
        },
    );

    test('does not ask to complete data during a review when it is only needed later', () => {
        const account = createProblemAccount(
            { disabled_reason: 'under_review', eventually_due: ['external_account'] },
            { payouts_enabled: false },
        );
        expect(account.warning?.type).toBe('info');
        expect(account.warning?.text).toContain('Je hoeft niets te doen');
        expect(account.status?.type).toBe('pending');
    });

    test('says that everything keeps working during a review only when it does', () => {
        const account = createProblemAccount({ pending_verification: [document] });
        expect(account.warning?.text).toContain('Intussen blijft alles gewoon werken');

        account.meta.capabilities.set('ideal_payments', 'pending');
        expect(account.warning?.text).not.toContain('Intussen');
    });

    test('mentions a stop that already happened together with the deadline', () => {
        const requirements = { currently_due: [document], current_deadline: 1_900_000_000 };
        const getText = (enabled: { charges_enabled: boolean; payouts_enabled: boolean }) =>
            createProblemAccount(requirements, enabled).warning?.text;

        expect(getText({ charges_enabled: true, payouts_enabled: true })).toContain('anders');
        expect(getText({ charges_enabled: true, payouts_enabled: false })).toMatch(
            /^Je kan momenteel geen uitbetalingen ontvangen\. Breng/,
        );
        expect(getText({ charges_enabled: false, payouts_enabled: false })).toMatch(
            /^Je kan momenteel geen online betalingen ontvangen\. Breng/,
        );
    });

    test('asks to check a bank account that is already known', () => {
        const account = createProblemAccount({ past_due: ['external_account'] });
        expect(account.issues[0]).toMatchObject({ type: 'missing', description: null });
        account.meta.bank_account_last4 = '1234';
        expect(account.issues[0]).toMatchObject({
            type: 'refused',
            description: expect.stringContaining('Kijk het rekeningnummer na'),
        });
    });

    test('says whether data is missing or refused', () => {
        const stopped = { charges_enabled: false, payouts_enabled: false };
        const getText = (requirements: Partial<Requirements>) =>
            createProblemAccount(requirements, stopped).warning?.text;
        const errors = [createError('verification_document_expired', document)];

        expect(getText({ past_due: ['external_account'] })).toBe(
            'Stripe heeft online betalingen stopgezet. Er ontbreken nog gegevens bij Stripe.',
        );
        expect(getText({ past_due: [document], errors })).toContain(
            'Niet alle gegevens van jouw vereniging zijn in orde',
        );
        expect(getText({ past_due: [document, 'external_account'], errors })).toContain(
            'ontbreken nog gegevens bij Stripe en andere gegevens zijn niet in orde',
        );
    });

    test('lists an owner that was never added as missing', () => {
        const account = createProblemAccount({
            past_due: ['owners.first_name'],
            errors: [createError('verification_missing_owners', 'owners.first_name')],
        });
        expect(account.issues.map((i) => i.type)).toEqual(['missing']);
    });

    test('only names the methods that Stripe refused, not the ones it is still activating', () => {
        const account = createProblemAccount({ eventually_due: ['external_account'] });
        account.meta.capabilities.set('bancontact_payments', 'pending');
        expect(account.warning).toMatchObject({ type: 'info' });
        expect(account.status?.type).toBe('pending');

        account.meta.capabilities.set('ideal_payments', 'inactive');
        // The other tests don't fill in the replacements
        vi.stubGlobal('$t', (key: string, replace: Record<string, string> = {}) =>
            getDutchMessage(key).replace(
                /\{(\w+)\}/g,
                (match, name: string) => replace[name] ?? match,
            ),
        );
        expect(account.warning).toMatchObject({
            type: 'warning',
            text: 'Stripe heeft iDEAL niet geactiveerd.',
        });
        vi.stubGlobal('$t', getDutchMessage);
        expect(account.getUnavailableMessage(PaymentMethod.Bancontact).type).toBe('info');

        // Activating can wait for data that is missing
        account.meta.requirements.currently_due = [document];
        expect(account.getUnavailableMessage(PaymentMethod.Bancontact).type).toBe('error');
    });

    test('has a short summary for every warning', () => {
        const now = Math.floor(Date.now() / 1000);
        const stopped = { charges_enabled: false, payouts_enabled: false };
        const summary = (...args: Parameters<typeof createProblemAccount>) =>
            createProblemAccount(...args).warning?.summary;

        expect(summary({ disabled_reason: 'rejected.fraud' }, stopped)).toBe(
            'Stripe heeft je account geweigerd.',
        );
        expect(summary({ disabled_reason: 'listed' }, stopped)).toBe(
            'Je Stripe-account is geblokkeerd.',
        );
        expect(summary({ pending_verification: [document] })).toBe('Stripe kijkt je gegevens na.');
        expect(summary({ past_due: [document] }, stopped)).toBe(
            'Stripe heeft online betalingen stopgezet.',
        );
        expect(summary({ currently_due: [document], current_deadline: now })).toContain(
            'Breng je gegevens bij Stripe in orde',
        );
        expect(summary({ currently_due: [document] })).toBe(
            'Stripe heeft nog gegevens van je nodig.',
        );
        const withInactiveMethod = createProblemAccount({ currently_due: [document] });
        withInactiveMethod.meta.capabilities.set('ideal_payments', 'inactive');
        expect(withInactiveMethod.warning?.summary).toBe('Stripe heeft nog gegevens van je nodig.');
        // A stop that already happened is more important than the data or the deadline
        for (const current_deadline of [null, now]) {
            const requirements = { currently_due: [document], current_deadline };
            expect(summary(requirements, { payouts_enabled: false })).toBe(
                'Uitbetalingen zijn gepauzeerd door Stripe.',
            );
            expect(summary(requirements, stopped)).toBe(
                'Online betalingen via Stripe zijn niet actief.',
            );
        }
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

    test.each([
        [false, 'Je kan geen online betalingen ontvangen'],
        [true, 'Je kan geen uitbetalingen ontvangen'],
    ])(
        'does not say that Stripe stopped something that never worked (charges: %s)',
        (charges_enabled, text) => {
            const account = createProblemAccount(
                { past_due: ['external_account'], disabled_reason: 'requirements.past_due' },
                {
                    charges_enabled,
                    payouts_enabled: false,
                    hadChargesEnabled: charges_enabled,
                    hadPayoutsEnabled: false,
                },
            );
            expect(account.warning?.text).toContain(text);
            expect(account.warning?.summary).toContain(text);
            for (const { text } of [account.warning!, account.status!]) {
                expect(text).not.toMatch(/stopgezet|gepauzeerd|geblokkeerd/);
            }
        },
    );

    test('has no warning before the onboarding is finished', () => {
        const account = createProblemAccount(
            { past_due: ['external_account'], disabled_reason: 'requirements.past_due' },
            { charges_enabled: false, payouts_enabled: false, details_submitted: false },
        );
        expect(account.warning).toBeUndefined();
        expect(account.canCompleteData).toBe(true);
    });

    test.each([
        ['pending', 'info', 'pending'],
        ['inactive', 'warning', 'warning'],
    ] as const)('shows %s payment methods as %s', (capability, type, statusType) => {
        const account = createProblemAccount({});
        account.meta.capabilities.set('bancontact_payments', capability);
        expect(account.warning).toMatchObject({ type, onlyPaymentMethods: true });
        expect(account.status?.type).toBe(statusType);
    });

    test('only warns about a method that is turned off where that method is used', () => {
        const account = createProblemAccount({});
        account.meta.capabilities.delete('ideal_payments');
        expect(account.warning).toBeUndefined();
        expect(account.getWarning([PaymentMethod.Bancontact])).toBeUndefined();
        expect(account.getWarning([PaymentMethod.Bancontact, PaymentMethod.iDEAL])).toMatchObject({
            text: 'Betalen met {methods} staat uit voor je Stripe-account.',
            type: 'warning',
        });
    });

    describe('message for a payment method that is not active', () => {
        const refused = StripeCapabilityProblem.create({ disabled_reason: 'rejected.other' });

        test('asks to wait during a review, but not for a refused method', () => {
            const account = createProblemAccount({ pending_verification: [document] });
            account.meta.capabilities.set('bancontact_payments', 'pending');
            account.meta.capabilities.set('ideal_payments', 'inactive');
            account.meta.capability_problems.set('ideal_payments', refused);

            const waiting = account.getUnavailableMessage(PaymentMethod.Bancontact);
            expect(waiting.type).toBe('info');
            expect(waiting.text).toContain(account.warning!.text);

            const message = account.getUnavailableMessage(PaymentMethod.iDEAL);
            expect(message.type).toBe('error');
            expect(message.text).toContain(refused.description!);
            expect(message.text).not.toContain(account.warning!.text);
        });

        test('refers to the warning of the account when the reason is not known', () => {
            const account = createProblemAccount({ currently_due: [document] });
            account.meta.capabilities.set('ideal_payments', 'inactive');
            const message = account.getUnavailableMessage(PaymentMethod.iDEAL);
            expect(message.type).toBe('error');
            expect(message.text).toContain('Lees de melding over je Stripe account');
        });

        test('says once that Stripe is still activating a method', () => {
            const account = createProblemAccount({});
            account.meta.capabilities.set('ideal_payments', 'pending');
            for (const eventually_due of [[], ['external_account']]) {
                account.meta.requirements.eventually_due = eventually_due;
                expect(account.getUnavailableMessage(PaymentMethod.iDEAL)).toEqual({
                    text: '{paymentMethod} wordt nog geactiveerd door Stripe. Je hoeft niets te doen.',
                    type: 'info',
                });
            }
        });

        test.each([
            [{ disabled_reason: 'listed' }, true],
            [{ disabled_reason: 'rejected.fraud' }, true],
            [{}, false],
        ])('does not ask to wait when the account is stopped (%s)', (requirements, enabled) => {
            const account = createProblemAccount(requirements, {
                charges_enabled: enabled,
                payouts_enabled: enabled,
            });
            account.meta.capabilities.set('ideal_payments', 'pending');
            const message = account.getUnavailableMessage(PaymentMethod.iDEAL);
            expect(message.type).toBe('error');
            expect(message.text).toContain('Lees de melding over je Stripe account');
        });

        test('asks to complete the data before the onboarding is finished', () => {
            const account = createProblemAccount(
                {},
                { charges_enabled: false, payouts_enabled: false, details_submitted: false },
            );
            const message = account.getUnavailableMessage(PaymentMethod.Bancontact);
            expect(message).toMatchObject({ type: 'error' });
            expect(message.text).toContain('Vul eerst je gegevens bij Stripe verder aan');
        });

        test('does not ask to wait for a method that is never requested', () => {
            const account = createProblemAccount({ pending_verification: [document] });
            expect(account.warning?.type).toBe('info');

            const message = account.getUnavailableMessage(PaymentMethod.DirectDebit);
            expect(message.type).toBe('error');
            expect(message.text).toMatch(/is niet beschikbaar voor je Stripe account\.$/);
        });
    });

    describe('reason why a payment method is not active', () => {
        const getMethod = (
            problem: Partial<StripeCapabilityProblem>,
            requirements: Partial<Requirements> = {},
        ) => {
            const account = createProblemAccount(requirements);
            account.meta.capabilities.set('ideal_payments', 'inactive');
            account.meta.capability_problems.set(
                'ideal_payments',
                StripeCapabilityProblem.create(problem),
            );
            return account.unavailablePaymentMethods[0];
        };

        test.each([
            ['rejected.unsupported_business', 'jouw soort vereniging'],
            ['rejected.other', 'geweigerd'],
            ['paused.inactivity', 'lang niet gebruikt'],
            ['platform_paused', 'uitgeschakeld'],
            ['requirements.fields_needed', 'ontbreken nog gegevens'],
        ])('explains %s', (disabled_reason, text) => {
            expect(getMethod({ disabled_reason })).toMatchObject({
                type: 'error',
                reason: expect.stringContaining(text),
            });
        });

        test.each(['pending.review', 'pending.onboarding'])('is pending for %s', (reason) => {
            expect(getMethod({ disabled_reason: reason }).type).toBe('pending');
        });

        test('explains the refused data of the method', () => {
            const errors = [createError('verification_document_expired')];
            expect(getMethod({ errors }).reason).toContain('Het document is vervallen.');
        });

        test('does not repeat that data is missing when the issues already list it', () => {
            const problem = { disabled_reason: 'requirements.fields_needed' };
            expect(getMethod(problem, { currently_due: [document] }).reason).toBeNull();
        });

        test('has no reason when Stripe gives none', () => {
            expect(getMethod({ disabled_reason: 'new_reason' }).reason).toBeNull();
        });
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
