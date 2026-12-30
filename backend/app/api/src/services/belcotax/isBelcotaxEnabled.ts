import type { Organization } from '@stamhoofd/models';
import { Platform } from '@stamhoofd/models';
import { BelcotaxFeatureFlag } from '@stamhoofd/structures/belcotax/BelcotaxConnection.js';

export async function isBelcotaxEnabled(organization: Organization | null): Promise<boolean> {
    const platform = await Platform.getSharedStruct();
    return (
        platform.config.featureFlags.includes(BelcotaxFeatureFlag) ||
        !!organization?.privateMeta.featureFlags.includes(BelcotaxFeatureFlag)
    );
}
