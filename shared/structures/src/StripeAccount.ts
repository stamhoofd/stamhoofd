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
import { StripeCapabilityProblem } from './StripeCapabilityProblem.js';
import { StripePaymentMethodHelper } from './StripePaymentMethod.js';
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

    /**
     * The name that Stripe still has to get from us. Afterwards the name in Stripe counts, because an organization can
     * also change it there.
     */
    @field({ decoder: StringDecoder, optional: true, nullable: true, ...NextVersion })
    pendingDisplayName: string | null = null;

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

    /**
     * Whether Stripe ever activated payments. Otherwise a new account looks the same as an account that Stripe stopped.
     * Stripe doesn't tell this, so we remember it. Can also be false for accounts that stopped before we did.
     */
    @field({ decoder: BooleanDecoder, optional: true, ...NextVersion })
    hadChargesEnabled = false;

    /**
     * Same as hadChargesEnabled, for payouts.
     */
    @field({ decoder: BooleanDecoder, optional: true, ...NextVersion })
    hadPayoutsEnabled = false;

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

    /**
     * Why capabilities are not active, when known. Stripe doesn't include this in the account itself.
     */
    @field({
        decoder: new MapDecoder(StringDecoder, StripeCapabilityProblem),
        optional: true,
        defaultValue: () => new Map(),
        ...NextVersion,
    })
    capability_problems = new Map<string, StripeCapabilityProblem>();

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

