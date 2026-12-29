import { SimpleError } from '@stamhoofd/common-errors';
import { uitpasRequestTimeout } from './uitpasRequests.js';

/** The maximum of UiTPAS */
const pageSize = 500;

export type FoundTicketSale = {
    id: string;
    /** Null for older ticket sales that UiTPAS returns without a number */
    uitpasNumber: string | null;
    basePrice: number;
    basePriceLabel: string | null;
    reducedPriceUitpas: number | null;
    createdAt: Date;
};

type TicketSaleResponse = {
    id: string;
    creationDate: string;
    uitpasNumber?: string | null;
    regularPrice: number;
    regularPriceLabel?: string;
    tariff?: { price?: number };
};

function isTicketSale(json: unknown): json is TicketSaleResponse {
    return (
        typeof json === 'object' &&
        json !== null &&
        'id' in json &&
        typeof json.id === 'string' &&
        'creationDate' in json &&
        typeof json.creationDate === 'string' &&
        (!('uitpasNumber' in json) ||
            json.uitpasNumber === null ||
            typeof json.uitpasNumber === 'string') &&
        'regularPrice' in json &&
        typeof json.regularPrice === 'number'
    );
}

function isPage(json: unknown): json is { totalItems: number; member: unknown[] } {
    return (
        typeof json === 'object' &&
        json !== null &&
        'totalItems' in json &&
        typeof json.totalItems === 'number' &&
        'member' in json &&
        Array.isArray(json.member)
    );
}

// UiTPAS uses euro
function toPrice(euro: number) {
    return Math.round(euro * 100) * 100;
}

/**
 * All ticket sales that are registered for an event, also by other tools. Throws when they could be incomplete.
 */
export async function searchTicketSales(
    access_token: string,
    uitpasEventUrl: string,
): Promise<FoundTicketSale[]> {
    // https://docs.publiq.be/docs/uitpas/uitpas-api/reference/operations/list-ticket-sales
    const eventId = uitpasEventUrl.split('/').pop() ?? '';
    // By id: a ticket sale can move to another page while we search
    const results = new Map<string, FoundTicketSale>();

    for (let start = 0; ; start += pageSize) {
        const params = new URLSearchParams({
            eventId,
            limit: pageSize.toString(),
            start: start.toString(),
        });
        const response = await fetch(
            `${STAMHOOFD.UITPAS_API_URL}/ticket-sales?${params.toString()}`,
            {
                headers: { Authorization: 'Bearer ' + access_token, Accept: 'application/json' },
                signal: AbortSignal.timeout(uitpasRequestTimeout),
            },
        ).catch(() => {
            throw new SimpleError({
                code: 'uitpas_unreachable_searching_ticket_sales',
                message: 'Network issue when searching UiTPAS ticket sales',
                human: $t('%a7I'),
            });
        });

        const json: unknown = response.ok ? await response.json().catch(() => null) : null;
        if (!isPage(json) || !json.member.every(isTicketSale)) {
            throw new SimpleError({
                code: 'unsuccessful_response_searching_ticket_sales',
                message: `Unsuccessful response when searching UiTPAS ticket sales: ${response.status}`,
                human:
                    response.status === 403
                        ? $t(
                              'We hebben geen toegang tot de registraties bij UiTPAS. Kijk de rechten van de UiTPAS-koppeling na.',
                          )
                        : $t('%1BX'),
            });
        }

        for (const ticketSale of json.member) {
            results.set(ticketSale.id, {
                id: ticketSale.id,
                uitpasNumber: ticketSale.uitpasNumber ?? null,
                basePrice: toPrice(ticketSale.regularPrice),
                basePriceLabel: ticketSale.regularPriceLabel ?? null,
                reducedPriceUitpas:
                    ticketSale.tariff?.price === undefined
                        ? null
                        : toPrice(ticketSale.tariff.price),
                createdAt: new Date(ticketSale.creationDate),
            });
        }

        if (json.member.length === 0 || start + pageSize >= json.totalItems) {
            if (results.size < json.totalItems) {
                throw new SimpleError({
                    code: 'incomplete_response_searching_ticket_sales',
                    message: 'Did not find all UiTPAS ticket sales',
                    human: $t('%1BX'),
                });
            }
            return [...results.values()];
        }
    }
}
