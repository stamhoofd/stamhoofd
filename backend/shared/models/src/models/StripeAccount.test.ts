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
        expect(model.meta.blob).toBe(account);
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

        expect(model.getStructure({ includeBlob: true }).meta.blob).toBe(account);

        const struct = model.getStructure({ includeBlob: false });
        expect(struct.meta.blob).toBeNull();
        expect(struct.accountId).toBe('acct_123');
        expect(struct.meta.company?.name).toBe('Acme');
        expect(model.meta.blob).toBe(account);
    });

    test('defaults missing Stripe capabilities to an empty Map', () => {
        const model = new StripeAccount();
        model.setMetaFromStripeAccount({ requirements: {}, future_requirements: {} });
        expect(model.meta.capabilities).toEqual(new Map());
    });
});
