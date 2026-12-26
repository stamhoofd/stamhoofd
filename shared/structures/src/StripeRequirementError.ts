import { AutoEncoder, field, StringDecoder } from '@stamhoofd/common-encoding';

/**
 * Why Stripe refused a value or document of an account.
 */
export class StripeRequirementError extends AutoEncoder {
    @field({ decoder: StringDecoder })
    code = '';

    /**
     * Explanation by Stripe, always in English.
     */
    @field({ decoder: StringDecoder })
    reason = '';

    /**
     * The requirement that has to be completed again, such as `person_123.verification.document`.
     */
    @field({ decoder: StringDecoder })
    requirement = '';

    /**
     * Whether the description asks to contact Stripe.
     */
    get needsContactWithStripe() {
        return [
            'verification_document_fraudulent',
            'verification_document_manipulated',
            'verification_document_failed_other',
        ].includes(this.code);
    }

    /**
     * The document that Stripe needs because it couldn't confirm the data that was filled in on its own. Nothing was
     * refused yet: Stripe never got this document.
     */
    get missingDocument() {
        return ['verification_failed_keyed_identity', 'verification_failed_keyed_match'].includes(
            this.code,
        )
            ? `${this.requirement.split('.')[0]}.verification.document`
            : null;
    }

    /**
     * Whether Stripe never got the data, instead of refusing what it got.
     */
    get isMissing() {
        return (
            !!this.missingDocument ||
            [
                'information_missing',
                'invalid_url_web_presence_detected',
                'verification_document_missing_back',
                'verification_document_missing_front',
                'verification_missing_executives',
                'verification_missing_owners',
            ].includes(this.code)
        );
    }

    /**
     * Explains what is wrong and how to solve it, following the resolutions in Stripe's documentation:
     * https://docs.stripe.com/connect/handling-api-verification
     */
    get description(): string {
        switch (this.code) {
            case 'verification_document_expired':
                // The additional document of a person proves the address
                if (this.requirement.endsWith('.additional_document')) {
                    return $t('%aHO');
                }
                // A person can also have other documents, such as an authorization to represent the company
                if (
                    this.requirement.includes('.verification.document') &&
                    !this.requirement.startsWith('company.')
                ) {
                    return $t('%aJR');
                }
                return $t('%aMM');
            case 'verification_document_failed_copy':
                return $t('%aLp');
            case 'verification_document_failed_greyscale':
                return $t('%aRn');
            case 'verification_document_not_readable':
                return $t('%aLk');
            case 'verification_document_corrupt':
            case 'verification_document_not_uploaded':
                return $t('%aRD');
            case 'verification_document_too_large':
                return $t('%aRs');
            case 'verification_document_incomplete':
                return $t('%aIJ');
            case 'verification_document_missing_back':
                return $t('%aRf');
            case 'verification_document_missing_front':
                return $t('%aRq');
            case 'verification_document_not_signed':
                return $t('%aJs');
            case 'verification_document_issue_or_expiry_date_missing':
                return $t('%aTI');
            case 'verification_document_duplicate_type':
                return $t('%aMf');
            case 'verification_document_invalid':
            case 'verification_document_type_not_supported':
            case 'verification_document_country_not_supported':
                return $t('%aM9');
            case 'verification_document_fraudulent':
            case 'verification_document_manipulated':
                return $t('%aMI');
            case 'verification_document_failed_other':
                return $t('%aJh');
            case 'verification_document_photo_mismatch':
                return $t('%aNt');
            case 'verification_selfie_unverified_other':
                return $t('%aRy');
            case 'verification_document_name_mismatch':
                return $t('%aNf');
            case 'verification_document_dob_mismatch':
                return $t('%aKk');
            case 'verification_document_address_mismatch':
                return $t('%aSc');
            case 'verification_document_id_number_mismatch':
            case 'verification_failed_id_number_match':
                return $t('%aOZ');
            case 'verification_document_nationality_mismatch':
                return $t('%aKO');
            case 'verification_document_name_missing':
                return $t('%aHH');
            case 'verification_document_address_missing':
                return $t('%aMA');
            case 'verification_document_id_number_missing':
                return $t('%aI6');
            case 'verification_directors_mismatch':
            case 'verification_document_directors_mismatch':
            case 'verification_missing_directors':
            case 'verification_extraneous_directors':
                return $t('%aGy');
            case 'verification_missing_owners':
            case 'verification_missing_executives':
                return $t('%aQH');
            case 'verification_failed_keyed_identity':
                return $t('%aJd');
            case 'verification_failed_keyed_match':
                return $t('%aLJ');
            case 'verification_failed_document_match':
                return $t('%aHL');
            case 'verification_failed_name_match':
                return $t('%aL8');
            case 'verification_failed_address_match':
                return $t('%aJk');
            case 'verification_failed_residential_address':
                return $t('%aRa');
            case 'verification_failed_authorizer_authority':
            case 'verification_failed_representative_authority':
                return $t('%aNy');
            case 'verification_legal_entity_structure_mismatch':
                return $t('%aPO');
            case 'invalid_address_city_state_postal_code':
            case 'invalid_street_address':
                return $t('%aKl');
            case 'invalid_address_private_mailbox':
            case 'invalid_address_cmra_address':
                return $t('%aML');
            case 'invalid_dob_age_under_18':
            case 'invalid_dob_age_under_minimum':
                return $t('%aIx');
            case 'invalid_dob_age_over_maximum':
                return $t('%aO3');
            case 'invalid_tos_acceptance':
                return $t('%aLC');
            case 'invalid_product_description_length':
                return $t('%aLa');
            case 'invalid_product_description_url_match':
                return $t('%aNz');
            case 'invalid_url_denylisted':
                return $t('%aO5');
            case 'invalid_url_web_presence_detected':
                return $t('%aHI');
            case 'invalid_url_format':
                return $t('%aQI');
            case 'invalid_url_website_empty':
            case 'invalid_url_website_incomplete_under_construction':
                return $t('%aKJ');
            case 'invalid_url_website_inaccessible':
            case 'invalid_url_website_inaccessible_geoblocked':
            case 'invalid_url_website_inaccessible_password_protected':
                return $t('%aHY');
            case 'invalid_url_website_business_information_mismatch':
            case 'invalid_url_website_incomplete':
            case 'invalid_url_website_other':
                return $t('%aPj');
        }

        // Stripe adds new codes over time and allows showing its own explanation
        return this.reason;
    }
}
