import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportException, SimpleError } from '@stamhoofd/common-errors';
import { UitpasNumberAndPrice } from '@stamhoofd/structures';
import { throwIfInvalidUitpasNumber } from './checkUitpasNumbers.js';
import { getSocialTariffForEvent } from './getSocialTariffForEvent.js';
import { mapUitpasNumbers, uitpasRequestTimeout } from './uitpasRequests.js';

const logger = logs.getLogger('@stamhoofd/backend');

/** The tariff of the event for a base price, without a number. Null when UiTPAS doesn't give it. */
type GetEventTariff = (basePrice: number) => Promise<number | null>;

/** The tariff that was used for a ticket sale */
type UsedTariff = { basePrice: number; reducedPrice: number; uitpasTariffId: string | null };

export type SocialTariffRequest = {
    uitpasNumber: string;
    basePrice: number;
    /** When the number already has a ticket sale for this event: UiTPAS then often gives no tariff anymore */
    registered?: UsedTariff;
};

type SocialTariffReponse = {
    available: Array<{
        id: string;
        price: number;
        remaining: number;
        // other properties ignored
    }>;
    endUserMessage?: {
        nl: string;
    };
};

type SocialTariffErrorResponse = {
    title: string; // e.g., "Invalid uitpas number"
    endUserMessage?: {
        nl: string;
    };
};

function assertsIsSocialTariffResponse(json: unknown): asserts json is SocialTariffReponse {
    if (
        typeof json !== 'object' ||
        json === null ||
        !('available' in json) ||
        !Array.isArray(json.available) ||
        !json.available.every(
            (item: unknown) =>
                typeof item === 'object' &&
                item !== null &&
                'id' in item &&
                typeof item.id === 'string' &&
                'price' in item &&
                typeof item.price === 'number' &&
                'remaining' in item &&
                typeof item.remaining === 'number',
        )
    ) {
        void reportException({
            error: new Error('UiTPAS returned an invalid passholder social tariff'),
            boundary: 'backend.uitpas.invalid_pass_tariff',
            logger,
            body: 'Invalid response when getting UiTPAS social tariff',
        });
        throw new SimpleError({
            code: 'invalid_response_getting_uitpas_social_tariff',
            message: 'Invalid response when getting UiTPAS social tariff',
            human: $t('%1BU'),
        });
    }
}

function isSocialTariffErrorResponse(json: unknown): json is SocialTariffErrorResponse {
    return (
        typeof json === 'object' &&
        json !== null &&
        'title' in json &&
        typeof json.title === 'string' &&
        (!('endUserMessage' in json) ||
            (typeof json.endUserMessage === 'object' &&
                json.endUserMessage !== null &&
                'nl' in json.endUserMessage &&
                typeof json.endUserMessage.nl === 'string'))
    );
}

/**
 * The tariff for another price of a number that already used its tariff. UiTPAS only gives the tariff of the event then, so
 * this is null when the number had another tariff than that.
 */
async function getNewPriceOfUsedTariff(
    used: UsedTariff,
    basePrice: number,
    getEventTariff: GetEventTariff,
): Promise<number | null> {
    return (await getEventTariff(used.basePrice)) === used.reducedPrice
        ? await getEventTariff(basePrice)
        : null;
}

