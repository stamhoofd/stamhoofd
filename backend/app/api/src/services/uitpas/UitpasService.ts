import { logs, SeverityNumber } from '@opentelemetry/api';
import { Model } from '@stamhoofd/node-database';
import { isSimpleError, reportException, SimpleError } from '@stamhoofd/common-errors';
import { Order, Webshop, WebshopUitpasNumber } from '@stamhoofd/models';
import { SQL } from '@stamhoofd/node-sql';
import { QueueHandler } from '@stamhoofd/queues';
import type {
    Cart,
    Product,
    ProductPrice,
    UitpasClientCredentialsStatus,
    UitpasOrganizersResponse,
} from '@stamhoofd/structures';
import type { Language } from '@stamhoofd/types/Language';
import { OrderStatus } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { v4 as uuidv4 } from 'uuid';
import { UitpasTokenRepository } from '../../helpers/UitpasTokenRepository.js';
import { cancelTicketSales } from './cancelTicketSales.js';
import { checkPermissionsFor } from './checkPermissionsFor.js';
import { checkUitpasNumbers, throwIfTooManyUitpasNumbers } from './checkUitpasNumbers.js';
import { getSocialTariffForEvent } from './getSocialTariffForEvent.js';
import type { SocialTariffRequest } from './getSocialTariffForUitpasNumbers.js';
import { getSocialTariffForUitpasNumbers } from './getSocialTariffForUitpasNumbers.js';
import type { GetPassResponse } from './PassholderEndpoints.js';
import { PassholderEndpoints } from './PassholderEndpoints.js';
import type {
    RegisterTicketSaleRequest,
    RegisterTicketSaleResponse,
} from './registerTicketSales.js';
import {
    refusedTicketSalesCode,
    registerTicketSales,
    unhandledTicketSalesCode,
} from './registerTicketSales.js';
import type { FoundTicketSale } from './searchTicketSales.js';
import { searchTicketSales } from './searchTicketSales.js';
import { searchUitpasEvents } from './searchUitpasEvents.js';
import { searchUitpasOrganizers } from './searchUitpasOrganizers.js';

const logger = logs.getLogger('@stamhoofd/backend');

type UitpasTicketSale = {
    basePrice: number;
    uitpasNumber: string;
    basePriceLabel: string;
    reducedPrice: number;
    uitpasEventUrl: string | null;
    uitpasTariffId: string | null;
    productId: string;
};

type InsertUitpasNumber = {
    ticketSaleId: string | null;
    reducedPriceUitpas: number | null;
    registeredAt: Date | null;
    registrationUnknownSince: Date | null;
    webshopId: string;
    orderId: string;
    productId: string;
    uitpasNumber: string;
    basePrice: number;
    reducedPrice: number;
    basePriceLabel: string;
    uitpasTariffId: string | null; // null for non-official flow
    uitpasEventUrl: string | null; // null for non-official flow
};

export function shouldReserveUitpasNumbers(status: OrderStatus): boolean {
    return status !== OrderStatus.Canceled && status !== OrderStatus.Deleted;
}

function areThereUitpasChanges(
    oldTicketSales: UitpasTicketSale[],
    newTicketSales: UitpasTicketSale[],
): boolean {
    if (oldTicketSales.length !== newTicketSales.length) {
        return true;
    }
    for (const oldTicketSale of oldTicketSales) {
        const newTicketSale = newTicketSales.find(
            (ts) =>
                ts.uitpasNumber === oldTicketSale.uitpasNumber &&
                ts.basePrice === oldTicketSale.basePrice &&
                ts.basePriceLabel === oldTicketSale.basePriceLabel &&
                ts.reducedPrice === oldTicketSale.reducedPrice &&
                ts.uitpasTariffId === oldTicketSale.uitpasTariffId &&
                ts.uitpasEventUrl === oldTicketSale.uitpasEventUrl &&
                ts.productId === oldTicketSale.productId,
        );
        if (!newTicketSale) {
            return true;
        }
    }
    return false;
}

function hasTariff(
    ticketSale: UitpasTicketSale,
): ticketSale is UitpasTicketSale & RegisterTicketSaleRequest {
    return !!ticketSale.uitpasEventUrl && !!ticketSale.uitpasTariffId;
}

