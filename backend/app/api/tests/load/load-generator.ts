/**
 * Simulated customers for place-orders.test.ts. Runs in its own process, so the clients don't take
 * CPU time from the API and nock (active in the test process) doesn't intercept the requests.
 *
 * Every customer places an order. When the order is accepted, the test process marks the payment as
 * paid at the mocked Stripe and returns the webhook, which this process signs and sends to the API.
 */
import crypto from 'node:crypto';
import http from 'node:http';

export type LoadGeneratorStart = {
    type: 'start';
    port: number;
    host: string;
    orderPath: string;
    webhookPath: string;
    /** Signs the webhooks, like Stripe does */
    webhookSecret: string;
    /** Order body with `__CUSTOMER__` where the customer number goes */
    orderTemplate: string;
    customers: number;
    concurrency: number;
};

export type LoadGeneratorWebhook = {
    type: 'webhook';
    paymentId: string;
    body: string;
};

export type LoadGeneratorPaid = { type: 'paid'; paymentId: string };

export type LoadGeneratorResult = {
    type: 'result';
    /** Milliseconds since the start of the run */
    placedAt: number[];
    paidAt: number[];
    orderLatencies: number[];
    rejectedLatencies: number[];
    webhookLatencies: number[];
    orderToTicketLatencies: number[];
    allOrdersHandledAt: number;
    allPaidAt: number;
    rejectionCodes: Record<string, number>;
    failures: string[];
    connectRetries: number;
    webhookRetries: number;
};

type HttpResult = { status: number; body: string };

let config: LoadGeneratorStart;
const agent = new http.Agent({ keepAlive: true });
let connectRetries = 0;

/** The stripe-signature header: an HMAC of the timestamp and the body */
function signWebhook(body: string) {
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = crypto
        .createHmac('sha256', config.webhookSecret)
        .update(`${timestamp}.${body}`)
        .digest('hex');
    return `t=${timestamp},v1=${signature}`;
}

function sleep(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function sendRequest(path: string, body: string, headers: Record<string, string>) {
    return new Promise<HttpResult>((resolve, reject) => {
        const request = http.request(
            {
                host: '127.0.0.1',
                port: config.port,
                path,
                method: 'POST',
                agent,
                headers: {
                    'content-type': 'application/json',
                    'content-length': Buffer.byteLength(body).toString(),
                    host: config.host,
                    ...headers,
                },
            },
            (response) => {
                const chunks: Buffer[] = [];
                response.on('data', (chunk: Buffer) => chunks.push(chunk));
                response.on('end', () =>
                    resolve({
                        status: response.statusCode ?? 0,
                        body: Buffer.concat(chunks).toString(),
                    }),
                );
                response.on('error', reject);
            },
        );
        request.on('error', reject);
        request.end(body);
    });
}

/**
 * Retries when the TCP connection could not be opened, like a reverse proxy does: the request never
 * reached the server.
 */
async function post(path: string, body: string, headers: Record<string, string> = {}) {
    for (let attempt = 1; ; attempt++) {
        try {
            return await sendRequest(path, body, headers);
        } catch (e) {
            if ((e as NodeJS.ErrnoException).syscall !== 'connect' || attempt >= 10) {
                throw e;
            }
            connectRetries++;
            await sleep(10 * attempt);
        }
    }
}

const pendingWebhooks = new Map<string, (webhook: LoadGeneratorWebhook) => void>();

function requestWebhook(paymentId: string) {
    return new Promise<LoadGeneratorWebhook>((resolve) => {
        pendingWebhooks.set(paymentId, resolve);
        process.send!({ type: 'paid', paymentId } satisfies LoadGeneratorPaid);
    });
}

async function run() {
    const result: LoadGeneratorResult = {
        type: 'result',
        placedAt: [],
        paidAt: [],
        orderLatencies: [],
        rejectedLatencies: [],
        webhookLatencies: [],
        orderToTicketLatencies: [],
        allOrdersHandledAt: 0,
        allPaidAt: 0,
        rejectionCodes: {},
        failures: [],
        connectRetries: 0,
        webhookRetries: 0,
    };
    const webhooks: Promise<void>[] = [];
    const start = performance.now();

    /**
     * Like Stripe, sends the webhook again when the connection breaks, e.g. when a keep-alive
     * connection is reused at the moment the server closes it.
     */
    async function sendWebhook(webhook: LoadGeneratorWebhook) {
        for (let attempt = 1; ; attempt++) {
            try {
                return await post(config.webhookPath, webhook.body, {
                    'stripe-signature': signWebhook(webhook.body),
                });
            } catch (e) {
                const code = (e as NodeJS.ErrnoException).code;
                if ((code !== 'ECONNRESET' && code !== 'EPIPE') || attempt >= 3) {
                    throw e;
                }
                result.webhookRetries++;
            }
        }
    }

    async function pay(paymentId: string, orderStart: number) {
        const webhook = await requestWebhook(paymentId);
        const webhookStart = performance.now();
        const response = await sendWebhook(webhook);
        const end = performance.now();
        if (response.status !== 200) {
            result.failures.push(`webhook ${response.status}: ${response.body}`);
            return;
        }
        result.webhookLatencies.push(end - webhookStart);
        result.orderToTicketLatencies.push(end - orderStart);
        result.paidAt.push(end - start);
    }

    async function placeOrder(customer: number) {
        const orderStart = performance.now();
        const response = await post(
            config.orderPath,
            config.orderTemplate.replaceAll('__CUSTOMER__', String(customer)),
        );
        const end = performance.now();

        if (response.status !== 200) {
            result.rejectedLatencies.push(end - orderStart);
            const { errors } = JSON.parse(response.body) as { errors?: { code: string }[] };
            const code = errors?.[0]?.code ?? 'unknown';
            result.rejectionCodes[code] = (result.rejectionCodes[code] ?? 0) + 1;
            if (code !== 'product_unavailable') {
                result.failures.push(`order ${response.status}: ${response.body}`);
            }
            return;
        }

        result.orderLatencies.push(end - orderStart);
        result.placedAt.push(end - start);

        const { order } = JSON.parse(response.body) as { order: { payment: { id: string } } };

        // Stripe delivers webhooks independently of the customer's browser
        webhooks.push(
            pay(order.payment.id, orderStart).catch((e: Error) => {
                result.failures.push(`webhook: ${e.message}`);
            }),
        );
    }

    let next = 0;
    async function customerLoop(index: number) {
        // Customers arrive over the first second: a burst of new connections overflows the
        // listen backlog (128 on macOS)
        await sleep((index * 1000) / config.concurrency);
        while (next < config.customers) {
            await placeOrder(next++).catch((e: Error) => {
                result.failures.push(`order: ${e.message}`);
            });
        }
    }

    await Promise.all(Array.from({ length: config.concurrency }, (_, i) => customerLoop(i)));
    result.allOrdersHandledAt = performance.now() - start;
    await Promise.all(webhooks);
    result.allPaidAt = performance.now() - start;
    result.connectRetries = connectRetries;

    agent.destroy();
    process.send!(result, () => process.exit(0));
}

process.on('message', (message: LoadGeneratorStart | LoadGeneratorWebhook) => {
    if (message.type === 'start') {
        config = message;
        run().catch((e) => {
            console.error(e);
            process.exit(1);
        });
        return;
    }
    pendingWebhooks.get(message.paymentId)?.(message);
    pendingWebhooks.delete(message.paymentId);
});
