import type { Organization } from '@stamhoofd/models';
import { MollieToken, OrganizationFactory } from '@stamhoofd/models';

import { MollieMocker } from '../../tests/helpers/MollieMocker.js';

describe('MollieToken.refresh', () => {
    let mollieMocker: MollieMocker;
    let organization: Organization;
    let token: MollieToken;

    beforeAll(() => {
        mollieMocker = new MollieMocker();
        mollieMocker.start();
    });

    afterAll(() => {
        mollieMocker.stop();
    });

    beforeEach(async () => {
        mollieMocker.reset();
        organization = await new OrganizationFactory({}).create();
        token = await mollieMocker.setupToken(organization);
    });

    const getStored = () => MollieToken.where({ organizationId: organization.id });

    test.each([false, true])(
        'Keeps a new connection when the refresh of the old one is refused: %s',
        async (isRefused) => {
            let connected!: MollieToken;
            mollieMocker.isAccessRevoked = isRefused;
            mollieMocker.beforeAnswer = async () => {
                connected = await mollieMocker.setupToken(organization);
            };

            await token.refresh();

            const [stored] = await getStored();
            expect(stored.refreshToken).toBe(connected.refreshToken);
            expect(token.accessToken).toBe(connected.accessToken);
            const known = await MollieToken.getTokenFor(organization.id);
            expect(known?.refreshToken).toBe(connected.refreshToken);
        },
    );

    test('Keeps a new connection that is made while a refused token is being deleted', async () => {
        let connected!: MollieToken;
        mollieMocker.isAccessRevoked = true;

        const where = MollieToken.where.bind(MollieToken);
        const spy = vi.spyOn(MollieToken, 'where').mockImplementationOnce(async (...args) => {
            const stored = await where(...args);
            mollieMocker.isAccessRevoked = false;
            connected = await mollieMocker.setupToken(organization);
            return stored;
        });

        await expect(token.refresh()).rejects.toMatchObject({ invalidGrant: true });
        spy.mockRestore();

        const [stored] = await getStored();
        expect(stored?.refreshToken).toBe(connected.refreshToken);
        const known = await MollieToken.getTokenFor(organization.id);
        expect(known?.refreshToken).toBe(connected.refreshToken);
    });

    test('Stays disconnected when Mollie was disconnected during the refresh', async () => {
        mollieMocker.beforeAnswer = async () => {
            const [other] = await getStored();
            await other.delete();
        };

        await expect(token.refresh()).rejects.toMatchObject({ code: 'mollie_disconnected' });
        expect(await getStored()).toHaveLength(0);
        expect(await MollieToken.getTokenFor(organization.id)).toBeUndefined();
    });

    test('Keeps the token when a second refresh is refused because the first one replaced it', async () => {
        mollieMocker.beforeAnswer = async () => {
            await token.refresh();
            mollieMocker.isAccessRevoked = true;
        };

        await token.refresh();

        const [stored] = await getStored();
        expect(stored.refreshToken).toBe(token.refreshToken);
    });

    test('Reports revoked access again when the token is already deleted', async () => {
        mollieMocker.isAccessRevoked = true;

        await expect(token.refresh()).rejects.toMatchObject({ invalidGrant: true });
        await expect(token.refresh()).rejects.toMatchObject({ invalidGrant: true });
        expect(await getStored()).toHaveLength(0);
    });
});
