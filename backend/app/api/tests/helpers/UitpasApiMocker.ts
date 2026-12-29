import { sleep } from '@stamhoofd/utility';
import nock from 'nock';
import { v4 as uuidv4 } from 'uuid';
import { resetNock } from './resetNock.js';

export type UitpasSocialTariff = {
    status: 'ACTIVE' | 'EXPIRED' | 'NONE';
    endDate?: string;
};

export type UitpasMessage = {
    level: 'INFO' | 'WARN' | 'ERROR';
    text: string;
};

export type UitpasApiResponse = {
    passholderId: string;
    uitpasNumber: string;
    firstName: string;
    points: number;
    postalCode: string;
    socialTariff: UitpasSocialTariff;
    messages?: UitpasMessage[];
};

export class UitpasMocker {
    /**
     * Real test data from uitpas api
     * https://docs.publiq.be/docs/uitpas/test-dataset
     */
    static readonly testData = new Map<string, UitpasApiResponse>([
        [
            '0900000095902',
            {
                passholderId: '6eb040fd-3c60-4049-8170-c61e4e52c009',
                uitpasNumber: '0900000095902',
                firstName: 'Valère',
                points: 8150,
                postalCode: '9000',
                socialTariff: { status: 'NONE' },
            },
        ],
        [
            /**
             * Example of an uitpas that does not end with 1X but is active
             */
            '0900011354829',
            {
                passholderId: '6eb040fd-3c60-4049-8170-c61e4e52c009',
                uitpasNumber: '0900000095902',
                firstName: 'Valère',
                points: 8150,
                postalCode: '9000',
                socialTariff: {
                    status: 'ACTIVE',
                    endDate: '2026-04-30T21:59:59+00:00',
                },
            },
        ],
        [
            '0900011354819',
            {
                passholderId: 'f24d31b4-ffab-4ded-98b6-3ab4a6308d4d',
                uitpasNumber: '0900011354819',
                firstName: 'Bernadette',
                points: 400,
                postalCode: '9340',
                socialTariff: {
                    status: 'ACTIVE',
                    endDate: '2026-04-30T21:59:59+00:00',
                },
            },
        ],
        [
            '0900000031618',
            {
                passholderId: 'd146126c-cc42-4b7f-8431-bb71a04131aa',
                uitpasNumber: '0900000031618',
                firstName: 'Vervallen Pas',
                points: 4,
                postalCode: '9000',
                socialTariff: {
                    status: 'EXPIRED',
                    endDate: '2025-01-28T22:59:59+00:00',
                },
                messages: [
                    {
                        level: 'WARN',
                        text: 'Je sociaal tarief is verlopen. Contacteer je UiTPAS balie',
                    },
                ],
            },
        ],
    ]);

    /**
     * The social tariff is this share of the regular price
     */
    tariffShare = 0.25;

    /** The same for an event, as long as the number isn't known */
    staticTariffShare = 0.2;

    /**
     * The ticket sales that were registered, prices are in euro
     */
    ticketSales: { uitpasNumber: string; regularPrice: string }[] = [];

    canceledTicketSaleIds: string[] = [];

    /**
     * Makes registering and canceling ticket sales fail
     */
    ticketSalesUnavailable = false;

    /**
     * Refuses to register all ticket sales in a request with one of these numbers
     */
    refusedUitpasNumbers: string[] = [];

    /** Refuses every request with more than one ticket sale */
    refuseBatches = false;

    /** Requests to register ticket sales, including refused ones */
    ticketSaleRequests = 0;

    /** Makes registering fail after this amount of requests */
    unavailableAfterRequests = Infinity;

    /** Registers the ticket sales, but fails afterwards. Like a response that comes too late. */
    loseResponses = false;

    /** Makes searching ticket sales fail with this status */
    searchStatus = 200;

    /** What a search returns: the ticket sales that are not canceled */
    registeredTicketSales: {
        id: string;
        creationDate: string;
        /** Missing for some older ticket sales */
        uitpasNumber?: string;
        eventId: string;
        regularPrice: number;
        regularPriceLabel?: string;
        tariff: { id: string; price: number };
    }[] = [];

    /** Makes requesting the tariff of an event fail */
    staticTariffUnavailable = false;

    /**
     * How many times a number can use its social tariff for an event. Like most events, UiTPAS then gives no tariff anymore.
     */
    remaining = 1;

