import type { Decoder } from '@stamhoofd/common-encoding';
import { reportException } from '@stamhoofd/common-errors';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { NetworkManager } from '@stamhoofd/networking/NetworkManager';
import { Organization } from '@stamhoofd/structures';
import { logger } from './logger';

export async function idToOrganization(orgId: string) {
    return await fetchOrganization({ path: '/organization', orgId });
}

export async function uriToOrganization(uri: string) {
    return await fetchOrganization({ path: '/organization-from-uri', query: { uri } });
}

export async function domainToOrganization(domain: string) {
    return await fetchOrganization({ path: '/organization-from-domain', query: { domain } });
}

async function fetchOrganization({ path, query, orgId }: { path: string; query?: Record<string, string>; orgId?: string }): Promise<Organization | null> {
    // If we have the token, we better do an authenticated request
    const server = orgId ? SessionContext.serverForOrganization(orgId) : NetworkManager.server;
    try {
        console.log(query);
        const response = await server.request({
            method: 'GET',
            path,
            query,
            decoder: Organization as Decoder<Organization>,
        });
        return response.data;
    } catch (e) {
        void reportException({ error: e, boundary: 'browser.web_app.fetch_organization', logger });
        console.error('Failed to fetch organization', e);
        return null;
    }
}
