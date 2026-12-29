import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportException, SimpleError } from '@stamhoofd/common-errors';
import { getUitpasEndUserMessage, uitpasRequestTimeout } from './uitpasRequests.js';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * UiTPAS refused at least one of the ticket sales. It then registers none of them.
 */
export const refusedTicketSalesCode = 'uitpas_refused_ticket_sales';

/**
 * UiTPAS didn't handle the request, so nothing is registered. After any other error it is unknown whether UiTPAS
 * registered the ticket sales.
 */
export const unhandledTicketSalesCode = 'unsuccessful_response_registering_ticket_sales';

export type RegisterTicketSaleRequest = {
    basePrice: number;
    uitpasEventUrl: string;
    basePriceLabel: string;
    uitpasNumber: string;
    uitpasTariffId: string;
};

export type RegisterTicketSaleResponse = {
    ticketSaleId: string;
    reducedPriceUitpas: number;
    registeredAt: Date;
};

type SuccessResponse = {
    id: string;
    tariff: {
        price: number;
        id: string;
    };
    uitpasNumber: string;
    eventId: string;
};

function isSuccessResponse(json: unknown): json is SuccessResponse {
    return (
        typeof json === 'object' &&
        json !== null &&
        'tariff' in json &&
        typeof json.tariff === 'object' &&
        json.tariff !== null &&
        'price' in json.tariff &&
        typeof json.tariff.price === 'number' &&
        'id' in json.tariff &&
        typeof json.tariff.id === 'string' &&
        'id' in json &&
        typeof json.id === 'string' &&
        'uitpasNumber' in json &&
        typeof json.uitpasNumber === 'string' &&
        'eventId' in json &&
        typeof json.eventId === 'string'
    );
}

/**
 * @returns Map of request (from parameters) -> response
 */

export async function registerTicketSales(
    access_token: string,
    registerTicketSaleRequests: RegisterTicketSaleRequest[],
): Promise<Map<RegisterTicketSaleRequest, RegisterTicketSaleResponse>> {
    // https://docs.publiq.be/docs/uitpas/uitpas-api/reference/operations/create-a-ticket-sale

    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Registering ticket sales' });
    if (registerTicketSaleRequests.length === 0) {
        return new Map();
    }
    const url = `${STAMHOOFD.UITPAS_API_URL}/ticket-sales`;
    const body = registerTicketSaleRequests.map((ticketSale) => {
        const eventId = ticketSale.uitpasEventUrl.split('/').pop();
        if (!eventId) {
            throw new SimpleError({
                code: 'invalid_uitpas_event_url',
                message: `Invalid UiTPAS event URL: ${ticketSale.uitpasEventUrl}`,
                human: $t('%1BS'),
            });
        }

        return {
            uitpasNumber: ticketSale.uitpasNumber,
            eventId,
            regularPrice: (ticketSale.basePrice / 10000).toFixed(2), // Convert from 4 decimals to 0 decimals
            regularPriceLabel: ticketSale.basePriceLabel,
            tariff: {
                id: ticketSale.uitpasTariffId,
            },
        };
    });
    const myHeaders = new Headers();
    myHeaders.append('Authorization', 'Bearer ' + access_token);
    myHeaders.append('Accept', 'application/json');
    myHeaders.append('Content-Type', 'application/json');
    const requestOptions = {
        method: 'POST',
        headers: myHeaders,
        body: JSON.stringify(body),
        // Longer: when we stop waiting, we don't know whether the ticket sales are registered
        signal: AbortSignal.timeout(2 * uitpasRequestTimeout),
    };
    const response = await fetch(url, requestOptions).catch(() => {
        // Handle network errors
        throw new SimpleError({
            code: 'uitpas_unreachable_registering_ticket_sales',
            message: 'Network issue when registering UiTPAS ticket sales',
            human: $t('%a7I'),
        });
    });
    if (!response.ok) {
        const endUserMessage = await getUitpasEndUserMessage(response);
        if (response.status >= 500) {
            void reportException({
                error: new Error('UiTPAS ticket sales request returned a server error'),
                boundary: 'backend.uitpas.register_ticket_sales',
                logger,
                body: 'UiTPAS ticket sales request failed',
                attributes: { statusCode: response.status },
            });
        } else {
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'UiTPAS ticket sales request failed',
                attributes: { statusCode: response.status },
            });
        }
        throw new SimpleError({
            code: [400, 404, 409, 422].includes(response.status)
                ? refusedTicketSalesCode
                : response.status < 500 || response.status === 503
                  ? unhandledTicketSalesCode
                  : 'unknown_result_registering_ticket_sales',
            message: 'Unsuccessful response when registering UiTPAS ticket sales',
            human: endUserMessage ?? $t('%18C'),
        });
    }
    const json = await response.json().catch(() => {});
    if (!json || !Array.isArray(json)) {
        void reportException({
            error: new Error('UiTPAS returned an invalid ticket sales response'),
            boundary: 'backend.uitpas.invalid_ticket_sales',
            logger,
            body: 'Invalid response when registering ticket sales',
        });
        throw new SimpleError({
            code: 'invalid_response_registering_ticket_sales',
            message: 'Invalid response when registering ticket sales',
            human: $t('%1BX'),
        });
    }
    const now = new Date();
    const results: Map<RegisterTicketSaleRequest, RegisterTicketSaleResponse> = new Map();
    for (const ticketSale of json) {
        if (!isSuccessResponse(ticketSale)) {
            // Keep the valid ones: without their id we can't cancel them
            void reportException({
                error: new Error('UiTPAS returned an invalid ticket sale'),
                boundary: 'backend.uitpas.invalid_ticket_sale',
                logger,
                body: 'Invalid register ticket sale response',
            });
            continue;
        }
        const request = registerTicketSaleRequests.find(
            (r) =>
                r.uitpasNumber === ticketSale.uitpasNumber &&
                r.uitpasEventUrl.endsWith(`/${ticketSale.eventId}`) &&
                r.uitpasTariffId === ticketSale.tariff.id,
        );
        if (!request) {
            void reportException({
                error: new Error('UiTPAS ticket sale did not match a request'),
                boundary: 'backend.uitpas.unmatched_ticket_sale',
                logger,
                body: 'Could not find request for ticket sale',
            });
            continue;
        }
        results.set(request, {
            ticketSaleId: ticketSale.id,
            reducedPriceUitpas: Math.round(ticketSale.tariff.price * 100) * 100,
            registeredAt: now,
        });
    }
    return results;
}
