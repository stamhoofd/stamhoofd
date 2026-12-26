import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import type { WebshopMetaData, WebshopPrivateMetaData } from '@stamhoofd/structures';

import { Context } from './Context.js';

/**
 * Strips and refuses the webshop fields that a webshop admin may not change. Used by every endpoint that
 * patches webshop meta, so a guard cannot be bypassed through another route.
 */
export class WebshopMetaGuard {
    static async guardMeta(
        organizationId: string,
        meta: AutoEncoderPatchType<WebshopMetaData> | WebshopMetaData,
    ) {
        meta.domainActive = undefined as any;

        if (meta.customCode !== undefined && !(await Context.auth.hasFullAccess(organizationId))) {
            throw Context.auth.error($t('%15n'));
        }

        if (
            meta.noServiceFees &&
            !(
                Context.user?.email.endsWith('@stamhoofd.be') ||
                Context.user?.email.endsWith('@stamhoofd.nl')
            )
        ) {
            throw Context.auth.error($t('%ZrG'));
        }
    }

    static guardPrivateMeta(
        privateMeta: AutoEncoderPatchType<WebshopPrivateMetaData> | WebshopPrivateMetaData,
    ) {
        // Prevent editing internal fields
        (privateMeta as any).dnsRecords = undefined;
    }
}
