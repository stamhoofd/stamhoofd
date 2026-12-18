import { Factory } from '@stamhoofd/node-database';

import { EncryptedData } from '../models/EncryptedData.js';
import { EncryptedDataKey } from '../models/EncryptedDataKey.js';

type Options = {
    /**
     * Leave out for an item of the platform
     */
    organization?: { id: string } | null;

    /**
     * The security keys the data key is wrapped for
     */
    keys?: { id: string }[];
};

/**
 * The wraps are random filler: they cannot be unwrapped.
 */
export class EncryptedDataFactory extends Factory<Options, EncryptedData> {
    async create(): Promise<EncryptedData> {
        const data = new EncryptedData();
        data.organizationId = this.options.organization?.id ?? null;
        await data.save();

        for (const key of this.options.keys ?? []) {
            const wrap = new EncryptedDataKey();
            wrap.dataId = data.id;
            wrap.keyId = key.id;
            wrap.wrappedKey = 'wrapped-' + data.id + '-' + key.id;
            await wrap.save();
        }
        return data;
    }
}
