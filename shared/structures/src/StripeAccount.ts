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
import { StripeRequirementError } from './StripeRequirementError.js';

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

    /**
     * Why Stripe refused requirements that are due again.
     */
    @field({ decoder: new ArrayDecoder(StripeRequirementError), optional: true, ...NextVersion })
    errors: StripeRequirementError[] = [];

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

        if (key.match(/representative\.verification/)) {
            return $t('identiteitsbewijs van een vertegenwoordiger');
        }

        if (key.match(/company_.+?\.address/) || key.startsWith('company.address')) {
            return $t('%nZ');
        }

        if (key.startsWith('company.tax_id') || key.startsWith('company.registration_number')) {
            return $t('ondernemingsnummer of KVK-nummer');
        }

        if (key === 'external_account') {
            return $t('bankrekening');
        }

        if (key.startsWith('tos_acceptance')) {
            return $t('aanvaarding van de voorwaarden van Stripe');
        }

        if (
            key.match(
                /^(?:directors|owners|executives|company\.(?:directors|owners|executives)_provided)/,
            )
        ) {
            return $t('gegevens van bestuurders of eigenaars');
        }

        // Questions of the risk or compliance team of Stripe
        if (key.startsWith('interv_')) {
            return $t('extra informatie gevraagd door Stripe');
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

    /**
     * Stripe is reviewing the submitted data and the organization doesn't have to do anything.
     *
     * A requirement that is both pending and due has failed a verification, so it still needs action.
     */
    get isPendingVerification() {
        if (!this.meta.details_submitted || this.missingRequirements.length > 0) {
            return false;
        }

        if (this.meta.requirements.disabled_reason) {
            // Other reasons, such as a rejected or paused account, are not solved by waiting
            return this.isDisabledForReview;
        }
        return this.pendingRequirements.length > 0;
    }

    get pendingRequirements() {
        return [
            ...this.meta.requirements.pending_verification,
            ...this.meta.future_requirements.pending_verification,
        ];
    }

    /**
     * Stripe disabled payments or payouts until its review is finished.
     */
    get isDisabledForReview() {
        const reason = this.meta.requirements.disabled_reason;
        return reason === 'requirements.pending_verification' || reason === 'under_review';
    }

    get isRejected() {
        return this.meta.requirements.disabled_reason?.startsWith('rejected.') ?? false;
    }

    /**
     * Whether the onboarding form of Stripe has something to complete or correct.
     */
    get canCompleteData() {
        // Stripe doesn't open the form for rejected accounts
        return (
            !this.isRejected &&
            (!this.meta.details_submitted || this.missingRequirements.length > 0)
        );
    }

    get unavailablePaymentMethods() {
        return [
            { method: PaymentMethod.CreditCard, capability: 'card_payments' },
            { method: PaymentMethod.Bancontact, capability: 'bancontact_payments' },
            { method: PaymentMethod.iDEAL, capability: 'ideal_payments' },
        ].filter(({ method }) => !this.meta.paymentMethods.includes(method));
    }

    get status(): { text: string; type: 'success' | 'pending' | 'error' } {
        const { charges_enabled, payouts_enabled, details_submitted } = this.meta;

        if (this.isRejected) {
            return { text: $t('Geweigerd door Stripe'), type: 'error' };
        }
        if (charges_enabled && payouts_enabled) {
            return this.warning
                ? { text: $t('%Ng'), type: 'pending' }
                : { text: $t('%Nf'), type: 'success' };
        }
        if (charges_enabled) {
            return { text: $t('%Nh'), type: 'pending' };
        }
        if (!details_submitted) {
            return { text: $t('%Ni'), type: 'error' };
        }
        if (this.isPendingVerification || this.isDisabledForReview) {
            return { text: $t('Wordt nagekeken door Stripe'), type: 'pending' };
        }
        return { text: $t('%Nj'), type: 'error' };
    }

    get canDelete() {
        return (
            !this.meta.charges_enabled || !this.meta.payouts_enabled || !this.meta.details_submitted
        );
    }

    /**
     * Lists what is missing, what Stripe refused and why, and whether Stripe is still reviewing other data.
     */
    getDetailsText() {
        const errors = [...this.meta.requirements.errors, ...this.meta.future_requirements.errors];
        const missing = requirementsToString(
            this.missingRequirements.filter((r) => !errors.some((e) => e.requirement === r)),
        );
        let text = missing ? ` ${$t('%Zg4')} ${missing}.` : '';

        if (errors.length) {
            const lines = errors.map(
                (e) =>
                    `- ${Formatter.capitalizeFirstLetter(requirementsToString([e.requirement]))}: ${e.description}`,
            );
            text += `\n\n${$t('Stripe heeft deze gegevens afgekeurd:')}\n${Formatter.uniqueArray(lines).join('\n')}`;
        }

        // Refused data can still be in the pending list, so only mention other data
        const missingRequirements = this.missingRequirements;
        if (this.pendingRequirements.some((r) => !missingRequirements.includes(r))) {
            text += `\n\n${$t('Stripe is ook nog andere gegevens aan het nakijken.')}`;
        }
        return text;
    }

    /**
     * Problems that block the account and that can't be solved by completing data.
     */
    getBlockedText() {
        if (this.isRejected) {
            return $t(
                'Stripe heeft dit account geweigerd. Je kan er geen online betalingen meer mee ontvangen. Neem contact op met Stripe als je denkt dat dit niet klopt.',
            );
        }

        switch (this.meta.requirements.disabled_reason) {
            case 'listed':
                return $t(
                    'Stripe voert een extra controle uit op dit account. Betalingen en uitbetalingen zijn geblokkeerd tot die controle is afgerond.',
                );
            case 'platform_paused':
            case 'action_required.requested_capabilities':
            case 'other':
                return $t('Dit account is momenteel geblokkeerd. Neem contact met ons op.');
        }
    }

    /**
     * What works while Stripe is reviewing the account.
     */
    getReviewText() {
        const text = $t(
            'Stripe is de gegevens van jouw vereniging aan het nakijken. Dit kan normaal tot 24 uur duren.',
        );
        if (!this.meta.charges_enabled) {
            return `${text} ${$t('Tot dan kan je geen online betalingen ontvangen.')}`;
        }
        if (!this.meta.payouts_enabled) {
            return `${text} ${$t('Je kan al online betalingen ontvangen, maar uitbetalingen zijn tot dan gepauzeerd.')}`;
        }
        if (this.unavailablePaymentMethods.length) {
            return `${text} ${$t('Tot dan zijn nog niet alle online betaalmethodes beschikbaar.')}`;
        }
        return `${text} ${$t('Betalingen en uitbetalingen blijven intussen werken.')}`;
    }

    getDeadlineText(deadline: Date) {
        return (
            $t(
                'Je moet gegevens in orde brengen om te voorkomen dat betalingen en uitbetalingen worden stopgezet. Dit moet gebeuren voor {date}. Ga hiervoor naar Instellingen > Betaalaccounts.',
                { date: Formatter.date(deadline) },
            ) + this.getDetailsText()
        );
    }

    /**
     * What the organization needs to know about the state of this account. The text can contain newlines.
     */
    get warning(): { text: string; type: 'info' | 'warning' | 'error' } | undefined {
        const { requirements, future_requirements } = this.meta;

        const blocked = this.getBlockedText();
        if (blocked) {
            return {
                text: this.isRejected ? blocked : blocked + this.getDetailsText(),
                type: 'error',
            };
        }

        if (this.isPendingVerification) {
            return {
                text: `${this.getReviewText()} ${$t('Je hoeft intussen geen gegevens aan te vullen.')}`,
                type: 'info',
            };
        }

        // Stripe also lists requirements as past due before the onboarding is finished
        const isStopped = !this.meta.charges_enabled || !this.meta.payouts_enabled;
        if (this.meta.details_submitted && requirements.past_due.length && isStopped) {
            const text = this.meta.charges_enabled
                ? $t(
                      'Stripe heeft uitbetalingen stopgezet omdat er gegevens ontbreken of niet kloppen. Breng dit in orde via Instellingen > Betaalaccounts.',
                  )
                : $t(
                      'Stripe heeft online betalingen stopgezet omdat er gegevens ontbreken of niet kloppen. Breng dit in orde via Instellingen > Betaalaccounts.',
                  );
            return { text: text + this.getDetailsText(), type: 'error' };
        }

        if (requirements.current_deadline) {
            return {
                text: this.getDeadlineText(new Date(requirements.current_deadline * 1000)),
                type: 'error',
            };
        }

        const futureDeadline = future_requirements.current_deadline
            ? new Date(future_requirements.current_deadline * 1000)
            : null;
        const inOneMonth = new Date(Date.now() + 24 * 60 * 60 * 1000 * 30);
        if (futureDeadline && futureDeadline < inOneMonth) {
            return { text: this.getDeadlineText(futureDeadline), type: 'error' };
        }

        if (this.meta.details_submitted && this.isDisabledForReview) {
            return {
                text: this.getReviewText() + this.getDetailsText(),
                type: requirements.errors.length ? 'error' : 'warning',
            };
        }

        if (this.meta.details_submitted && isStopped && !this.canCompleteData) {
            return {
                text: this.meta.charges_enabled
                    ? $t(
                          'Uitbetalingen zijn momenteel gepauzeerd door Stripe. Neem contact met ons op als dit langer dan 24 uur duurt.',
                      )
                    : $t(
                          'Online betalingen zijn momenteel niet actief voor dit account. Neem contact met ons op als dit langer dan 24 uur duurt.',
                      ),
                type: 'warning',
            };
        }

        const unavailable = this.unavailablePaymentMethods;
        if (this.meta.charges_enabled && unavailable.length) {
            const text = Formatter.joinLast(
                unavailable.map(({ method }) => PaymentMethodHelper.getName(method)),
                ', ',
                ' ' + $t('%M1') + ' ',
            );

            if (
                !this.canCompleteData &&
                unavailable.every(
                    ({ capability }) => this.meta.capabilities.get(capability) === 'pending',
                )
            ) {
                return {
                    text: $t('Stripe is {methods} nog aan het activeren. Je hoeft niets te doen.', {
                        methods: text,
                    }),
                    type: 'info',
                };
            }

            return {
                text:
                    (unavailable.length === 1
                        ? $t('%nh', { method: text })
                        : $t('%ni', { methods: text })) + this.getDetailsText(),
                type: 'error',
            };
        }

        if (futureDeadline) {
            return { text: this.getDeadlineText(futureDeadline), type: 'warning' };
        }

        if (this.meta.details_submitted && this.missingRequirements.length) {
            return {
                text:
                    $t(
                        'Niet alle gegevens van jouw vereniging zijn in orde bij Stripe. Kijk ze na via Instellingen > Betaalaccounts.',
                    ) + this.getDetailsText(),
                type: requirements.errors.length ? 'error' : 'warning',
            };
        }
    }
}
