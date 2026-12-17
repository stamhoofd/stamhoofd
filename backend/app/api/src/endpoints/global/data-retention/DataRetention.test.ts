import type { Endpoint } from '@stamhoofd/node-endpoints';
import { Request } from '@stamhoofd/node-endpoints';
import type { Group, Token, User } from '@stamhoofd/models';
import {
    AuditLog,
    DataRetentionPolicy,
    EventFactory,
    GroupFactory,
    OrganizationFactory,
    Platform,
    UserFactory,
    WebshopFactory,
} from '@stamhoofd/models';
import type { DataRetentionSettings } from '@stamhoofd/structures';
import {
    AuditLogType,
    DataRetentionKey,
    DataRetentionMemberField,
    DataRetentionOrderField,
    getDataRetentionEventTypeKey,
    getDataRetentionMemberFieldKey,
    getDataRetentionOrderFieldKey,
    getDataRetentionOrderRecordCategoryKey,
    getDataRetentionRecordCategoryKey,
    Permissions,
    PlatformEventType,
    RecordCategory,
    TranslatedString,
    Version,
} from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { testServer } from '../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../services/SessionService.js';
import { GetDataRetentionEndpoint } from './GetDataRetentionEndpoint.js';
import { PatchDataRetentionEndpoint } from './PatchDataRetentionEndpoint.js';

const getEndpoint = new GetDataRetentionEndpoint();
const patchEndpoint = new PatchDataRetentionEndpoint();

type Term = { key: string; months: number | null; reviewedMonths?: number | null };

async function get(host: string, token: Token) {
    const request = Request.buildJson('GET', `/v${Version}/data-retention`, host);
    request.headers.authorization = 'Bearer ' + token.accessToken;
    return (
        (await testServer.test(
            getEndpoint as Endpoint<any, any, any, any>,
            request,
        )) as unknown as { body: DataRetentionSettings }
    ).body;
}

async function patch(host: string, token: Token, terms: Term[]) {
    const request = Request.buildJson('PATCH', `/v${Version}/data-retention`, host, terms);
    request.headers.authorization = 'Bearer ' + token.accessToken;
    return (
        (await testServer.test(
            patchEndpoint as Endpoint<any, any, any, any>,
            request,
        )) as unknown as { body: DataRetentionSettings }
    ).body;
}

async function fresh(user: User) {
    return await SessionService.createSession(user, { authenticatedAt: new Date() });
}

async function setPlatformFlag(enabled: boolean) {
    const platform = await Platform.getForEditing();
    platform.config.featureFlags = enabled ? ['data-retention'] : [];
    await platform.save();
}

async function initOrganization({ organizationFlag = true }: { organizationFlag?: boolean } = {}) {
    await setPlatformFlag(true);
    const organization = await new OrganizationFactory({}).create();
    organization.privateMeta.featureFlags = organizationFlag ? ['data-retention'] : [];
    await organization.save();
    const admin = await new UserFactory({
        organization,
        permissions: Permissions.create({ level: PermissionLevel.Full }),
    }).create();
    return { organization, admin, token: await fresh(admin), host: organization.getApiHost() };
}

async function initPlatform() {
    await setPlatformFlag(true);
    const admin = await new UserFactory({
        globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
    }).create();
    return { admin, token: await fresh(admin), host: STAMHOOFD.domains.api };
}

async function addRecordCategory(group: Group, id: string) {
    group.settings.recordCategories.push(
        RecordCategory.create({ id, name: new TranslatedString(id) }),
    );
    await group.save();
}

async function getStored(organizationId: string | null, key: string) {
    return await DataRetentionPolicy.select()
        .where('organizationId', organizationId)
        .where('key', key)
        .first(false);
}

async function getLogs(organizationId: string | null) {
    return await AuditLog.select()
        .where('organizationId', organizationId)
        .where('type', AuditLogType.DataRetentionPolicyChanged)
        .fetch();
}

const nationalRegisterNumberKey = getDataRetentionMemberFieldKey(
    DataRetentionMemberField.NationalRegisterNumber,
);