    #getRemaining(uitpasNumber: string | null, eventId: string | null) {
        const used = this.registeredTicketSales.filter(
            (s) => s.uitpasNumber === uitpasNumber && s.eventId === eventId,
        );
        return this.remaining - used.length;
    }

    #forceFailure = false;
    #requestTimeoutInMs = 0;

    reset() {
        this.ticketSales = [];
        this.canceledTicketSaleIds = [];
        this.ticketSalesUnavailable = false;
        this.refusedUitpasNumbers = [];
        this.refuseBatches = false;
        this.ticketSaleRequests = 0;
        this.unavailableAfterRequests = Infinity;
        this.staticTariffUnavailable = false;
        this.loseResponses = false;
        this.searchStatus = 200;
        this.registeredTicketSales = [];
        this.remaining = 1;
        this.tariffShare = 0.25;
        this.staticTariffShare = 0.2;
        this.#forceFailure = false;
        this.#requestTimeoutInMs = 0;
    }

    forceFailure() {
        this.#forceFailure = true;
    }

    setRequestTimeout(ms: number) {
        this.#requestTimeoutInMs = ms;
    }

    start() {
        if (
            !STAMHOOFD.UITPAS_API_CLIENT_ID ||
            !STAMHOOFD.UITPAS_API_CLIENT_SECRET?.startsWith('sk_test_')
        ) {
            throw new Error(
                'Invalid UITPAS_API_CLIENT_SECRET. Even in test mode it should start with sk_test_',
            );
        }

        // mock access-token
        nock('https://account-test.uitid.be')
            .persist()
            .post('/realms/uitid/protocol/openid-connect/token')
            .reply(200, {
                access_token: 'fake-access-token',
                token_type: 'Bearer',
                expires_in: 86400,
            });

        // mock get passes
        nock('https://api-test.uitpas.be')
            .persist()
            .get(/\/passes\/(\d+)/)
            .reply(async (uri: string) => {
                const matchArray = uri.match(/\/passes\/(\d+)/);

                if (this.#requestTimeoutInMs) {
                    await sleep(this.#requestTimeoutInMs);
                }

                if (!matchArray) {
                    return [500];
                }

                if (this.#forceFailure) {
                    return [503];
                }

                const uitpasNumber = matchArray[1];
                const result = UitpasMocker.testData.get(uitpasNumber);
                if (!result) {
                    return [
                        404,
                        {
                            type: 'https://api.publiq.be/probs/uitpas/pass-not-found',
                            title: 'Pass not found',
                            status: 404,
                            detail: '0900000031617',
                            endUserMessage: {
                                nl: 'Het UiTPAS-nummer dat je invulde konden we niet terugvinden. Kijk je het nummer even na?',
                            },
                        },
                    ];
                }

                return [200, result];
            });

        // mock tariff of an event for an UiTPAS number
        nock('https://api-test.uitpas.be')
            .persist()
            .get('/tariffs')
            .query(true)
            .reply((uri: string) => {
                const { searchParams } = new URL(uri, 'https://api-test.uitpas.be');
                const price = Number(searchParams.get('regularPrice')) * this.tariffShare;
                const remaining = this.#getRemaining(
                    searchParams.get('uitpasNumber'),
                    searchParams.get('eventId'),
                );
                if (remaining <= 0) {
                    return [
                        200,
                        {
                            available: [],
                            endUserMessage: { nl: 'Je hebt dit ticket al eerder gekocht.' },
                        },
                    ];
                }
                return [200, { available: [{ id: 'social-tariff', price, remaining }] }];
            });

        // mock the social tariff of an event, without a number
        nock('https://api-test.uitpas.be')
            .persist()
            .get('/tariffs/static')
            .query(true)
            .reply((uri: string) => {
                if (this.staticTariffUnavailable) {
                    return [503];
                }
                const { searchParams } = new URL(uri, 'https://api-test.uitpas.be');
                const price = Number(searchParams.get('regularPrice')) * this.staticTariffShare;
                return [200, { available: [{ price }] }];
            });

        // mock canceling ticket sales
        nock('https://api-test.uitpas.be')
            .persist()
            .delete(/\/ticket-sales\//)
            .reply((uri) => {
                if (this.ticketSalesUnavailable) {
                    return [503];
                }
                const id = uri.split('/').pop()!;
                this.canceledTicketSaleIds.push(id);
                this.registeredTicketSales = this.registeredTicketSales.filter((s) => s.id !== id);
                return [204];
            });

        // mock searching ticket sales
        nock('https://api-test.uitpas.be')
            .persist()
            .get('/ticket-sales')
            .query(true)
            .reply((uri) => {
                if (this.searchStatus !== 200) {
                    return [this.searchStatus];
                }
                const { searchParams } = new URL(uri, 'https://api-test.uitpas.be');
                const start = Number(searchParams.get('start'));
                const found = this.registeredTicketSales.filter(
                    (s) => s.eventId === searchParams.get('eventId'),
                );
                return [
                    200,
                    {
                        totalItems: found.length,
                        member: found.slice(start, start + Number(searchParams.get('limit'))),
                    },
                ];
            });

        // mock registering ticket sales
        nock('https://api-test.uitpas.be')
            .persist()
            .post('/ticket-sales')
            .reply((_uri, body) => {
                const sales = body as {
                    uitpasNumber: string;
                    regularPrice: string;
                    regularPriceLabel: string;
                    eventId: string;
                    tariff: { id: string };
                }[];
                this.ticketSaleRequests++;
                if (
                    this.ticketSalesUnavailable ||
                    this.ticketSaleRequests > this.unavailableAfterRequests
                ) {
                    return [503];
                }
                if (
                    (this.refuseBatches && sales.length > 1) ||
                    sales.some(
                        (sale) =>
                            this.refusedUitpasNumbers.includes(sale.uitpasNumber) ||
                            this.#getRemaining(sale.uitpasNumber, sale.eventId) <= 0,
                    )
                ) {
                    return [
                        400,
                        {
                            type: 'https://api.publiq.be/probs/uitpas/tariff-not-available',
                            title: 'Tariff not available',
                            endUserMessage: { nl: 'Dit kansentarief is al gebruikt.' },
                        },
                    ];
                }
                this.ticketSales.push(
                    ...sales.map(({ uitpasNumber, regularPrice }) => ({
                        uitpasNumber,
                        regularPrice,
                    })),
                );
                const registered = sales.map((sale) => ({
                    id: `sale-${uuidv4()}`,
                    creationDate: new Date().toISOString(),
                    uitpasNumber: sale.uitpasNumber,
                    eventId: sale.eventId,
                    regularPrice: Number(sale.regularPrice),
                    regularPriceLabel: sale.regularPriceLabel,
                    tariff: {
                        id: sale.tariff.id,
                        price: Number(sale.regularPrice) * this.tariffShare,
                    },
                }));
                this.registeredTicketSales.push(...registered);
                return this.loseResponses ? [504] : [200, registered];
            });
    }

    stop() {
        this.reset();
        resetNock();
    }
}
