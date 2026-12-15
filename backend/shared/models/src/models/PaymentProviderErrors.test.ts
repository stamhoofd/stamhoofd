import { setExceptionReporter } from '@stamhoofd/common-errors';
import { PayconiqAccount } from '@stamhoofd/structures';
import type { IncomingMessage, RequestOptions } from 'node:http';
import https from 'node:https';
import { Readable } from 'node:stream';
import { MollieToken } from './MollieToken.js';
import { Organization } from './Organization.js';
import { PayconiqPayment } from './PayconiqPayment.js';

const privateText = 'private-provider-token';

function reply(statusCode: number, body: string) {
    const response = Object.assign(Readable.from([Buffer.from(body)]), {
        statusCode,
        statusMessage: privateText,
    }) as IncomingMessage;
    const request = (_options: RequestOptions, callback: (response: IncomingMessage) => void) => ({
        on: vi.fn(),
        write: vi.fn(),
        end: () => callback(response),
    });
    vi.spyOn(https, 'request').mockImplementation(request as unknown as typeof https.request);
}

afterEach(() => {
    setExceptionReporter(undefined);
    vi.restoreAllMocks();
});

test.each([
    [502, privateText, 'Mollie request failed'],
    [200, privateText, 'Invalid JSON from Mollie'],
])(
    'refresh rejects an unsafe Mollie response with HTTP %s using a safe message',
    async (status, body, message) => {
        reply(status, body);
        const token = new MollieToken();
        token.refreshToken = 'test-refresh-token';
        const remove = vi.spyOn(token, 'delete').mockResolvedValue();

        await expect(token.refresh()).rejects.toMatchObject({ message, statusCode: status });
        expect(remove).not.toHaveBeenCalled();
    },
);

test('refresh deletes a Mollie token on invalid_grant without exposing the response', async () => {
    reply(400, JSON.stringify({ error: 'invalid_grant', error_description: privateText }));
    const token = new MollieToken();
    token.refreshToken = 'test-refresh-token';
    const remove = vi.spyOn(token, 'delete').mockResolvedValue();

    const error: unknown = await token.refresh().catch((error: unknown) => error);

    expect(remove).toHaveBeenCalledOnce();
    expect(error).toBeInstanceOf(Error);
    expect(error).toHaveProperty('message', 'Mollie request failed');
    expect(error).not.toHaveProperty('body');
});

test.each([
    [502, privateText, 'Payconiq request failed'],
    [200, privateText, 'Invalid JSON from Payconiq'],
    [502, JSON.stringify({ detail: privateText }), 'Payconiq request failed'],
])(
    'cancel reports a safe message for an unsafe Payconiq response with HTTP %s',
    async (status, body, message) => {
        reply(status, body);
        const report = vi.fn<(boundary: string, error: Error) => void>();
        setExceptionReporter(report);
        const organization = new Organization();
        organization.privateMeta.payconiqAccounts = [
            PayconiqAccount.create({ apiKey: 'test-api-key' }),
        ];
        const payment = new PayconiqPayment();
        payment.payconiqId = 'test-payment';

        await expect(payment.cancel(organization)).resolves.toBe(false);
        expect(report).toHaveBeenCalledExactlyOnceWith(
            'backend.payconiq.cancel',
            expect.objectContaining({ message }),
        );
    },
);
