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
                    return $t(
                        'Het document is te oud. Upload een adresbewijs van minder dan 6 maanden oud.',
                    );
                }
                // A person can also have other documents, such as an authorization to represent the company
                if (
                    this.requirement.includes('.verification.document') &&
                    !this.requirement.startsWith('company.')
                ) {
                    return $t(
                        'Het document is vervallen. Upload een identiteitsbewijs dat nog geldig is.',
                    );
                }
                return $t('Het document is vervallen. Upload een recent document.');
            case 'verification_document_failed_copy':
                return $t(
                    'Het document is een kopie of schermafbeelding. Upload een foto of scan van het originele document.',
                );
            case 'verification_document_failed_greyscale':
                return $t('Het document is in zwart-wit. Upload een foto of scan in kleur.');
            case 'verification_document_not_readable':
                return $t(
                    'Het document is niet goed leesbaar. Upload een nieuwe, scherpe foto of scan waarop alles zichtbaar is.',
                );
            case 'verification_document_corrupt':
            case 'verification_document_not_uploaded':
                return $t('Het bestand kon niet gelezen worden. Upload een nieuw bestand.');
            case 'verification_document_too_large':
                return $t('Het bestand is te groot. Upload een bestand van maximaal 10 MB.');
            case 'verification_document_incomplete':
                return $t(
                    "Het document is onvolledig. Upload een document met alle pagina's en gegevens.",
                );
            case 'verification_document_missing_back':
                return $t(
                    'De achterkant van het document ontbreekt. Upload zowel de voorkant als de achterkant.',
                );
            case 'verification_document_missing_front':
                return $t(
                    'De voorkant van het document ontbreekt. Upload zowel de voorkant als de achterkant.',
                );
            case 'verification_document_not_signed':
                return $t('Het document is niet ondertekend. Upload een ondertekend document.');
            case 'verification_document_issue_or_expiry_date_missing':
                return $t(
                    'De datum ontbreekt op het document. Upload een document waarop de vervaldatum of uitgiftedatum staat.',
                );
            case 'verification_document_duplicate_type':
                return $t(
                    'Hetzelfde soort document werd twee keer gebruikt. Upload twee verschillende soorten documenten.',
                );
            case 'verification_document_invalid':
            case 'verification_document_type_not_supported':
            case 'verification_document_country_not_supported':
                return $t(
                    'Stripe aanvaardt dit soort document niet. Upload een document uit de lijst van toegestane documenten.',
                );
            case 'verification_document_fraudulent':
            case 'verification_document_manipulated':
                return $t(
                    'Stripe denkt dat het document bewerkt werd en aanvaardt het niet. Neem contact op met Stripe.',
                );
            case 'verification_document_failed_other':
                return $t(
                    'Stripe kon het document niet goedkeuren. Neem contact op met Stripe om te weten waarom.',
                );
            case 'verification_document_photo_mismatch':
                return $t(
                    'De foto op het identiteitsbewijs komt niet overeen met de selfie. Neem een nieuwe selfie of upload het identiteitsbewijs van de juiste persoon.',
                );
            case 'verification_selfie_unverified_other':
                return $t(
                    'Stripe kon de selfie niet goedkeuren. Neem een scherpe selfie met genoeg licht, waarop het gezicht volledig zichtbaar is en lijkt op de foto van het identiteitsbewijs.',
                );
            case 'verification_document_name_mismatch':
                return $t(
                    'De naam komt niet overeen met de naam op het document. Verbeter de naam in Stripe en upload het document opnieuw.',
                );
            case 'verification_document_dob_mismatch':
                return $t(
                    'De geboortedatum komt niet overeen met het document. Verbeter de geboortedatum in Stripe of upload het juiste document.',
                );
            case 'verification_document_address_mismatch':
                return $t(
                    'Het adres komt niet overeen met het document. Verbeter het adres in Stripe en upload het document opnieuw.',
                );
            case 'verification_document_id_number_mismatch':
            case 'verification_failed_id_number_match':
                return $t(
                    'Het nummer komt niet overeen met het document. Verbeter het nummer in Stripe of upload het juiste document.',
                );
            case 'verification_document_nationality_mismatch':
                return $t(
                    'De nationaliteit komt niet overeen met het document. Verbeter de nationaliteit in Stripe of upload het juiste document.',
                );
            case 'verification_document_name_missing':
                return $t(
                    'De naam van de vereniging staat niet op het document. Upload een document waarop die wel staat.',
                );
            case 'verification_document_address_missing':
                return $t(
                    'Het adres van de vereniging staat niet op het document. Upload een document waarop dat wel staat.',
                );
            case 'verification_document_id_number_missing':
                return $t(
                    'Het ondernemingsnummer staat niet op het document. Upload een document waarop dat wel staat.',
                );
            case 'verification_directors_mismatch':
            case 'verification_document_directors_mismatch':
            case 'verification_missing_directors':
            case 'verification_extraneous_directors':
                return $t(
                    'De bestuurders in Stripe komen niet overeen met de officiële gegevens. Verbeter de bestuurders in Stripe en upload een recent document waarop ze allemaal staan.',
                );
            case 'verification_missing_owners':
            case 'verification_missing_executives':
                return $t('Niet alle verantwoordelijken zijn toegevoegd. Vul ze aan in Stripe.');
            case 'verification_failed_keyed_identity':
                return $t(
                    'Upload een identiteitsbewijs, zodat Stripe de identiteit kan controleren. De naam moet dezelfde zijn als in Stripe.',
                );
            case 'verification_failed_keyed_match':
                return $t(
                    'Upload een document waarop de naam, het ondernemingsnummer en het adres van de vereniging staan. Die moeten dezelfde zijn als in Stripe.',
                );
            case 'verification_failed_document_match':
                return $t(
                    'Stripe kon de gegevens van de vereniging niet bevestigen. Kijk de naam, het ondernemingsnummer en het adres na, of upload een document waarop ze allemaal staan.',
                );
            case 'verification_failed_name_match':
                return $t(
                    'Stripe kon de naam van de vereniging niet bevestigen. Vul de officiële naam in of upload een document waarop die staat.',
                );
            case 'verification_failed_address_match':
                return $t(
                    'Stripe kon het adres niet bevestigen. Verbeter het adres of upload een document waarop het staat.',
                );
            case 'verification_failed_residential_address':
                return $t(
                    'Stripe kon het woonadres niet bevestigen. Vul het adres in waar de persoon woont, een postbus is niet toegestaan.',
                );
            case 'verification_failed_authorizer_authority':
            case 'verification_failed_representative_authority':
                return $t(
                    'Stripe kon niet bevestigen dat de vertegenwoordiger de vereniging mag vertegenwoordigen. Vul een wettelijke vertegenwoordiger in, of upload een ondertekende volmacht.',
                );
            case 'verification_legal_entity_structure_mismatch':
                return $t('De bedrijfsvorm klopt niet. Kies in Stripe de juiste bedrijfsvorm.');
            case 'invalid_address_city_state_postal_code':
            case 'invalid_street_address':
                return $t(
                    'Het adres klopt niet. Kijk de straat, het huisnummer, de postcode en de gemeente na.',
                );
            case 'invalid_address_private_mailbox':
            case 'invalid_address_cmra_address':
                return $t('Een postbus is niet toegestaan. Vul een fysiek adres in.');
            case 'invalid_dob_age_under_18':
            case 'invalid_dob_age_under_minimum':
                return $t('De persoon is te jong. Kijk de geboortedatum na of kies iemand anders.');
            case 'invalid_dob_age_over_maximum':
                return $t('De geboortedatum klopt niet. Kijk de geboortedatum na.');
            case 'invalid_tos_acceptance':
                return $t('De voorwaarden van Stripe moeten opnieuw aanvaard worden.');
            case 'invalid_product_description_length':
                return $t('De beschrijving is te kort. Vul minstens 10 tekens in.');
            case 'invalid_product_description_url_match':
                return $t(
                    'De beschrijving mag niet hetzelfde zijn als de website. Beschrijf wat de vereniging doet.',
                );
            case 'invalid_url_denylisted':
                return $t(
                    'Deze website is te algemeen. Vul een link in die specifiek van de vereniging is.',
                );
            case 'invalid_url_web_presence_detected':
                return $t(
                    'Er is geen website ingevuld, maar Stripe vond er wel een. Vul de link in van de website of sociale media van de vereniging.',
                );
            case 'invalid_url_format':
                return $t(
                    'Het websiteadres klopt niet. Vul de volledige link in van de website van de vereniging.',
                );
            case 'invalid_url_website_empty':
            case 'invalid_url_website_incomplete_under_construction':
                return $t(
                    'De website is nog leeg of in opbouw. Vul een website in waarop informatie over de vereniging staat.',
                );
            case 'invalid_url_website_inaccessible':
            case 'invalid_url_website_inaccessible_geoblocked':
            case 'invalid_url_website_inaccessible_password_protected':
                return $t(
                    'Stripe kan de website niet openen. Zorg dat ze voor iedereen bereikbaar is, zonder wachtwoord en vanuit alle landen.',
                );
            case 'invalid_url_website_business_information_mismatch':
            case 'invalid_url_website_incomplete':
            case 'invalid_url_website_other':
                return $t(
                    'Stripe kon de vereniging niet herkennen op de website. Zorg dat de naam en een beschrijving van de vereniging op de website staan.',
                );
        }

        // Stripe adds new codes over time and allows showing its own explanation
        return this.reason;
    }
}
