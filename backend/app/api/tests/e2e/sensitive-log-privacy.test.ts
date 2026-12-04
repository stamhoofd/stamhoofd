import { inspect } from 'node:util';
import { logs, SeverityNumber } from '@opentelemetry/api';
import { I18n } from '@stamhoofd/backend-i18n';
import { Email, EmailMocker } from '@stamhoofd/email';
import {
    BuckarooPayment,
    EmailVerificationCode,
    Member,
    MollieToken,
    OrganizationFactory,
    Payment,
} from '@stamhoofd/models';
import { Request } from '@stamhoofd/node-endpoints';
import { MemberDetails, Parent, PaymentMethod, PaymentStatus } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import nock from 'nock';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PatchOrganizationMembersEndpoint } from '../../src/endpoints/global/members/PatchOrganizationMembersEndpoint.js';
import { StripeWebookEndpoint } from '../../src/endpoints/global/payments/StripeWebhookEndpoint.js';
import { BuckarooHelper } from '../../src/helpers/BuckarooHelper.js';
import { ContextInstance } from '../../src/helpers/Context.js';
import { StripeHelper } from '../../src/helpers/StripeHelper.js';
import { VerificationCodeService } from '../../src/services/VerificationCodeService.js';
import { testServer } from '../helpers/TestServer.js';

let output: string[];

beforeEach(() => {
    output = [];
    for (const level of ['log', 'warn', 'error'] as const) {
        vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
            output.push(
                args.map((value) => (typeof value === 'string' ? value : inspect(value))).join(' '),
            );
        });
    }
});

afterEach(() => {
    vi.restoreAllMocks();
});

it('rotates Mollie credentials and preserves provider errors without logging either', async () => {
    const organization = await new OrganizationFactory({}).create();
    const token = new MollieToken();
    token.organizationId = organization.id;
    token.accessToken = 'canary-old-access';
    token.refreshToken = 'canary-old-refresh';
    token.expiresOn = new Date(0);
    await token.save();

    const provider = nock('https://api.mollie.com')
        .post('/oauth2/tokens', 'grant_type=refresh_token&refresh_token=canary-old-refresh')
        .reply(
            200,
            {
                access_token: 'canary-new-access',
                refresh_token: 'canary-new-refresh',
            },
            { 'x-probe': 'canary-provider-header' },
        )
        .get('/v2/canary-resource')
        .matchHeader('authorization', 'Bearer canary-new-access')
        .reply(400, { detail: 'canary-provider-body' })
        .get('/v2/canary-resource')
        .reply(503, 'canary-provider-text');

    await token.refresh();
    const [stored] = await MollieToken.where({ organizationId: organization.id });
    expect(stored.accessToken).toBe('canary-new-access');
    expect(stored.refreshToken).toBe('canary-new-refresh');
    await expect(stored.authRequest('GET', '/v2/canary-resource')).rejects.toMatchObject({
        body: { detail: 'canary-provider-body' },
    });
    await expect(stored.authRequest('GET', '/v2/canary-resource')).rejects.toThrow(
        'canary-provider-text',
    );
    provider.done();
    expect(output.join('\n')).toContain('Mollie request failed 400');
    expect(output.join('\n')).not.toContain('canary-');
});

it('still sends Buckaroo payment fields without logging the payload or upstream errors', async () => {
    const helper = new BuckarooHelper('canary-merchant', 'canary-secret', true);
    const payment = new Payment();
    payment.id = '4743e3d6-1690-41d9-aba5-f7e13735ae47';
    payment.method = PaymentMethod.iDEAL;
    payment.price = 73456700;
    const returnUrl = 'https://example.invalid/canary-return';
    const pushUrl = 'https://example.invalid/canary-push';
    const provider = nock('https://testcheckout.buckaroo.nl')
        .matchHeader('authorization', /^hmac canary-merchant:/)
        .post('/json/Transaction', {
            Currency: 'EUR',
            AmountDebit: '7345.67',
            Invoice: 'ID ' + payment.id,
            ClientIP: { Type: 0, Address: '192.0.2.77' },
            Services: { ServiceList: [{ Name: 'ideal', Action: 'Pay', Parameters: [] }] },
            ContinueOnIncomplete: '1',
            Description: 'canary-description',
            PushURL: pushUrl,
            PushURLFailure: pushUrl,
            ReturnURL: returnUrl,
            ReturnURLCancel: returnUrl,
            ReturnURLError: returnUrl,
            ReturnURLReject: returnUrl,
        })
        .reply(200, {
            Key: 'canary-transaction',
            Status: { Code: { Code: 'canary-unknown-status' } },
            RequiredAction: { RedirectURL: returnUrl },
        })
        .post('/json/Transaction')
        .reply(500, { detail: 'canary-provider-error' });
    const save = vi.spyOn(BuckarooPayment.prototype, 'save').mockResolvedValue(true);

    await expect(
        helper.createPayment(payment, '192.0.2.77', 'canary-description', returnUrl, pushUrl),
    ).resolves.toBe(returnUrl);
    expect(payment.status).toBe(PaymentStatus.Pending);
    expect(save.mock.instances[0]).toMatchObject({
        paymentId: payment.id,
        transactionKey: 'canary-transaction',
    });
    await expect(helper.createTest()).resolves.toBe(false);
    provider.done();
    expect(output.join('\n')).toContain('Buckaroo test payment failed');
    expect(output.join('\n')).not.toMatch(/canary-|192\.0\.2\.77|7345\.67/);
});

