import { SimpleError } from '@stamhoofd/common-errors';
import { getUitpasEndUserMessage, uitpasRequestTimeout } from './uitpasRequests.js';

async function cancelTicketSale(access_token: string, ticketSaleId: string) {
    // https://docs.publiq.be/docs/uitpas/uitpas-api/reference/operations/delete-a-ticket-sale
    const url = `${STAMHOOFD.UITPAS_API_URL}/ticket-sales/${ticketSaleId}`;
    const myHeaders = new Headers();
    myHeaders.append('Authorization', 'Bearer ' + access_token);
    myHeaders.append('Accept', 'application/json');
    const requestOptions = {
        method: 'DELETE',
        headers: myHeaders,
        signal: AbortSignal.timeout(uitpasRequestTimeout),
    };
    const response = await fetch(url, requestOptions).catch(() => {
        // Handle network errors
        throw new SimpleError({
            code: 'uitpas_unreachable_canceling_ticket_sales',
            message: 'Network issue when canceling UiTPAS ticket sales',
            human: $t('%18C'),
        });
    });
    // Not found: it was already canceled
    if (!response.ok && response.status !== 404) {
        throw new SimpleError({
            code: 'unsuccessful_response_canceling_ticket_sales',
            message: 'Unsuccessful response when canceling UiTPAS ticket sales',
            human: (await getUitpasEndUserMessage(response)) ?? $t('%18C'),
        });
    }
    return ticketSaleId;
}

/**
 * Never throws: returns the ids of the canceled ticket sales, and the first error when some couldn't be canceled
 */
export async function cancelTicketSales(
    access_token: string,
    ticketSaleIds: string[],
): Promise<{ canceled: string[]; error: unknown }> {
    // https://docs.publiq.be/docs/uitpas/uitpas-api/reference/operations/delete-a-ticket-sale
    const promises = ticketSaleIds.map((ticketSaleId) =>
        cancelTicketSale(access_token, ticketSaleId),
    );
    const results = await Promise.allSettled(promises);
    return {
        canceled: results.filter((r) => r.status === 'fulfilled').map((r) => r.value),
        error: results.find((r) => r.status === 'rejected')?.reason ?? null,
    };
}
