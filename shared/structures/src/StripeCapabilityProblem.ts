import { ArrayDecoder, AutoEncoder, field, StringDecoder } from '@stamhoofd/common-encoding';

import { StripeRequirementError } from './StripeRequirementError.js';

/**
 * Why a capability of a Stripe account, such as `bancontact_payments`, is not active.
 */
export class StripeCapabilityProblem extends AutoEncoder {
    @field({ decoder: StringDecoder, nullable: true })
    disabled_reason: string | null = null;

    @field({ decoder: new ArrayDecoder(StripeRequirementError) })
    errors: StripeRequirementError[] = [];

    /**
     * Stripe is reviewing or activating the capability, so waiting solves it.
     */
    get isPending() {
        return (
            this.disabled_reason === 'pending.review' ||
            this.disabled_reason === 'pending.onboarding'
        );
    }

    /**
     * Whether the description asks to contact Stripe.
     */
    get needsContactWithStripe() {
        switch (this.disabled_reason) {
            case 'rejected.unsupported_business':
            case 'rejected.other':
            case 'other':
                return true;
            case 'rejected.inactivity':
            case 'paused.inactivity':
            case 'platform_disabled':
            case 'platform_paused':
                // These ask to contact Stamhoofd
                return false;
        }
        return this.errors[0]?.needsContactWithStripe ?? false;
    }

    get description(): string | null {
        switch (this.disabled_reason) {
            case 'rejected.unsupported_business':
                return $t(
                    'Stripe laat deze betaalmethode niet toe voor jouw soort vereniging. Neem contact op met Stripe als dat niet klopt.',
                );
            case 'rejected.other':
            case 'other':
                return $t(
                    'Stripe heeft deze betaalmethode geweigerd. Neem contact op met Stripe om te weten waarom.',
                );
            case 'rejected.inactivity':
            case 'paused.inactivity':
                return $t(
                    'Stripe heeft deze betaalmethode uitgeschakeld omdat ze lang niet gebruikt werd. Neem contact met ons op via {email}.',
                    { email: $t('%2a') },
                );
            case 'platform_disabled':
            case 'platform_paused':
                return $t(
                    'Deze betaalmethode is uitgeschakeld. Neem contact met ons op via {email}.',
                    { email: $t('%2a') },
                );
        }

        if (this.errors.length) {
            return this.errors[0].description;
        }

        if (this.disabled_reason === 'requirements.fields_needed') {
            return $t('Er ontbreken nog gegevens.');
        }
        return null;
    }
}