it('delivers the original SMTP error to the callback and emits only the mail type', async () => {
    TestUtils.setEnvironment('WHITELISTED_EMAIL_DESTINATIONS', ['*']);
    TestUtils.setEnvironment('environment', 'development');
    const emit = vi.fn();
    logs.setGlobalLoggerProvider({ getLogger: () => ({ emit, enabled: () => true }) });
    try {
        const failure = new Error('canary-smtp-error');
        const recipient = 'canary-recipient@example.com';
        const broadcast = EmailMocker.broadcast;
        broadcast.succeedNext();
        broadcast.failNext(failure);

        for (const expected of [null, failure]) {
            const result = await new Promise<unknown>((resolve) => {
                Email.send({
                    from: { email: 'sender@example.com' },
                    to: [{ email: recipient }],
                    subject: 'canary-subject',
                    text: 'canary-content',
                    headers: new Map([['X-Test', 'canary-header']]),
                    retryCount: 2,
                    type: 'broadcast',
                    callback: resolve,
                });
            });
            expect(result).toBe(expected);
        }
        await Email.wait();

        expect(broadcast.sentEmails[0]).toMatchObject({
            to: recipient,
            headers: { 'X-Test': 'canary-header' },
            text: 'canary-content',
        });
        expect(output.join('\n')).toContain('Email sent broadcast');
        expect(output.join('\n')).toContain('Failed to send email');
        expect(output.join('\n')).not.toContain('canary-');
        expect(emit.mock.calls).toEqual([
            [
                {
                    eventName: 'email.delivery.failed',
                    severityNumber: SeverityNumber.ERROR,
                    attributes: { type: 'broadcast' },
                },
            ],
        ]);
    } finally {
        logs.disable();
    }
});

it('logs verification resend outcomes without logging the tokens', async () => {
    const expired = new EmailVerificationCode();
    expired.expiresAt = new Date(0);
    const where = vi
        .spyOn(EmailVerificationCode, 'where')
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([expired]);
    const i18n = new I18n(I18n.defaultLanguage, I18n.defaultCountry);
    await VerificationCodeService.resend(null, 'canary-token-unknown', i18n);
    await VerificationCodeService.resend(null, 'canary-token-expired', i18n);
    expect(where).toHaveBeenCalledTimes(2);
    expect(output.join('\n')).toContain('Verification resend skipped: unknown token');
    expect(output.join('\n')).toContain('Verification resend skipped: expired token');
    expect(output.join('\n')).not.toContain('canary-');
});

it('handles signed Stripe webhooks without logging payloads or unrecognized event types', async () => {
    const secret = 'canary-webhook-secret';
    TestUtils.setEnvironment('STRIPE_SECRET_KEY', 'sk_test_privacy_test');
    TestUtils.setEnvironment('STRIPE_ENDPOINT_SECRET', secret);
    const stripe = StripeHelper.getInstance();
    const endpoint = new StripeWebookEndpoint();

    for (const type of ['charge.updated', 'account.updated', 'canary-event-type']) {
        const request = Request.buildJson('POST', '/stripe/webhooks', undefined, {
            type,
            id: 'canary-webhook-id',
            data: { object: { description: 'canary-payment-description' } },
        });
        request.headers['stripe-signature'] = stripe.webhooks.generateTestHeaderString({
            payload: await request.body,
            secret,
        });
        await testServer.test(endpoint, request);
    }

    expect(output.join('\n')).toContain('Received Stripe webhook charge.updated');
    expect(output.join('\n')).toContain('Unhandled Stripe webhook type');
    expect(output.join('\n')).not.toContain('canary-');
});

it('does not log parent information when access to a duplicate member is denied', async () => {
    function member(email: string) {
        const model = new Member();
        model.details = MemberDetails.create({
            firstName: 'Example',
            lastName: 'Member',
            birthDay: new Date(2015, 0, 1),
            parents: [Parent.create({ email })],
        });
        return model;
    }
    const endpoint = PatchOrganizationMembersEndpoint;
    const duplicate = Object.assign(member('canary-existing-parent@example.com'), {
        users: [],
        registrations: [],
    });
    const submitted = member('canary-submitted-parent@example.com');
    const denied = new Error('Access denied');
    vi.spyOn(endpoint, 'findExistingMember').mockResolvedValue(duplicate);
    const checkAccess = vi.spyOn(endpoint, 'checkCanAccessMember').mockRejectedValue(denied);
    const context = { auth: { hasSomePlatformAccess: () => true } } as unknown as ContextInstance;

    await expect(
        ContextInstance.asyncLocalStorage.run(context, () =>
            endpoint.checkDuplicate(submitted, null, 'put'),
        ),
    ).rejects.toBe(denied);
    expect(checkAccess).toHaveBeenCalledWith(duplicate, null, 'put');
    expect(output.join('\n')).not.toContain('canary-');
});
