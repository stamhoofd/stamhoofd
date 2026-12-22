import {
    AnyDecoder,
    ArrayDecoder,
    AutoEncoder,
    BooleanDecoder,
    field,
    IntegerDecoder,
    MapDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { Formatter } from '@stamhoofd/utility';

import { PaymentMethod, PaymentMethodHelper } from './PaymentMethod.js';

export class Requirements extends AutoEncoder {
    @field({ decoder: new ArrayDecoder(StringDecoder), optional: true })
    currently_due: string[] = [];

    @field({ decoder: new ArrayDecoder(StringDecoder), optional: true })
    eventually_due: string[] = [];

    @field({ decoder: new ArrayDecoder(StringDecoder), optional: true })
    past_due: string[] = [];

    /**
     * Requirements Stripe is reviewing. If the review fails, they move back to one of the due lists.
     */
    @field({ decoder: new ArrayDecoder(StringDecoder), optional: true, ...NextVersion })
    pending_verification: string[] = [];

    @field({ decoder: IntegerDecoder, optional: true, nullable: true })
    current_deadline: number | null = null;

    @field({ decoder: StringDecoder, optional: true, nullable: true })
    disabled_reason: string | null = null;
}

export class StripeBusinessProfile extends AutoEncoder {
    @field({ decoder: StringDecoder, nullable: true })
    mcc: string | null = null;

    @field({ decoder: StringDecoder })
    name = '';
}

export class StripeCompany extends AutoEncoder {
    @field({ decoder: StringDecoder, nullable: true })
    name: string | null = null;

    @field({ decoder: StringDecoder, nullable: true })
    structure: string | null = null;
}

export class StripeMetaAccountDashboardSettings extends AutoEncoder {
    @field({ decoder: StringDecoder, optional: true, nullable: true })
    display_name: string | null = '';
}

export class StripeMetaAccountSettings extends AutoEncoder {
    @field({ decoder: StripeMetaAccountDashboardSettings, optional: true })
    dashboard = StripeMetaAccountDashboardSettings.create({});
}

export class StripeMetaData extends AutoEncoder {
    @field({ decoder: StringDecoder, optional: true })
    type: 'express' | 'standard' = 'express';

    @field({ decoder: AnyDecoder, optional: true, nullable: true })
    blob: any = null;

    @field({ decoder: StripeBusinessProfile, optional: true })
    business_profile = StripeBusinessProfile.create({});

    @field({ decoder: StringDecoder, optional: true, nullable: true })
    business_type: 'individual' | 'company' | 'non_profit' | 'government_entity' | null = null;

    @field({ decoder: StripeCompany, optional: true, nullable: true })
    company: StripeCompany | null = null;

    @field({ decoder: BooleanDecoder })
    charges_enabled = false;

    @field({ decoder: BooleanDecoder })
    payouts_enabled = false;

    @field({ decoder: BooleanDecoder, optional: true })
    details_submitted = false;

    @field({
        decoder: new MapDecoder(StringDecoder, StringDecoder),
        optional: true,
        defaultValue: () => new Map(),
        // Historical payloads include empty capabilities rather than omitting them.
        isDefaultValue: () => false,
    })
    capabilities = new Map<string, 'active' | 'pending' | 'inactive'>();

    @field({ decoder: Requirements, optional: true })
    requirements = Requirements.create({});

    @field({ decoder: StripeMetaAccountSettings, optional: true })
    settings = StripeMetaAccountSettings.create({});

    @field({ decoder: Requirements, optional: true })
    future_requirements = Requirements.create({});

    @field({ decoder: StringDecoder, optional: true })
    bank_account_last4 = '';

    @field({ decoder: StringDecoder, optional: true })
    bank_account_bank_name = '';

    @field({ decoder: StringDecoder, optional: true })
    bank_account_name = '';

    get paymentMethods(): PaymentMethod[] {
        if (!this.charges_enabled) {
            return [];
        }
        const methods: PaymentMethod[] = [];
        if (this.capabilities.get('card_payments') === 'active') {
            methods.push(PaymentMethod.CreditCard);
        }

        if (this.capabilities.get('bancontact_payments') === 'active') {
            methods.push(PaymentMethod.Bancontact);
        }

        if (this.capabilities.get('ideal_payments') === 'active') {
            methods.push(PaymentMethod.iDEAL);
        }

        if (this.capabilities.get('sepa_debit_payments') === 'active') {
            methods.push(PaymentMethod.DirectDebit);
        }

        return methods;
    }
}

function requirementsToString(list: string[]) {
    let missing = list.map((key) => {
        if (key.match(/person_.+?\.verification.document/)) {
            return $t('%nL');
        }

        if (key.match(/(?:representative|person|individual|director)\.address/)) {
            return $t('%nM');
        }

        if (key.match(/(?:representative|person|individual|director)\.phone/)) {
            return $t('%nN');
        }

        if (key.match(/(?:representative|person|individual|director)\.email/)) {
            return $t('%nO');
        }

        if (key.match(/(?:representative|person|individual|director)\.dob/)) {
            return $t('%nP');
        }

        if (key.match(/(?:representative|person|individual|director)\.(?:first|last)_name/)) {
            return $t('%nQ');
        }

        if (key.match(/(?:representative|person|individual|director)?\.relationship.title/)) {
            return $t('%nR');
        }

        if (key.match(/person_.+?\.address/)) {
            return $t('%nS');
        }

        if (key.match(/person_.+?\.phone/)) {
            return $t('%nT');
        }

        if (key.match(/person_.+?\.email/)) {
            return $t('%nU');
        }

        if (key.match(/person_.+?\.dob/)) {
            return $t('%nV');
        }

        if (key.match(/person_.+?\.(?:first|last)_name/)) {
            return $t('%nW');
        }

        if (key.match(/person_.+?\.relationship.title/)) {
            return $t('%nX');
        }

        if (key.match(/(?:representative|person|individual|director)_/)) {
            return $t('%nY');
        }

        if (key.match(/company_.+?\.address/)) {
            return $t('%nZ');
        }

        if (key === 'company.phone') {
            return $t('%na');
        }

        if (key === 'company.name') {
            return $t('%nb');
        }

        if (key === 'company.verification.document') {
            return $t('%nc');
        }

        if (key === 'individual.verification.document') {
            return $t('%nd');
        }

        if (key === 'business_profile.product_description') {
            return $t('%ne');
        }

        if (key === 'business_profile.url') {
            return $t('%nf');
        }

        return $t('%tu');
    });
    missing = Formatter.uniqueArray(missing);
    return Formatter.joinLast(missing, ', ', ' ' + $t('%M1') + ' ');
}

export class StripeAccountPatch extends AutoEncoder {
    @field({ decoder: StringDecoder, optional: true, nullable: true })
    businessProfileUrl?: string | null = null;

    @field({ decoder: StringDecoder, optional: true, nullable: true })
    businessProfileName?: string | null = null;
}

export class StripeAccount extends AutoEncoder {
    @field({ decoder: StringDecoder })
    id: string;

    @field({ decoder: StringDecoder })
    accountId: string;

    @field({ decoder: StripeMetaData })
    meta: StripeMetaData;

    get missingRequirements() {
        return [
            ...this.meta.requirements.past_due,
            ...this.meta.future_requirements.past_due,
            ...this.meta.requirements.currently_due,
            ...this.meta.requirements.eventually_due,
            ...this.meta.future_requirements.currently_due,
            ...this.meta.future_requirements.eventually_due,
        ];
    }

    get missingData() {
        return requirementsToString(this.missingRequirements);
    }

    /**
     * Stripe is reviewing the submitted data and the organization doesn't have to do anything.
     *
     * A requirement that is both pending and due has failed a verification, so it still needs action.
     */
    get isPendingVerification() {
        // Other reasons, such as a rejected or paused account, are not solved by waiting for the review
        const isWaitingForReview = [
            null,
            'requirements.pending_verification',
            'under_review',
        ].includes(this.meta.requirements.disabled_reason);

        return (
            this.meta.details_submitted &&
            isWaitingForReview &&
            this.missingRequirements.length === 0 &&
            (this.meta.requirements.pending_verification.length > 0 ||
                this.meta.future_requirements.pending_verification.length > 0)
        );
    }

    get canDelete() {
        return (
            !this.meta.charges_enabled || !this.meta.payouts_enabled || !this.meta.details_submitted
        );
    }

    get warning(): { text: string; type: 'info' | 'warning' | 'error' } | undefined {
        if (this.isPendingVerification) {
            return {
                text: $t(
                    'Stripe is de gegevens van jouw vereniging aan het nakijken. Dit kan normaal tot 24 uur duren. Je hoeft intussen niets te doen.',
                ),
                type: 'info',
            };
        }

        if (this.meta.requirements.current_deadline) {
            const missing = this.missingData;
            const m = $t('%Zg4');

            return {
                text:
                    $t('%Zq7', {
                        date: Formatter.date(
                            new Date(this.meta.requirements.current_deadline * 1000),
                        ),
                    }) + (missing ? ` ${m} ${missing}.` : ''),
                type: 'error',
            };
        }

        if (this.meta.charges_enabled && this.meta.paymentMethods.length < 3) {
            const missing = [
                PaymentMethod.CreditCard,
                PaymentMethod.Bancontact,
                PaymentMethod.iDEAL,
            ].filter((m) => !this.meta.paymentMethods.includes(m));
            const text = Formatter.joinLast(
                missing.map((m) => PaymentMethodHelper.getName(m)),
                ', ',
                ' ' + $t('%M1') + ' ',
            );
            const missingText = this.missingData;
            const m = $t('%Zg4');

            if (missing.length === 1) {
                return {
                    text:
                        $t('%nh', { method: text }) + (missingText ? ` ${m} ${missingText}.` : ''),
                    type: 'error',
                };
            }
            return {
                text: $t('%ni', { methods: text }) + (missingText ? ` ${m} ${missingText}.` : ''),
                type: 'error',
            };
        }

        if (this.meta.future_requirements.current_deadline) {
            const missing = this.missingData;
            const d = new Date(this.meta.future_requirements.current_deadline * 1000);
            const m = $t('%Zg4');

            return {
                text:
                    $t('%Zq7', { date: Formatter.date(d) }) + (missing ? ` ${m} ${missing}.` : ''),
                // Error if needed within one month
                type: d < new Date(Date.now() + 24 * 60 * 60 * 1000 * 30) ? 'error' : 'warning',
            };
        }

        if (
            this.meta.details_submitted &&
            (this.meta.requirements.currently_due.length ||
                this.meta.requirements.eventually_due.length ||
                this.meta.future_requirements.currently_due.length ||
                this.meta.future_requirements.eventually_due.length)
        ) {
            // Try to convert to readable text
            const missing = this.missingData;
            return {
                text: $t('%nj') + ' ' + missing + '.',
                type: 'warning',
            };
        }
    }
}
