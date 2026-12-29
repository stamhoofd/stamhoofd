import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportException, SimpleError } from '@stamhoofd/common-errors';
import { UitpasNumberAndPrice } from '@stamhoofd/structures';
import { throwIfInvalidUitpasNumber } from './checkUitpasNumbers.js';
import { mapUitpasNumbers, uitpasRequestTimeout } from './uitpasRequests.js';

const logger = logs.getLogger('@stamhoofd/backend');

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

async function getSocialTariffForUitpasNumber(
    access_token: string,
    uitpasNumber: string,
    basePrice: number,
    uitpasEventUrl: string,
    isRegistered: boolean,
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
    if (json.available[0].remaining < 1 && !isRegistered) {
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

/**
 * @param requests.isRegistered The number already has a ticket sale for this event, so it has no tariff left
 */
export async function getSocialTariffForUitpasNumbers(
    access_token: string,
    requests: { uitpasNumber: string; basePrice: number; isRegistered?: boolean }[],
    uitpasEventUrl: string,
) {
    return await mapUitpasNumbers(
        requests,
        async ({ uitpasNumber, basePrice, isRegistered = false }) => {
            throwIfInvalidUitpasNumber(uitpasNumber);
            if (basePrice === 0) {
                // Free without social tariff, so there is nothing to reduce or register
                return UitpasNumberAndPrice.create({ uitpasNumber, price: 0 });
            }
            return await getSocialTariffForUitpasNumber(
                access_token,
                uitpasNumber,
                basePrice,
                uitpasEventUrl,
                isRegistered,
            );
        },
    );
}
