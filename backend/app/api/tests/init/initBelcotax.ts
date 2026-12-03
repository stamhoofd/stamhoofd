import type { Endpoint } from '@stamhoofd/node-endpoints';
import { Request } from '@stamhoofd/node-endpoints';
import type { Token } from '@stamhoofd/models';
import { BelcotaxConnection, OrganizationFactory, Platform } from '@stamhoofd/models';
import { Address, Company, Version } from '@stamhoofd/structures';
import type { BelcotaxConnectResponse } from '@stamhoofd/structures/belcotax/BelcotaxConnectRequest.js';
import type { BelcotaxConnection as BelcotaxConnectionStruct } from '@stamhoofd/structures/belcotax/BelcotaxConnection.js';
import { BelcotaxFeatureFlag } from '@stamhoofd/structures/belcotax/BelcotaxConnection.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { Country } from '@stamhoofd/types/Country';
import { BelcotaxCallbackEndpoint } from '../../src/endpoints/global/belcotax/BelcotaxCallbackEndpoint.js';
import { BelcotaxStartEndpoint } from '../../src/endpoints/global/belcotax/BelcotaxStartEndpoint.js';
import { BelcotaxCompleteConnectEndpoint } from '../../src/endpoints/organization/dashboard/belcotax/BelcotaxCompleteConnectEndpoint.js';
import { BelcotaxConnectEndpoint } from '../../src/endpoints/organization/dashboard/belcotax/BelcotaxConnectEndpoint.js';
import { BelcotaxSubmissionService } from '../../src/services/belcotax/BelcotaxSubmissionService.js';
import { BelcotaxFodDecision, BelcotaxFodMocker } from '../helpers/BelcotaxFodMocker.js';
import { testServer } from '../helpers/TestServer.js';
import { initAdmin } from './initAdmin.js';
import { initPlatformAdmin } from './initPlatformAdmin.js';

export const belcotaxCompanyNumber = '0662348959';

export const belcotaxLocalIssuer = 'https://sso.belcotax.test/dex/realms/belcotax';

/**
 * FOD's acceptance environment by default; `local` is the Keycloak realm of `stam`
 */
export function initBelcotaxApi(
    environment: 'local' | 'acceptance' = 'acceptance',
): BelcotaxFodMocker {
    if (environment === 'acceptance') {
        TestUtils.setEnvironment('BELCOTAX_CLIENT_ID', 'stamhoofd-test');
        TestUtils.setEnvironment('BELCOTAX_ISSUER', undefined);
    } else {
        TestUtils.setEnvironment('BELCOTAX_CLIENT_ID', undefined);
        TestUtils.setEnvironment('BELCOTAX_ISSUER', belcotaxLocalIssuer);
    }
    const mocker = new BelcotaxFodMocker(environment);
    mocker.start();

    // Tests poll themselves, instead of timers that outlive the test
    const followUpDelays = BelcotaxSubmissionService.followUpDelays;
    BelcotaxSubmissionService.followUpDelays = [];

    TestUtils.scheduleAfterThisTest(() => {
        mocker.stop();
        BelcotaxSubmissionService.followUpDelays = followUpDelays;
    });

    return mocker;
}

export async function belcotaxRequest<T>(
    endpoint: Endpoint<any, any, any, any>,
    method: 'GET' | 'POST',
    path: string,
    host: string,
    token: Token,
    body?: unknown,
): Promise<{ body: T }> {
    const request = Request.buildJson(method, `/v${Version}${path}`, host, body);
    request.headers.authorization = 'Bearer ' + token.accessToken;
    return (await testServer.test(endpoint, request)) as unknown as { body: T };
}

/**
 * Organization with the feature flag, a company with a KBO number, one without and a full access admin
 */
export async function initBelcotaxOrganization({ featureFlag = true } = {}) {
    const address = Address.create({
        street: 'Kerkstraat',
        number: '1',
        postalCode: '9000',
        city: 'Gent',
        country: Country.Belgium,
    });
    const company = Company.create({
        name: 'Jeugdhuis De Kelder vzw',
        companyNumber: '0662.348.959',
        address,
    });
    const withoutNumber = Company.create({ name: 'Chiro Sint-Jan', address });

    const organization = await new OrganizationFactory({}).create();
    organization.meta.companies = [company, withoutNumber];
    if (featureFlag) {
        organization.privateMeta.featureFlags = [BelcotaxFeatureFlag];
    }
    await organization.save();

    const { admin, adminToken } = await initAdmin({ organization });
    return {
        organization,
        admin,
        token: adminToken,
        host: organization.getApiHost(),
        company,
        withoutNumber,
    };
}

/**
 * The platform with the feature flag, a platform administrator and no connections. The platform
 * is shared by all tests, so its connections are removed again after the test.
 */