async function getSocialTariffForUitpasNumber(
    access_token: string,
    { uitpasNumber, basePrice, registered }: SocialTariffRequest,
    uitpasEventUrl: string,
    getEventTariff: GetEventTariff,
) {
    const baseUrl = `${STAMHOOFD.UITPAS_API_URL}/tariffs`;
    const params = new URLSearchParams();
    params.append('regularPrice', (basePrice / 1_0000).toFixed(2));
    const eventId = uitpasEventUrl.split('/').pop();
    if (!eventId) {
        throw new SimpleError({
            code: 'invalid_uitpas_event_url',
            message: `Invalid UiTPAS event URL: ${uitpasEventUrl}`,
            human: $t('%1BS'),
        });
    }
    params.append('eventId', eventId);
    params.append('uitpasNumber', uitpasNumber);
    params.append('type', 'SOCIALTARIFF'); // this ensures we get the social tariff or a message that explains why it's not available
    const url = `${baseUrl}?${params.toString()}`;
    const myHeaders = new Headers();
    myHeaders.append('Authorization', 'Bearer ' + access_token);
    myHeaders.append('Accept', 'application/json');
    const requestOptions = {
        method: 'GET',
        headers: myHeaders,
        signal: AbortSignal.timeout(uitpasRequestTimeout),
    };
    const response = await fetch(url, requestOptions).catch(() => {
        // Handle network errors
        throw new SimpleError({
            code: 'uitpas_unreachable_getting_static_uitpas_social_tariff',
            message: 'Network issue when getting static UiTPAS social tariff',
            human: $t('%a1f'),
        });
    });
    if (!response.ok) {
        const json: unknown = await response.json().catch(() => {
            /* ignore */
        });
        let endUserMessage = '';

        logger.emit({
            severityNumber: SeverityNumber.WARN,
            body: 'UiTPAS social tariff lookup failed',
            attributes: { statusCode: response.status },
        });

        if (isSocialTariffErrorResponse(json)) {
            endUserMessage = json.endUserMessage ? json.endUserMessage.nl : '';
        }

        if (endUserMessage) {
            throw new SimpleError({
                code: 'unsuccessful_but_expected_response_retrieving_social_tariff_by_uitpas_number',
                message: `Unsuccesful response with message when retrieving social tariff by UiTPAS number, message: ${endUserMessage}`,
                human: endUserMessage,
            });
        }

        throw new SimpleError({
            code: 'unsuccessful_and_unexpected_response_retrieving_social_tariff_by_uitpas_number',
            message:
                'Unsuccesful response without message when retrieving social tariff by UiTPAS number',
            human: $t('%1BV'),
        });
    }
    const json = await response.json().catch(() => {
        // Handle JSON parsing errors
        throw new SimpleError({
            code: 'invalid_json_getting_static_uitpas_social_tariff',
            message: 'Invalid json when getting static UiTPAS social tariff',
            human: $t('%18A'),
        });
    });

    assertsIsSocialTariffResponse(json);
    if (json.available.length === 0) {
        const price = registered
            ? await getNewPriceOfUsedTariff(registered, basePrice, getEventTariff)
            : null;
        if (registered && price !== null) {
            return UitpasNumberAndPrice.create({
                uitpasNumber,
                price,
                uitpasTariffId: registered.uitpasTariffId,
            });
        }
        if (json.endUserMessage) {
            throw new SimpleError({
                code: 'no_social_tariff_available_with_message',
                message: `No social tariff available for event ${uitpasEventUrl} with message`,
                human: json.endUserMessage.nl,
            });
        }
        throw new SimpleError({
            code: 'no_social_tariff_available',
            message: `No social tariff available for event ${uitpasEventUrl}`,
            human: $t('%1BT'),
        });
    }
    if (json.available.length > 1) {
        logger.emit({
            severityNumber: SeverityNumber.WARN,
            body: 'Multiple social tariffs available for event',
        });
    }
    if (json.endUserMessage) {
        logger.emit({
            severityNumber: SeverityNumber.WARN,
            body: 'UiTPAS API returned an end user message for event',
        });
        logger.emit({
            severityNumber: SeverityNumber.WARN,
            body: 'This message was not shown to the user, as a social tariff wass available',
        });
    }
    if (json.available[0].remaining < 1 && !registered) {
        throw new SimpleError({
            code: 'no_remaining_social_tariff',
            message: `No remaining social tariff for event ${uitpasEventUrl}`,
            human: $t('%1BW'),
        });
    }
    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Social tariff for UiTPAS number' });
    return UitpasNumberAndPrice.create({
        uitpasNumber,
        price: Math.round(json.available[0].price * 100) * 100,
        uitpasTariffId: json.available[0].id,
    });
}

export async function getSocialTariffForUitpasNumbers(
    access_token: string,
    requests: SocialTariffRequest[],
    uitpasEventUrl: string,
) {
    // Often the same for all numbers, so only requested once
    const eventTariffs = new Map<number, Promise<number | null>>();
    const getEventTariff = (basePrice: number) => {
        const tariff =
            eventTariffs.get(basePrice) ??
            getSocialTariffForEvent(access_token, basePrice, uitpasEventUrl).catch(() => null);
        eventTariffs.set(basePrice, tariff);
        return tariff;
    };

    return await mapUitpasNumbers(requests, async (request) => {
        const { uitpasNumber, basePrice, registered } = request;
        throwIfInvalidUitpasNumber(uitpasNumber);
        if (basePrice === 0) {
            // Free without social tariff, so there is nothing to reduce or register
            return UitpasNumberAndPrice.create({ uitpasNumber, price: 0 });
        }
        if (registered?.basePrice === basePrice) {
            return UitpasNumberAndPrice.create({
                uitpasNumber,
                price: registered.reducedPrice,
                uitpasTariffId: registered.uitpasTariffId,
            });
        }
        return await getSocialTariffForUitpasNumber(
            access_token,
            request,
            uitpasEventUrl,
            getEventTariff,
        );
    });
}
