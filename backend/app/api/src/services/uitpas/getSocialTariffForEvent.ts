import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportException, SimpleError } from '@stamhoofd/common-errors';
import { uitpasRequestTimeout } from './uitpasRequests.js';

const logger = logs.getLogger('@stamhoofd/backend');

type StaticSocialTariffReponse = {
    available: Array<{
        price: number;
        // other properties ignored
    }>;
};

function assertsIsStaticSocialTariffResponse(
    json: unknown,
): asserts json is StaticSocialTariffReponse {
    if (
        typeof json !== 'object' ||
        json === null ||
        !('available' in json) ||
        !Array.isArray(json.available) ||
        !json.available.every(
            (item: unknown) =>
                typeof item === 'object' &&
                item !== null &&
                'price' in item &&
                typeof item.price === 'number',
        )
    ) {
        void reportException({
            error: new Error('UiTPAS returned an invalid event social tariff'),
            boundary: 'backend.uitpas.invalid_event_tariff',
            logger,
            body: 'Invalid response when getting static UiTPAS social tariff',
        });
        throw new SimpleError({
            code: 'invalid_response_getting_static_uitpas_social_tariff',
            message: 'Invalid response when getting static UiTPAS social tariff',
            human: $t('%1BR'),
        });
    }
}

export async function getSocialTariffForEvent(
    access_token: string,
    basePrice: number,
    uitpasEventUrl: string,
) {
    const baseUrl = `${STAMHOOFD.UITPAS_API_URL}/tariffs/static`;
    const params = new URLSearchParams();
    params.append('regularPrice', (basePrice / 10_000).toFixed(2));
    const eventId = uitpasEventUrl.split('/').pop(); // Extract the event ID from the URL
    if (!eventId) {
        throw new SimpleError({
            code: 'invalid_uitpas_event_url',
            message: `Invalid UiTPAS event URL: ${uitpasEventUrl}`,
            human: $t('%1BS'),
        });
    }
    params.append('eventId', eventId);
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
            human: $t('%a2h'),
        });
    });
    if (!response.ok) {
        throw new SimpleError({
            code: 'unsuccessful_response_getting_static_uitpas_social_tariff',
            message: 'Unsuccessful response when getting static UiTPAS social tariff',
            human: $t('%18C'),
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

    assertsIsStaticSocialTariffResponse(json);
    if (json.available.length === 0) {
        throw new SimpleError({
            code: 'no_social_tariff_available',
            message: `No social tariff available for event ${eventId}`,
            human: $t('%1BT'),
        });
    }
    if (json.available.length > 1) {
        logger.emit({
            severityNumber: SeverityNumber.WARN,
            body: 'Multiple social tariffs available for event',
        });
    }
    return Math.round(json.available[0].price * 100) * 100;
}