function requirementToString(key: string) {
    if (key.endsWith('.proof_of_liveness')) {
        return $t('identiteitscontrole met een selfie');
    }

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

    // The additional document of a person proves the address
    if (key.endsWith('.verification.additional_document')) {
        return $t('adresbewijs van een persoon');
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

    return $t('andere gegevens');
}

/**
 * Name for everything Stripe knows about the person or company of a requirement. Null for other requirements.
 */
function getSubjectName(key: string) {
    if (key.match(/^(?:person_|individual|representative|director)/)) {
        return $t('%nY');
    }
    return key.startsWith('company') ? $t('gegevens van de vereniging') : null;
}

function getRequirementIcon(key: string) {
    if (key === 'external_account') {
        return 'bank';
    }
    if (key.startsWith('business_profile.url')) {
        return 'earth';
    }
    if (key.startsWith('company')) {
        return 'company';
    }
    if (key.match(/^(?:person|individual|representative|director|owner|executive)/)) {
        return 'user';
    }
    return 'file-filled';
}

export class StripeAccountPatch extends AutoEncoder {
    @field({ decoder: StringDecoder, optional: true, nullable: true })
    businessProfileUrl?: string | null = null;

    @field({ decoder: StringDecoder, optional: true, nullable: true })
    businessProfileName?: string | null = null;
}

export type StripeAccountIssue = {
    title: string;
    description: string | null;
    /** Refused when Stripe checked it and it's not in order. Missing when Stripe never got it. */
    type: 'refused' | 'missing' | 'later';
    icon: string;
};

export type StripeAccountWarning = {
    text: string;
    summary: string;
    type: 'info' | 'warning' | 'error';
    /** Before this date the data has to be completed. */
    deadline?: Date;
    /** Everything else is in order, see unavailablePaymentMethods. */
    onlyPaymentMethods?: boolean;
};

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

    /**
     * Stripe is reviewing the account, and other data can wait.
     */
    get isWaitingForReview() {
        return (
            this.isPendingVerification ||
            (this.meta.details_submitted &&
                this.isDisabledForReview &&
                !this.hasUrgentIssues &&
                !this.nearFutureDeadline)
        );
    }

    /**
     * Stripe needs data now, and not only for its future requirements.
     */
    get isDataDue() {
        const { past_due, currently_due, errors } = this.meta.requirements;
        return past_due.length > 0 || currently_due.length > 0 || errors.length > 0;
    }

    /**
     * The deadline of the future requirements. Null when no data is needed by then.
     */
    get futureDeadline() {
        const { past_due, currently_due, errors, current_deadline } = this.meta.future_requirements;
        return past_due.length || currently_due.length || errors.length ? current_deadline : null;
    }

    /**
     * The future deadline when it is less than a month away.
     */
    get nearFutureDeadline() {
        const deadline = this.futureDeadline;
        const inOneMonth = Date.now() / 1000 + 24 * 60 * 60 * 30;
        return deadline && deadline < inOneMonth ? deadline : null;
    }

    /**
     * When the data that is not needed yet has to be completed.
     */
    get laterDeadline(): Date | null {
        const { requirements, future_requirements } = this.meta;
        const current = [
            ...requirements.past_due,
            ...requirements.currently_due,
            ...future_requirements.past_due,
            ...[...requirements.errors, ...future_requirements.errors].map((e) => e.requirement),
        ];
        const isDueLater = future_requirements.currently_due.some((key) => !current.includes(key));
        const deadline = future_requirements.current_deadline;
        return deadline && isDueLater ? new Date(deadline * 1000) : null;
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

    /**
     * The online payment methods that the organization turned on, also when Stripe didn't activate them yet.
     */
    get requestedPaymentMethods(): PaymentMethod[] {
        // Stripe only lists the capabilities that are requested
        return StripePaymentMethodHelper.methods.filter(
            (method) =>
                StripePaymentMethodHelper.isRequired(method) ||
                this.meta.capabilities.has(StripePaymentMethodHelper.capabilities.get(method)!),
        );
    }

    /**
     * The payment methods that are turned on, and whether Stripe activated them.
     */
    get paymentMethodStatuses(): {
        method: PaymentMethod;
        type: 'success' | 'pending' | 'error';
        /** Why Stripe doesn't activate the method, when known. */
        reason?: string | null;
        needsContactWithStripe?: boolean;
    }[] {
        return this.requestedPaymentMethods.map((method) => {
            const capability = StripePaymentMethodHelper.capabilities.get(method)!;
            if (this.meta.paymentMethods.includes(method)) {
                return { method, type: 'success' };
            }

            const problem = this.meta.capability_problems.get(capability);
            if (this.meta.capabilities.get(capability) === 'pending' || problem?.isPending) {
                return { method, type: 'pending' };
            }
            // The issues already list missing data
            if (problem?.disabled_reason === 'requirements.fields_needed' && this.issues.length) {
                return { method, type: 'error', reason: null };
            }
            return {
                method,
                type: 'error',
                reason: problem?.description,
                needsContactWithStripe: problem?.needsContactWithStripe,
            };
        });
    }

    get unavailablePaymentMethods() {
        return this.paymentMethodStatuses.filter(({ type }) => type !== 'success');
    }

    /**
     * Whether one of the explanations of this account asks to contact Stripe.
     */
    get needsContactWithStripe() {
        if (this.isRejected) {
            return true;
        }
        if (!this.meta.details_submitted) {
            return false;
        }
        const { requirements, future_requirements } = this.meta;
        return (
            [...requirements.errors, ...future_requirements.errors].some(
                (e) => e.needsContactWithStripe,
            ) || this.unavailablePaymentMethods.some((s) => s.needsContactWithStripe)
        );
    }

    /**
     * Why an online payment method that is not active can't be used with this account. Info when waiting is enough.
     */
    getUnavailableMessage(method: PaymentMethod): { text: string; type: 'info' | 'error' } {
        const paymentMethod = PaymentMethodHelper.getNameCapitalized(method);
        const status = this.paymentMethodStatuses.find((s) => s.method === method);

        if (!status && StripePaymentMethodHelper.capabilities.has(method)) {
            return {
                text: $t(
                    '{paymentMethod} staat uit voor je Stripe-account. Je kan dit aanzetten bij je betaalaccounts.',
                    { paymentMethod },
                ),
                type: 'info',
            };
        }
        if (!status || status.reason) {
            // Without a status we never request the method, so waiting or completing data doesn't help
            const text = $t('{paymentMethod} is niet beschikbaar voor je Stripe account.', {
                paymentMethod,
            });
            return { text: [text, status?.reason].filter(Boolean).join(' '), type: 'error' };
        }
        if (this.warning && this.isWaitingForReview) {
            const text = $t('{paymentMethod} is nog niet geactiveerd.', { paymentMethod });
            return { text: `${text} ${this.warning.text}`, type: 'info' };
        }
        const isWaiting = this.meta.charges_enabled && !this.getBlockedText();
        if (status.type === 'pending' && isWaiting && !this.hasUrgentIssues) {
            return {
                text:
                    this.laterDeadline || this.warning?.deadline
                        ? $t('{paymentMethod} wordt nog geactiveerd door Stripe.', {
                              paymentMethod,
                          })
                        : $t(
                              '{paymentMethod} wordt nog geactiveerd door Stripe. Je hoeft niets te doen.',
                              { paymentMethod },
                          ),
                type: 'info',
            };
        }
        return {
            text: this.warning
                ? $t(
                      '{paymentMethod} is niet beschikbaar voor je Stripe account. Lees de melding over je Stripe account op deze pagina.',
                      { paymentMethod },
                  )
                : $t(
                      '{paymentMethod} is nog niet beschikbaar. Vul eerst je gegevens bij Stripe verder aan.',
                      { paymentMethod },
                  ),
            type: 'error',
        };
    }

    /**
     * Short status, only when there is something to report. Null when payments and payouts work and nothing has to be done.
     */
    get status(): { text: string; type: 'pending' | 'warning' | 'error' } | null {
        const { charges_enabled, payouts_enabled, details_submitted } = this.meta;

        if (this.isRejected) {
            return { text: $t('Geweigerd door Stripe'), type: 'error' };
        }
        if (this.getBlockedText()) {
            return { text: $t('Geblokkeerd'), type: 'error' };
        }
        if (!details_submitted) {
            return { text: $t('%Ni'), type: 'error' };
        }
        if (this.isWaitingForReview) {
            return { text: $t('Wordt nagekeken door Stripe'), type: 'pending' };
        }
        if (!charges_enabled) {
            return {
                text: this.meta.hadChargesEnabled ? $t('%Nj') : $t('Betalingen niet actief'),
                type: 'error',
            };
        }
        if (!payouts_enabled) {
            const isUrgent = this.hasUrgentIssues || this.nearFutureDeadline;
            return {
                text: this.meta.hadPayoutsEnabled ? $t('%Nh') : $t('Uitbetalingen niet actief'),
                type: isUrgent ? 'error' : 'pending',
            };
        }

        const warning = this.warning;
        if (warning?.type === 'info') {
            return { text: $t('Betaalmethodes worden geactiveerd door Stripe'), type: 'pending' };
        }
        if (warning?.onlyPaymentMethods) {
            return { text: $t('Niet alle betaalmethodes zijn actief'), type: 'warning' };
        }
        if (warning) {
            return {
                text:
                    this.hasUrgentIssues || warning.deadline
                        ? $t('Actie nodig')
                        : $t('Later aan te vullen'),
                type: warning.type === 'error' ? 'error' : 'warning',
            };
        }
        return null;
    }

    get canDelete() {
        return (
            !this.meta.charges_enabled || !this.meta.payouts_enabled || !this.meta.details_submitted
        );
    }

    /**
     * The name that the organization chose for the account. Empty while the data isn't completed.
     */
    get name() {
        return (
            this.meta.pendingDisplayName ||
            this.meta.settings.dashboard.display_name ||
            this.meta.business_profile.name ||
            ''
        );
    }

    /**
     * Whether something has to be completed or corrected now, and not only later.
     */
    get hasUrgentIssues() {
        return this.issues.some(({ type }) => type !== 'later');
    }

    /**
     * Stripe only needs proof of who a person is.
     */
    get needsOnlyIdentityCheck() {
        const { requirements, future_requirements } = this.meta;
        const errors = [...requirements.errors, ...future_requirements.errors];
        const due = [
            ...requirements.past_due,
            ...future_requirements.past_due,
            ...requirements.currently_due,
        ];
        return (
            errors.length > 0 &&
            errors.every((e) => e.code === 'verification_failed_keyed_identity') &&
            due.every((key) => errors.some((e) => e.requirement === key))
        );
    }

    /**
     * What the organization has to complete or correct, most urgent first.
     */
    get issues(): StripeAccountIssue[] {
        const { requirements, future_requirements } = this.meta;
        const issues: StripeAccountIssue[] = [];
        const handled = new Set<string>();
        const persons = new Map<StripeAccountIssue, Set<string>>();

        const add = (
            key: string,
            description: string | null,
            type: StripeAccountIssue['type'],
            name = requirementToString(key),
        ) => {
            handled.add(key);
            const title = Formatter.capitalizeFirstLetter(name);
            // Multiple requirements can have the same name, such as the documents of two persons
            let issue = issues.find((i) => i.title === title && i.description === description);
            if (!issue) {
                issue = { title, description, type, icon: getRequirementIcon(key) };
                issues.push(issue);
            }
            const person = key.match(/^person_[^.]+/)?.[0];
            if (person) {
                persons.set(issue, (persons.get(issue) ?? new Set()).add(person));
            }
        };

        const errors = [...requirements.errors, ...future_requirements.errors];
        for (const { code, requirement, description, isMissing, missingDocument } of errors) {
            if (missingDocument) {
                handled.add(requirement);
                // A refused document or selfie of the same person or company already asks for the same
                const prefix = missingDocument.replace(/document$/, '');
                const isAsked = errors.some(
                    (e) =>
                        !e.missingDocument &&
                        [prefix + 'document', prefix + 'proof_of_liveness'].some(
                            (key) => e.requirement === key || e.requirement.startsWith(key + '.'),
                        ),
                );
                if (!isAsked) {
                    add(missingDocument, description, 'missing');
                }
                continue;
            }

            // Stripe repeats one failed check for every field it used, such as the name, birthday and address of a person
            const subject = requirement.split('.')[0];
            const names = errors
                .filter((e) => e.code === code && e.requirement.split('.')[0] === subject)
                .map((e) => requirementToString(e.requirement));
            const subjectName = new Set(names).size > 1 ? getSubjectName(requirement) : null;
            add(
                requirement,
                description,
                isMissing ? 'missing' : 'refused',
                subjectName ?? undefined,
            );
        }

        const due = [
            ...requirements.past_due,
            ...future_requirements.past_due,
            ...requirements.currently_due,
        ];
        for (const key of due.filter((k) => !handled.has(k))) {
            // Stripe asks for the bank account again when a payout to it failed
            const isKnownBankAccount = key === 'external_account' && this.meta.bank_account_last4;
            if (isKnownBankAccount) {
                add(
                    key,
                    $t('Kijk het rekeningnummer na of vul een andere rekening in.'),
                    'refused',
                );
            } else {
                add(key, null, 'missing');
            }
        }
        for (const key of this.missingRequirements.filter((k) => !handled.has(k))) {
            add(key, null, 'later');
        }
        for (const [issue, { size }] of persons) {
            if (size > 1) {
                const count = $t('Dit geldt voor {count} personen.', { count: size.toString() });
                // Not every description ends with a full stop
                issue.description = issue.description
                    ? issue.description.replace(/\.?$/, '. ') + count
                    : count;
            }
        }
        return issues;
    }

    /**
     * Whether data is missing, or was refused by Stripe.
     */
    getIssuesText() {
        const isMissing = this.issues.some(({ type }) => type === 'missing');
        if (!this.issues.some(({ type }) => type === 'refused')) {
            return $t('Er ontbreken nog gegevens bij Stripe.');
        }
        return isMissing
            ? $t('Er ontbreken nog gegevens bij Stripe en andere gegevens zijn niet in orde.')
            : $t('Niet alle gegevens van jouw vereniging zijn in orde bij Stripe.');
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
                return $t(
                    'Dit account is momenteel geblokkeerd. Neem contact met ons op via {email}.',
                    { email: $t('%2a') },
                );
        }
    }

    get stoppedSummary(): string | null {
        if (!this.meta.charges_enabled) {
            return $t('Online betalingen via Stripe zijn niet actief.');
        }
        if (this.meta.payouts_enabled) {
            return null;
        }
        return this.meta.hadPayoutsEnabled
            ? $t('Uitbetalingen zijn gepauzeerd door Stripe.')
            : $t('Je kan geen uitbetalingen ontvangen van Stripe.');
    }

    /**
     * What doesn't work because data is past due. Only says that Stripe stopped it when it worked before.
     */
    getPastDueSummary() {
        if (!this.meta.charges_enabled) {
            return this.meta.hadChargesEnabled
                ? $t('Stripe heeft online betalingen stopgezet.')
                : $t('Je kan geen online betalingen ontvangen via Stripe.');
        }
        return this.meta.hadPayoutsEnabled
            ? $t('Stripe heeft uitbetalingen stopgezet.')
            : $t('Je kan geen uitbetalingen ontvangen van Stripe.');
    }

    /**
     * What works while Stripe is reviewing the account.
     */
    getReviewText() {
        const text = $t('Stripe kijkt je gegevens na. Dit duurt normaal tot 24 uur.');
        if (!this.meta.charges_enabled) {
            return `${text} ${$t('Tot dan kan je geen online betalingen ontvangen.')}`;
        }
        if (!this.meta.payouts_enabled) {
            return `${text} ${$t('Tot dan kan je geen uitbetalingen ontvangen.')}`;
        }
        return text;
    }

    /**
     * What the organization needs to know about the state of this account. See issues for the details.
     *
     * The summary is one short sentence, for places that link to the payment accounts.
     */
    get warning(): StripeAccountWarning | undefined {
        return this.getWarning();
    }

    /**
     * @param paymentMethods The payment methods that are used, such as those of a webshop. Ignores the state of others.
     */
    getWarning(paymentMethods?: PaymentMethod[]): StripeAccountWarning | undefined {
        const { requirements, future_requirements } = this.meta;

        const blocked = this.getBlockedText();
        if (blocked) {
            return {
                text: blocked,
                summary: this.isRejected
                    ? $t('Stripe heeft je account geweigerd.')
                    : $t('Je Stripe-account is geblokkeerd.'),
                type: 'error',
            };
        }

        const reviewSummary = $t('Stripe kijkt je gegevens na.');
        const isStopped = !this.meta.charges_enabled || !this.meta.payouts_enabled;
        if (this.isWaitingForReview) {
            let advice = $t('Intussen blijft alles gewoon werken.');
            if (this.laterDeadline) {
                const date = Formatter.date(this.laterDeadline);
                advice = $t('Vul je andere gegevens aan voor {date}.', { date });
            } else if (isStopped || this.unavailablePaymentMethods.length) {
                advice = $t('Je hoeft niets te doen.');
            }
            return {
                text: `${this.getReviewText()} ${advice}`,
                summary: reviewSummary,
                type: 'info',
            };
        }

        // Stripe also lists requirements as past due before the onboarding is finished
        if (this.meta.details_submitted && requirements.past_due.length && isStopped) {
            const summary = this.getPastDueSummary();
            let text = `${summary} ${this.getIssuesText()}`;
            if (this.needsOnlyIdentityCheck) {
                text = this.meta.charges_enabled
                    ? $t(
                          'Je kan uitbetalingen ontvangen zodra Stripe de identiteit van een persoon gecontroleerd heeft.',
                      )
                    : $t(
                          'Je kan online betalingen ontvangen zodra Stripe de identiteit van een persoon gecontroleerd heeft.',
                      );
            }
            return { text, summary, type: 'error' };
        }

        if (requirements.current_deadline || this.nearFutureDeadline) {
            const first = Math.min(
                requirements.current_deadline ?? Infinity,
                this.futureDeadline ?? Infinity,
            );
            return this.getDeadlineWarning(first, 'error');
        }

        const missingSummary = this.stoppedSummary ?? $t('Stripe heeft nog gegevens van je nodig.');
        const hasErrors = requirements.errors.length || future_requirements.errors.length;
        const missingType = isStopped || hasErrors ? 'error' : 'warning';
        if (this.meta.details_submitted && this.isDisabledForReview) {
            return {
                text: `${this.getReviewText()} ${$t('Vul intussen de ontbrekende gegevens aan.')}`,
                summary: missingSummary,
                type: missingType,
            };
        }

        if (this.meta.details_submitted && isStopped && !this.hasUrgentIssues) {
            return this.meta.charges_enabled
                ? {
                      text: $t(
                          'Je kan momenteel geen uitbetalingen ontvangen van Stripe. Neem contact met ons op via {email} als dit langer dan 24 uur duurt.',
                          { email: $t('%2a') },
                      ),
                      summary: this.stoppedSummary!,
                      type: 'warning',
                  }
                : {
                      text: $t(
                          'Online betalingen zijn momenteel niet actief voor dit account. Neem contact met ons op via {email} als dit langer dan 24 uur duurt.',
                          { email: $t('%2a') },
                      ),
                      summary: this.stoppedSummary!,
                      type: 'error',
                  };
        }

        const unavailable = this.unavailablePaymentMethods.filter(
            ({ method }) => !paymentMethods || paymentMethods.includes(method),
        );
        const refused = unavailable.filter(({ type }) => type === 'error');
        const joinMethods = (methods: PaymentMethod[]) =>
            Formatter.joinLast(
                methods.map((method) => PaymentMethodHelper.getName(method)),
                ', ',
                ' ' + $t('%M1') + ' ',
            );
        // Stripe can also refuse a method because of the data that is missing
        if (this.meta.charges_enabled && refused.length && !this.hasUrgentIssues) {
            const text = $t('Stripe heeft {methods} niet geactiveerd.', {
                methods: joinMethods(refused.map(({ method }) => method)),
            });
            return {
                text,
                summary: text,
                type: missingType,
                onlyPaymentMethods: !this.canCompleteData,
            };
        }

        const turnedOff = (paymentMethods ?? []).filter(
            (method) =>
                StripePaymentMethodHelper.capabilities.has(method) &&
                !this.requestedPaymentMethods.includes(method),
        );
        if (this.meta.charges_enabled && turnedOff.length && !this.hasUrgentIssues) {
            const text = $t('Betalen met {methods} staat uit voor je Stripe-account.', {
                methods: joinMethods(turnedOff),
            });
            return { text, summary: text, type: missingType };
        }

        // Data that is needed now can't wait until this deadline
        if (this.futureDeadline && !this.isDataDue) {
            return this.getDeadlineWarning(this.futureDeadline, missingType);
        }

        // Activating a method can wait for the data that is missing
        if (this.meta.charges_enabled && unavailable.length && !this.hasUrgentIssues) {
            const summary = $t('Stripe is {methods} nog aan het activeren.', {
                methods: joinMethods(unavailable.map(({ method }) => method)),
            });
            return {
                text: `${summary} ${$t('Je hoeft niets te doen.')}`,
                summary,
                type: 'info',
                onlyPaymentMethods: !this.canCompleteData,
            };
        }

        if (this.meta.details_submitted && this.missingRequirements.length) {
            if (!this.hasUrgentIssues) {
                return {
                    text: $t(
                        'Stripe heeft later nog extra gegevens nodig. Intussen blijft alles gewoon werken.',
                    ),
                    summary: $t('Stripe heeft later nog extra gegevens nodig.'),
                    type: 'warning',
                };
            }
            let text = this.getIssuesText();
            // The other methods are listed with the reason
            const withoutReason = refused.filter(({ reason }) => !reason);
            if (this.meta.charges_enabled && withoutReason.length) {
                const methods = joinMethods(withoutReason.map(({ method }) => method));
                text += ` ${$t('Stripe heeft {methods} nog niet geactiveerd.', { methods })}`;
            }
            return {
                text,
                summary: missingSummary,
                type: missingType,
            };
        }
    }

    getDeadlineWarning(
        timestamp: number,
        type: StripeAccountWarning['type'],
    ): StripeAccountWarning {
        const deadline = new Date(timestamp * 1000);
        const date = Formatter.date(deadline);
        const summary = $t('Breng je gegevens bij Stripe in orde voor {date}.', { date });
        let text = $t(
            'Breng je gegevens bij Stripe in orde voor {date}, anders worden betalingen en uitbetalingen stopgezet.',
            { date },
        );
        if (!this.meta.charges_enabled) {
            text = `${$t('Je kan momenteel geen online betalingen ontvangen.')} ${summary}`;
        } else if (!this.meta.payouts_enabled) {
            text = `${$t('Je kan momenteel geen uitbetalingen ontvangen.')} ${summary}`;
        }
        return {
            text,
            summary: this.stoppedSummary ?? summary,
            type,
            deadline,
        };
    }
}
