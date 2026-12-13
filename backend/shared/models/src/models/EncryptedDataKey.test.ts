import { Database } from '@stamhoofd/node-database';

import { EncryptionKeyFactory, OrganizationFactory, UserFactory } from '../factories/index.js';
import { EncryptedData } from './EncryptedData.js';
import { EncryptedDataKey } from './EncryptedDataKey.js';
import { EncryptionKey } from './EncryptionKey.js';
import { Organization } from './Organization.js';

describe('Model.EncryptedDataKey', () => {
    async function createData(organizationId: string | null) {
        const data = new EncryptedData();
        data.organizationId = organizationId;
        await data.save();
        return data;
    }

    async function createWrap(data: EncryptedData, key: EncryptionKey) {
        const wrap = new EncryptedDataKey();
        wrap.dataId = data.id;
        wrap.keyId = key.id;
        wrap.wrappedKey = 'wrapped-' + data.id + '-' + key.id;
        await wrap.save();
        return wrap;
    }

    async function getWraps(data: EncryptedData) {
        return await EncryptedDataKey.select()
            .where('dataId', data.id)
            .orderBy('wrappedKey', 'ASC')
            .fetch();
    }

    afterEach(async () => {
        await EncryptedData.delete().where('organizationId', null);
        await EncryptionKey.delete().where('organizationId', null);
    });

    test('an item has one wrap per key, and a wrap cannot be stored twice', async () => {
        const organization = await new OrganizationFactory({}).create();
        const keyA = await new EncryptionKeyFactory({ organization }).create();
        const keyB = await new EncryptionKeyFactory({ organization }).create();
        const data = await createData(organization.id);

        await createWrap(data, keyA);
        await createWrap(data, keyB);

        expect((await getWraps(data)).map((w) => w.keyId).sort()).toEqual(
            [keyA.id, keyB.id].sort(),
        );
        await expect(createWrap(data, keyA)).rejects.toThrow(/Duplicate entry/);
    });

    test('a wrap cannot be updated or deleted through the model', async () => {
        const keyA = await new EncryptionKeyFactory({}).create();
        const keyB = await new EncryptionKeyFactory({}).create();
        const data = await createData(null);
        const wrap = await createWrap(data, keyA);
        await createWrap(data, keyB);

        wrap.wrappedKey = 'changed';
        await expect(wrap.save()).rejects.toThrow('cannot be updated');
        await expect(wrap.delete()).rejects.toThrow('cannot be deleted');

        const [loaded] = await getWraps(data);
        loaded.wrappedKey = 'changed';
        await expect(loaded.save()).rejects.toThrow('cannot be updated');
        await expect(loaded.delete()).rejects.toThrow('cannot be deleted');

        expect((await getWraps(data)).map((w) => w.wrappedKey)).toEqual(
            ['wrapped-' + data.id + '-' + keyA.id, 'wrapped-' + data.id + '-' + keyB.id].sort(),
        );
    });

    test('deleting a key only removes its own wraps', async () => {
        const keyA = await new EncryptionKeyFactory({}).create();
        const keyB = await new EncryptionKeyFactory({}).create();
        const data = await createData(null);
        await createWrap(data, keyA);
        await createWrap(data, keyB);

        await keyA.delete();

        expect((await getWraps(data)).map((w) => w.keyId)).toEqual([keyB.id]);
        expect(await EncryptedData.getByID(data.id)).toBeDefined();
    });

    test('deleting an item removes its wraps and keeps the keys', async () => {
        const key = await new EncryptionKeyFactory({}).create();
        const data = await createData(null);
        const other = await createData(null);
        await createWrap(data, key);
        await createWrap(other, key);

        await data.delete();

        expect(await getWraps(data)).toHaveLength(0);
        expect(await getWraps(other)).toHaveLength(1);
        expect(await EncryptionKey.getByID(key.id)).toBeDefined();
    });

    test('deleting an organization removes its keys, items and wraps, and keeps those of the platform', async () => {
        const organization = await new OrganizationFactory({}).create();
        const key = await new EncryptionKeyFactory({ organization }).create();
        const data = await createData(organization.id);
        await createWrap(data, key);

        const platformKey = await new EncryptionKeyFactory({}).create();
        const platformData = await createData(null);
        await createWrap(platformData, platformKey);

        // The period of the organization restricts deleting it. The test cleanup removes periods named 'delete'.
        await Database.update(
            'UPDATE `registration_periods` SET `organizationId` = NULL, `customName` = ? WHERE `organizationId` = ?',
            ['delete', organization.id],
        );
        await Organization.delete().where('id', organization.id);

        expect(await EncryptionKey.getByID(key.id)).toBeUndefined();
        expect(await EncryptedData.getByID(data.id)).toBeUndefined();
        expect(await getWraps(data)).toHaveLength(0);
        expect(await EncryptionKey.getFor(null)).toHaveLength(1);
        expect(await getWraps(platformData)).toHaveLength(1);
    });

    test('a key outlives the user who added it', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({ organization }).create();
        const key = await new EncryptionKeyFactory({ organization, createdBy: user }).create();
        expect((await EncryptionKey.getByID(key.id))?.createdByUserId).toBe(user.id);

        await user.delete();

        expect((await EncryptionKey.getByID(key.id))?.createdByUserId).toBeNull();
    });

    test('the keys of a level are listed oldest first', async () => {
        const organization = await new OrganizationFactory({}).create();
        const newest = await new EncryptionKeyFactory({
            organization,
            createdAt: new Date(Date.UTC(2026, 1, 2)),
        }).create();
        const oldest = await new EncryptionKeyFactory({
            organization,
            createdAt: new Date(Date.UTC(2026, 1, 1)),
        }).create();
        await new EncryptionKeyFactory({}).create();

        expect((await EncryptionKey.getFor(organization.id)).map((k) => k.id)).toEqual([
            oldest.id,
            newest.id,
        ]);
    });
});