function getUitpasTicketSales(order: Order): UitpasTicketSale[] {
    const ticketSales: UitpasTicketSale[] = [];
    if (!shouldReserveUitpasNumbers(order.status)) {
        return ticketSales;
    }
    for (const item of order.data.cart.items) {
        if (item.uitpasNumbers.length > 0) {
            const baseProductPrice = item.uitpasBaseProductPrice;
            if (!baseProductPrice) {
                throw new SimpleError({
                    code: 'missing_uitpas_base_product_price',
                    message: 'Missing UiTPAS base product price',
                    human: $t('%1DP'),
                });
            }
            const label = makeBaseProductPriceLabel(
                item.product,
                baseProductPrice,
                order.consumerLanguage,
            );
            for (const [index, uitpasNumber] of item.uitpasNumbers.entries()) {
                const basePrice = item.getUitpasRegularPrice(index) ?? baseProductPrice.price;
                if (basePrice === 0) {
                    // Free for everyone, so the social tariff isn't used
                    continue;
                }
                ticketSales.push({
                    productId: item.product.id,
                    uitpasNumber: uitpasNumber.uitpasNumber,
                    basePrice,
                    reducedPrice: item.productPrice.reducesExtraCosts
                        ? item.calculatedPrices[index].price
                        : uitpasNumber.price,
                    basePriceLabel: label,
                    uitpasEventUrl: item.product.uitpasEvent?.url || null,
                    uitpasTariffId: uitpasNumber.uitpasTariffId || null,
                });
            }
        }
    }
    return ticketSales;
}

function hasSameLabel(ticketSale: FoundTicketSale, row: WebshopUitpasNumber) {
    return ticketSale.basePriceLabel?.trim() === row.basePriceLabel.trim();
}

function createNotRegisteredError() {
    return new SimpleError({
        code: 'uitpas_ticket_sale_not_registered',
        message: 'Not all UiTPAS ticket sales are registered',
        human: $t('%1BX'),
    });
}

function toError(e: unknown): Error {
    return e instanceof Error ? e : new Error('Unknown UiTPAS error', { cause: e });
}

/**
 * Registered ticket sales are found back with this label, so it can't depend on the language of the request
 */
function makeBaseProductPriceLabel(
    product: Product,
    productPrice: ProductPrice,
    language: Language,
): string {
    const label = [product.name, productPrice.name]
        .map((name) => name.get(language))
        .filter((name) => name)
        .join(' - ');
    return label.slice(0, 255); // Length of the column
}

export class UitpasService {
    static listening = false;

    static async getWebshopUitpasNumberFromDb(order: Order): Promise<WebshopUitpasNumber[]> {
        return await WebshopUitpasNumber.select()
            .where('webshopId', order.webshopId)
            .andWhere('orderId', order.id)
            .fetch();
    }

    static async createUitpasNumbers(toBeInserted: InsertUitpasNumber[]) {
        if (toBeInserted.length === 0) {
            return;
        }
        // add to DB
        const insert = WebshopUitpasNumber.insert();
        insert.columns(
            'id',
            'ticketSaleId',
            'reducedPriceUitpas',
            'registeredAt',
            'registrationUnknownSince',
            'webshopId',
            'orderId',
            'productId',
            'uitpasNumber',
            'basePrice',
            'reducedPrice',
            'basePriceLabel',
            'uitpasTariffId',
            'uitpasEventUrl',
        );
        const rows = toBeInserted.map((insert) => {
            return [
                uuidv4(),
                insert.ticketSaleId,
                insert.reducedPriceUitpas,
                insert.registeredAt,
                insert.registrationUnknownSince,
                insert.webshopId,
                insert.orderId,
                insert.productId,
                insert.uitpasNumber,
                insert.basePrice,
                insert.reducedPrice,
                insert.basePriceLabel,
                insert.uitpasTariffId,
                insert.uitpasEventUrl,
            ];
        });

        insert.values(...rows);
        await insert.insert();
    }

    /**
     * Registers and cancels ticket sales at UiTPAS, so they match the order
     */
    static async updateTicketSales(
        order: Order,
        ticketSales: UitpasTicketSale[] = getUitpasTicketSales(order),
    ): Promise<void> {
        // queue on order, so no race conditions if the same order is updated multiple times in short time period
        await QueueHandler.schedule({
            queue: 'uitpas-order',
            id: order.id,
            handler: async () => await this.syncTicketSales(order, ticketSales),
        });
    }

