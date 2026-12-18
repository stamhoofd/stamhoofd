import { Database } from '@stamhoofd/node-database';

import {
    EncryptedDataFactory,
    EncryptionKeyFactory,
    OrganizationFactory,
} from '../factories/index.js';
import { EncryptedData } from './EncryptedData.js';
import { EncryptedDataKey } from './EncryptedDataKey.js';
import { EncryptionKey } from './EncryptionKey.js';
import { Organization } from './Organization.js';

describe('Model.EncryptedData', () => {
    async function getWrappedKeyIds(data: EncryptedData): Promise<string[]> {
        const wraps = await EncryptedDataKey.select()
            .where('dataId', data.id)
            .orderBy('keyId', 'ASC')
            .fetch();
        return wraps.map((wrap) => wrap.keyId);
    }

    test('an item has one wrap per key, and a wrap cannot be stored twice', async () => {
        const organization = await new OrganizationFactory({}).create();
        const keyA = await new EncryptionKeyFactory({ organization }).create();
        const keyB = await new EncryptionKeyFactory({ organization }).create();
        const data = await new EncryptedDataFactory({ organization, keys: [keyA, keyB] }).create();

        expect(await getWrappedKeyIds(data)).toEqual([keyA.id, keyB.id].sort());

        const duplicate = new EncryptedDataKey();
        duplicate.dataId = data.id;
        duplicate.keyId = keyA.id;
        duplicate.wrappedKey = 'again';
        await expect(duplicate.save()).rejects.toThrow(/Duplicate entry/);
    });

    test('deleting a wrap leaves the other wraps of the item', async () => {
        const keyA = await new EncryptionKeyFactory({}).create();
        const keyB = await new EncryptionKeyFactory({}).create();
        const data = await new EncryptedDataFactory({ keys: [keyA, keyB] }).create();

        const wrap = await EncryptedDataKey.select()
            .where('dataId', data.id)
            .where('keyId', keyA.id)
            .first(true);
        await wrap.delete();

        expect(await getWrappedKeyIds(data)).toEqual([keyB.id]);
    });

    test('deleting a key only removes its own wraps', async () => {
        const keyA = await new EncryptionKeyFactory({}).create();
        const keyB = await new EncryptionKeyFactory({}).create();
        const data = await new EncryptedDataFactory({ keys: [keyA, keyB] }).create();

        await keyA.delete();

        expect(await getWrappedKeyIds(data)).toEqual([keyB.id]);
        expect(await EncryptedData.getByID(data.id)).toBeDefined();
    });

    test('deleting an item removes its wraps and keeps the keys', async () => {
        const key = await new EncryptionKeyFactory({}).create();
        const data = await new EncryptedDataFactory({ keys: [key] }).create();
        const other = await new EncryptedDataFactory({ keys: [key] }).create();

        await data.delete();

        expect(await getWrappedKeyIds(data)).toEqual([]);
        expect(await getWrappedKeyIds(other)).toEqual([key.id]);
        expect(await EncryptionKey.getByID(key.id)).toBeDefined();
    });

    test('deleting an organization removes its keys, items and wraps, and keeps those of the platform', async () => {
        const organization = await new OrganizationFactory({}).create();
        const key = await new EncryptionKeyFactory({ organization }).create();
        const data = await new EncryptedDataFactory({ organization, keys: [key] }).create();

        const platformKey = await new EncryptionKeyFactory({}).create();
        const platformData = await new EncryptedDataFactory({ keys: [platformKey] }).create();

        // The period of the organization restricts deleting it. The test cleanup removes periods named 'delete'.
        await Database.update(
            'UPDATE `registration_periods` SET `organizationId` = NULL, `customName` = ? WHERE `organizationId` = ?',
            ['delete', organization.id],
        );
        await Organization.delete().where('id', organization.id);

        expect(await EncryptionKey.getByID(key.id)).toBeUndefined();
        expect(await EncryptedData.getByID(data.id)).toBeUndefined();
        expect(await getWrappedKeyIds(data)).toEqual([]);

        expect(await EncryptionKey.getByID(platformKey.id)).toBeDefined();
        expect(await getWrappedKeyIds(platformData)).toEqual([platformKey.id]);
    });
});
