import { fork } from 'node:child_process';
import { Session } from 'node:inspector/promises';
import fs from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

import { CORSMiddleware, LogMiddleware, VersionMiddleware } from '@stamhoofd/backend-middleware';
import { Database, DatabaseInstance } from '@stamhoofd/node-database';
import { Router, RouterServer } from '@stamhoofd/node-endpoints';
import type { Organization } from '@stamhoofd/models';
import { Email, EmailMocker } from '@stamhoofd/email';
import {
    EmailTemplateFactory,
    OrganizationFactory,
    Webshop,
    WebshopFactory,
} from '@stamhoofd/models';
import { QueueHandler } from '@stamhoofd/queues';
import {
    Cart,
    CartItem,
    Customer,
    EmailTemplateType,
    OrderData,
    PaymentConfiguration,
    PaymentMethod,
    PaymentStatus,
    PrivatePaymentConfiguration,
    Product,
    ProductPrice,
    ProductType,
    Version,
    WebshopMetaData,
    WebshopPrivateMetaData,
    WebshopTicketType,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';

import { StripeWebookEndpoint } from '../../src/endpoints/global/payments/StripeWebhookEndpoint.js';
import { PlaceOrderEndpoint } from '../../src/endpoints/organization/webshops/PlaceOrderEndpoint.js';
import { ContextMiddleware } from '../../src/middleware/ContextMiddleware.js';
import { HumanErrorMessageMiddleware } from '../../src/middleware/HumanErrorMessageMiddleware.js';
import { TenantScopeMiddleware } from '../../src/middleware/TenantScopeMiddleware.js';
import { FileSignService } from '../../src/services/FileSignService.js';
import type { PaymentIntent } from '../helpers/StripeMocker.js';
import { StripeMocker } from '../helpers/StripeMocker.js';
import { initMembershipOrganization } from '../init/initMembershipOrganization.js';
import type {
    LoadGeneratorPaid,
    LoadGeneratorResult,
    LoadGeneratorStart,
    LoadGeneratorWebhook,
} from './load-generator.js';

/**
 * Load test for a ticket sale: more customers than there are tickets try to buy one at the same
 * time, pay with Bancontact via Stripe, and receive their ticket once Stripe sends the webhook.
 *
 * The customers run in a separate process (load-generator.ts) and send real HTTP requests to a
 * RouterServer with the same middleware as boot.ts. Stripe is mocked with a fixed latency per API
 * call. Opt-in, because it runs for minutes:
 *
 * STAMHOOFD_LOAD_TEST=1 pnpm stam test api place-orders
 *
 * Optional: LOAD_TEST_TICKETS, LOAD_TEST_CUSTOMERS, LOAD_TEST_CONCURRENCY,
 * LOAD_TEST_STRIPE_LATENCY (ms), LOAD_TEST_DB_CONNECTIONS, LOAD_TEST_REPORT (path of the JSON
 * report) and LOAD_TEST_CPU_PROFILE (path of a .cpuprofile of the API process).
 */
const enabled = process.env.STAMHOOFD_LOAD_TEST === '1';

const TICKETS = parseInt(process.env.LOAD_TEST_TICKETS ?? '10000');
const CUSTOMERS = parseInt(process.env.LOAD_TEST_CUSTOMERS ?? String(Math.ceil(TICKETS * 1.2)));
const CONCURRENCY = parseInt(process.env.LOAD_TEST_CONCURRENCY ?? '500');
const STRIPE_LATENCY = parseInt(process.env.LOAD_TEST_STRIPE_LATENCY ?? '300');
// Same as the production API servers
const DB_CONNECTIONS = parseInt(process.env.LOAD_TEST_DB_CONNECTIONS ?? '100');
// Writes a .cpuprofile of the API process during the run when set
const CPU_PROFILE_PATH = process.env.LOAD_TEST_CPU_PROFILE;
const REPORT_PATH =
    process.env.LOAD_TEST_REPORT ?? path.join(os.tmpdir(), 'stamhoofd-load-test-report.json');

function summarize(durations: number[]) {
    const sorted = [...durations].sort((a, b) => a - b);
    const percentile = (p: number) =>
        Math.round(sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0);
    return {
        count: sorted.length,
        min: percentile(0),
        p50: percentile(50),
        p90: percentile(90),
        p95: percentile(95),
        p99: percentile(99),
        max: percentile(100),
    };
}

/** Counts per second since the start of the run */
function perSecond(times: number[]) {
    const buckets: number[] = [];
    for (const t of times) {
        const second = Math.floor(t / 1000);
        while (buckets.length <= second) {
            buckets.push(0);
        }
        buckets[second]++;
    }
    return buckets;
}

/**
 * Time spent waiting for and running inside each queue, grouped by the queue name up to the first
 * slash. Queues that run one item at a time limit the throughput to 1000 / runMs per second.
 */
function measureQueues() {
    const stats = new Map<string, { count: number; waitMs: number; runMs: number }>();

    // Not with vi.spyOn: a spy keeps the arguments and result of every call in memory
    const schedule = QueueHandler.schedule;
    QueueHandler.schedule = (queue, handler, parallel) => {
        const scheduledAt = performance.now();
        return schedule.call(
            QueueHandler,
            queue,
            async (options) => {
                const startedAt = performance.now();
                try {
                    return await handler(options);
                } finally {
                    // Without the id, e.g. balance-item-update/order
                    const name = queue.replace(/\/[^/]*$/, '');
                    const stat = stats.get(name) ?? { count: 0, waitMs: 0, runMs: 0 };
                    stat.count++;
                    stat.waitMs += startedAt - scheduledAt;
                    stat.runMs += performance.now() - startedAt;
                    stats.set(name, stat);
                }
            },
            parallel,
        );
    };
    TestUtils.scheduleAfterThisTest(() => {
        QueueHandler.schedule = schedule;
    });

    return () =>
        Object.fromEntries(
            [...stats].map(([name, stat]) => [
                name,
                {
                    count: stat.count,
                    averageWaitMs: Math.round(stat.waitMs / stat.count),
                    averageRunMs: Math.round((stat.runMs / stat.count) * 10) / 10,
                },
            ]),
        );
}

/**
 * Number of queries per ticket, grouped by the start of the query.
 */
function measureQueries() {
    const counts = new Map<string, number>();
    const prototype = DatabaseInstance.prototype as unknown as Record<
        string,
        (this: DatabaseInstance, ...args: unknown[]) => unknown
    >;
    for (const method of ['select', 'insert', 'update', 'delete']) {
        const original = prototype[method];
        prototype[method] = function (...args) {
            const query = String(args[0]).slice(0, 120).replace(/\s+/g, ' ').trim().slice(0, 100);
            counts.set(query, (counts.get(query) ?? 0) + 1);
            return original.apply(this, args);
        };
        TestUtils.scheduleAfterThisTest(() => {
            prototype[method] = original;
        });
    }

    return (tickets: number) => {
        const perTicket = (count: number) => Math.round((count / Math.max(1, tickets)) * 100) / 100;
        return {
            total: perTicket([...counts.values()].reduce((total, count) => total + count, 0)),
            queries: Object.fromEntries(
                [...counts]
                    .sort((a, b) => b[1] - a[1])
                    .map(([query, count]) => [query, perTicket(count)]),
            ),
        };
    };
}

/**
 * Counts the sent emails without keeping them in memory, like a mail server would. The mocker keeps
 * every email, which makes garbage collection slower and slower during a long run.
 */
function countSentEmails() {
    let count = 0;
    const drain = () => {
        count += EmailMocker.transactional.sentEmails.length;
        EmailMocker.transactional.sentEmails = [];
    };
    const interval = setInterval(drain, 1000);

    return async () => {
        await Email.wait();
        clearInterval(interval);
        drain();
        return count;
    };
}

async function selectOne(query: string, params: unknown[]) {
    const [rows] = await Database.select(query, params);
    return rows[0][''] as Record<string, number>;
}

describe.runIf(enabled)('Load.PlaceOrders', () => {
    const stackTraceLimit = Error.stackTraceLimit;
    let routerServer: RouterServer;
    let organization: Organization;
    let webshop: Webshop;
    let ticket: Product;
    const stripeMocker = new StripeMocker();

    beforeAll(async () => {
        stripeMocker.start({ latencyMs: STRIPE_LATENCY });
        await Database.reload({ connectionLimit: DB_CONNECTIONS });

        // Same as boot.ts in production. The test setup uses 100, which makes every captured stack
        // twice as expensive
        Error.stackTraceLimit = 50;

        // Required to calculate the VAT on service fees
        await initMembershipOrganization();

        // Like the default template of the platform: every customer receives the tickets by email
        await new EmailTemplateFactory({ type: EmailTemplateType.TicketsConfirmation }).create();

        organization = await new OrganizationFactory({}).create();
        const stripeAccount = await stripeMocker.createStripeAccount(organization.id);

        ticket = Product.create({
            name: 'Ticket',
            type: ProductType.Ticket,
            stock: TICKETS,
            prices: [ProductPrice.create({ price: 15_0000 })],
        });

        const paymentConfiguration = PaymentConfiguration.patch({});
        paymentConfiguration.paymentMethods.addPut(PaymentMethod.Bancontact);

        webshop = await new WebshopFactory({
            organizationId: organization.id,
            name: 'Load test',
            meta: WebshopMetaData.patch({
                paymentConfiguration,
                ticketType: WebshopTicketType.Tickets,
            }),
            privateMeta: WebshopPrivateMetaData.patch({
                paymentConfiguration: PrivatePaymentConfiguration.patch({
                    stripeAccountId: stripeAccount.id,
                }),
            }),
            products: [ticket],
        }).create();

        // Same middleware, in the same order, as boot.ts
        const router = new Router();
        router.endpoints.push(new PlaceOrderEndpoint(), new StripeWebookEndpoint());
        routerServer = new RouterServer(router);
        routerServer.verbose = false;
        routerServer.addRequestMiddleware(LogMiddleware);
        routerServer.addResponseMiddleware(LogMiddleware);
        routerServer.addResponseMiddleware(FileSignService);
        routerServer.addRequestMiddleware(FileSignService);
        routerServer.addRequestMiddleware(HumanErrorMessageMiddleware);
        routerServer.addRequestMiddleware(ContextMiddleware);
        routerServer.addRequestMiddleware(TenantScopeMiddleware);
        const versionMiddleware = new VersionMiddleware({
            latestVersions: {
                android: STAMHOOFD.LATEST_ANDROID_VERSION,
                ios: STAMHOOFD.LATEST_IOS_VERSION,
                web: Version,
            },
            minimumVersion: 331,
        });
        routerServer.addRequestMiddleware(versionMiddleware);
        routerServer.addResponseMiddleware(versionMiddleware);
        routerServer.addResponseMiddleware(CORSMiddleware);

        routerServer.listen(0);
        await new Promise((resolve) => routerServer.server!.once('listening', resolve));
    });

    afterAll(async () => {
        routerServer.server?.closeAllConnections();
        await routerServer?.close();
        stripeMocker.stop();
        await Database.reload();
        Error.stackTraceLimit = stackTraceLimit;
    });

    test(
        `${CUSTOMERS} customers buy ${TICKETS} tickets`,
        async () => {
            const orderTemplate = JSON.stringify(
                OrderData.create({
                    paymentMethod: PaymentMethod.Bancontact,
                    cart: Cart.create({
                        items: [
                            CartItem.create({
                                product: ticket,
                                productPrice: ticket.prices[0],
                                amount: 1,
                            }),
                        ],
                    }),
                    customer: Customer.create({
                        firstName: 'Klant',
                        lastName: 'Nummer __CUSTOMER__',
                        email: 'klant__CUSTOMER__@example.com',
                    }),
                }).encode({ version: Version }),
            );

            // The mocker keeps the intents in creation order: index them by payment id
            const intents = new Map<string, PaymentIntent>();
            let indexed = 0;
            function getIntent(paymentId: string) {
                for (; indexed < stripeMocker.paymentIntents.length; indexed++) {
                    const intent = stripeMocker.paymentIntents[indexed];
                    intents.set(new URL(intent.return_url!).searchParams.get('id')!, intent);
                }
                const intent = intents.get(paymentId);
                if (!intent) {
                    throw new Error('No payment intent for payment ' + paymentId);
                }
                return intent;
            }

            const queueStats = measureQueues();
            const queryStats = measureQueries();
            const sentEmails = countSentEmails();
            const profiler = new Session();
            if (CPU_PROFILE_PATH) {
                profiler.connect();
                await profiler.post('Profiler.enable');
                await profiler.post('Profiler.start');
            }
            const eventLoopStart = performance.eventLoopUtilization();
            const cpuStart = process.cpuUsage();
            const runStart = performance.now();

            const generator = fork(path.join(import.meta.dirname, 'load-generator.ts'), {
                execArgv: ['--no-warnings'],
                stdio: 'inherit',
            });
            // Also when the test fails or times out
            TestUtils.scheduleAfterThisTest(() => {
                generator.kill();
            });

            const result = await new Promise<LoadGeneratorResult>((resolve, reject) => {
                generator.on('message', (message: LoadGeneratorPaid | LoadGeneratorResult) => {
                    if (message.type === 'result') {
                        resolve(message);
                        return;
                    }
                    try {
                        // The customer paid at Stripe: Stripe sends the webhook
                        const body = JSON.stringify(
                            stripeMocker.markIntentSucceeded(getIntent(message.paymentId)),
                        );
                        generator.send({
                            type: 'webhook',
                            paymentId: message.paymentId,
                            body,
                        } satisfies LoadGeneratorWebhook);
                    } catch (e) {
                        reject(e as Error);
                    }
                });
                generator.on('exit', (code) =>
                    reject(new Error('Load generator exited with code ' + code)),
                );
                generator.send({
                    type: 'start',
                    port: (routerServer.server!.address() as AddressInfo).port,
                    host: organization.getApiHost(),
                    orderPath: `/v${Version}/webshop/${webshop.id}/order`,
                    webhookPath: `/v${Version}/stripe/webhooks`,
                    webhookSecret: STAMHOOFD.STRIPE_ENDPOINT_SECRET!,
                    orderTemplate,
                    customers: CUSTOMERS,
                    concurrency: CONCURRENCY,
                } satisfies LoadGeneratorStart);
            });

            // A webhook that timed out is still processed (Stripe would retry it)
            await QueueHandler.awaitAll();
            const allProcessedAt = performance.now() - runStart;
            const emailsSent = await sentEmails();
            const allEmailsSentAt = performance.now() - runStart;
            const queriesPerTicket = queryStats(TICKETS);
            const eventLoop = performance.eventLoopUtilization(eventLoopStart);
            const cpu = process.cpuUsage(cpuStart);
            if (CPU_PROFILE_PATH) {
                const { profile } = await profiler.post('Profiler.stop');
                await fs.writeFile(CPU_PROFILE_PATH, JSON.stringify(profile));
                profiler.disconnect();
            }
            const soldOutAt = result.placedAt.length >= TICKETS ? result.placedAt[TICKETS - 1] : 0;

            const orders = await selectOne(
                'SELECT count(*) as count, count(distinct number) as numbers, min(number) as first, max(number) as last FROM webshop_orders WHERE webshopId = ?',
                [webshop.id],
            );
            const tickets = await selectOne(
                'SELECT count(*) as count, count(distinct secret) as secrets FROM webshop_tickets WHERE webshopId = ?',
                [webshop.id],
            );
            const payments = await selectOne(
                'SELECT count(*) as count FROM payments WHERE organizationId = ? AND status = ?',
                [organization.id, PaymentStatus.Succeeded],
            );
            const usedStock = (await Webshop.getByID(webshop.id))!.products[0].usedStock;

            const failureTypes: Record<string, number> = {};
            for (const failure of result.failures) {
                const type = failure.replace(/[0-9a-f-]{36}|:\d+/g, '').slice(0, 80);
                failureTypes[type] = (failureTypes[type] ?? 0) + 1;
            }

            await fs.writeFile(
                REPORT_PATH,
                JSON.stringify(
                    {
                        configuration: {
                            tickets: TICKETS,
                            customers: CUSTOMERS,
                            concurrency: CONCURRENCY,
                            stripeLatencyMs: STRIPE_LATENCY,
                            databaseConnections: DB_CONNECTIONS,
                            paymentMethod:
                                'Bancontact via Stripe (2 API calls to create, 1 to verify)',
                            cpu: os.cpus()[0]?.model,
                            cores: os.cpus().length,
                            node: process.version,
                        },
                        results: {
                            soldOutAfterMs: Math.round(soldOutAt),
                            allOrdersHandledAfterMs: Math.round(result.allOrdersHandledAt),
                            allWebhooksAnsweredAfterMs: Math.round(result.allPaidAt),
                            allTicketsCreatedAfterMs: Math.round(allProcessedAt),
                            allEmailsSentAfterMs: Math.round(allEmailsSentAt),
                            emailsSent,
                            placedOrdersPerSecond: Math.round(
                                result.placedAt.length /
                                    ((soldOutAt || result.allOrdersHandledAt) / 1000),
                            ),
                            ticketsPerSecond: Math.round(tickets.count / (allProcessedAt / 1000)),
                            rejections: result.rejectionCodes,
                            failures: result.failures.length,
                            failureTypes,
                            connectRetries: result.connectRetries,
                            webhookRetries: result.webhookRetries,
                            apiEventLoopUtilization: Math.round(eventLoop.utilization * 100) / 100,
                            // CPU time of the API process (all threads): not affected by other programs on the machine
                            apiCpuMsPerTicket:
                                Math.round(
                                    ((cpu.user + cpu.system) / 1000 / Math.max(1, tickets.count)) *
                                        10,
                                ) / 10,
                            // Main thread time of the API process: one process can handle at most 1000 / this tickets per second
                            apiBusyMsPerTicket:
                                Math.round((eventLoop.active / Math.max(1, tickets.count)) * 10) /
                                10,
                        },
                        latencyMs: {
                            placeOrder: summarize(result.orderLatencies),
                            rejectedOrder: summarize(result.rejectedLatencies),
                            webhook: summarize(result.webhookLatencies),
                            orderToTicket: summarize(result.orderToTicketLatencies),
                        },
                        queues: queueStats(),
                        queriesPerTicket,
                        timeline: {
                            placedPerSecond: perSecond(result.placedAt),
                            paidPerSecond: perSecond(result.paidAt),
                        },
                        database: { orders, tickets, payments, usedStock },
                        failures: result.failures.slice(0, 20),
                    },
                    null,
                    2,
                ),
            );

            expect(result.failures).toEqual([]);
            expect(result.orderLatencies).toHaveLength(TICKETS);
            expect(result.rejectionCodes).toEqual(
                CUSTOMERS > TICKETS ? { product_unavailable: CUSTOMERS - TICKETS } : {},
            );
            expect(result.paidAt).toHaveLength(TICKETS);

            // No overselling, and every paid order has one ticket and a unique number
            expect(usedStock).toBe(TICKETS);
            expect(orders).toEqual({ count: TICKETS, numbers: TICKETS, first: 1, last: TICKETS });
            expect(tickets).toEqual({ count: TICKETS, secrets: TICKETS });
            expect(payments.count).toBe(TICKETS);
            expect(emailsSent).toBe(TICKETS);
        },
        30 * 60 * 1000,
    );
});
