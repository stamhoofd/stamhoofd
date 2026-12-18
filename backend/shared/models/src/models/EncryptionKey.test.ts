import { EncryptionKeyFactory, OrganizationFactory, UserFactory } from '../factories/index.js';
import { EncryptionKey } from './EncryptionKey.js';

describe('Model.EncryptionKey', () => {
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