describe('Endpoint.DataRetention', () => {
    beforeEach(async () => {
        await DataRetentionPolicy.delete();
        TestUtils.setEnvironment('userMode', 'platform');
    });

    afterEach(async () => {
        await setPlatformFlag(false);
    });

    describe('Access', () => {
        test('An organization cannot use it without the flag of the platform', async () => {
            const { token, host } = await initOrganization();
            await setPlatformFlag(false);

            await expect(get(host, token)).rejects.toThrow(
                STExpect.simpleError({ code: 'not_available' }),
            );
        });

        test('In userMode organization, an organization also has to turn it on itself', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            const withoutFlag = await initOrganization({ organizationFlag: false });
            await expect(get(withoutFlag.host, withoutFlag.token)).rejects.toThrow(
                STExpect.simpleError({ code: 'not_available' }),
            );

            const withFlag = await initOrganization();
            await expect(get(withFlag.host, withFlag.token)).resolves.toBeDefined();
        });

        test('An administrator without full access cannot view or change terms', async () => {
            const { organization, host } = await initOrganization();
            const admin = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Write }),
            }).create();
            const token = await fresh(admin);

            await expect(get(host, token)).rejects.toThrow(
                STExpect.simpleError({ code: 'permission_denied' }),
            );
            await expect(
                patch(host, token, [{ key: DataRetentionKey.Orders, months: 24 }]),
            ).rejects.toThrow(STExpect.simpleError({ code: 'permission_denied' }));
        });

        test('An organization administrator cannot change the terms of the platform', async () => {
            await initPlatform();
            const { token } = await initOrganization();

            await expect(
                patch(STAMHOOFD.domains.api, token, [
                    { key: DataRetentionKey.Members, months: 24 },
                ]),
            ).rejects.toThrow(STExpect.simpleError({ code: 'permission_denied' }));
        });

        test('Changing a term needs a fresh authentication, viewing does not', async () => {
            const { admin, host } = await initOrganization();
            const stale = await SessionService.createSession(admin);

            await expect(
                patch(host, stale, [{ key: DataRetentionKey.Orders, months: 24 }]),
            ).rejects.toThrow(STExpect.simpleError({ code: 'require_fresh_auth' }));
            await expect(get(host, stale)).resolves.toBeDefined();
            expect(await DataRetentionPolicy.select().count()).toBe(0);
        });

        test('Saving terms that did not change needs no fresh authentication', async () => {
            const { admin, token, host } = await initOrganization();
            await patch(host, token, [{ key: DataRetentionKey.Orders, months: 24 }]);
            const stale = await SessionService.createSession(admin);

            // Unchanged, and equal to the default without a row
            await expect(
                patch(host, stale, [
                    { key: DataRetentionKey.Orders, months: 24 },
                    { key: DataRetentionKey.Emails, months: 24 },
                ]),
            ).resolves.toBeDefined();
            expect(await DataRetentionPolicy.select().count()).toBe(1);
        });

        test('A term cannot be in one save twice', async () => {
            const { organization, token, host } = await initOrganization();
            await patch(host, token, [{ key: DataRetentionKey.Orders, months: 24 }]);

            await expect(
                patch(host, token, [
                    { key: DataRetentionKey.Orders, months: 12 },
                    { key: DataRetentionKey.Orders, months: 24 },
                ]),
            ).rejects.toThrow(STExpect.simpleError({ code: 'invalid_field' }));
            expect((await getStored(organization.id, DataRetentionKey.Orders))?.months).toBe(24);
        });

        test('An API key cannot change a term', async () => {
            const { organization, host } = await initOrganization();
            const apiUser = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
                apiUser: true,
            }).create();

            await expect(
                patch(host, await SessionService.createApiSession(apiUser), [
                    { key: DataRetentionKey.Orders, months: 24 },
                ]),
            ).rejects.toThrow(STExpect.simpleError({ code: 'require_fresh_auth' }));
        });

        test('An impersonated session cannot change a term', async () => {
            const { organization, admin, host } = await initOrganization();
            const other = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            await expect(
                patch(host, await SessionService.createImpersonationSession(admin, other), [
                    { key: DataRetentionKey.Orders, months: 24 },
                ]),
            ).rejects.toThrow(STExpect.simpleError({ code: 'not_allowed_while_impersonating' }));
        });
    });

    describe('Owner', () => {
        test('Within a platform, only the platform sets the terms of members', async () => {
            const platform = await initPlatform();
            const { token, host, organization } = await initOrganization();

            await expect(
                patch(host, token, [{ key: DataRetentionKey.Members, months: 24 }]),
            ).rejects.toThrow(
                STExpect.simpleError({ code: 'invalid_field', field: DataRetentionKey.Members }),
            );
            await expect(
                patch(host, token, [{ key: nationalRegisterNumberKey, months: 24 }]),
            ).rejects.toThrow(
                STExpect.simpleError({ code: 'invalid_field', field: nationalRegisterNumberKey }),
            );

            await patch(platform.host, platform.token, [
                { key: nationalRegisterNumberKey, months: 24 },
            ]);
            expect((await getStored(null, nationalRegisterNumberKey))?.months).toBe(24);
            expect(await getStored(organization.id, nationalRegisterNumberKey)).toBeNull();
        });

        test('An organization sets the term of a record category of its group, the platform of an event of the platform', async () => {
            const platform = await initPlatform();
            const { token, host, organization } = await initOrganization();
            const group = await new GroupFactory({ organization }).create();
            await addRecordCategory(group, 'group-category');
            const eventGroup = await new GroupFactory({ organization }).create();
            await addRecordCategory(eventGroup, 'event-category');
            await new EventFactory({ group: eventGroup }).create();

            const groupKey = getDataRetentionRecordCategoryKey('group-category');
            const eventKey = getDataRetentionRecordCategoryKey('event-category');

            await patch(host, token, [{ key: groupKey, months: 12 }]);
            expect((await getStored(organization.id, groupKey))?.months).toBe(12);

            await expect(patch(host, token, [{ key: eventKey, months: 12 }])).rejects.toThrow(
                STExpect.simpleError({ code: 'invalid_field', field: eventKey }),
            );
            await patch(platform.host, platform.token, [{ key: eventKey, months: 12 }]);
            expect((await getStored(null, eventKey))?.months).toBe(12);
        });

        test('A record category of a deleted group or another organization cannot be set', async () => {
            const { token, host } = await initOrganization();
            const other = await new OrganizationFactory({}).create();
            const group = await new GroupFactory({ organization: other }).create();
            await addRecordCategory(group, 'other-category');

            const key = getDataRetentionRecordCategoryKey('other-category');
            await expect(patch(host, token, [{ key, months: 12 }])).rejects.toThrow(
                STExpect.simpleError({ code: 'invalid_field', field: key }),
            );
        });

        test('Within a platform, the platform sets registrations and types of events, an organization its orders and the questions of its webshops', async () => {
            const platform = await initPlatform();
            const editable = await Platform.getForEditing();
            editable.config.eventTypes = [PlatformEventType.create({ id: 'camp', name: 'Kamp' })];
            await editable.save();

            const { token, host, organization } = await initOrganization();
            const webshop = await new WebshopFactory({ organizationId: organization.id }).create();
            webshop.meta.recordCategories = [RecordCategory.create({ id: 'webshop-category' })];
            await webshop.save();
            const otherWebshop = await new WebshopFactory({}).create();
            otherWebshop.meta.recordCategories = [
                RecordCategory.create({ id: 'other-webshop-category' }),
            ];
            await otherWebshop.save();

            const campKey = getDataRetentionEventTypeKey('camp');
            await patch(platform.host, platform.token, [
                { key: DataRetentionKey.Registrations, months: 60 },
                { key: campKey, months: 24 },
            ]);
            expect((await getStored(null, campKey))?.months).toBe(24);
            await expect(
                patch(host, token, [{ key: DataRetentionKey.Registrations, months: 24 }]),
            ).rejects.toThrow(
                STExpect.simpleError({
                    code: 'invalid_field',
                    field: DataRetentionKey.Registrations,
                }),
            );

            const phoneKey = getDataRetentionOrderFieldKey(DataRetentionOrderField.Phone);
            const webshopKey = getDataRetentionOrderRecordCategoryKey(
                webshop.id,
                'webshop-category',
            );
            await patch(host, token, [
                { key: DataRetentionKey.Orders, months: 24 },
                { key: phoneKey, months: 12 },
                { key: webshopKey, months: 12 },
            ]);
            expect((await getStored(organization.id, webshopKey))?.months).toBe(12);
            await expect(
                patch(platform.host, platform.token, [
                    { key: DataRetentionKey.Orders, months: 24 },
                ]),
            ).rejects.toThrow(
                STExpect.simpleError({ code: 'invalid_field', field: DataRetentionKey.Orders }),
            );

            // Only questions of its own webshops, and only shorter than anonymizing orders
            const otherKey = getDataRetentionOrderRecordCategoryKey(
                otherWebshop.id,
                'other-webshop-category',
            );
            await expect(patch(host, token, [{ key: otherKey, months: 12 }])).rejects.toThrow(
                STExpect.simpleError({ code: 'invalid_field', field: otherKey }),
            );
            await expect(patch(host, token, [{ key: phoneKey, months: 36 }])).rejects.toThrow(
                STExpect.simpleError({ code: 'invalid_field', field: phoneKey }),
            );

            const reset = await Platform.getForEditing();
            reset.config.eventTypes = [];
            await reset.save();
        });

        test('In userMode organization, the organization sets the terms of members', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            const { token, host, organization } = await initOrganization();

            await patch(host, token, [{ key: DataRetentionKey.Members, months: 24 }]);
            expect((await getStored(organization.id, DataRetentionKey.Members))?.months).toBe(24);
        });
    });

    describe('Get', () => {
        test('An organization within a platform gets the terms the platform owns, and its own', async () => {
            const platform = await initPlatform();
            await patch(platform.host, platform.token, [
                { key: DataRetentionKey.Members, months: 48 },
                { key: DataRetentionKey.Emails, months: 12 },
            ]);
            const { token, host } = await initOrganization();
            await patch(host, token, [{ key: DataRetentionKey.Orders, months: 12 }]);

            const settings = await get(host, token);
            expect(settings.platformTerms.map((t) => [t.key, t.months])).toEqual([
                [DataRetentionKey.Members, 48],
            ]);
            expect(settings.organizationTerms.map((t) => [t.key, t.months])).toEqual([
                [DataRetentionKey.Orders, 12],
            ]);
        });
    });

    describe('Validation', () => {
        test('A term per field cannot be longer than the term of members', async () => {
            const platform = await initPlatform();
            await patch(platform.host, platform.token, [
                { key: DataRetentionKey.Members, months: 36 },
            ]);

            await expect(
                patch(platform.host, platform.token, [
                    { key: nationalRegisterNumberKey, months: 48 },
                ]),
            ).rejects.toThrow(
                STExpect.simpleError({ code: 'invalid_field', field: nationalRegisterNumberKey }),
            );

            // Checked against the new term when both change together
            await patch(platform.host, platform.token, [
                { key: DataRetentionKey.Members, months: 60 },
                { key: nationalRegisterNumberKey, months: 48 },
            ]);
            expect((await getStored(null, nationalRegisterNumberKey))?.months).toBe(48);
        });

        test('An organization within a platform is limited by the term of members of the platform', async () => {
            const platform = await initPlatform();
            await patch(platform.host, platform.token, [
                { key: DataRetentionKey.Members, months: 24 },
            ]);
            const { token, host, organization } = await initOrganization();
            const group = await new GroupFactory({ organization }).create();
            await addRecordCategory(group, 'limited-category');
            const key = getDataRetentionRecordCategoryKey('limited-category');

            await expect(patch(host, token, [{ key, months: 36 }])).rejects.toThrow(
                STExpect.simpleError({ code: 'invalid_field', field: key }),
            );
            await patch(host, token, [{ key, months: 24 }]);
        });

        test('Minimums, required terms and invalid numbers are refused', async () => {
            const { token, host } = await initOrganization();

            for (const term of [
                { key: DataRetentionKey.Payments, months: 11 },
                { key: DataRetentionKey.FiscalDocuments, months: 119 },
                { key: DataRetentionKey.Emails, months: null },
                { key: DataRetentionKey.Emails, months: -1 },
                { key: DataRetentionKey.Emails, months: 1.5 },
            ]) {
                await expect(patch(host, token, [term])).rejects.toThrow(
                    STExpect.simpleError({ code: 'invalid_field', field: term.key }),
                );
            }
            expect(await DataRetentionPolicy.select().count()).toBe(0);
        });

        test('A term after last checked is saved with its own term, and cannot be longer', async () => {
            const { token, host, organization } = await initOrganization();
            const group = await new GroupFactory({ organization }).create();
            await addRecordCategory(group, 'checked-category');
            const key = getDataRetentionRecordCategoryKey('checked-category');

            for (const term of [
                { key, months: 12, reviewedMonths: 24 },
                { key, months: null, reviewedMonths: 12 },
            ]) {
                await expect(patch(host, token, [term])).rejects.toThrow(
                    STExpect.simpleError({ code: 'invalid_field', field: key }),
                );
            }

            const settings = await patch(host, token, [{ key, months: 24, reviewedMonths: 12 }]);
            expect((await getStored(organization.id, key))?.reviewedMonths).toBe(12);
            expect(settings.organizationTerms.find((t) => t.key === key)?.reviewedMonths).toBe(12);

            // A change of only the term after last checked is saved and logged
            await patch(host, token, [{ key, months: 24, reviewedMonths: null }]);
            expect((await getStored(organization.id, key))?.reviewedMonths).toBeNull();
            const reviewedLogs = (await getLogs(organization.id)).filter(
                (log) =>
                    log.replacements.get('term')?.value ===
                    'checked-category (na laatst nagekeken)',
            );
            expect(reviewedLogs).toHaveLength(2);
        });

        test('Unknown keys are refused', async () => {
            const { token, host } = await initOrganization();
            await expect(
                patch(host, token, [{ key: 'members.field.unknown', months: 12 }]),
            ).rejects.toThrow(
                STExpect.simpleError({ code: 'invalid_field', field: 'members.field.unknown' }),
            );
        });

        test('Nothing is saved when one of the terms is invalid', async () => {
            const { token, host } = await initOrganization();
            await expect(
                patch(host, token, [
                    { key: DataRetentionKey.Orders, months: 12 },
                    { key: DataRetentionKey.Payments, months: 1 },
                ]),
            ).rejects.toThrow(STExpect.simpleError({ code: 'invalid_field' }));
            expect(await DataRetentionPolicy.select().count()).toBe(0);
        });
    });

    describe('Audit log', () => {
        test('A change is logged with the name of the term and the values', async () => {
            const { token, host, organization, admin } = await initOrganization();
            await patch(host, token, [{ key: DataRetentionKey.Orders, months: 12 }]);
            await patch(host, token, [{ key: DataRetentionKey.Orders, months: 24 }]);

            const logs = await getLogs(organization.id);
            expect(logs).toHaveLength(2);
            const last = logs.find((log) => log.replacements.get('after')?.value === '2 jaar')!;
            expect(last.userId).toBe(admin.id);
            expect(last.replacements.get('term')?.value).toBe('Bestellingen');
            expect(last.replacements.get('before')?.value).toBe('één jaar');
        });

        test('Saving without a change does not log', async () => {
            const { token, host, organization } = await initOrganization();
            await patch(host, token, [{ key: DataRetentionKey.Orders, months: 36 }]);
            expect(await getLogs(organization.id)).toHaveLength(0);
        });
    });
});
