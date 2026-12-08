import type { Decoder } from '@stamhoofd/common-encoding';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { DataRetentionTerm } from '@stamhoofd/structures';
import { DataRetentionSettings } from '@stamhoofd/structures';

/**
 * Without an organization in scope (the administration portal), these requests use the terms of the platform.
 */
export async function loadDataRetentionSettings(context: SessionContext, owner: object) {
    const response = await context.authenticatedServer.request({
        method: 'GET',
        path: '/data-retention',
        decoder: DataRetentionSettings as Decoder<DataRetentionSettings>,
        owner,
    });
    return response.data;
}

/**
 * Needs a fresh authentication when a term changes: run it with useFreshAction.
 */
export async function saveDataRetentionTerms(context: SessionContext, owner: object, terms: DataRetentionTerm[]) {
    const response = await context.authenticatedServer.request({
        method: 'PATCH',
        path: '/data-retention',
        body: terms,
        decoder: DataRetentionSettings as Decoder<DataRetentionSettings>,
        owner,
        shouldRetry: false,
    });
    return response.data;
}
