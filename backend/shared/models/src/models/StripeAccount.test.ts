import { EncodeMedium, ObjectData } from '@stamhoofd/common-encoding';
import { PaymentMethod, StripeMetaData, Version } from '@stamhoofd/structures';
import { StripeAccount } from './StripeAccount.js';

describe('Model.StripeAccount', () => {
    test('defaults missing Stripe requirements and keeps supplied deadlines', () => {
        const model = new StripeAccount();
        model.setMetaFromStripeAccount({});
        expect(model.meta.requirements.currently_due).toEqual([]);
        expect(model.meta.future_requirements.current_deadline).toBeNull();

        model.setMetaFromStripeAccount({ requirements: { current_deadline: 1800000000 } });
        expect(model.meta.requirements.current_deadline).toBe(1800000000);
        expect(model.meta.future_requirements.current_deadline).toBeNull();
    });

    test('does not keep the data of the persons that an administrator filled in', () => {
        const model = new StripeAccount();
        const account = {
            id: 'acct_123',
            individual: { first_name: 'Alex', dob: { year: 1990 } },
            company: { name: 'Ruimtereis', phone: '+32470123456' },
            external_accounts: { data: [{ last4: '7061', account_holder_name: 'Alex Demo' }] },
        };
        model.setMetaFromStripeAccount(account);

        const blob = JSON.stringify(model.meta.blob);
        expect(blob).toContain('Ruimtereis');
        expect(blob).toContain('7061');
        expect(blob).not.toContain('Alex');
        expect(blob).not.toContain('+32470123456');
        // The account itself can still be used
        expect(account.company.phone).toBe('+32470123456');
    });

    test('keeps the requirements that Stripe is reviewing', () => {
        const model = new StripeAccount();
        const pending_verification = ['person_123.verification.document'];
        model.setMetaFromStripeAccount({ requirements: { pending_verification } });
        expect(model.meta.requirements.pending_verification).toEqual(pending_verification);
    });

    test('keeps the reasons why Stripe refused requirements after saving', () => {
        const model = new StripeAccount();
        const error = {
            code: 'verification_document_expired',
            reason: 'The document has expired.',
            requirement: 'person_123.verification.document',
        };
        model.setMetaFromStripeAccount({
            charges_enabled: true,
            payouts_enabled: true,
            requirements: { errors: [error], alternatives: [] },
        });
        const context = { version: Version, medium: EncodeMedium.Database };
        const encoded = JSON.parse(JSON.stringify(model.meta.encode(context)));
        const decoded = StripeMetaData.decode(new ObjectData(encoded, context));
        expect(decoded.requirements.errors).toEqual([expect.objectContaining(error)]);
        expect(decoded.future_requirements.errors).toEqual([]);
    });

    test('remembers that payments and payouts were active before', () => {
        const model = new StripeAccount();
        model.setMetaFromStripeAccount({ charges_enabled: false, payouts_enabled: false });
        expect(model.meta).toMatchObject({ hadChargesEnabled: false, hadPayoutsEnabled: false });

        model.setMetaFromStripeAccount({ charges_enabled: true, payouts_enabled: false });
        for (let i = 0; i < 2; i++) {
            model.setMetaFromStripeAccount({ charges_enabled: false, payouts_enabled: false });
            expect(model.meta).toMatchObject({ hadChargesEnabled: true, hadPayoutsEnabled: false });
        }
    });

    test('keeps the capability problems until the status of the capability changes', () => {
        const model = new StripeAccount();
        const capabilities = { ideal_payments: 'inactive', bancontact_payments: 'pending' };
        model.setMetaFromStripeAccount({ capabilities });
        model.setCapabilityProblems([
            { id: 'card_payments', status: 'active' },
            { id: 'sofort_payments', status: 'unrequested' },
            {
                id: 'ideal_payments',
                status: 'inactive',
                requirements: { disabled_reason: 'rejected.other', errors: [] },
            },
            { id: 'bancontact_payments', status: 'pending' },
        ]);
        expect([...model.meta.capability_problems.keys()]).toEqual([
            'ideal_payments',
            'bancontact_payments',
        ]);

        // A webhook with the account, which doesn't contain the reasons
        model.setMetaFromStripeAccount({
            capabilities: { ...capabilities, bancontact_payments: 'active' },
        });
        expect([...model.meta.capability_problems.keys()]).toEqual(['ideal_payments']);
        expect(model.meta.capability_problems.get('ideal_payments')?.disabled_reason).toBe(
            'rejected.other',
        );
    });

    test('converts Stripe capabilities to a Map without changing the external blob', () => {
        const account = {
            charges_enabled: true,
            payouts_enabled: true,
            capabilities: { card_payments: 'active', ideal_payments: 'pending' },
            requirements: {},
            future_requirements: {},
        };
        const model = new StripeAccount();
        model.setMetaFromStripeAccount(account);
        expect(model.meta.capabilities).toEqual(new Map(Object.entries(account.capabilities)));
        expect(model.meta.paymentMethods).toEqual([PaymentMethod.CreditCard]);
        expect(model.meta.blob).toEqual(account);
        const encoded = JSON.parse(
            JSON.stringify(model.meta.encode({ version: Version, medium: EncodeMedium.Database })),
        );
        expect(encoded).toMatchObject({ capabilities: account.capabilities, blob: account });
        model.meta.capabilities.set('ideal_payments', 'active');
        expect(account.capabilities.ideal_payments).toBe('pending');
    });

    test('only includes the raw Stripe account in the structure when the blob is requested', () => {
        const account = { requirements: {}, future_requirements: {}, company: { name: 'Acme' } };
        const model = new StripeAccount();
        model.accountId = 'acct_123';
        model.setMetaFromStripeAccount(account);

        expect(model.getStructure({ includeBlob: true }).meta.blob).toEqual(account);

        const struct = model.getStructure({ includeBlob: false });
        expect(struct.meta.blob).toBeNull();
        expect(struct.accountId).toBe('acct_123');
        expect(struct.meta.company?.name).toBe('Acme');
        expect(model.meta.blob).toEqual(account);
    });

    test('only includes the reasons of refusals in the structure when requested', () => {
        const errors = [
            {
                code: 'verification_document_expired',
                reason: 'The document has expired.',
                requirement: 'person_123.verification.document',
            },
        ];
        const model = new StripeAccount();
        model.accountId = 'acct_123';
        model.setMetaFromStripeAccount({
            requirements: { currently_due: [errors[0].requirement], errors },
            future_requirements: { errors },
        });
        model.setCapabilityProblems([
            {
                id: 'ideal_payments',
                status: 'inactive',
                requirements: { disabled_reason: 'pending.review', errors },
            },
        ]);
        const getErrors = (struct: ReturnType<StripeAccount['getStructure']>) =>
            [
                struct.meta.requirements,
                struct.meta.future_requirements,
                struct.meta.capability_problems.get('ideal_payments')!,
            ].map((r) => r.errors.length);

        expect(getErrors(model.getStructure({ includeRefusals: true }))).toEqual([1, 1, 1]);

        const struct = model.getStructure();
        expect(getErrors(struct)).toEqual([0, 0, 0]);
        // Still shows what is missing and whether waiting is enough
        expect(struct.meta.requirements.currently_due).toHaveLength(1);
        expect(struct.meta.capability_problems.get('ideal_payments')?.isPending).toBe(true);
        expect(getErrors(model.getStructure({ includeRefusals: true }))).toEqual([1, 1, 1]);
    });

    test('defaults missing Stripe capabilities to an empty Map', () => {
        const model = new StripeAccount();
        model.setMetaFromStripeAccount({ requirements: {}, future_requirements: {} });
        expect(model.meta.capabilities).toEqual(new Map());
    });
});
