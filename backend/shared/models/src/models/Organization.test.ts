import { Database } from '@stamhoofd/node-database';
import { EventFactory } from '../factories/EventFactory.js';
import { OrganizationFactory } from '../factories/OrganizationFactory.js';
import { Organization } from './Organization.js';
import { OrganizationEmail } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';

async function getHasFutureEvents(organization: Organization): Promise<boolean> {
    const fetched = await Organization.getByID(organization.id, true);
    return fetched.hasFutureEvents;
}

describe('Organization.updateFutureEventsForOrganizations', () => {
    // The shared test setup never clears the events table, so make sure each test
    // starts without leftover events (a global event would otherwise poison every test).
    beforeEach(async () => {
        await Database.delete('DELETE FROM `events`');
    });
    test('Marks an organization without events as not having future events', async () => {
        const organization = await new OrganizationFactory({}).create();

        await Organization.updateFutureEventsForOrganizations([organization.id]);

        expect(await getHasFutureEvents(organization)).toBe(false);
    });

    test('Marks an organization with a future event as having future events', async () => {
        const organization = await new OrganizationFactory({}).create();
        organization.hasFutureEvents = false;
        await organization.save();

        await new EventFactory({
            organization,
            endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        }).create();

        await Organization.updateFutureEventsForOrganizations([organization.id]);

        expect(await getHasFutureEvents(organization)).toBe(true);
    });

    test('Does not count events that ended more than 2 months ago', async () => {
        const organization = await new OrganizationFactory({}).create();

        await new EventFactory({
            organization,
            endDate: new Date(Date.now() - 2 * 31 * 24 * 60 * 60 * 1000),
        }).create();

        await Organization.updateFutureEventsForOrganizations([organization.id]);

        expect(await getHasFutureEvents(organization)).toBe(false);
    });

    test('A global event (without an organization) counts towards every organization in platform mode', async () => {
        TestUtils.setEnvironment('userMode', 'platform');
        const organizationA = await new OrganizationFactory({}).create();
        const organizationB = await new OrganizationFactory({}).create();
        organizationA.hasFutureEvents = false;
        organizationB.hasFutureEvents = false;
        await organizationA.save();
        await organizationB.save();

        await new EventFactory({
            endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        }).create();

        await Organization.updateFutureEventsForOrganizations('all');

        expect(await getHasFutureEvents(organizationA)).toBe(true);
        expect(await getHasFutureEvents(organizationB)).toBe(true);
    });

    test('A global event (without an organization) does not count towards every organization in organization mode', async () => {
        TestUtils.setEnvironment('userMode', 'organization');
        const organizationA = await new OrganizationFactory({}).create();
        const organizationB = await new OrganizationFactory({}).create();
        organizationA.hasFutureEvents = false;
        organizationB.hasFutureEvents = false;
        await organizationA.save();
        await organizationB.save();

        await new EventFactory({
            endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        }).create();

        await Organization.updateFutureEventsForOrganizations('all');

        expect(await getHasFutureEvents(organizationA)).toBe(false);
        expect(await getHasFutureEvents(organizationB)).toBe(false);
    });

    test('Only updates the requested organizations', async () => {
        const organizationA = await new OrganizationFactory({}).create();
        const organizationB = await new OrganizationFactory({}).create();

        await Organization.updateFutureEventsForOrganizations([organizationA.id]);

        expect(await getHasFutureEvents(organizationA)).toBe(false);
        expect(await getHasFutureEvents(organizationB)).toBe(true);
    });

    test('Updates all', async () => {
        const organizationA = await new OrganizationFactory({}).create();
        const organizationB = await new OrganizationFactory({}).create();

        await Organization.updateFutureEventsForOrganizations('all');

        expect(await getHasFutureEvents(organizationA)).toBe(false);
        expect(await getHasFutureEvents(organizationB)).toBe(false);
    });

    test('Does nothing when passed an empty list', async () => {
        const organization = await new OrganizationFactory({}).create();

        await expect(Organization.updateFutureEventsForOrganizations([])).resolves.toBeUndefined();

        expect(await getHasFutureEvents(organization)).toBe(true);
    });
});

describe('Organization.getByEmail', () => {
    const mailDomain = 'get-by-email.be';

    async function createWithEmails(emails: string[]) {
        const organization = await new OrganizationFactory({}).create();
        organization.privateMeta.mailDomain = mailDomain;
        organization.privateMeta.emails = emails.map((email) =>
            OrganizationEmail.create({ email }),
        );
        await organization.save();
        return organization;
    }

    test('Returns the organization of the address when organizations share a mail domain', async () => {
        const first = await createWithEmails(['info@' + mailDomain]);
        expect((await Organization.getByEmail('other@' + mailDomain))?.id).toBe(first.id);

        const second = await createWithEmails(['Koor@' + mailDomain, 'both@' + mailDomain]);
        expect((await Organization.getByEmail('info@' + mailDomain))?.id).toBe(first.id);
        expect((await Organization.getByEmail('koor@' + mailDomain))?.id).toBe(second.id);

        // Unknown which organization it is
        expect(await Organization.getByEmail('other@' + mailDomain)).toBeUndefined();
        await createWithEmails(['both@' + mailDomain]);
        expect(await Organization.getByEmail('both@' + mailDomain)).toBeUndefined();
    });
});
