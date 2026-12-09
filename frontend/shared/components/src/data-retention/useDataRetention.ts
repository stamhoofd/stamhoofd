import { isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import type { DataRetentionContext } from '@stamhoofd/structures';
import { buildDataRetentionContext, getDataRetentionWebshopEntry } from '@stamhoofd/structures';
import type { ComputedRef } from 'vue';
import { computed } from 'vue';

import { ErrorBox } from '#errors/ErrorBox.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';

/**
 * The level whose terms are shown: the organization in scope, or else the platform (administration portal).
 */
export function useDataRetentionLevel(): ComputedRef<'platform' | 'organization'> {
    const organization = useOrganization();
    return computed(() => (organization.value ? 'organization' : 'platform'));
}

/**
 * Record categories of the platform and the organization, types of events and webshops. Record categories of groups are
 * set in the settings of the group. Webshop previews have no products, so categories of products are not in the screen.
 */
export function useDataRetentionContext(): ComputedRef<DataRetentionContext> {
    const platform = usePlatform();
    const organization = useOrganization();
    return computed(() =>
        buildDataRetentionContext({
            platformCategories: platform.value.config.recordsConfiguration.recordCategories,
            organizationCategories: organization.value?.meta.recordsConfiguration.recordCategories ?? [],
            groups: [],
            eventTypes: platform.value.config.eventTypes,
            webshops: (organization.value?.webshops ?? []).map(webshop => getDataRetentionWebshopEntry(webshop)),
        }),
    );
}

/**
 * Error fields match by prefix, so the error of 'members' would also show at 'members.field.phone'.
 * A terminator makes every term match only itself.
 */
export function getDataRetentionErrorField(key: string) {
    return key + '#';
}

export function getDataRetentionErrorBox(error: unknown): ErrorBox {
    const errors = isSimpleErrors(error) ? error.errors : isSimpleError(error) ? [error] : [];
    for (const e of errors) {
        if (e.field && !e.field.endsWith('#')) {
            e.field = getDataRetentionErrorField(e.field);
        }
    }
    return new ErrorBox(error);
}
