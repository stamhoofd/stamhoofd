import {
    AutoEncoder,
    BooleanDecoder,
    DateDecoder,
    EnumDecoder,
    field,
    IntegerDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';

export enum UitpasRegistrationStatus {
    /**
     * UiTPAS knows about this ticket sale
     */
    Registered = 'Registered',

    /**
     * UiTPAS should know about this ticket sale, but registering it failed
     */
    RegistrationFailed = 'RegistrationFailed',

    /**
     * UiTPAS still knows about this ticket sale, but the order doesn't need it anymore
     */
    CancellationFailed = 'CancellationFailed',

    /**
     * Only used to check the pass, because no UiTPAS event is linked
     */
    NotLinked = 'NotLinked',

    /**
     * Only used to check the pass, but the product was linked to a UiTPAS event after the order was placed
     */
    NotRegistered = 'NotRegistered',
}

/**
 * A UiTPAS number that was used in an order of a webshop
 */
export class UitpasRegistration extends AutoEncoder {
    @field({ decoder: StringDecoder })
    id: string;

    @field({ decoder: new EnumDecoder(UitpasRegistrationStatus) })
    status: UitpasRegistrationStatus;

    @field({ decoder: StringDecoder })
    uitpasNumber: string;

    @field({ decoder: StringDecoder })
    productId: string;

    /**
     * The name of the product and its price without social tariff
     */
    @field({ decoder: StringDecoder })
    label: string;

    @field({ decoder: IntegerDecoder })
    basePrice: number;

    @field({ decoder: IntegerDecoder })
    reducedPrice: number;

    @field({ decoder: StringDecoder })
    orderId: string;

    @field({ decoder: IntegerDecoder, nullable: true })
    orderNumber: number | null = null;

    @field({ decoder: StringDecoder })
    customerName = '';

    @field({ decoder: DateDecoder })
    orderedAt: Date;

    get isFailed() {
        return (
            this.status === UitpasRegistrationStatus.RegistrationFailed ||
            this.status === UitpasRegistrationStatus.CancellationFailed
        );
    }
}

export function getUitpasRegistrationStatusName(status: UitpasRegistrationStatus): string {
    switch (status) {
        case UitpasRegistrationStatus.Registered:
            return $t('Geregistreerd');
        case UitpasRegistrationStatus.RegistrationFailed:
            return $t('Registreren mislukt');
        case UitpasRegistrationStatus.CancellationFailed:
            return $t('Annuleren mislukt');
        case UitpasRegistrationStatus.NotLinked:
            return $t('Niet gekoppeld');
        case UitpasRegistrationStatus.NotRegistered:
            return $t('Nog niet geregistreerd');
    }
}

export class RetryUitpasRegistrationRequest extends AutoEncoder {
    /**
     * Everything that failed for this order is tried again
     */
    @field({ decoder: StringDecoder })
    orderId: string;

    /**
     * Also register the numbers with status NotRegistered. The order then gets the price of the tariff of UiTPAS.
     */
    @field({ decoder: BooleanDecoder })
    includeNotRegistered = false;
}