    /**
     * Tries again to register and cancel the ticket sales of an order that failed before. Throws the reason when some fail
     * again.
     */
    static async retryTicketSales(orderId: string): Promise<void> {
        const error = await QueueHandler.schedule({
            queue: 'uitpas-order',
            id: orderId,
            handler: async () => {
                // Fetched in the queue, because the order can change while we wait
                const order = await Order.getByID(orderId);
                return order
                    ? await this.syncTicketSales(order, getUitpasTicketSales(order))
                    : null;
            },
        });
        if (error) {
            throw error;
        }
    }

    /**
     * Throws when registering or canceling a ticket sale of this order failed the last time
     */
    static async throwIfNotRegistered(order: Order): Promise<void> {
        const rows = await this.getWebshopUitpasNumberFromDb(order);
        if (
            rows.some(
                (row) =>
                    row.cancellationFailedAt !== null ||
                    (row.uitpasEventUrl !== null && row.ticketSaleId === null),
            )
        ) {
            throw createNotRegisteredError();
        }
    }

    /**
     * @returns The first error when UiTPAS didn't register or cancel everything. The rows in the database keep track of
     * what failed.
     */
    private static async syncTicketSales(
        order: Order,
        ticketSales: UitpasTicketSale[],
    ): Promise<Error | null> {
        const toBeCanceled = await this.getWebshopUitpasNumberFromDb(order);
        const toBeRegistered: UitpasTicketSale[] = [];
        let error = await this.findUnknownTicketSales(order, toBeCanceled);

        for (const ticketSale of ticketSales) {
            const i = toBeCanceled.findIndex(
                (row) =>
                    row.uitpasNumber === ticketSale.uitpasNumber &&
                    row.basePrice === ticketSale.basePrice &&
                    row.basePriceLabel === ticketSale.basePriceLabel &&
                    row.uitpasEventUrl === ticketSale.uitpasEventUrl &&
                    // Otherwise the registration failed: replace it
                    (row.ticketSaleId !== null ||
                        row.uitpasEventUrl === null ||
                        row.registrationUnknownSince !== null),
            );
            if (i === -1) {
                toBeRegistered.push(ticketSale);
                continue;
            }
            const [row] = toBeCanceled.splice(i, 1);
            row.productId = ticketSale.productId;
            row.reducedPrice = ticketSale.reducedPrice;
            row.cancellationFailedAt = null;
            await row.save();
        }

        const registeredIds = toBeCanceled.flatMap((row) => row.ticketSaleId ?? []);
        const needsRegistration = toBeRegistered.some((ticketSale) => ticketSale.uitpasEventUrl);
        let canceledIds: string[] = [];
        let registered = new Map<UitpasTicketSale, RegisterTicketSaleResponse>();
        let unknown = new Set<UitpasTicketSale>();

        // Only when the official flow is or was used
        if (registeredIds.length > 0 || needsRegistration) {
            try {
                const access_token = await UitpasTokenRepository.getAccessTokenFor(
                    order.organizationId,
                );
                const canceled = await cancelTicketSales(access_token, registeredIds);
                canceledIds = canceled.canceled;
                if (canceled.error) {
                    error ??= toError(canceled.error);
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: 'Failed to cancel some UiTPAS ticket sales',
                    });
                }

                // A number that is still registered would be registered twice
                const stillRegistered = toBeCanceled.filter(
                    (row) =>
                        row.registrationUnknownSince !== null ||
                        (row.ticketSaleId !== null && !canceledIds.includes(row.ticketSaleId)),
                );
                const result = await this.registerTicketSales(
                    access_token,
                    toBeRegistered.filter(
                        (ticketSale) =>
                            !stillRegistered.some(
                                (row) =>
                                    row.uitpasNumber === ticketSale.uitpasNumber &&
                                    row.uitpasEventUrl === ticketSale.uitpasEventUrl,
                            ),
                    ),
                );
                registered = result.registered;
                unknown = result.unknown;
                error ??= result.error;
                if (registered.size < toBeRegistered.filter((t) => t.uitpasEventUrl).length) {
                    error ??= createNotRegisteredError();
                }
            } catch (e) {
                error ??= toError(e);
                void reportException({
                    error: e,
                    boundary: 'backend.uitpas.update_ticket_sales',
                    logger,
                    body: 'Failed to update UiTPAS ticket sales',
                });
            }
        }

        const deletedIds: string[] = [];
        for (const row of toBeCanceled) {
            const isCanceled =
                row.ticketSaleId === null
                    ? row.registrationUnknownSince === null
                    : canceledIds.includes(row.ticketSaleId);
            if (isCanceled) {
                deletedIds.push(row.id);
            } else {
                row.cancellationFailedAt = new Date();
                await row.save();
            }
        }
        if (deletedIds.length > 0) {
            await WebshopUitpasNumber.delete().where('id', deletedIds);
        }

        await this.createUitpasNumbers(
            toBeRegistered.map((ticketSale) => {
                const response = registered.get(ticketSale);
                return {
                    ticketSaleId: response?.ticketSaleId ?? null,
                    reducedPriceUitpas: response?.reducedPriceUitpas ?? null,
                    registeredAt: response?.registeredAt ?? null,
                    registrationUnknownSince: unknown.has(ticketSale) ? new Date() : null,
                    webshopId: order.webshopId,
                    orderId: order.id,
                    productId: ticketSale.productId,
                    uitpasNumber: ticketSale.uitpasNumber,
                    basePrice: ticketSale.basePrice,
                    reducedPrice: ticketSale.reducedPrice,
                    basePriceLabel: ticketSale.basePriceLabel,
                    uitpasTariffId: ticketSale.uitpasTariffId, // null for non-official flow
                    uitpasEventUrl: ticketSale.uitpasEventUrl, // null for non-official flow
                };
            }),
        );
        return error;
    }

    /**
     * Searches the ticket sales of which we don't know whether UiTPAS registered them, so they are not registered twice and
     * can be canceled. Keeps `registrationUnknownSince` of a row while that is still unknown.
     *
     * @returns The error when some are still unknown
     */
    private static async findUnknownTicketSales(
        order: Order,
        rows: WebshopUitpasNumber[],
    ): Promise<Error | null> {
        const unknown = rows.filter((row) => row.registrationUnknownSince !== null);
        let error: Error | null = null;

        for (const uitpasEventUrl of new Set(unknown.map((row) => row.uitpasEventUrl!))) {
            const rowsOfEvent = unknown.filter((row) => row.uitpasEventUrl === uitpasEventUrl);
            try {
                const access_token = await UitpasTokenRepository.getAccessTokenFor(
                    order.organizationId,
                );
                const ticketSales = (await searchTicketSales(access_token, uitpasEventUrl)).filter(
                    (t) =>
                        t.uitpasNumber === null ||
                        rowsOfEvent.some((row) => row.uitpasNumber === t.uitpasNumber),
                );
                const known =
                    ticketSales.length > 0
                        ? await WebshopUitpasNumber.select()
                              .where(
                                  'ticketSaleId',
                                  ticketSales.map((t) => t.id),
                              )
                              .fetch()
                        : [];
                const usedIds = new Set(known.map((row) => row.ticketSaleId));

                for (const row of rowsOfEvent) {
                    const since = row.registrationUnknownSince!.getTime();
                    const candidates = ticketSales.filter(
                        (t) =>
                            !usedIds.has(t.id) &&
                            t.basePrice === row.basePrice &&
                            // UiTPAS returns some ticket sales without a number: that can be this one too
                            (t.uitpasNumber === row.uitpasNumber ||
                                (t.uitpasNumber === null && hasSameLabel(t, row))) &&
                            // It is registered before we stopped waiting, or later. Clocks can differ a bit.
                            t.createdAt.getTime() >= since - 2 * 60_000,
                    );
                    const ticketSale = candidates.find(
                        (t) => t.uitpasNumber === row.uitpasNumber && hasSameLabel(t, row),
                    );
                    if (ticketSale) {
                        usedIds.add(ticketSale.id);
                        row.ticketSaleId = ticketSale.id;
                        row.reducedPriceUitpas = ticketSale.reducedPriceUitpas;
                        row.registeredAt = ticketSale.createdAt;
                        row.registrationUnknownSince = null;
                        await row.save();
                    } else if (candidates.length > 0) {
                        // Probably this one, but it could also be sold somewhere else
                        error ??= createNotRegisteredError();
                    } else if (since > Date.now() - 5 * 60_000) {
                        error ??= new SimpleError({
                            code: 'uitpas_ticket_sale_pending',
                            message: 'UiTPAS can still be registering the ticket sale',
                            human: $t('%aZm'),
                        });
                    } else {
                        row.registrationUnknownSince = null;
                    }
                }
            } catch (e) {
                error ??= toError(e);
                void reportException({
                    error: e,
                    boundary: 'backend.uitpas.search_ticket_sales',
                    logger,
                    body: 'Failed to search UiTPAS ticket sales',
                });
            }
        }
        return error;
    }

    /**
     * Only registers the ticket sales with a UiTPAS event
     */
    private static async registerTicketSales(
        access_token: string,
        ticketSales: UitpasTicketSale[],
    ) {
        const requests: (UitpasTicketSale & RegisterTicketSaleRequest)[] = [];
        for (const ticketSale of ticketSales) {
            if (hasTariff(ticketSale)) {
                requests.push(ticketSale);
            } else if (ticketSale.uitpasEventUrl) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'UiTPAS ticket sale without an uitpasTariffId, although an UiTPAS event is linked (official flow)',
                });
            }
        }

        const registered = new Map<UitpasTicketSale, RegisterTicketSaleResponse>();
        const unknown = new Set<UitpasTicketSale>();
        let error: Error | null = null;
        const register = async (batch: typeof requests) => {
            try {
                const responses = await registerTicketSales(access_token, batch);
                for (const request of batch) {
                    const response = responses.get(request);
                    if (response) {
                        registered.set(request, response);
                    } else {
                        unknown.add(request);
                    }
                }
            } catch (e) {
                if (
                    !isSimpleError(e) ||
                    !(e.hasCode(refusedTicketSalesCode) || e.hasCode(unhandledTicketSalesCode))
                ) {
                    batch.forEach((request) => unknown.add(request));
                }
                throw e;
            }
        };

        try {
            await register(requests);
        } catch (e) {
            error = toError(e);
            if (requests.length > 1 && isSimpleError(e) && e.hasCode(refusedTicketSalesCode)) {
                // One refused ticket sale also blocks the others, so register them one by one
                error = null;
                for (const request of requests) {
                    try {
                        await register([request]);
                    } catch (e) {
                        error = toError(e);
                        if (!isSimpleError(e) || !e.hasCode(refusedTicketSalesCode)) {
                            // UiTPAS is unavailable. Trying the others would keep the orders of the webshop waiting.
                            break;
                        }
                    }
                }
            }
            if (error) {
                void reportException({
                    error,
                    boundary: 'backend.uitpas.register_ticket_sales',
                    logger,
                    body: 'Failed to register UiTPAS ticket sales',
                });
            }
        }
        return { registered, unknown, error };
    }

    static listen() {
        if (this.listening) {
            return;
        }
        this.listening = true;
        Model.modelEventBus.addListener(this, async (event) => {
            try {
                if (event.model instanceof Order) {
                    // if (event.type === 'deleted') {
                    // delete from db is not not needed as foreign key will delete the order
                    // we do not cancel the ticket sales
                    if (event.type === 'created') {
                        const ticketSales = getUitpasTicketSales(event.model);
                        if (ticketSales.length > 0) {
                            await this.updateTicketSales(event.model, ticketSales);
                        }
                        return;
                    }
                    if (event.type === 'updated') {
                        if (event.changedFields.status) {
                            const statusBefore = event.originalFields.status as OrderStatus;
                            const statusAfter = event.changedFields.status as OrderStatus;
                            if (
                                shouldReserveUitpasNumbers(statusBefore) !==
                                shouldReserveUitpasNumbers(statusAfter)
                            ) {
                                await this.updateTicketSales(event.model);
                                return;
                            }
                        }
                        if (event.changedFields.data) {
                            const oldTicketSales = getUitpasTicketSales(
                                event.getOldModel() as Order,
                            );
                            const newTicketSales = getUitpasTicketSales(event.model);
                            if (areThereUitpasChanges(oldTicketSales, newTicketSales)) {
                                await this.updateTicketSales(event.model, newTicketSales);
                                return;
                            }
                        }
                    }
                }
            } catch (e) {
                void reportException({
                    error: e,
                    boundary: 'backend.uitpas.update_order_numbers',
                    logger,
                    body: 'Failed to update UiTPAS-numbers after order update',
                });
            }
        });
    }

    /**
     * The numbers that UiTPAS registered for this event in a webshop of this organization, or could have registered
     */
    static async getRegisteredNumbers(
        organizationId: string,
        uitpasNumbers: string[],
        uitpasEventUrl: string,
    ): Promise<WebshopUitpasNumber[]> {
        const webshops = await Webshop.select('id').where('organizationId', organizationId).fetch();
        if (webshops.length === 0) {
            return [];
        }
        return await WebshopUitpasNumber.select()
            .where(
                'webshopId',
                webshops.map((webshop) => webshop.id),
            )
            .where('uitpasNumber', uitpasNumbers)
            .where('uitpasEventUrl', uitpasEventUrl)
            .where(
                SQL.whereNot('ticketSaleId', null).or(
                    SQL.whereNot('registrationUnknownSince', null),
                ),
            )
            .fetch();
    }

    static async getSocialTariffForUitpasNumbers(
        organizationId: string,
        requests: SocialTariffRequest[],
        uitpasEventUrl: string,
    ) {
        // https://docs.publiq.be/docs/uitpas/uitpas-api/reference/operations/list-tariffs
        const access_token = await UitpasTokenRepository.getAccessTokenFor(organizationId);
        return await getSocialTariffForUitpasNumbers(access_token, requests, uitpasEventUrl);
    }

    static async getSocialTariffForEvent(
        organizationId: string,
        basePrice: number,
        uitpasEventUrl: string,
    ) {
        // https://docs.publiq.be/docs/uitpas/uitpas-api/reference/operations/get-a-tariff-static
        const access_token = await UitpasTokenRepository.getAccessTokenFor(organizationId);
        return await getSocialTariffForEvent(access_token, basePrice, uitpasEventUrl);
    }

    static async registerAttendance() {
        // https://docs.publiq.be/docs/uitpas/uitpas-api/reference/operations/create-a-checkin
    }

    static async searchUitpasEvents(
        organizationId: string,
        uitpasOrganizerId: string,
        textQuery?: string,
    ) {
        // input = client id of organization (never platform0 & uitpasOrganizerId
        // https://docs.publiq.be/docs/uitpas/events/searching#searching-for-uitpas-events-of-one-specific-organizer
        const clientId = await UitpasTokenRepository.getClientIdFor(organizationId);
        return searchUitpasEvents(clientId, uitpasOrganizerId, textQuery);
    }

    static async searchUitpasOrganizers(name: string): Promise<UitpasOrganizersResponse> {
        // https://docs.publiq.be/docs/uitpas/uitpas-api/reference/operations/list-organizers
        const access_token = await UitpasTokenRepository.getAccessTokenFor(null); // always use platform credentials
        return await searchUitpasOrganizers(access_token, name);
    }

    static async checkPermissionsFor(
        organizationId: string | null,
        uitpasOrganizerId: string,
    ): Promise<{
        status: UitpasClientCredentialsStatus;
        human?: string;
    }> {
        // https://docs.publiq.be/docs/uitpas/uitpas-api/reference/operations/list-permissions
        const access_token = await UitpasTokenRepository.getAccessTokenFor(organizationId);
        return await checkPermissionsFor(access_token, organizationId, uitpasOrganizerId);
    }

    /**
     * Returns the client ID if it is configured for the organization, otherwise an empty string. Empty strings means no client ID and secret configured.
     * @param organizationId
     * @returns clientId or empty string if not configured
     */
    static async getClientIdFor(organizationId: string): Promise<string> {
        // Get the uitpas client credentials for the organization
        return await UitpasTokenRepository.getClientIdFor(organizationId);
    }

    /**
     * Checks multiple uitpas numbers
     * If any of the uitpas numbers is invalid, it will throw a SimpleErrors instance with all errors.
     * The field of the error will be the index of the uitpas number in the array.
     * @param uitpasNumbers The uitpas numbers to check
     */
    static async checkUitpasNumbers(organizationId: string, uitpasNumbers: string[]) {
        // https://docs.publiq.be/docs/uitpas/uitpas-api/reference/operations/get-a-pass
        const access_token =
            await UitpasTokenRepository.getAccessTokenForWithPlatformFallback(organizationId);
        return await checkUitpasNumbers(access_token, uitpasNumbers);
    }

    /**
     * @returns the passholder endpoints
     */
    static async getPassByUitpasNumber(uitpasNumber: string): Promise<GetPassResponse> {
        let access_token!: string;
        try {
            access_token = await UitpasTokenRepository.getAccessTokenFor(null); // always use platform credentials (for now)
        } catch (e) {
            if (isSimpleError(e) && e.hasCode('uitpas_api_not_configured_for_platform')) {
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'UiTPAS API has not been configured for this platform, so defaulting to an unknown status for number',
                });
                // Ignore and return status of unknown
                return {
                    uitpasNumber,
                    socialTariff: {
                        status: 'UNKNOWN',
                    },
                };
            }
            throw e;
        }
        return new PassholderEndpoints(access_token).getPassByUitpasNumber(uitpasNumber);
    }

    /**
     * Store the uitpas client credentials if they are valid, throws otherwise
     * @param organizationId null for platform
     * @param clientId
     * @param clientSecret
     */
    static async storeIfValid(
        organizationId: string | null,
        clientId: string,
        clientSecret: string,
    ): Promise<void> {
        await UitpasTokenRepository.storeIfValid(organizationId, clientId, clientSecret);
    }

    static async clearClientCredentialsFor(organizationId: string | null) {
        // Clear the uitpas client credentials for the organization
        await UitpasTokenRepository.clearClientCredentialsFor(organizationId);
    }

    static async areThereRegisteredTicketSales(webshopId: string): Promise<boolean> {
        return await WebshopUitpasNumber.areThereRegisteredTicketSales(webshopId);
    }

    /**
     * @param options.replaceOutdatedTariffs Store the new tariff when the options, seats or settings changed since UiTPAS
     * calculated it, or when the event was linked afterwards, instead of throwing. The prices of the order need to be updated afterwards.
     */
    static async validateCart(
        organizationId: string,
        webshopId: string,
        cart: Cart,
        exisitingOrderId?: string,
        { replaceOutdatedTariffs = false }: { replaceOutdatedTariffs?: boolean } = {},
    ): Promise<Cart> {
        if (exisitingOrderId === undefined) {
            // Older orders can have more, and an administrator should still be able to edit them
            throwIfTooManyUitpasNumbers(
                cart.items.reduce((total, item) => total + item.uitpasNumbers.length, 0),
            );
        }

        // UiTPAS already accepted these numbers for this order. Checking them again can fail, because the tariff is used now
        // or the pass expired in the meantime.
        const savedNumbers =
            exisitingOrderId !== undefined && cart.items.some((i) => i.uitpasNumbers.length > 0)
                ? await WebshopUitpasNumber.select().where('orderId', exisitingOrderId).fetch()
                : [];

        let access_token: string | undefined;
        const unofficialsToBeChecked: string[][] = [];
        for (const item of cart.items) {
            if (item.uitpasNumbers.length === 0) {
                continue;
            }

            // verify the UiTPAS numbers are not already used for this product
            const usedNumbers = await WebshopUitpasNumber.getUsedUitpasNumbers(
                webshopId,
                item.product.id,
                item.uitpasNumbers.map((p) => p.uitpasNumber),
                item.product.uitpasEvent?.url,
                exisitingOrderId,
            );
            const usedIndex = item.uitpasNumbers.findIndex((p) =>
                usedNumbers.includes(p.uitpasNumber),
            );
            if (usedIndex !== -1) {
                throw new SimpleError({
                    code: 'uitpas_number_already_used',
                    message: 'One or more uitpas numbers are already used',
                    human: $t('%aZv', {
                        digits: item.uitpasNumbers[usedIndex].uitpasNumber.slice(-3),
                        product: item.product.name,
                    }),
                    field: 'uitpasNumbers.' + usedIndex.toString(),
                });
            }

            const uitpasEventUrl = item.product.uitpasEvent?.url ?? null;
            const savedForItem = savedNumbers.filter(
                (row) => row.productId === item.product.id && row.uitpasEventUrl === uitpasEventUrl,
            );

            if (item.product.uitpasEvent) {
                // official flow
                const basePrices = item.uitpasNumbers.map((_, index) => {
                    const basePrice = item.getUitpasRegularPrice(index);
                    if (basePrice === null) {
                        throw new SimpleError({
                            code: 'missing_uitpas_base_product_price',
                            message: 'Missing UiTPAS base product price',
                            human: $t('%1DP'),
                        });
                    }
                    return basePrice;
                });

                const registered = item.uitpasNumbers.map((p) =>
                    savedForItem.find(
                        (row) =>
                            row.uitpasNumber === p.uitpasNumber &&
                            (row.ticketSaleId !== null || row.registrationUnknownSince !== null),
                    ),
                );
                let verified: { price: number; uitpasTariffId: string | null }[];
                if (registered.every((row, i) => row?.basePrice === basePrices[i])) {
                    verified = registered.map((row) => ({
                        price: row!.reducedPrice,
                        uitpasTariffId: row!.uitpasTariffId,
                    }));
                } else {
                    access_token =
                        access_token ??
                        (await UitpasTokenRepository.getAccessTokenFor(organizationId));
                    verified = await getSocialTariffForUitpasNumbers(
                        access_token,
                        item.uitpasNumbers.map((p, i) => ({
                            uitpasNumber: p.uitpasNumber,
                            basePrice: basePrices[i],
                            registered: registered[i],
                        })),
                        item.product.uitpasEvent.url,
                    );
                }
                for (let i = 0; i < verified.length; i++) {
                    // The price is no tariff of UiTPAS when the event was linked after the order was placed
                    const wasNotLinked = savedNumbers.some(
                        (row) =>
                            row.productId === item.product.id &&
                            row.uitpasNumber === item.uitpasNumbers[i].uitpasNumber &&
                            row.uitpasEventUrl === null,
                    );
                    const isOutdated = wasNotLinked || item.getUitpasTariff(i) === null;
                    if (item.uitpasNumbers[i].uitpasTariffId !== verified[i].uitpasTariffId) {
                        // silently update
                        item.uitpasNumbers[i].uitpasTariffId = verified[i].uitpasTariffId;
                    }
                    // The tariff of the full price includes the options and seat, so it is what the item costs
                    const orderPrice = item.productPrice.reducesExtraCosts
                        ? item.calculatedPrices[i].price
                        : (item.getUitpasTariff(i) ?? item.productPrice.price);
                    const canReplace = replaceOutdatedTariffs && isOutdated;
                    if (orderPrice !== verified[i].price && !canReplace) {
                        throw new SimpleError({
                            code: 'uitpas_social_tariff_price_mismatch',
                            message: 'UiTPAS social tariff have a different price',
                            human: $t('%1DO', {
                                correctPrice: Formatter.price(verified[i].price),
                                orderPrice: Formatter.price(orderPrice),
                            }),
                            field: 'uitpasNumbers.' + i.toString(),
                        });
                    }
                    item.uitpasNumbers[i].price = verified[i].price;
                    item.uitpasNumbers[i].regularPrice = item.productPrice.reducesExtraCosts
                        ? basePrices[i]
                        : null;
                }
            } else {
                // non-official flow: do all checks after official flows (for maximum token re-usage), but retaining index numbering for error reporting
                for (const uitpasNumber of item.uitpasNumbers) {
                    // Only UiTPAS calculates other tariffs
                    uitpasNumber.price = item.productPrice.price;
                    uitpasNumber.regularPrice = null;
                    uitpasNumber.uitpasTariffId = null;
                }
                const numbers = item.uitpasNumbers.map((p) => p.uitpasNumber);
                if (!numbers.every((n) => savedForItem.some((row) => row.uitpasNumber === n))) {
                    unofficialsToBeChecked.push(numbers);
                }
            }
        }
        if (unofficialsToBeChecked.length > 0) {
            const token =
                access_token ??
                (await UitpasTokenRepository.getAccessTokenForWithPlatformFallback(organizationId));
            for (const uitpasNumbers of unofficialsToBeChecked) {
                await checkUitpasNumbers(token, uitpasNumbers);
            }
        }
        return cart;
    }
}