export async function initBelcotaxPlatform() {
    await BelcotaxConnection.delete().where('organizationId', null).delete();
    const platform = await Platform.getForEditing();
    platform.config.featureFlags = [...platform.config.featureFlags, BelcotaxFeatureFlag];
    await platform.save();

    TestUtils.scheduleAfterThisTest(async () => {
        const editing = await Platform.getForEditing();
        editing.config.featureFlags = editing.config.featureFlags.filter(
            (f) => f !== BelcotaxFeatureFlag,
        );
        await editing.save();
        await BelcotaxConnection.delete().where('organizationId', null).delete();
    });

    const { admin, adminToken } = await initPlatformAdmin();
    return { admin, token: adminToken, host: STAMHOOFD.domains.api };
}

export function belcotaxRedirectUri(path = '/beheerders/instellingen/belcotax') {
    return 'https://' + STAMHOOFD.domains.dashboard + path;
}

/**
 * The cookies of one browser, by name. Tests that pass none all use the same browser.
 */
export type BelcotaxBrowser = Map<string, string>;
const defaultBrowser: BelcotaxBrowser = new Map();

async function openInBrowser(
    endpoint: Endpoint<any, any, any, any>,
    url: string,
    query: Record<string, string>,
    browser: BelcotaxBrowser,
) {
    const request = new Request({
        method: 'GET',
        url,
        host: STAMHOOFD.domains.api,
        query,
        headers: { cookie: [...browser].map(([name, value]) => `${name}=${value}`).join('; ') },
    });
    const response = await testServer.test(endpoint, request);
    expect(response.status).toBe(302);
    for (const cookie of (response.headers['set-cookie'] ?? []) as string[]) {
        const [name, value] = cookie.split(';')[0].split('=');
        browser.set(name, value);
    }
    return { location: new URL(response.headers['location'] as string), response };
}

/**
 * The link that the dashboard gets to send the browser to FOD. `company` is the id of a company of
 * the organization, or a KBO number for the platform
 */
export async function requestBelcotaxStartUrl(
    context: { host: string; token: Token },
    company: string | { companyNumber: string },
) {
    const response = await belcotaxRequest<BelcotaxConnectResponse>(
        new BelcotaxConnectEndpoint(),
        'POST',
        '/belcotax/connect',
        context.host,
        context.token,
        {
            companyId: typeof company === 'string' ? company : null,
            companyNumber: typeof company === 'string' ? null : company.companyNumber,
            redirectUri: belcotaxRedirectUri(),
            spaState: 'spa-state-1234567890',
        },
    );
    return new URL(response.body.startUrl);
}

/**
 * Opens the link in a browser and returns where it is redirected to
 */
export async function openBelcotaxStartUrl(startUrl: URL, browser = defaultBrowser) {
    return await openInBrowser(
        new BelcotaxStartEndpoint(),
        startUrl.pathname,
        Object.fromEntries(startUrl.searchParams),
        browser,
    );
}

/**
 * Starts a login in the browser and returns the URL of FOD it was sent to
 */
export async function startBelcotaxConnect(
    context: { host: string; token: Token },
    company: string | { companyNumber: string },
    browser = defaultBrowser,
) {
    const startUrl = await requestBelcotaxStartUrl(context, company);
    return (await openBelcotaxStartUrl(startUrl, browser)).location.href;
}

/**
 * Sends the browser back to our callback and returns where it is redirected to
 */
export async function callBelcotaxCallback(
    query: Record<string, string>,
    { url = '/oauth/belcotax', browser = defaultBrowser } = {},
) {
    return (await openInBrowser(new BelcotaxCallbackEndpoint(), url, query, browser)).location;
}

/**
 * What the dashboard does with the URL the callback redirected to
 */
export async function completeBelcotaxConnect(
    context: { host: string; token: Token },
    location: URL,
) {
    const response = await belcotaxRequest<BelcotaxConnectionStruct>(
        new BelcotaxCompleteConnectEndpoint(),
        'POST',
        '/belcotax/connect/complete',
        context.host,
        context.token,
        { completionKey: location.searchParams.get('belcotax_key') ?? '' },
    );
    return response.body;
}

/**
 * Connects the company through the whole flow, approved by a legal representative
 */
export async function connectBelcotax(
    mocker: BelcotaxFodMocker,
    context: { host: string; token: Token },
    company: string | { companyNumber: string },
) {
    const authorizeUrl = await startBelcotaxConnect(context, company);
    const query = mocker.login(authorizeUrl, BelcotaxFodDecision.Approve);
    const location = await callBelcotaxCallback(query);
    await completeBelcotaxConnect(context, location);
    return location;
}
