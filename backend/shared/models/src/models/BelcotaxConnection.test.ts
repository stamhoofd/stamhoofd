import { Version } from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { OrganizationFactory } from '../factories/index.js';
import { BelcotaxConnection } from './BelcotaxConnection.js';

describe('Model.BelcotaxConnection', () => {
    let counter = 0;

    /**
     * Rows stay in the database for other tests, so every test uses numbers of its own
     */
    function uniqueCompanyNumber() {
        counter += 1;
        return (
            '09' +
            (Date.now() % 1e6).toString().padStart(6, '0') +
            counter.toString().padStart(2, '0')
        );
    }

    async function createConnection(organizationId: string | null, companyNumber: string) {
        const connection = new BelcotaxConnection();
        connection.organizationId = organizationId;
        connection.companyNumber = companyNumber;
        connection.refreshToken = 'refresh-token';
        connection.validUntil = new Date(Date.now() + 60 * 60 * 1000);
        connection.representativeName = 'An Claes';
        await connection.save();
        // Platform connections are not tied to an organization of this test
        TestUtils.scheduleAfterThisTest(async () => {
            await connection.delete();
        });
        return connection;
    }

    test('the platform has one connection per company number', async () => {
        const companyNumber = uniqueCompanyNumber();
        const platformConnection = await createConnection(null, companyNumber);

        await expect(createConnection(null, companyNumber)).rejects.toThrow(
            STExpect.simpleError({ code: 'belcotax_duplicate_connection' }),
        );

        platformConnection.representativeName = 'Jan Peeters';
        await platformConnection.save();

        const rows = await BelcotaxConnection.select()
            .where('organizationId', null)
            .andWhere('companyNumber', companyNumber)
            .fetch();
        expect(rows.map((r) => [r.id, r.representativeName])).toEqual([
            [platformConnection.id, 'Jan Peeters'],
        ]);
    });

    test('the database refuses a second platform connection that the check in save missed', async () => {
        const companyNumber = uniqueCompanyNumber();
        await createConnection(null, companyNumber);

        // Two saves at the same time both see no existing connection
        const getFor = vi.spyOn(BelcotaxConnection, 'getFor').mockResolvedValue(null);
        TestUtils.scheduleAfterThisTest(() => getFor.mockRestore());

        await expect(createConnection(null, companyNumber)).rejects.toThrow('ER_DUP_ENTRY');
    });

    test('the platform and organizations connect the same company separately', async () => {
        const companyNumber = uniqueCompanyNumber();
        const organization = await new OrganizationFactory({}).create();
        const organizationConnection = await createConnection(organization.id, companyNumber);
        const platformConnection = await createConnection(null, companyNumber);

        expect((await BelcotaxConnection.getFor(null, companyNumber))?.id).toBe(
            platformConnection.id,
        );
        expect((await BelcotaxConnection.getFor(organization.id, companyNumber))?.id).toBe(
            organizationConnection.id,
        );
    });

    test('a refused refresh token or an expired connection is an auth problem', async () => {
        const connection = await createConnection(null, uniqueCompanyNumber());
        expect(connection.hasAuthProblem).toBe(false);
        expect(connection.getStructure()).toMatchObject({
            organizationId: null,
            connectedAt: connection.connectedAt,
            hasAuthProblem: false,
        });
        expect(
            JSON.stringify(connection.getStructure().encode({ version: Version })),
        ).not.toContain('refresh-token');

        connection.validUntil = new Date(Date.now() - 1000);
        expect(connection.hasAuthProblem).toBe(true);

        connection.validUntil = new Date(Date.now() + 60 * 60 * 1000);
        connection.refreshToken = null;
        expect(connection.hasAuthProblem).toBe(true);
        expect(connection.getStructure().hasAuthProblem).toBe(true);
    });
});
