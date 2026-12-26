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
                return $t('%aN4');
            case 'rejected.other':
            case 'other':
                return $t('%aQ1');
            case 'rejected.inactivity':
            case 'paused.inactivity':
                return $t('%aST', { email: $t('%2a') });
            case 'platform_disabled':
            case 'platform_paused':
                return $t('%aPe', { email: $t('%2a') });
        }

        if (this.errors.length) {
            return this.errors[0].description;
        }

        if (this.disabled_reason === 'requirements.fields_needed') {
            return $t('%aS5');
        }
        return null;
    }
}
