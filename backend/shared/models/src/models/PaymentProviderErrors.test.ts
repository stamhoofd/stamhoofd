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
    [502, 'plain text', privateText, 'Payconiq request failed'],
    [200, 'invalid JSON', privateText, 'Invalid JSON from Payconiq'],
    [502, 'JSON error details', JSON.stringify({ detail: privateText }), 'Payconiq request failed'],
])(
    'cancel reports a safe message for a Payconiq response with HTTP %s and %s',
    async (status, _, body, message) => {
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

test.each([401, 403, 502])(
    'reports unexpected Payconiq test payment failures without the provider response (HTTP %s)',
    async (status) => {
        reply(status, privateText);
        const report = vi.fn<(boundary: string, error: Error) => void>();
        setExceptionReporter(report);
        const organization = new Organization();
        vi.spyOn(organization, 'getApiHost').mockReturnValue('example.invalid');
        const account = PayconiqAccount.create({ apiKey: 'test-api-key' });

        await expect(PayconiqPayment.createTest(organization, account)).resolves.toBeUndefined();
        if (status === 502) {
            expect(report).toHaveBeenCalledExactlyOnceWith(
                'backend.payconiq.test_payment',
                expect.objectContaining({ message: 'Payconiq request failed', statusCode: 502 }),
            );
        } else {
            expect(report).not.toHaveBeenCalled();
        }
    },
);

test('treats a malformed Payconiq key as a validation failure', async () => {
    const report = vi.fn();
    setExceptionReporter(report);
    const organization = new Organization();
    vi.spyOn(organization, 'getApiHost').mockReturnValue('example.invalid');
    const account = PayconiqAccount.create({ apiKey: 'invalid\nkey' });

    await expect(PayconiqPayment.createTest(organization, account)).resolves.toBeUndefined();
    expect(report).not.toHaveBeenCalled();
});

test('reports Payconiq test request errors without private request details', async () => {
    vi.spyOn(https, 'request').mockImplementation(() => {
        throw new Error(privateText);
    });
    const report = vi.fn<(boundary: string, error: Error) => void>();
    setExceptionReporter(report);
    const organization = new Organization();
    vi.spyOn(organization, 'getApiHost').mockReturnValue('example.invalid');
    const account = PayconiqAccount.create({ apiKey: 'test-api-key' });

    await expect(PayconiqPayment.createTest(organization, account)).resolves.toBeUndefined();
    expect(report).toHaveBeenCalledExactlyOnceWith(
        'backend.payconiq.test_payment',
        expect.objectContaining({ message: 'Payconiq test payment request failed' }),
    );
});
