import { exceptionRequest } from '@stamhoofd/node-application';
import { context } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
    requestLogAttributes,
    withRequestLogAttributes,
} from '@stamhoofd/node-application/request-log';
import { Request } from '@stamhoofd/node-endpoints';
import { OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { TestUtils } from '@stamhoofd/test-utils';
import { Country } from '@stamhoofd/types/Country';
import { Language } from '@stamhoofd/types/Language';
import { Context, ContextInstance } from './Context.js';
import { ContextMiddleware } from '../middleware/ContextMiddleware.js';

describe('Context', () => {
    beforeEach(() => {
        TestUtils.setEnvironment('locales', {
            [Country.Belgium]: [Language.Dutch, Language.French, Language.English],
        });
    });

    test('request errors retain the acting user and organization after middleware unwinds', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({ organization }).create();
        const request = Request.get({ path: '/', host: organization.getApiHost() });
        await exceptionRequest.run({}, async () => {
            await expect(
                ContextMiddleware.wrapRun!(async () => {
                    await Context.setManualOrganizationScope(organization);
                    await Context.insecurelyAuthenticateAs(user);
                    throw new Error('request failed');
                }, request),
            ).rejects.toThrow('request failed');
            expect(exceptionRequest.getStore()?.getIdentity?.()).toMatchObject({
                userId: user.id,
                organizationId: organization.id,
            });
        });
        expect(exceptionRequest.getStore()).toBeUndefined();
    });

    test('adds the acting and impersonated user id to the logs of the request', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({ organization }).create();
        const impersonated = await new UserFactory({ organization }).create();
        const request = Request.get({ path: '/', host: organization.getApiHost() });
        context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
        try {
            await withRequestLogAttributes({ 'http.request.id': 1 }, async () => {
                await ContextMiddleware.wrapRun!(async () => {
                    await Context.setManualOrganizationScope(organization);
                    expect(requestLogAttributes()).toEqual({ 'http.request.id': 1 });
                    await Context.insecurelyAuthenticateAs(user, impersonated);
                }, request);
                expect(requestLogAttributes()).toEqual({
                    'http.request.id': 1,
                    'user.id': user.id,
                    'stamhoofd.impersonated_user.id': impersonated.id,
                });
            });
        } finally {
            context.disable();
        }
    });

    test('i18n uses the user language when the organization scope is set before the user', async () => {
        const organization = await new OrganizationFactory({}).create();
        organization.language = Language.Dutch;
        await organization.save();

        const user = await new UserFactory({ organization }).create();
        user.language = Language.French;
        await user.save();

        await ContextInstance.startForUser(user, organization, async () => {
            expect(Context.i18n.language).toBe(Language.French);
            expect(Context.i18n.country).toBe(organization.address.country);
        });
    });

    test('i18n falls back to the organization language when the user has none', async () => {
        const organization = await new OrganizationFactory({}).create();
        organization.language = Language.French;
        await organization.save();

        const user = await new UserFactory({ organization }).create();

        await ContextInstance.startForUser(user, organization, async () => {
            expect(Context.i18n.language).toBe(Language.French);
        });
    });

    test('i18n prefers the request language over the user language', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({ organization }).create();
        user.language = Language.French;
        await user.save();

        const request = Request.get({
            path: '/',
            host: organization.getApiHost(),
            headers: { 'x-locale': 'en-BE' },
        });
        await ContextInstance.start(request, async () => {
            await Context.setManualOrganizationScope(organization);
            await Context.insecurelyAuthenticateAs(user);
            expect(Context.i18n.language).toBe(Language.English);
        });
    });
});
