import { Request } from '@stamhoofd/node-endpoints';
import type { User, Webshop, Token } from '@stamhoofd/models';
import {
    EventFactory,
    GroupFactory,
    Organization,
    OrganizationFactory,
    OrganizationRegistrationPeriod,
    Platform,
    RegistrationPeriodFactory,
    UserFactory,
    Webshop as WebshopModel,
    WebshopFactory,
} from '@stamhoofd/models';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import {
    Address,
    BuckarooSettings,
    Company,
    DNSRecord,
    DNSRecordType,
    judicialRecordFeatureFlag,
    MemberResponsibility,
    OrganizationMetaData,
    OrganizationPrivateMetaData,
    OrganizationRegistrationPeriod as OrganizationRegistrationPeriodStruct,
    Organization as OrganizationStruct,
    PeppolEndointId,
    PermissionRoleDetailed,
    PermissionRoleForResponsibility,
    Permissions,
    PermissionsResourceKey,
    ResourcePermissions,
    RichText,
    Version,
    WebshopMetaData,
    WebshopPreview,
    WebshopPrivateMetaData,
} from '@stamhoofd/structures';
import { CompanyLegalForm } from '@stamhoofd/structures/CompanyLegalForm.js';
import { SessionService } from '../../../../services/SessionService.js';

import type { AutoEncoderPatchType, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray, PatchMap } from '@stamhoofd/common-encoding';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { Country } from '@stamhoofd/types/Country';
import { Language } from '@stamhoofd/types/Language';
import { ViesCachedResult } from '@stamhoofd/models/models/ViesCachedResult.js';
import { ViesService } from '@stamhoofd/vies';
import { ViesMocker } from '../../../../../tests/helpers/ViesMocker.js';
import { resetNock } from '../../../../../tests/helpers/resetNock.js';
import nock from 'nock';
import { vi } from 'vitest';
import { DeletionLogService } from '../../../../services/DeletionLogService.js';
import { EncryptionKeyTestHelper } from '../../../../../tests/helpers/EncryptionKeyTestHelper.js';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { PatchOrganizationEndpoint } from './PatchOrganizationEndpoint.js';

describe('Endpoint.PatchOrganization', () => {
    // Test endpoint
    const endpoint = new PatchOrganizationEndpoint();

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    const patchOrganization = async ({
        patch,
        organization,
        token,
    }: {
        patch: AutoEncoderPatchType<OrganizationStruct> | OrganizationStruct;
        organization: Organization;
        token: Token;
    }) => {
        const request = Request.buildJson(
            'PATCH',
            `/v${Version}/organization`,
            organization.getApiHost(),
            patch,
        );
        request.headers.authorization = 'Bearer ' + token.accessToken;
        return await testServer.test(endpoint, request);
    };

    test('Change the language of the organization', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(user);

        expect(organization.language).toBeNull();

        const response = await patchOrganization({
            patch: OrganizationStruct.patch({ id: organization.id, language: Language.French }),
            organization,
            token,
        });
        expect(response.body.language).toBe(Language.French);
        await organization.refresh();
        expect(organization.language).toBe(Language.French);

        // Back to the platform default
        const cleared = await patchOrganization({
            patch: OrganizationStruct.patch({ id: organization.id, language: null }),
            organization,
            token,
        });
        expect(cleared.body.language).toBeNull();
        await organization.refresh();
        expect(organization.language).toBeNull();
    });

    test("Can't change organization as a normal user", async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({ organization }).create();
        const token = await SessionService.createSession(user);

        const r = Request.buildJson('PATCH', '/organization', organization.getApiHost(), {
            id: organization.id,
            name: 'My crazy name',
        });
        r.headers.authorization = 'Bearer ' + token.accessToken;

        await expect(testServer.test(endpoint, r)).rejects.toThrow(/permissions/i);
    });

    test("Can't change organization as a user with read access", async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Read }),
        }).create();
        const token = await SessionService.createSession(user);

        const r = Request.buildJson('PATCH', '/organization', organization.getApiHost(), {
            id: organization.id,
            name: 'My crazy name',
        });
        r.headers.authorization = 'Bearer ' + token.accessToken;

        await expect(testServer.test(endpoint, r)).rejects.toThrow(/permissions/i);
    });

    describe('Change the name', () => {
        const setOnlyAdminCanChangeOrganizationName = async (value: boolean) => {
            const platform = await Platform.getForEditing();
            platform.config.onlyAdminCanChangeOrganizationName = value;
            await platform.save();
        };

        afterEach(async () => {
            await setOnlyAdminCanChangeOrganizationName(false);
        });

        test('Change the name of the organization', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            // const groups = await new GroupFactory({ organization }).createMultiple(2)
            const token = await SessionService.createSession(user);

            const r = Request.buildJson('PATCH', '/v2/organization', organization.getApiHost(), {
                id: organization.id,
                name: 'My crazy name',
            });
            r.headers.authorization = 'Bearer ' + token.accessToken;

            const response = await testServer.test(endpoint, r);
            expect(response.body).toBeDefined();

            if (!(response.body instanceof OrganizationStruct)) {
                throw new Error('Expected Organization');
            }

            expect(response.body.id).toEqual(organization.id);
            expect(response.body.name).toEqual('My crazy name');
        });

        test('Changing the name fails if only platform admins can change it (non-admin)', async () => {
            await setOnlyAdminCanChangeOrganizationName(true);

            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            const r = Request.buildJson('PATCH', '/v2/organization', organization.getApiHost(), {
                id: organization.id,
                name: 'My crazy name',
            });
            r.headers.authorization = 'Bearer ' + token.accessToken;

            await expect(testServer.test(endpoint, r)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
        });

        test('Changing the name fails if only platform admins can change it (full access through organization tags)', async () => {
            await setOnlyAdminCanChangeOrganizationName(true);

            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                globalPermissions: Permissions.create({
                    level: PermissionLevel.None,
                    resources: new Map([
                        [
                            PermissionsResourceType.OrganizationTags,
                            new Map([
                                [
                                    PermissionsResourceKey.All,
                                    ResourcePermissions.create({ level: PermissionLevel.Full }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            }).create();
            const token = await SessionService.createSession(user);

            await expect(
                patchOrganization({
                    patch: OrganizationStruct.patch({ id: organization.id, name: 'My crazy name' }),
                    organization,
                    token,
                }),
            ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));

            // Proves the rejection comes from the name check and not from missing access to the organization
            const response = await patchOrganization({
                patch: OrganizationStruct.patch({
                    id: organization.id,
                    website: 'https://example.com',
                }),
                organization,
                token,
            });
            expect(response.body.website).toEqual('https://example.com');
        });

        test('Patching the unchanged name succeeds if only platform admins can change it (non-admin)', async () => {
            await setOnlyAdminCanChangeOrganizationName(true);

            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            const response = await patchOrganization({
                patch: OrganizationStruct.patch({
                    id: organization.id,
                    name: organization.name,
                    website: 'https://example.com',
                }),
                organization,
                token,
            });

            expect(response.body.name).toEqual(organization.name);
            expect(response.body.website).toEqual('https://example.com');
        });

        test('Change the name of the organization if only platform admins can change it (admin)', async () => {
            await setOnlyAdminCanChangeOrganizationName(true);

            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                globalPermissions: Permissions.create({
                    level: PermissionLevel.Full,
                }),
            }).create();
            const token = await SessionService.createSession(user);

            const r = Request.buildJson('PATCH', '/v2/organization', organization.getApiHost(), {
                id: organization.id,
                name: 'My crazy name',
            });
            r.headers.authorization = 'Bearer ' + token.accessToken;

            const response = await testServer.test(endpoint, r);
            expect(response.body).toBeDefined();

            if (!(response.body instanceof OrganizationStruct)) {
                throw new Error('Expected Organization');
            }

            expect(response.body.id).toEqual(organization.id);
            expect(response.body.name).toEqual('My crazy name');
        });
    });

    describe('Feature flags', () => {
        const patchFeatureFlags = async (
            organization: Organization,
            token: Token,
            featureFlags: string[] | AutoEncoderPatchType<OrganizationPrivateMetaData>,
        ) => {
            return await patchOrganization({
                patch: OrganizationStruct.patch({
                    id: organization.id,
                    privateMeta: Array.isArray(featureFlags)
                        ? OrganizationPrivateMetaData.patch({ featureFlags })
                        : featureFlags,
                }),
                organization,
                token,
            });
        };

        const add = OrganizationPrivateMetaData.patch({});
        add.featureFlags.addPut('table-list-view');
        const remove = OrganizationPrivateMetaData.patch({});
        remove.featureFlags.addDelete('table-list-view');

        test.each([
            { action: 'enable', initial: [], flags: ['table-list-view'] },
            { action: 'disable', initial: ['table-list-view'], flags: [] },
            { action: 'add', initial: [], flags: add },
            { action: 'remove', initial: ['table-list-view'], flags: remove },
        ])('An organization admin cannot $action table-list-view', async ({ initial, flags }) => {
            const organization = await new OrganizationFactory({}).create();
            organization.privateMeta.featureFlags = initial;
            await organization.save();
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            await expect(patchFeatureFlags(organization, token, flags)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
            await organization.refresh();
            expect(organization.privateMeta.featureFlags).toEqual(initial);
        });

        test('Stamhoofd staff with read access cannot enable table-list-view', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                isStamhoofd: true,
                permissions: Permissions.create({ level: PermissionLevel.Read }),
            }).create();
            const token = await SessionService.createSession(user);

            await patchFeatureFlags(organization, token, add);
            await organization.refresh();
            expect(organization.privateMeta.featureFlags).not.toContain('table-list-view');
        });

        test('A Stamhoofd organization admin can enable and disable table-list-view', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                isStamhoofd: true,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            const enabled = await patchFeatureFlags(organization, token, ['table-list-view']);
            expect(enabled.body.privateMeta?.featureFlags).toEqual(['table-list-view']);

            const disabled = await patchFeatureFlags(organization, token, remove);
            expect(disabled.body.privateMeta?.featureFlags).toEqual([]);
        });

        test('An organization admin can change other feature flags while restricted flags stay enabled', async () => {
            const organization = await new OrganizationFactory({}).create();
            organization.privateMeta.featureFlags = ['table-list-view'];
            await organization.save();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            const response = await patchFeatureFlags(organization, token, [
                'table-list-view',
                'other-flag',
            ]);
            expect(response.body.privateMeta?.featureFlags).toEqual([
                'table-list-view',
                'other-flag',
            ]);
        });

        test('An admin of an individual organization can enable and disable judicial records', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            const enabled = await patchFeatureFlags(organization, token, [
                judicialRecordFeatureFlag,
            ]);
            expect(enabled.body.privateMeta?.featureFlags).toEqual([judicialRecordFeatureFlag]);

            const disabled = await patchFeatureFlags(organization, token, []);
            expect(disabled.body.privateMeta?.featureFlags).toEqual([]);
        });
    });

    describe('Judicial record age of a responsibility the organization defines itself', () => {
        const patchResponsibilities = async (
            organization: Organization,
            token: Token,
            responsibilities: PatchableArrayAutoEncoder<MemberResponsibility>,
        ) => {
            return await patchOrganization({
                patch: OrganizationStruct.patch({
                    id: organization.id,
                    privateMeta: OrganizationPrivateMetaData.patch({ responsibilities }),
                }),
                organization,
                token,
            });
        };

        const createAdmin = async (organization: Organization) => {
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            return await SessionService.createSession(user);
        };

        test('An organization cannot add a responsibility that asks for an extract', async () => {
            const organization = await new OrganizationFactory({}).create();
            const token = await createAdmin(organization);

            const responsibilities: PatchableArrayAutoEncoder<MemberResponsibility> =
                new PatchableArray();
            responsibilities.addPut(
                MemberResponsibility.create({ name: 'Leiding', judicialRecordMinimumAge: 18 }),
            );

            await expect(
                patchResponsibilities(organization, token, responsibilities),
            ).rejects.toThrow(STExpect.errorWithCode('invalid_field'));

            const updated = await Organization.getByID(organization.id);
            expect(updated?.privateMeta.responsibilities).toHaveLength(0);
        });

        test('An organization cannot make one of its responsibilities ask for an extract', async () => {
            const organization = await new OrganizationFactory({}).create();
            const responsibility = MemberResponsibility.create({ name: 'Leiding' });
            organization.privateMeta.responsibilities = [responsibility];
            await organization.save();
            const token = await createAdmin(organization);

            const responsibilities: PatchableArrayAutoEncoder<MemberResponsibility> =
                new PatchableArray();
            responsibilities.addPatch(
                MemberResponsibility.patch({ id: responsibility.id, judicialRecordMinimumAge: 0 }),
            );

            await expect(
                patchResponsibilities(organization, token, responsibilities),
            ).rejects.toThrow(STExpect.errorWithCode('invalid_field'));

            const updated = await Organization.getByID(organization.id);
            expect(updated?.privateMeta.responsibilities[0].judicialRecordMinimumAge).toBeNull();
        });

        test('A platform admin cannot either', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            const responsibilities: PatchableArrayAutoEncoder<MemberResponsibility> =
                new PatchableArray();
            responsibilities.addPut(
                MemberResponsibility.create({ name: 'Leiding', judicialRecordMinimumAge: 18 }),
            );

            await expect(
                patchResponsibilities(organization, token, responsibilities),
            ).rejects.toThrow(STExpect.errorWithCode('invalid_field'));
        });

        test('An individual organization can, because it reviews the extracts itself', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            const organization = await new OrganizationFactory({}).create();
            await EncryptionKeyTestHelper.createKey(organization);
            const token = await createAdmin(organization);

            const responsibilities: PatchableArrayAutoEncoder<MemberResponsibility> =
                new PatchableArray();
            responsibilities.addPut(
                MemberResponsibility.create({ name: 'Leiding', judicialRecordMinimumAge: 18 }),
            );

            await patchResponsibilities(organization, token, responsibilities);

            const updated = await Organization.getByID(organization.id);
            expect(updated?.privateMeta.responsibilities[0].judicialRecordMinimumAge).toBe(18);
        });

        test('An individual organization needs a security key first, and can edit a responsibility that already asks', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            const organization = await new OrganizationFactory({}).create();
            const asking = MemberResponsibility.create({
                name: 'Leiding',
                judicialRecordMinimumAge: 18,
            });
            const other = MemberResponsibility.create({ name: 'Kookploeg' });
            organization.privateMeta.responsibilities = [asking, other];
            await organization.save();
            const token = await createAdmin(organization);
            // A pending key encrypts nothing, and neither does the key of another organization
            await EncryptionKeyTestHelper.createKey(organization, { active: false });
            await EncryptionKeyTestHelper.createKey(await new OrganizationFactory({}).create());

            const patchAge = async (id: string, judicialRecordMinimumAge: number) => {
                const responsibilities: PatchableArrayAutoEncoder<MemberResponsibility> =
                    new PatchableArray();
                responsibilities.addPatch(
                    MemberResponsibility.patch({ id, judicialRecordMinimumAge }),
                );
                await patchResponsibilities(organization, token, responsibilities);
            };

            await expect(patchAge(other.id, 18)).rejects.toThrow(
                STExpect.errorWithCode('no_active_encryption_key'),
            );
            await patchAge(asking.id, 20);

            const updated = await Organization.getByID(organization.id);
            expect(
                updated?.privateMeta.responsibilities.map((r) => r.judicialRecordMinimumAge),
            ).toEqual([20, null]);
        });

        test('An organization can still add and edit responsibilities that ask for no extract', async () => {
            const organization = await new OrganizationFactory({}).create();
            const existing = MemberResponsibility.create({ name: 'Leiding' });
            organization.privateMeta.responsibilities = [existing];
            await organization.save();
            const token = await createAdmin(organization);

            const added = MemberResponsibility.create({ name: 'Kookploeg' });
            const responsibilities: PatchableArrayAutoEncoder<MemberResponsibility> =
                new PatchableArray();
            responsibilities.addPut(added);
            responsibilities.addPatch(
                MemberResponsibility.patch({
                    id: existing.id,
                    name: 'Hoofdleiding',
                    judicialRecordMinimumAge: null,
                }),
            );

            const response = await patchResponsibilities(organization, token, responsibilities);

            expect(response.body.privateMeta?.responsibilities.map((r) => r.name)).toEqual([
                'Hoofdleiding',
                'Kookploeg',
            ]);
        });
    });

    describe('Edit access to webshop', () => {
        describe('full access', () => {
            test('patch responsibilities, roles and inherited responsibility roles should be allowed', async () => {
                // arrange
                const organization = await new OrganizationFactory({}).create();
                const webshop = await new WebshopFactory({
                    organizationId: organization.id,
                }).create();

                const role1 = PermissionRoleDetailed.create({});
                organization.privateMeta.roles = [role1];

                const inheritedResponsibilityRole1 = PermissionRoleForResponsibility.create({
                    responsibilityId: 'doesnotmatter',
                    responsibilityGroupId: 'doesnotmatter',
                });

                organization.privateMeta.inheritedResponsibilityRoles = [
                    inheritedResponsibilityRole1,
                ];

                const inheritedResponsibilityRole2 = PermissionRoleForResponsibility.create({
                    responsibilityId: 'doesnotmatter',
                    responsibilityGroupId: 'doesnotmatter',
                });

                const memberResponsibility = MemberResponsibility.create({
                    permissions: inheritedResponsibilityRole2,
                });

                organization.privateMeta.responsibilities = [memberResponsibility];

                await organization.save();

                const rolesPatch: PatchableArrayAutoEncoder<PermissionRoleDetailed> =
                    new PatchableArray();

                rolesPatch.addPatch(
                    PermissionRoleDetailed.patch({
                        id: role1.id,
                        resources: new PatchMap([
                            [
                                PermissionsResourceType.Webshops,
                                new Map([
                                    [
                                        webshop.id,
                                        ResourcePermissions.create({ level: PermissionLevel.Full }),
                                    ],
                                ]),
                            ],
                        ]),
                    }),
                );

                const responsibilitiesPatch: PatchableArrayAutoEncoder<MemberResponsibility> =
                    new PatchableArray();

                responsibilitiesPatch.addPatch(
                    MemberResponsibility.patch({
                        id: memberResponsibility.id,
                        permissions: PermissionRoleForResponsibility.patch({
                            id: inheritedResponsibilityRole2.id,
                            resources: new PatchMap([
                                [
                                    PermissionsResourceType.Webshops,
                                    new Map([
                                        [
                                            webshop.id,
                                            ResourcePermissions.create({
                                                level: PermissionLevel.Full,
                                            }),
                                        ],
                                    ]),
                                ],
                            ]),
                        }),
                    }),
                );

                const inheritedResponsibilityRolesPatch: PatchableArrayAutoEncoder<PermissionRoleForResponsibility> =
                    new PatchableArray();

                inheritedResponsibilityRolesPatch.addPatch(
                    PermissionRoleForResponsibility.patch({
                        id: inheritedResponsibilityRole1.id,
                        resources: new PatchMap([
                            [
                                PermissionsResourceType.Webshops,
                                new Map([
                                    [
                                        webshop.id,
                                        ResourcePermissions.create({ level: PermissionLevel.Full }),
                                    ],
                                ]),
                            ],
                        ]),
                    }),
                );

                const patch = OrganizationStruct.patch({
                    id: organization.id,
                    privateMeta: OrganizationPrivateMetaData.patch({
                        roles: rolesPatch,
                        responsibilities: responsibilitiesPatch,
                        inheritedResponsibilityRoles: inheritedResponsibilityRolesPatch,
                    }),
                });

                const user = await new UserFactory({
                    organization,
                    permissions: Permissions.create({ level: PermissionLevel.Full }),
                }).create();

                const token = await SessionService.createSession(user);

                // act
                const response = await patchOrganization({
                    patch,
                    organization,
                    token,
                });

                // assert
                expect(response.body).toBeDefined();
                expect(response.body.privateMeta).not.toBeNull();

                // roles
                expect(response.body.privateMeta!.roles).toHaveLength(1);
                expect(response.body.privateMeta!.roles[0].id).toBe(role1.id);
                expect(response.body.privateMeta!.roles[0].resources.size).toBe(1);

                // responsibilities
                expect(response.body.privateMeta!.responsibilities).toHaveLength(1);
                expect(response.body.privateMeta!.responsibilities[0].id).toBe(
                    memberResponsibility.id,
                );
                expect(response.body.privateMeta!.responsibilities[0].permissions).not.toBeNull();
                expect(
                    response.body.privateMeta!.responsibilities[0].permissions?.resources.size,
                ).toBe(1);

                // inherited responsibility roles
                expect(response.body.privateMeta!.inheritedResponsibilityRoles).toHaveLength(1);
                expect(response.body.privateMeta!.inheritedResponsibilityRoles[0].id).toBe(
                    inheritedResponsibilityRole1.id,
                );
                expect(
                    response.body.privateMeta!.inheritedResponsibilityRoles[0].resources.size,
                ).toBe(1);
            });

            test('put responsibilities, roles and inherited responsibility roles should be allowed', async () => {
                // arrange
                const organization = await new OrganizationFactory({}).create();
                const webshop = await new WebshopFactory({
                    organizationId: organization.id,
                }).create();

                const role1 = PermissionRoleDetailed.create({
                    resources: new Map([
                        [
                            PermissionsResourceType.Webshops,
                            new Map([
                                [
                                    webshop.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Full }),
                                ],
                            ]),
                        ],
                    ]),
                });

                const inheritedResponsibilityRole1 = PermissionRoleForResponsibility.create({
                    responsibilityId: 'doesnotmatter',
                    responsibilityGroupId: 'doesnotmatter',
                    resources: new Map([
                        [
                            PermissionsResourceType.Webshops,
                            new Map([
                                [
                                    webshop.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Full }),
                                ],
                            ]),
                        ],
                    ]),
                });

                const inheritedResponsibilityRole2 = PermissionRoleForResponsibility.create({
                    responsibilityId: 'doesnotmatter',
                    responsibilityGroupId: 'doesnotmatter',
                    resources: new Map([
                        [
                            PermissionsResourceType.Webshops,
                            new Map([
                                [
                                    webshop.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Full }),
                                ],
                            ]),
                        ],
                    ]),
                });

                const memberResponsibility = MemberResponsibility.create({
                    permissions: inheritedResponsibilityRole2,
                });

                const rolesPatch: PatchableArrayAutoEncoder<PermissionRoleDetailed> =
                    new PatchableArray();

                rolesPatch.addPut(role1);

                const responsibilitiesPatch: PatchableArrayAutoEncoder<MemberResponsibility> =
                    new PatchableArray();

                responsibilitiesPatch.addPut(memberResponsibility);

                const inheritedResponsibilityRolesPatch: PatchableArrayAutoEncoder<PermissionRoleForResponsibility> =
                    new PatchableArray();

                inheritedResponsibilityRolesPatch.addPut(inheritedResponsibilityRole1);

                const patch = OrganizationStruct.patch({
                    id: organization.id,
                    privateMeta: OrganizationPrivateMetaData.patch({
                        roles: rolesPatch,
                        responsibilities: responsibilitiesPatch,
                        inheritedResponsibilityRoles: inheritedResponsibilityRolesPatch,
                    }),
                });

                const user = await new UserFactory({
                    organization,
                    permissions: Permissions.create({ level: PermissionLevel.Full }),
                }).create();

                const token = await SessionService.createSession(user);

                // act
                const response = await patchOrganization({
                    patch,
                    organization,
                    token,
                });

                // assert
                expect(response.body).toBeDefined();
                expect(response.body.privateMeta).not.toBeNull();

                // roles
                expect(response.body.privateMeta!.roles).toHaveLength(1);
                expect(response.body.privateMeta!.roles[0].id).toBe(role1.id);
                expect(response.body.privateMeta!.roles[0].resources.size).toBe(1);

                // responsibilities
                expect(response.body.privateMeta!.responsibilities).toHaveLength(1);
                expect(response.body.privateMeta!.responsibilities[0].id).toBe(
                    memberResponsibility.id,
                );
                expect(response.body.privateMeta!.responsibilities[0].permissions).not.toBeNull();
                expect(
                    response.body.privateMeta!.responsibilities[0].permissions?.resources.size,
                ).toBe(1);

                // inherited responsibility roles
                expect(response.body.privateMeta!.inheritedResponsibilityRoles).toHaveLength(1);
                expect(response.body.privateMeta!.inheritedResponsibilityRoles[0].id).toBe(
                    inheritedResponsibilityRole1.id,
                );
                expect(
                    response.body.privateMeta!.inheritedResponsibilityRoles[0].resources.size,
                ).toBe(1);
            });
        });

        describe('full access to webshop', () => {
            let user: User;
            let token: Token;
            let organization: Organization;
            let webshop: Webshop;

            beforeAll(async () => {
                const createWebshopRole = PermissionRoleDetailed.create({
                    accessRights: [AccessRight.OrganizationCreateWebshops],
                });

                organization = await new OrganizationFactory({
                    roles: [createWebshopRole],
                }).create();
                webshop = await new WebshopFactory({ organizationId: organization.id }).create();

                // organization.privateMeta.roles = [createWebshopRole];
                // await organization.save();

                user = await new UserFactory({
                    organization,
                    permissions: Permissions.create({
                        level: PermissionLevel.None,
                        roles: [createWebshopRole],
                        resources: new Map([
                            [
                                PermissionsResourceType.Webshops,
                                new Map([
                                    [
                                        webshop.id,
                                        ResourcePermissions.create({ level: PermissionLevel.Full }),
                                    ],
                                ]),
                            ],
                        ]),
                    }),
                }).create();

                token = await SessionService.createSession(user);
            });

            test('should throw if put roles', async () => {
                const roleName = 'test role 1';

                const role1 = PermissionRoleDetailed.create({
                    name: roleName,
                    level: PermissionLevel.Full,
                    accessRights: [AccessRight.MemberReadFinancialData],
                    resources: new Map([
                        [
                            PermissionsResourceType.Webshops,
                            new Map([
                                [
                                    webshop.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Full }),
                                ],
                            ]),
                        ],
                    ]),
                });

                const rolesPatch: PatchableArrayAutoEncoder<PermissionRoleDetailed> =
                    new PatchableArray();

                rolesPatch.addPut(role1);

                const patch = OrganizationStruct.patch({
                    id: organization.id,
                    privateMeta: OrganizationPrivateMetaData.patch({
                        roles: rolesPatch,
                    }),
                });

                // act
                await expect(
                    patchOrganization({
                        patch,
                        organization,
                        token,
                    }),
                ).rejects.toThrow('You do not have permissions to add roles');
            });

            test('should only be able to patch resources of roles', async () => {
                // arrange
                const role1 = PermissionRoleDetailed.create({
                    name: 'role1',
                });
                organization.privateMeta.roles = [role1, ...organization.privateMeta.roles];

                await organization.save();

                const rolesPatch: PatchableArrayAutoEncoder<PermissionRoleDetailed> =
                    new PatchableArray();

                rolesPatch.addPatch(
                    PermissionRoleDetailed.patch({
                        id: role1.id,
                        name: 'new name',
                        resources: new PatchMap([
                            [
                                PermissionsResourceType.Webshops,
                                new Map([
                                    [
                                        webshop.id,
                                        ResourcePermissions.create({ level: PermissionLevel.Full }),
                                    ],
                                ]),
                            ],
                        ]),
                        level: PermissionLevel.Full,
                    }),
                );

                const patch = OrganizationStruct.patch({
                    id: organization.id,
                    privateMeta: OrganizationPrivateMetaData.patch({
                        roles: rolesPatch,
                    }),
                });

                // act
                const response = await patchOrganization({
                    patch,
                    organization,
                    token,
                });

                // assert
                expect(response.body).toBeDefined();
                expect(response.body.privateMeta).not.toBeNull();

                // roles
                expect(response.body.privateMeta!.roles).toHaveLength(2);
                expect(response.body.privateMeta!.roles[0].id).toBe(role1.id);
                expect(response.body.privateMeta!.roles[0].resources.size).toBe(1);

                // name should not have been changed
                expect(response.body.privateMeta!.roles[0].name).toBe('role1');
                // permission level should not have been changed
                expect(response.body.privateMeta!.roles[0].level).toBe(PermissionLevel.None);
            });

            test('should throw if put responsibilities', async () => {
                // arrange
                const inheritedResponsibilityRole = PermissionRoleForResponsibility.create({
                    responsibilityId: 'responsibilityId',
                    responsibilityGroupId: 'responsibilityGroupId',
                    resources: new Map([
                        [
                            PermissionsResourceType.Webshops,
                            new Map([
                                [
                                    webshop.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Full }),
                                ],
                            ]),
                        ],
                    ]),
                    level: PermissionLevel.Full,
                    accessRights: [AccessRight.MemberReadFinancialData],
                });

                const memberResponsibility = MemberResponsibility.create({
                    permissions: inheritedResponsibilityRole,
                    organizationBased: false,
                    defaultAgeGroupIds: ['test'],
                    organizationTagIds: ['test'],
                    groupPermissionLevel: PermissionLevel.Full,
                });

                const responsibilitiesPatch: PatchableArrayAutoEncoder<MemberResponsibility> =
                    new PatchableArray();

                responsibilitiesPatch.addPut(memberResponsibility);

                const patch = OrganizationStruct.patch({
                    id: organization.id,
                    privateMeta: OrganizationPrivateMetaData.patch({
                        responsibilities: responsibilitiesPatch,
                    }),
                });

                // act
                await expect(
                    patchOrganization({
                        patch,
                        organization,
                        token,
                    }),
                ).rejects.toThrow('You do not have permissions to add responsibilities');
            });

            test('should only be able to patch resources of responsibilities', async () => {
                // arrange
                const inheritedResponsibilityRole = PermissionRoleForResponsibility.create({
                    name: 'name1',
                    responsibilityId: 'doesnotmatter',
                    responsibilityGroupId: 'doesnotmatter',
                });

                const memberResponsibility = MemberResponsibility.create({
                    name: 'memberResponsibility1',
                    description: 'description1',
                    permissions: inheritedResponsibilityRole,
                });

                organization.privateMeta.responsibilities = [memberResponsibility];

                await organization.save();

                const responsibilitiesPatch: PatchableArrayAutoEncoder<MemberResponsibility> =
                    new PatchableArray();

                responsibilitiesPatch.addPatch(
                    MemberResponsibility.patch({
                        id: memberResponsibility.id,
                        name: 'new name',
                        description: 'new description',
                        permissions: PermissionRoleForResponsibility.patch({
                            name: 'new name',
                            level: PermissionLevel.Full,
                            id: inheritedResponsibilityRole.id,
                            resources: new PatchMap([
                                [
                                    PermissionsResourceType.Webshops,
                                    new Map([
                                        [
                                            webshop.id,
                                            ResourcePermissions.create({
                                                level: PermissionLevel.Full,
                                            }),
                                        ],
                                    ]),
                                ],
                            ]),
                        }),
                    }),
                );

                const patch = OrganizationStruct.patch({
                    id: organization.id,
                    privateMeta: OrganizationPrivateMetaData.patch({
                        responsibilities: responsibilitiesPatch,
                    }),
                });

                // act
                const response = await patchOrganization({
                    patch,
                    organization,
                    token,
                });

                // assert
                expect(response.body).toBeDefined();
                expect(response.body.privateMeta).not.toBeNull();

                // responsibilities
                expect(response.body.privateMeta!.responsibilities).toHaveLength(1);
                expect(response.body.privateMeta!.responsibilities[0].id).toBe(
                    memberResponsibility.id,
                );
                expect(response.body.privateMeta!.responsibilities[0].permissions).not.toBeNull();
                expect(
                    response.body.privateMeta!.responsibilities[0].permissions?.resources.size,
                ).toBe(1);

                // other fields should not have changed
                expect(response.body.privateMeta!.responsibilities[0].name).toBe(
                    'memberResponsibility1',
                );
                expect(response.body.privateMeta!.responsibilities[0].description).toBe(
                    'description1',
                );
                expect(response.body.privateMeta!.responsibilities[0].permissions?.name).toBe(
                    'name1',
                );
                expect(response.body.privateMeta!.responsibilities[0].permissions?.level).toBe(
                    PermissionLevel.None,
                );
            });

            test('should be able to put limited inherited responsibility roles', async () => {
                // arrange
                const inheritedResponsibilityRole = PermissionRoleForResponsibility.create({
                    responsibilityId: 'responsibilityId',
                    responsibilityGroupId: 'responsibilityGroupId',
                    resources: new Map([
                        [
                            PermissionsResourceType.Webshops,
                            new Map([
                                [
                                    webshop.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Full }),
                                ],
                            ]),
                        ],
                    ]),
                    level: PermissionLevel.Full,
                    accessRights: [AccessRight.MemberReadFinancialData],
                });

                const inheritedResponsibilityRolesPatch: PatchableArrayAutoEncoder<PermissionRoleForResponsibility> =
                    new PatchableArray();

                inheritedResponsibilityRolesPatch.addPut(inheritedResponsibilityRole);

                const patch = OrganizationStruct.patch({
                    id: organization.id,
                    privateMeta: OrganizationPrivateMetaData.patch({
                        inheritedResponsibilityRoles: inheritedResponsibilityRolesPatch,
                    }),
                });

                // act
                const response = await patchOrganization({
                    patch,
                    organization,
                    token,
                });

                // assert
                expect(response.body).toBeDefined();
                expect(response.body.privateMeta).not.toBeNull();

                // inherited responsibility roles
                expect(response.body.privateMeta!.inheritedResponsibilityRoles).toHaveLength(1);
                expect(response.body.privateMeta!.inheritedResponsibilityRoles[0].id).toBe(
                    inheritedResponsibilityRole.id,
                );
                expect(
                    response.body.privateMeta!.inheritedResponsibilityRoles[0].resources.size,
                ).toBe(1);
                expect(
                    response.body.privateMeta!.inheritedResponsibilityRoles[0].responsibilityId,
                ).toBe('responsibilityId');
                expect(
                    response.body.privateMeta!.inheritedResponsibilityRoles[0]
                        .responsibilityGroupId,
                ).toBe('responsibilityGroupId');

                // other fields should be default fields and not be set
                expect(response.body.privateMeta!.inheritedResponsibilityRoles[0].level).toBe(
                    PermissionLevel.None,
                );
                expect(
                    response.body.privateMeta!.inheritedResponsibilityRoles[0].accessRights,
                ).toEqual([]);
            });

            test('should only be able to patch resources of inherited responsibility roles', async () => {
                // arrange
                const inheritedResponsibilityRole = PermissionRoleForResponsibility.create({
                    responsibilityId: 'responsibilityId',
                    responsibilityGroupId: 'responsibilityGroupId',
                    name: 'name1',
                });

                organization.privateMeta.inheritedResponsibilityRoles = [
                    inheritedResponsibilityRole,
                ];

                await organization.save();

                const inheritedResponsibilityRolesPatch: PatchableArrayAutoEncoder<PermissionRoleForResponsibility> =
                    new PatchableArray();

                inheritedResponsibilityRolesPatch.addPatch(
                    PermissionRoleForResponsibility.patch({
                        id: inheritedResponsibilityRole.id,
                        name: 'new name',
                        responsibilityId: 'new id',
                        responsibilityGroupId: 'new group id',
                        level: PermissionLevel.Full,
                        resources: new PatchMap([
                            [
                                PermissionsResourceType.Webshops,
                                new Map([
                                    [
                                        webshop.id,
                                        ResourcePermissions.create({ level: PermissionLevel.Full }),
                                    ],
                                ]),
                            ],
                        ]),
                    }),
                );

                const patch = OrganizationStruct.patch({
                    id: organization.id,
                    privateMeta: OrganizationPrivateMetaData.patch({
                        inheritedResponsibilityRoles: inheritedResponsibilityRolesPatch,
                    }),
                });

                // act
                const response = await patchOrganization({
                    patch,
                    organization,
                    token,
                });

                // assert
                expect(response.body).toBeDefined();
                expect(response.body.privateMeta).not.toBeNull();

                // inherited responsibility roles
                expect(response.body.privateMeta!.inheritedResponsibilityRoles).toHaveLength(1);
                expect(response.body.privateMeta!.inheritedResponsibilityRoles[0].id).toBe(
                    inheritedResponsibilityRole.id,
                );
                expect(
                    response.body.privateMeta!.inheritedResponsibilityRoles[0].resources.size,
                ).toBe(1);

                // other fields should not have changed
                expect(response.body.privateMeta!.inheritedResponsibilityRoles[0].name).toBe(
                    'name1',
                );
                expect(
                    response.body.privateMeta!.inheritedResponsibilityRoles[0].responsibilityId,
                ).toBe('responsibilityId');
                expect(
                    response.body.privateMeta!.inheritedResponsibilityRoles[0]
                        .responsibilityGroupId,
                ).toBe('responsibilityGroupId');
                expect(response.body.privateMeta!.inheritedResponsibilityRoles[0].level).toBe(
                    PermissionLevel.None,
                );
            });
        });

        describe('no full access to webshop', () => {
            let organization: Organization;
            let webshop: Webshop;
            let usersWithoutFullAccess: { user: User; token: Token }[];

            beforeAll(async () => {
                const createWebshopRole = PermissionRoleDetailed.create({
                    accessRights: [AccessRight.OrganizationCreateWebshops],
                });

                organization = await new OrganizationFactory({
                    roles: [createWebshopRole],
                }).create();
                webshop = await new WebshopFactory({ organizationId: organization.id }).create();

                const userWithReadAccess = await new UserFactory({
                    organization,
                    permissions: Permissions.create({
                        level: PermissionLevel.None,
                        roles: [createWebshopRole],
                        resources: new Map([
                            [
                                PermissionsResourceType.Webshops,
                                new Map([
                                    [
                                        webshop.id,
                                        ResourcePermissions.create({ level: PermissionLevel.Read }),
                                    ],
                                ]),
                            ],
                        ]),
                    }),
                }).create();

                const userWithReadAccessToken =
                    await SessionService.createSession(userWithReadAccess);

                const userWithWriteAccess = await new UserFactory({
                    organization,
                    permissions: Permissions.create({
                        level: PermissionLevel.None,
                        roles: [createWebshopRole],
                        resources: new Map([
                            [
                                PermissionsResourceType.Webshops,
                                new Map([
                                    [
                                        webshop.id,
                                        ResourcePermissions.create({ level: PermissionLevel.Read }),
                                    ],
                                ]),
                            ],
                        ]),
                    }),
                }).create();

                const userWithWriteAccessToken =
                    await SessionService.createSession(userWithReadAccess);

                const otherWebshop = await new WebshopFactory({
                    organizationId: organization.id,
                }).create();

                const userWithFullAccessForOtherWebshop = await new UserFactory({
                    organization,
                    permissions: Permissions.create({
                        level: PermissionLevel.None,
                        roles: [createWebshopRole],
                        resources: new Map([
                            [
                                PermissionsResourceType.Webshops,
                                new Map([
                                    [
                                        otherWebshop.id,
                                        ResourcePermissions.create({ level: PermissionLevel.Full }),
                                    ],
                                ]),
                            ],
                        ]),
                    }),
                }).create();

                const userWithFullAccessForOtherWebshopToken =
                    await SessionService.createSession(userWithReadAccess);

                usersWithoutFullAccess = [
                    { user: userWithReadAccess, token: userWithReadAccessToken },
                    { user: userWithWriteAccess, token: userWithWriteAccessToken },
                    {
                        user: userWithFullAccessForOtherWebshop,
                        token: userWithFullAccessForOtherWebshopToken,
                    },
                ];
            });

            test('should not be able to put roles', async () => {
                const roleName = 'test role 1';

                const role1 = PermissionRoleDetailed.create({
                    name: roleName,
                    resources: new Map([
                        [
                            PermissionsResourceType.Webshops,
                            new Map([
                                [
                                    webshop.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Full }),
                                ],
                            ]),
                        ],
                    ]),
                });

                const rolesPatch: PatchableArrayAutoEncoder<PermissionRoleDetailed> =
                    new PatchableArray();

                rolesPatch.addPut(role1);

                const patch = OrganizationStruct.patch({
                    id: organization.id,
                    privateMeta: OrganizationPrivateMetaData.patch({
                        roles: rolesPatch,
                    }),
                });

                // act and assert

                for (const { token } of usersWithoutFullAccess) {
                    await expect(
                        patchOrganization({
                            patch,
                            organization,
                            token,
                        }),
                    ).rejects.toThrow('You do not have permissions to add roles');
                }
            });

            test('should not be able to patch roles', async () => {
                // arrange
                const role1 = PermissionRoleDetailed.create({});
                organization.privateMeta.roles = [role1, ...organization.privateMeta.roles];

                await organization.save();

                const rolesPatch: PatchableArrayAutoEncoder<PermissionRoleDetailed> =
                    new PatchableArray();

                rolesPatch.addPatch(
                    PermissionRoleDetailed.patch({
                        id: role1.id,
                        resources: new PatchMap([
                            [
                                PermissionsResourceType.Webshops,
                                new Map([
                                    [
                                        webshop.id,
                                        ResourcePermissions.create({ level: PermissionLevel.Full }),
                                    ],
                                ]),
                            ],
                        ]),
                    }),
                );

                const patch = OrganizationStruct.patch({
                    id: organization.id,
                    privateMeta: OrganizationPrivateMetaData.patch({
                        roles: rolesPatch,
                    }),
                });

                // act and assert
                for (const { token } of usersWithoutFullAccess) {
                    await expect(
                        patchOrganization({
                            patch,
                            organization,
                            token,
                        }),
                    ).rejects.toThrow('You do not have permissions to edit roles');
                }
            });

            test('should not be able to put responsibilities', async () => {
                // arrange
                const inheritedResponsibilityRole = PermissionRoleForResponsibility.create({
                    responsibilityId: 'doesnotmatter',
                    responsibilityGroupId: 'doesnotmatter',
                    resources: new Map([
                        [
                            PermissionsResourceType.Webshops,
                            new Map([
                                [
                                    webshop.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Full }),
                                ],
                            ]),
                        ],
                    ]),
                });

                const memberResponsibility = MemberResponsibility.create({
                    permissions: inheritedResponsibilityRole,
                });

                const responsibilitiesPatch: PatchableArrayAutoEncoder<MemberResponsibility> =
                    new PatchableArray();

                responsibilitiesPatch.addPut(memberResponsibility);

                const patch = OrganizationStruct.patch({
                    id: organization.id,
                    privateMeta: OrganizationPrivateMetaData.patch({
                        responsibilities: responsibilitiesPatch,
                    }),
                });

                // act and assert
                for (const { token } of usersWithoutFullAccess) {
                    await expect(
                        patchOrganization({
                            patch,
                            organization,
                            token,
                        }),
                    ).rejects.toThrow('You do not have permissions to add responsibilities');
                }
            });

            test('should not be able to patch responsibilities', async () => {
                // arrange
                const inheritedResponsibilityRole = PermissionRoleForResponsibility.create({
                    responsibilityId: 'doesnotmatter',
                    responsibilityGroupId: 'doesnotmatter',
                });

                const memberResponsibility = MemberResponsibility.create({
                    permissions: inheritedResponsibilityRole,
                });

                organization.privateMeta.responsibilities = [memberResponsibility];

                await organization.save();

                const responsibilitiesPatch: PatchableArrayAutoEncoder<MemberResponsibility> =
                    new PatchableArray();

                responsibilitiesPatch.addPatch(
                    MemberResponsibility.patch({
                        id: memberResponsibility.id,
                        permissions: PermissionRoleForResponsibility.patch({
                            id: inheritedResponsibilityRole.id,
                            resources: new PatchMap([
                                [
                                    PermissionsResourceType.Webshops,
                                    new Map([
                                        [
                                            webshop.id,
                                            ResourcePermissions.create({
                                                level: PermissionLevel.Full,
                                            }),
                                        ],
                                    ]),
                                ],
                            ]),
                        }),
                    }),
                );

                const patch = OrganizationStruct.patch({
                    id: organization.id,
                    privateMeta: OrganizationPrivateMetaData.patch({
                        responsibilities: responsibilitiesPatch,
                    }),
                });

                // act and assert
                for (const { token } of usersWithoutFullAccess) {
                    await expect(
                        patchOrganization({
                            patch,
                            organization,
                            token,
                        }),
                    ).rejects.toThrow('You do not have permissions to edit responsibilities');
                }
            });

            test('should not be able to put inherited responsibility roles', async () => {
                // arrange
                const inheritedResponsibilityRole = PermissionRoleForResponsibility.create({
                    responsibilityId: 'doesnotmatter',
                    responsibilityGroupId: 'doesnotmatter',
                    resources: new Map([
                        [
                            PermissionsResourceType.Webshops,
                            new Map([
                                [
                                    webshop.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Full }),
                                ],
                            ]),
                        ],
                    ]),
                });

                const inheritedResponsibilityRolesPatch: PatchableArrayAutoEncoder<PermissionRoleForResponsibility> =
                    new PatchableArray();

                inheritedResponsibilityRolesPatch.addPut(inheritedResponsibilityRole);

                const patch = OrganizationStruct.patch({
                    id: organization.id,
                    privateMeta: OrganizationPrivateMetaData.patch({
                        inheritedResponsibilityRoles: inheritedResponsibilityRolesPatch,
                    }),
                });

                // act and assert
                for (const { token } of usersWithoutFullAccess) {
                    await expect(
                        patchOrganization({
                            patch,
                            organization,
                            token,
                        }),
                    ).rejects.toThrow(
                        'You do not have permissions to add inherited responsibility roles',
                    );
                }
            });

            test('should not be able to patch inherited responsibility roles', async () => {
                // arrange
                const inheritedResponsibilityRole = PermissionRoleForResponsibility.create({
                    responsibilityId: 'doesnotmatter',
                    responsibilityGroupId: 'doesnotmatter',
                });

                organization.privateMeta.inheritedResponsibilityRoles = [
                    inheritedResponsibilityRole,
                ];

                await organization.save();

                const inheritedResponsibilityRolesPatch: PatchableArrayAutoEncoder<PermissionRoleForResponsibility> =
                    new PatchableArray();

                inheritedResponsibilityRolesPatch.addPatch(
                    PermissionRoleForResponsibility.patch({
                        id: inheritedResponsibilityRole.id,
                        resources: new PatchMap([
                            [
                                PermissionsResourceType.Webshops,
                                new Map([
                                    [
                                        webshop.id,
                                        ResourcePermissions.create({ level: PermissionLevel.Full }),
                                    ],
                                ]),
                            ],
                        ]),
                    }),
                );

                const patch = OrganizationStruct.patch({
                    id: organization.id,
                    privateMeta: OrganizationPrivateMetaData.patch({
                        inheritedResponsibilityRoles: inheritedResponsibilityRolesPatch,
                    }),
                });

                // act and assert
                for (const { token } of usersWithoutFullAccess) {
                    await expect(
                        patchOrganization({
                            patch,
                            organization,
                            token,
                        }),
                    ).rejects.toThrow(
                        'You do not have permissions to edit inherited responsibility roles',
                    );
                }
            });
        });

        describe('full access to webshop but extra resource without access', () => {
            let organization: Organization;
            let webshop: Webshop;
            let token: Token;

            beforeAll(async () => {
                const createWebshopRole = PermissionRoleDetailed.create({
                    accessRights: [AccessRight.OrganizationCreateWebshops],
                });

                organization = await new OrganizationFactory({
                    roles: [createWebshopRole],
                }).create();
                webshop = await new WebshopFactory({ organizationId: organization.id }).create();
                const user = await new UserFactory({
                    organization,
                    permissions: Permissions.create({
                        level: PermissionLevel.None,
                        roles: [createWebshopRole],
                        resources: new Map([
                            [
                                PermissionsResourceType.Webshops,
                                new Map([
                                    [
                                        webshop.id,
                                        ResourcePermissions.create({ level: PermissionLevel.Full }),
                                    ],
                                ]),
                            ],
                        ]),
                    }),
                }).create();

                token = await SessionService.createSession(user);
            });

            test('should not be able to put roles', async () => {
                const roleName = 'test role 1';

                const otherGroup = await new GroupFactory({ organization }).create();

                const role1 = PermissionRoleDetailed.create({
                    name: roleName,
                    resources: new Map([
                        [
                            PermissionsResourceType.Webshops,
                            new Map([
                                [
                                    webshop.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Full }),
                                ],
                            ]),
                        ],
                        [
                            PermissionsResourceType.Groups,
                            new Map([
                                [
                                    otherGroup.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Full }),
                                ],
                            ]),
                        ],
                    ]),
                });

                const rolesPatch: PatchableArrayAutoEncoder<PermissionRoleDetailed> =
                    new PatchableArray();

                rolesPatch.addPut(role1);

                const patch = OrganizationStruct.patch({
                    id: organization.id,
                    privateMeta: OrganizationPrivateMetaData.patch({
                        roles: rolesPatch,
                    }),
                });

                // act and assert
                await expect(
                    patchOrganization({
                        patch,
                        organization,
                        token,
                    }),
                ).rejects.toThrow('You do not have permissions to add roles');
            });

            test('should not be able to patch roles', async () => {
                // arrange
                const role1 = PermissionRoleDetailed.create({});
                organization.privateMeta.roles = [role1, ...organization.privateMeta.roles];

                await organization.save();

                const rolesPatch: PatchableArrayAutoEncoder<PermissionRoleDetailed> =
                    new PatchableArray();

                const otherGroup = await new GroupFactory({ organization }).create();

                rolesPatch.addPatch(
                    PermissionRoleDetailed.patch({
                        id: role1.id,
                        resources: new PatchMap([
                            [
                                PermissionsResourceType.Webshops,
                                new Map([
                                    [
                                        webshop.id,
                                        ResourcePermissions.create({ level: PermissionLevel.Full }),
                                    ],
                                ]),
                            ],
                            [
                                PermissionsResourceType.Groups,
                                new Map([
                                    [
                                        otherGroup.id,
                                        ResourcePermissions.create({ level: PermissionLevel.Full }),
                                    ],
                                ]),
                            ],
                        ]),
                    }),
                );

                const patch = OrganizationStruct.patch({
                    id: organization.id,
                    privateMeta: OrganizationPrivateMetaData.patch({
                        roles: rolesPatch,
                    }),
                });

                // act and assert
                await expect(
                    patchOrganization({
                        patch,
                        organization,
                        token,
                    }),
                ).rejects.toThrow('You do not have permissions to edit roles');
            });

            test('should not be able to put responsibilities', async () => {
                // arrange
                const otherGroup = await new GroupFactory({ organization }).create();

                const inheritedResponsibilityRole = PermissionRoleForResponsibility.create({
                    responsibilityId: 'doesnotmatter',
                    responsibilityGroupId: 'doesnotmatter',
                    resources: new Map([
                        [
                            PermissionsResourceType.Webshops,
                            new Map([
                                [
                                    webshop.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Full }),
                                ],
                            ]),
                        ],
                        [
                            PermissionsResourceType.Groups,
                            new Map([
                                [
                                    otherGroup.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Full }),
                                ],
                            ]),
                        ],
                    ]),
                });

                const memberResponsibility = MemberResponsibility.create({
                    permissions: inheritedResponsibilityRole,
                });

                const responsibilitiesPatch: PatchableArrayAutoEncoder<MemberResponsibility> =
                    new PatchableArray();

                responsibilitiesPatch.addPut(memberResponsibility);

                const patch = OrganizationStruct.patch({
                    id: organization.id,
                    privateMeta: OrganizationPrivateMetaData.patch({
                        responsibilities: responsibilitiesPatch,
                    }),
                });

                // act and assert
                await expect(
                    patchOrganization({
                        patch,
                        organization,
                        token,
                    }),
                ).rejects.toThrow('You do not have permissions to add responsibilities');
            });

            test('should not be able to patch responsibilities', async () => {
                // arrange
                const inheritedResponsibilityRole = PermissionRoleForResponsibility.create({
                    responsibilityId: 'doesnotmatter',
                    responsibilityGroupId: 'doesnotmatter',
                });

                const memberResponsibility = MemberResponsibility.create({
                    permissions: inheritedResponsibilityRole,
                });

                organization.privateMeta.responsibilities = [memberResponsibility];

                await organization.save();

                const responsibilitiesPatch: PatchableArrayAutoEncoder<MemberResponsibility> =
                    new PatchableArray();

                const otherGroup = await new GroupFactory({ organization }).create();

                responsibilitiesPatch.addPatch(
                    MemberResponsibility.patch({
                        id: memberResponsibility.id,
                        permissions: PermissionRoleForResponsibility.patch({
                            id: inheritedResponsibilityRole.id,
                            resources: new PatchMap([
                                [
                                    PermissionsResourceType.Webshops,
                                    new Map([
                                        [
                                            webshop.id,
                                            ResourcePermissions.create({
                                                level: PermissionLevel.Full,
                                            }),
                                        ],
                                    ]),
                                ],
                                [
                                    PermissionsResourceType.Groups,
                                    new Map([
                                        [
                                            otherGroup.id,
                                            ResourcePermissions.create({
                                                level: PermissionLevel.Full,
                                            }),
                                        ],
                                    ]),
                                ],
                            ]),
                        }),
                    }),
                );

                const patch = OrganizationStruct.patch({
                    id: organization.id,
                    privateMeta: OrganizationPrivateMetaData.patch({
                        responsibilities: responsibilitiesPatch,
                    }),
                });

                // act and assert
                await expect(
                    patchOrganization({
                        patch,
                        organization,
                        token,
                    }),
                ).rejects.toThrow('You do not have permissions to edit responsibilities');
            });

            test('should not be able to put inherited responsibility roles', async () => {
                // arrange
                const otherGroup = await new GroupFactory({ organization }).create();

                const inheritedResponsibilityRole = PermissionRoleForResponsibility.create({
                    responsibilityId: 'doesnotmatter',
                    responsibilityGroupId: 'doesnotmatter',
                    resources: new Map([
                        [
                            PermissionsResourceType.Webshops,
                            new Map([
                                [
                                    webshop.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Full }),
                                ],
                            ]),
                        ],
                        [
                            PermissionsResourceType.Groups,
                            new Map([
                                [
                                    otherGroup.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Full }),
                                ],
                            ]),
                        ],
                    ]),
                });

                const inheritedResponsibilityRolesPatch: PatchableArrayAutoEncoder<PermissionRoleForResponsibility> =
                    new PatchableArray();

                inheritedResponsibilityRolesPatch.addPut(inheritedResponsibilityRole);

                const patch = OrganizationStruct.patch({
                    id: organization.id,
                    privateMeta: OrganizationPrivateMetaData.patch({
                        inheritedResponsibilityRoles: inheritedResponsibilityRolesPatch,
                    }),
                });

                // act and assert
                await expect(
                    patchOrganization({
                        patch,
                        organization,
                        token,
                    }),
                ).rejects.toThrow(
                    'You do not have permissions to add inherited responsibility roles',
                );
            });

            test('should not be able to patch inherited responsibility roles', async () => {
                // arrange
                const inheritedResponsibilityRole = PermissionRoleForResponsibility.create({
                    responsibilityId: 'doesnotmatter',
                    responsibilityGroupId: 'doesnotmatter',
                });

                const otherGroup = await new GroupFactory({ organization }).create();

                organization.privateMeta.inheritedResponsibilityRoles = [
                    inheritedResponsibilityRole,
                ];

                await organization.save();

                const inheritedResponsibilityRolesPatch: PatchableArrayAutoEncoder<PermissionRoleForResponsibility> =
                    new PatchableArray();

                inheritedResponsibilityRolesPatch.addPatch(
                    PermissionRoleForResponsibility.patch({
                        id: inheritedResponsibilityRole.id,
                        resources: new PatchMap([
                            [
                                PermissionsResourceType.Webshops,
                                new Map([
                                    [
                                        webshop.id,
                                        ResourcePermissions.create({ level: PermissionLevel.Full }),
                                    ],
                                ]),
                            ],
                            [
                                PermissionsResourceType.Groups,
                                new Map([
                                    [
                                        otherGroup.id,
                                        ResourcePermissions.create({ level: PermissionLevel.Full }),
                                    ],
                                ]),
                            ],
                        ]),
                    }),
                );

                const patch = OrganizationStruct.patch({
                    id: organization.id,
                    privateMeta: OrganizationPrivateMetaData.patch({
                        inheritedResponsibilityRoles: inheritedResponsibilityRolesPatch,
                    }),
                });

                // act and assert
                await expect(
                    patchOrganization({
                        patch,
                        organization,
                        token,
                    }),
                ).rejects.toThrow(
                    'You do not have permissions to edit inherited responsibility roles',
                );
            });
        });
    });

    describe('Edit access to event', () => {
        let organization: Organization;

        beforeEach(async () => {
            const period = await new RegistrationPeriodFactory({
                startDate: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
                endDate: new Date(Date.now() + 300 * 24 * 60 * 60 * 1000),
            }).create();
            organization = await new OrganizationFactory({ period }).create();
        });

        const createUserWithGroupAccess = async (groupPermissions: ResourcePermissions) => {
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    resources: new Map([
                        [
                            PermissionsResourceType.Groups,
                            new Map([[PermissionsResourceKey.CurrentPeriod, groupPermissions]]),
                        ],
                    ]),
                }),
            }).create();
            return await SessionService.createSession(user);
        };

        const grantRoleAccessToEvent = async ({
            token,
            eventId,
        }: {
            token: Token;
            eventId: string;
        }) => {
            const role = PermissionRoleDetailed.create({ name: 'Penningmeester' });
            organization.privateMeta.roles = [role];
            await organization.save();

            const rolesPatch: PatchableArrayAutoEncoder<PermissionRoleDetailed> =
                new PatchableArray();
            rolesPatch.addPatch(
                PermissionRoleDetailed.patch({
                    id: role.id,
                    resources: new PatchMap([
                        [
                            PermissionsResourceType.Events,
                            new PatchMap([
                                [
                                    eventId,
                                    ResourcePermissions.create({ level: PermissionLevel.Full }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            );

            const response = await patchOrganization({
                patch: OrganizationStruct.patch({
                    id: organization.id,
                    privateMeta: OrganizationPrivateMetaData.patch({ roles: rolesPatch }),
                }),
                organization,
                token,
            });
            return response.body.privateMeta!.roles.find((r) => r.id === role.id)!;
        };

        test('an admin who can manage an event can give a role access to that event only', async () => {
            const event = await new EventFactory({ organization }).create();
            const otherOrganizationEvent = await new EventFactory({
                organization: await new OrganizationFactory({}).create(),
            }).create();
            const token = await createUserWithGroupAccess(
                ResourcePermissions.create({
                    level: PermissionLevel.Read,
                    accessRights: [AccessRight.EventWrite],
                }),
            );

            const role = await grantRoleAccessToEvent({ token, eventId: event.id });
            expect(role.resources.get(PermissionsResourceType.Events)?.get(event.id)?.level).toBe(
                PermissionLevel.Full,
            );

            await expect(
                grantRoleAccessToEvent({ token, eventId: PermissionsResourceKey.All }),
            ).rejects.toThrow('You do not have permissions to edit roles');
            await expect(
                grantRoleAccessToEvent({ token, eventId: otherOrganizationEvent.id }),
            ).rejects.toThrow('You do not have permissions to edit roles');
        });

        test('an admin who cannot manage an event cannot give a role access to it', async () => {
            const event = await new EventFactory({ organization }).create();
            const token = await createUserWithGroupAccess(
                ResourcePermissions.create({ level: PermissionLevel.Read }),
            );

            await expect(grantRoleAccessToEvent({ token, eventId: event.id })).rejects.toThrow(
                'You do not have permissions to edit roles',
            );
        });
    });

    describe('checking the VAT number of a changed company', () => {
        const address = Address.create({
            street: 'Demostraat',
            number: '12',
            city: 'Gent',
            postalCode: '9000',
            country: Country.Belgium,
        });

        afterEach(() => {
            vi.restoreAllMocks();
        });

        async function patchCompany(data: Partial<Company>) {
            const organization = await new OrganizationFactory({}).create();
            const company = Company.create({
                name: 'Demo Company',
                VATNumber: 'BE0411905847',
                companyNumber: '0411905847',
                address,
            });
            organization.meta.companies = [company];
            await organization.save();
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);
            const checkCompany = vi.spyOn(ViesService, 'checkCompany').mockResolvedValue(undefined);

            const companies: PatchableArrayAutoEncoder<Company> = new PatchableArray();
            companies.addPatch(Company.patch({ id: company.id, ...data }));
            const response = await patchOrganization({
                patch: OrganizationStruct.patch({
                    id: organization.id,
                    meta: OrganizationMetaData.patch({ companies }),
                }),
                organization,
                token,
            });
            return { checkCompany, company: response.body.meta.companies[0] };
        }

        test('changing only the legal form does not check it again', async () => {
            const { checkCompany, company } = await patchCompany({
                legalForm: CompanyLegalForm.Association,
            });
            expect(company).toMatchObject({
                VATNumber: 'BE0411905847',
                legalForm: CompanyLegalForm.Association,
            });
            expect(checkCompany).not.toHaveBeenCalled();
        });

        test.each<Partial<Company>>([
            { name: 'Other Company' },
            { address: Address.create({ ...address, street: 'Voorbeeldstraat' }) },
            { companyNumber: '0403170701' },
            { VATNumber: 'BE0403170701' },
        ])('changing %o checks it again', async (data) => {
            const { checkCompany } = await patchCompany(data);
            expect(checkCompany).toHaveBeenCalledOnce();
        });

        test('a new company does not use an old answer that it is not liable for VAT', async () => {
            await ViesCachedResult.saveResult('BE0411905847', false, new Date());
            const vies = new ViesMocker();
            vies.validNumbers.add('0411905847');
            vies.start();

            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const companies: PatchableArrayAutoEncoder<Company> = new PatchableArray();
            companies.addPut(
                Company.create({ name: 'Demo Company', companyNumber: '0411905847', address }),
            );

            try {
                const response = await patchOrganization({
                    patch: OrganizationStruct.patch({
                        id: organization.id,
                        meta: OrganizationMetaData.patch({ companies }),
                    }),
                    organization,
                    token: await SessionService.createSession(user),
                });
                expect(response.body.meta.companies[0].VATNumber).toBe('BE0411905847');
            } finally {
                vies.stop();
            }
        });

        test.each([
            { isLiable: true, VATNumber: 'BE0411905847' },
            { isLiable: false, VATNumber: null },
        ])(
            'removing only the VAT number asks VIES again: liable $isLiable',
            async ({ isLiable, VATNumber }) => {
                const vies = new ViesMocker();
                if (isLiable) {
                    vies.validNumbers.add('0411905847');
                }
                vies.start();

                const organization = await new OrganizationFactory({}).create();
                const company = Company.create({
                    name: 'Demo Company',
                    companyNumber: '0411905847',
                    VATNumber: 'BE0411905847',
                    address,
                });
                organization.meta.companies = [company];
                await organization.save();
                const user = await new UserFactory({
                    organization,
                    permissions: Permissions.create({ level: PermissionLevel.Full }),
                }).create();
                const companies: PatchableArrayAutoEncoder<Company> = new PatchableArray();
                companies.addPatch(Company.patch({ id: company.id, VATNumber: null }));

                try {
                    const response = await patchOrganization({
                        patch: OrganizationStruct.patch({
                            id: organization.id,
                            meta: OrganizationMetaData.patch({ companies }),
                        }),
                        organization,
                        token: await SessionService.createSession(user),
                    });
                    expect(response.body.meta.companies[0]).toMatchObject({
                        companyNumber: '0411905847',
                        VATNumber,
                    });
                } finally {
                    vies.stop();
                }
            },
        );

        describe('a Belgian company that is not liable for VAT is saved without VAT number', () => {
            const saved = Company.create({
                name: 'Demo Company',
                companyNumber: '0411905847',
                VATNumber: 'BE0411905847',
                address,
            });

            async function saveCompanies(
                before: Company[],
                companies: PatchableArrayAutoEncoder<Company> | Company[],
            ) {
                const organization = await new OrganizationFactory({}).create();
                organization.meta.companies = before;
                await organization.save();
                const user = await new UserFactory({
                    organization,
                    permissions: Permissions.create({ level: PermissionLevel.Full }),
                }).create();
                const vies = new ViesMocker();
                vies.start();

                try {
                    const response = await patchOrganization({
                        patch: OrganizationStruct.patch({
                            id: organization.id,
                            meta: OrganizationMetaData.patch({ companies: companies as any }),
                        }),
                        organization,
                        token: await SessionService.createSession(user),
                    });
                    return response.body.meta.companies;
                } finally {
                    vies.stop();
                }
            }

            test('when something else changes', async () => {
                const companies: PatchableArrayAutoEncoder<Company> = new PatchableArray();
                companies.addPatch(Company.patch({ id: saved.id, name: 'Other name' }));
                expect((await saveCompanies([saved.clone()], companies))[0]).toMatchObject({
                    name: 'Other name',
                    companyNumber: '0411905847',
                    VATNumber: null,
                });
            });

            test('when it is new', async () => {
                const companies: PatchableArrayAutoEncoder<Company> = new PatchableArray();
                companies.addPut(saved.clone());
                expect((await saveCompanies([], companies))[0]).toMatchObject({
                    companyNumber: '0411905847',
                    VATNumber: null,
                });
            });

            test('when all companies are replaced', async () => {
                expect((await saveCompanies([], [saved.clone()]))[0]).toMatchObject({
                    companyNumber: '0411905847',
                    VATNumber: null,
                });
            });
        });
    });

    describe('changing companies while VIES is unavailable', () => {
        const address = Address.create({
            street: 'Demostraat',
            number: '12',
            city: 'Gent',
            postalCode: '9000',
            country: Country.Belgium,
        });
        const saved = Company.create({
            name: 'Demo Company',
            companyNumber: '0403170701',
            VATNumber: 'BE0403170701',
            address,
        });

        async function patchCompanies(companies: PatchableArrayAutoEncoder<Company> | Company[]) {
            nock('https://ec.europa.eu')
                .persist()
                .post('/taxation_customs/vies/rest-api/check-vat-number')
                .reply(500, {});
            const organization = await new OrganizationFactory({}).create();
            organization.meta.companies = [saved.clone()];
            await organization.save();
            await ViesCachedResult.saveResult(saved.VATNumber!, true, new Date());
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            try {
                const response = await patchOrganization({
                    patch: OrganizationStruct.patch({
                        id: organization.id,
                        meta: OrganizationMetaData.patch({ companies: companies as any }),
                    }),
                    organization,
                    token: await SessionService.createSession(user),
                });
                return response.body.meta.companies;
            } finally {
                resetNock();
            }
        }

        test('a new company number is saved', async () => {
            const companies: PatchableArrayAutoEncoder<Company> = new PatchableArray();
            companies.addPut(
                Company.create({ name: 'New Company', companyNumber: '0202239951', address }),
            );
            expect((await patchCompanies(companies))[1]).toMatchObject({
                companyNumber: '0202239951',
                VATNumber: null,
            });
        });

        test('the VAT number stays when the same company number is filled in again', async () => {
            const companies: PatchableArrayAutoEncoder<Company> = new PatchableArray();
            companies.addPatch(
                Company.patch({ id: saved.id, companyNumber: '0403170701', VATNumber: null }),
            );
            expect((await patchCompanies(companies))[0].VATNumber).toBe('BE0403170701');
        });

        test('the VAT number stays when all companies are replaced', async () => {
            const companies = await patchCompanies([saved.patch({ name: 'Other name' })]);
            expect(companies[0]).toMatchObject({ name: 'Other name', VATNumber: 'BE0403170701' });
        });
    });

    describe('custom PEPPOL endpoint id on companies', () => {
        const belgianAddress = () =>
            Address.create({
                street: 'Demostraat',
                number: '12',
                city: 'Gent',
                postalCode: '9000',
                country: Country.Belgium,
            });

        function mockDirectoryFound(schemeID: string, id: string, entityName = 'Directory Name') {
            return nock('https://directory.peppol.eu')
                .get('/search/1.0/json')
                .query({ participant: `iso6523-actorid-upis::${schemeID}:${id}` })
                .reply(200, {
                    'total-result-count': 1,
                    matches: [
                        {
                            participantID: {
                                scheme: 'iso6523-actorid-upis',
                                value: `${schemeID}:${id}`,
                            },
                            entities: [{ name: [{ name: entityName }] }],
                        },
                    ],
                } as nock.Body);
        }

        afterEach(() => {
            nock.cleanAll();
        });

        const companiesPut = (company: Company): PatchableArrayAutoEncoder<Company> => {
            const arr: PatchableArrayAutoEncoder<Company> = new PatchableArray();
            arr.addPut(company);
            return arr;
        };

        const companiesPatch = (
            patch: AutoEncoderPatchType<Company>,
        ): PatchableArrayAutoEncoder<Company> => {
            const arr: PatchableArrayAutoEncoder<Company> = new PatchableArray();
            arr.addPatch(patch);
            return arr;
        };

        test('a normal organization admin cannot add a company with a custom PEPPOL endpoint id', async () => {
            const scope = mockDirectoryFound('0208', '0123456789');
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            const patch = OrganizationStruct.patch({
                id: organization.id,
                meta: OrganizationMetaData.patch({
                    companies: companiesPut(
                        Company.create({
                            name: 'Demo Company',
                            address: belgianAddress(),
                            customPeppolEndpointId: PeppolEndointId.create({
                                schemeID: '0208',
                                id: '0123456789',
                            }),
                        }),
                    ),
                }),
            });

            await expect(patchOrganization({ patch, organization, token })).rejects.toThrow(
                STExpect.simpleError({
                    code: 'permission_denied',
                    field: 'customPeppolEndpointId',
                }),
            );

            // The directory must not have been contacted: the permission check happens first.
            expect(scope.isDone()).toBe(false);
        });

        test('a normal organization admin cannot patch a custom PEPPOL endpoint id onto an existing company', async () => {
            const organization = await new OrganizationFactory({}).create();
            const company = Company.create({ name: 'Demo Company', address: belgianAddress() });
            organization.meta.companies = [company];
            await organization.save();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            const patch = OrganizationStruct.patch({
                id: organization.id,
                meta: OrganizationMetaData.patch({
                    companies: companiesPatch(
                        Company.patch({
                            id: company.id,
                            customPeppolEndpointId: PeppolEndointId.create({
                                schemeID: '0208',
                                id: '0123456789',
                            }),
                        }),
                    ),
                }),
            });

            await expect(patchOrganization({ patch, organization, token })).rejects.toThrow(
                STExpect.simpleError({
                    code: 'permission_denied',
                    field: 'customPeppolEndpointId',
                }),
            );
        });

        test('a platform admin can set a custom PEPPOL endpoint id that is validated against the directory', async () => {
            const scope = mockDirectoryFound('0088', '5412345000013');
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            const patch = OrganizationStruct.patch({
                id: organization.id,
                meta: OrganizationMetaData.patch({
                    companies: companiesPut(
                        Company.create({
                            name: 'Demo Company',
                            address: belgianAddress(),
                            customPeppolEndpointId: PeppolEndointId.create({
                                schemeID: '0088',
                                id: '5412345000013',
                            }),
                        }),
                    ),
                }),
            });

            const response = await patchOrganization({ patch, organization, token });

            expect(scope.isDone()).toBe(true);
            expect(response.body.meta.companies).toHaveLength(1);
            expect(response.body.meta.companies[0].customPeppolEndpointId).toMatchObject({
                schemeID: '0088',
                id: '5412345000013',
                // The registered entity name from the directory is stored.
                entityName: 'Directory Name',
            });
        });

        test('a client-supplied entityName is ignored and overwritten by the directory value', async () => {
            mockDirectoryFound('0088', '5412345000013', 'Directory Name');
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            const patch = OrganizationStruct.patch({
                id: organization.id,
                meta: OrganizationMetaData.patch({
                    companies: companiesPut(
                        Company.create({
                            name: 'Demo Company',
                            address: belgianAddress(),
                            customPeppolEndpointId: PeppolEndointId.create({
                                schemeID: '0088',
                                id: '5412345000013',
                                entityName: 'Spoofed name',
                            }),
                        }),
                    ),
                }),
            });

            const response = await patchOrganization({ patch, organization, token });

            expect(response.body.meta.companies[0].customPeppolEndpointId?.entityName).toBe(
                'Directory Name',
            );
        });

        test('a KBO custom PEPPOL endpoint id that does not match the company number is rejected', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            const patch = OrganizationStruct.patch({
                id: organization.id,
                meta: OrganizationMetaData.patch({
                    companies: companiesPut(
                        Company.create({
                            name: 'Demo Company',
                            address: belgianAddress(),
                            customPeppolEndpointId: PeppolEndointId.create({
                                schemeID: '0208',
                                id: '9999999999',
                            }),
                        }),
                    ),
                }),
            });

            await expect(patchOrganization({ patch, organization, token })).rejects.toThrow(
                STExpect.simpleError({ code: 'invalid_field', field: 'customPeppolEndpointId' }),
            );
        });

        test('a platform admin gets an error when the custom PEPPOL endpoint id is unknown to the directory', async () => {
            nock('https://directory.peppol.eu')
                .get('/search/1.0/json')
                .query({ participant: 'iso6523-actorid-upis::0088:5412345000013' })
                .reply(200, { 'total-result-count': 0, matches: [] } as nock.Body);

            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            const patch = OrganizationStruct.patch({
                id: organization.id,
                meta: OrganizationMetaData.patch({
                    companies: companiesPut(
                        Company.create({
                            name: 'Demo Company',
                            address: belgianAddress(),
                            customPeppolEndpointId: PeppolEndointId.create({
                                schemeID: '0088',
                                id: '5412345000013',
                            }),
                        }),
                    ),
                }),
            });

            await expect(patchOrganization({ patch, organization, token })).rejects.toThrow(
                STExpect.simpleError({ code: 'invalid_field', field: 'customPeppolEndpointId' }),
            );
        });
    });

    describe('userMode organization', () => {
        beforeEach(async () => {
            TestUtils.setEnvironment('userMode', 'organization');
        });

        test("Can't set period that belongs to no organization", async () => {
            const initialPeriod = await new RegistrationPeriodFactory({}).create();
            const organization = await new OrganizationFactory({}).create();

            organization.periodId = initialPeriod.id;
            await organization.save();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            const newPeriod = await new RegistrationPeriodFactory({}).create();

            const newOrganizationPeriod = new OrganizationRegistrationPeriod();
            newOrganizationPeriod.organizationId = organization.id;
            newOrganizationPeriod.periodId = newPeriod.id;
            await newOrganizationPeriod.save();

            const patch = OrganizationStruct.patch({
                id: organization.id,
                period: OrganizationRegistrationPeriodStruct.patch({
                    id: newOrganizationPeriod.id,
                }),
            });

            await expect(patchOrganization({ patch, organization, token })).rejects.toThrow(
                STExpect.simpleError({ code: 'invalid_field', field: 'period' }),
            );
        });

        test("Can't set period that belongs to other organization", async () => {
            const initialPeriod = await new RegistrationPeriodFactory({}).create();
            const organization = await new OrganizationFactory({}).create();

            organization.periodId = initialPeriod.id;
            await organization.save();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            const otherOrganization = await new OrganizationFactory({}).create();
            const newPeriod = await new RegistrationPeriodFactory({
                organization: otherOrganization,
            }).create();
            const newOrganizationPeriod = new OrganizationRegistrationPeriod();
            newOrganizationPeriod.organizationId = otherOrganization.id;
            newOrganizationPeriod.periodId = newPeriod.id;
            await newOrganizationPeriod.save();

            const patch = OrganizationStruct.patch({
                id: organization.id,
                period: OrganizationRegistrationPeriodStruct.patch({
                    id: newOrganizationPeriod.id,
                }),
            });

            await expect(patchOrganization({ patch, organization, token })).rejects.toThrow(
                STExpect.simpleError({ code: 'invalid_field', field: 'period' }),
            );
        });
    });

    describe('Buckaroo settings', () => {
        afterEach(() => {
            nock.cleanAll();
        });

        test('Patching with the placeholder secret keeps the stored secret', async () => {
            const organization = await new OrganizationFactory({}).create();
            organization.privateMeta.buckarooSettings = BuckarooSettings.create({
                key: 'website-key',
                secret: 'buckaroo-secret',
            });
            await organization.save();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            nock('https://testcheckout.buckaroo.nl')
                .post('/json/Transaction')
                .reply(200, { Key: 'test-key', Status: { Code: { Code: 791 } } });

            const response = await patchOrganization({
                patch: OrganizationStruct.patch({
                    id: organization.id,
                    privateMeta: OrganizationPrivateMetaData.patch({
                        buckarooSettings: BuckarooSettings.patch({
                            key: 'new-website-key',
                            secret: BuckarooSettings.placeholderSecret,
                        }),
                    }),
                }),
                organization,
                token,
            });

            expect(response.body.privateMeta?.buckarooSettings?.secret).toEqual(
                BuckarooSettings.placeholderSecret,
            );

            await organization.refresh();
            expect(organization.privateMeta.buckarooSettings?.secret).toEqual('buckaroo-secret');
            expect(organization.privateMeta.buckarooSettings?.key).toEqual('new-website-key');
        });
    });

    describe('active', () => {
        const createPlatformAdminToken = async () => {
            const user = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            return await SessionService.createSession(user);
        };

        const createInactiveOrganization = async (anonymizeAfter: Date | null = null) => {
            const organization = await new OrganizationFactory({}).create();
            organization.active = false;
            organization.anonymizeAfter = anonymizeAfter;
            await organization.save();
            return organization;
        };

        test('deactivating an organization keeps its data', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            const organization = await new OrganizationFactory({}).create();
            organization.inactivityNoticeAt = new Date();
            await organization.save();
            const token = await createPlatformAdminToken();

            const response = await patchOrganization({
                patch: OrganizationStruct.patch({ id: organization.id, active: false }),
                organization,
                token,
            });
            expect(response.body.anonymizeAfter).toBeNull();

            await organization.refresh();
            expect(organization.active).toBe(false);
            expect(organization.anonymizeAfter).toBeNull();
            expect(organization.inactivityNoticeAt).toBeNull();
        });

        test('deactivating an organization with an anonymization date plans its anonymization', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            const organization = await new OrganizationFactory({}).create();
            const token = await createPlatformAdminToken();
            const anonymizeAfter = new Date('2026-01-15T00:00:00Z');

            const response = await patchOrganization({
                patch: OrganizationStruct.patch({
                    id: organization.id,
                    active: false,
                    anonymizeAfter,
                }),
                organization,
                token,
            });
            expect(response.body.anonymizeAfter).toEqual(anonymizeAfter);

            await organization.refresh();
            expect(organization.active).toBe(false);
            expect(organization.anonymizeAfter).toEqual(anonymizeAfter);
        });

        test('the anonymization date of an inactive organization can be changed and cleared', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            const organization = await createInactiveOrganization();
            const token = await createPlatformAdminToken();
            const anonymizeAfter = new Date('2026-03-01T00:00:00Z');

            await patchOrganization({
                patch: OrganizationStruct.patch({ id: organization.id, anonymizeAfter }),
                organization,
                token,
            });
            await organization.refresh();
            expect(organization.anonymizeAfter).toEqual(anonymizeAfter);

            // Anonymizing started and failed
            await DeletionLogService.add('organization', organization.id);

            await patchOrganization({
                patch: OrganizationStruct.patch({ id: organization.id, anonymizeAfter: null }),
                organization,
                token,
            });
            await organization.refresh();
            expect(organization.active).toBe(false);
            expect(organization.anonymizeAfter).toBeNull();
            expect(
                (await DeletionLogService.getAll()).filter((entry) => entry.id === organization.id),
            ).toHaveLength(0);
        });

        test('activating an organization again cancels the anonymization', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            const organization = await createInactiveOrganization(new Date());
            const token = await createPlatformAdminToken();

            // Anonymizing started and failed
            await DeletionLogService.add('organization', organization.id);

            await patchOrganization({
                patch: OrganizationStruct.patch({ id: organization.id, active: true }),
                organization,
                token,
            });

            await organization.refresh();
            expect(organization.active).toBe(true);
            expect(organization.anonymizeAfter).toBeNull();
            expect(
                (await DeletionLogService.getAll()).filter((entry) => entry.id === organization.id),
            ).toHaveLength(0);
        });

        test('an active organization cannot get an anonymization date', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            const organization = await new OrganizationFactory({}).create();
            const inactive = await createInactiveOrganization();
            const token = await createPlatformAdminToken();

            await expect(
                patchOrganization({
                    patch: OrganizationStruct.patch({
                        id: organization.id,
                        anonymizeAfter: new Date(),
                    }),
                    organization,
                    token,
                }),
            ).rejects.toThrow(STExpect.simpleError({ code: 'organization_active' }));

            // Also not when it is activated in the same request
            await expect(
                patchOrganization({
                    patch: OrganizationStruct.patch({
                        id: inactive.id,
                        active: true,
                        anonymizeAfter: new Date(),
                    }),
                    organization: inactive,
                    token,
                }),
            ).rejects.toThrow(STExpect.simpleError({ code: 'organization_active' }));

            await organization.refresh();
            expect(organization.anonymizeAfter).toBeNull();
            await inactive.refresh();
            expect(inactive.active).toBe(false);
            expect(inactive.anonymizeAfter).toBeNull();
        });

        test('only a platform administrator can change the anonymization date', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            await expect(
                patchOrganization({
                    patch: OrganizationStruct.patch({
                        id: organization.id,
                        anonymizeAfter: new Date(),
                    }),
                    organization,
                    token,
                }),
            ).rejects.toThrow(STExpect.simpleError({ code: 'permission_denied' }));

            await organization.refresh();
            expect(organization.anonymizeAfter).toBeNull();

            const anonymizeAfter = new Date('2026-03-01T00:00:00Z');
            organization.anonymizeAfter = anonymizeAfter;
            await organization.save();

            await expect(
                patchOrganization({
                    patch: OrganizationStruct.patch({ id: organization.id, anonymizeAfter: null }),
                    organization,
                    token,
                }),
            ).rejects.toThrow(STExpect.simpleError({ code: 'permission_denied' }));

            await organization.refresh();
            expect(organization.anonymizeAfter).toEqual(anonymizeAfter);
        });

        test('a patch that repeats the anonymization date changes nothing', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            const anonymizeAfter = new Date('2026-03-01T00:00:00Z');
            const organization = await createInactiveOrganization(anonymizeAfter);
            organization.anonymizedAt = new Date();
            await organization.save();
            const token = await createPlatformAdminToken();

            await patchOrganization({
                patch: OrganizationStruct.patch({
                    id: organization.id,
                    name: 'Renamed',
                    active: false,
                    anonymizeAfter,
                }),
                organization,
                token,
            });

            await organization.refresh();
            expect(organization.name).toBe('Renamed');
            expect(organization.anonymizeAfter).toEqual(anonymizeAfter);
        });

        test('keeps the deletion log entry when the request is refused', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            const organization = await createInactiveOrganization(new Date());
            const token = await createPlatformAdminToken();
            await DeletionLogService.add('organization', organization.id);

            await expect(
                patchOrganization({
                    patch: OrganizationStruct.patch({
                        id: organization.id,
                        active: true,
                        anonymizeAfter: null,
                        // Refused after the organization was activated
                        period: OrganizationRegistrationPeriodStruct.patch({ id: 'unknown' }),
                    }),
                    organization,
                    token,
                }),
            ).rejects.toThrow(STExpect.simpleError({ code: 'invalid_field', field: 'period' }));

            expect(
                (await DeletionLogService.getAll()).filter((entry) => entry.id === organization.id),
            ).toHaveLength(1);
            await DeletionLogService.remove({ type: 'organization', id: organization.id });
        });

        test('an organization that charges other organizations cannot get an anonymization date', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            const organization = await createInactiveOrganization();
            const platform = await Platform.getForEditing();
            const previous = platform.membershipOrganizationId;
            platform.membershipOrganizationId = organization.id;
            await platform.save();
            const token = await createPlatformAdminToken();

            try {
                await expect(
                    patchOrganization({
                        patch: OrganizationStruct.patch({
                            id: organization.id,
                            anonymizeAfter: new Date(),
                        }),
                        organization,
                        token,
                    }),
                ).rejects.toThrow(STExpect.simpleError({ code: 'organization_is_seller' }));
            } finally {
                platform.membershipOrganizationId = previous;
                await platform.save();
            }

            await organization.refresh();
            expect(organization.anonymizeAfter).toBeNull();
        });

        test('the anonymization date is only visible to platform administrators', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            const organization = await new OrganizationFactory({}).create();
            organization.anonymizeAfter = new Date('2026-03-01T00:00:00Z');
            await organization.save();
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            const response = await patchOrganization({
                patch: OrganizationStruct.patch({ id: organization.id, name: 'Renamed' }),
                organization,
                token,
            });
            expect(response.body.name).toBe('Renamed');
            expect(response.body.anonymizeAfter).toBeNull();
        });

        test('activating an organization of a platform clears the anonymization date', async () => {
            const organization = await createInactiveOrganization(new Date('2026-03-01T00:00:00Z'));
            const token = await createPlatformAdminToken();

            await patchOrganization({
                patch: OrganizationStruct.patch({
                    id: organization.id,
                    active: true,
                    anonymizeAfter: null,
                }),
                organization,
                token,
            });

            await organization.refresh();
            expect(organization.active).toBe(true);
            expect(organization.anonymizeAfter).toBeNull();
        });

        test('an organization of a platform cannot get an anonymization date', async () => {
            const organization = await createInactiveOrganization();
            const token = await createPlatformAdminToken();

            await expect(
                patchOrganization({
                    patch: OrganizationStruct.patch({
                        id: organization.id,
                        anonymizeAfter: new Date(),
                    }),
                    organization,
                    token,
                }),
            ).rejects.toThrow(STExpect.simpleError({ code: 'anonymization_not_supported' }));

            await organization.refresh();
            expect(organization.anonymizeAfter).toBeNull();
        });

        test('the anonymization date of an anonymized organization cannot be changed', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            const anonymizeAfter = new Date('2026-03-01T00:00:00Z');
            const organization = await createInactiveOrganization(anonymizeAfter);
            organization.anonymizedAt = new Date();
            await organization.save();
            const token = await createPlatformAdminToken();

            await expect(
                patchOrganization({
                    patch: OrganizationStruct.patch({ id: organization.id, anonymizeAfter: null }),
                    organization,
                    token,
                }),
            ).rejects.toThrow(STExpect.simpleError({ code: 'organization_anonymized' }));

            await organization.refresh();
            expect(organization.anonymizeAfter).toEqual(anonymizeAfter);
        });

        test('an anonymized organization cannot be activated again', async () => {
            const organization = await new OrganizationFactory({}).create();
            organization.active = false;
            organization.anonymizedAt = new Date();
            await organization.save();
            const token = await createPlatformAdminToken();

            await expect(
                patchOrganization({
                    patch: OrganizationStruct.patch({ id: organization.id, active: true }),
                    organization,
                    token,
                }),
            ).rejects.toThrow(STExpect.simpleError({ code: 'organization_anonymized' }));

            await organization.refresh();
            expect(organization.active).toBe(false);
        });
    });

    test('A webshop description patched via the organization is stored sanitized', async () => {
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(user);
        const webshop = await new WebshopFactory({ organizationId: organization.id }).create();

        const webshops: PatchableArrayAutoEncoder<WebshopPreview> = new PatchableArray();
        webshops.addPatch(
            WebshopPreview.patch({
                id: webshop.id,
                meta: WebshopMetaData.patch({
                    description: RichText.create({
                        html: '<p>Welkom</p><img src="x" onerror="alert(1)"><script>alert(1)</script><p><a href="javascript:alert(1)" target="_blank">klik</a></p>',
                        text: 'Welkom klik',
                    }),
                }),
            }),
        );

        await patchOrganization({
            patch: OrganizationStruct.patch({ id: organization.id, webshops }),
            organization,
            token,
        });

        const stored = await WebshopModel.getByID(webshop.id);
        expect(stored!.meta.description.html).toBe('<p>Welkom</p><p>klik</p>');
        expect(stored!.meta.description.text).toBe('Welkom klik');
    });

    test('A webshop patch without a description leaves a stored description untouched', async () => {
        const legacyHtml = '<p>Oud</p><img src="x" onerror="alert(1)"><div>tekst</div>';
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(user);
        const webshop = await new WebshopFactory({
            organizationId: organization.id,
            meta: WebshopMetaData.patch({
                description: RichText.create({ html: legacyHtml, text: 'Oud' }),
            }),
        }).create();

        const webshops: PatchableArrayAutoEncoder<WebshopPreview> = new PatchableArray();
        webshops.addPatch(
            WebshopPreview.patch({
                id: webshop.id,
                meta: WebshopMetaData.patch({ title: 'Nieuwe titel' }),
            }),
        );

        await patchOrganization({
            patch: OrganizationStruct.patch({ id: organization.id, webshops }),
            organization,
            token,
        });

        const stored = await WebshopModel.getByID(webshop.id);
        expect(stored!.meta.title).toBe('Nieuwe titel');
        expect(stored!.meta.description.html).toBe(legacyHtml);
    });

    describe('Patch webshops', () => {
        const createWebshopAdmin = async () => {
            const organization = await new OrganizationFactory({}).create();
            const webshop = await new WebshopFactory({ organizationId: organization.id }).create();
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    resources: new Map([
                        [
                            PermissionsResourceType.Webshops,
                            new Map([
                                [
                                    webshop.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Full }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            }).create();
            const token = await SessionService.createSession(user);
            return { organization, webshop, token };
        };

        const webshopPatch = (
            organization: Organization,
            webshopPatch: AutoEncoderPatchType<WebshopPreview>,
        ) => {
            const webshops: PatchableArrayAutoEncoder<WebshopPreview> = new PatchableArray();
            webshops.addPatch(webshopPatch);
            return OrganizationStruct.patch({ id: organization.id, webshops });
        };

        test('A webshop admin cannot set custom code', async () => {
            const { organization, webshop, token } = await createWebshopAdmin();

            const patch = webshopPatch(
                organization,
                WebshopPreview.patch({
                    id: webshop.id,
                    meta: WebshopMetaData.patch({ customCode: '<script>alert(1)</script>' }),
                }),
            );

            await expect(patchOrganization({ patch, organization, token })).rejects.toThrow(
                STExpect.simpleError({ code: 'permission_denied' }),
            );

            await webshop.refresh();
            expect(webshop.meta.customCode).not.toEqual('<script>alert(1)</script>');
        });

        test('A webshop admin cannot disable service fees', async () => {
            const { organization, webshop, token } = await createWebshopAdmin();

            const patch = webshopPatch(
                organization,
                WebshopPreview.patch({
                    id: webshop.id,
                    meta: WebshopMetaData.patch({ noServiceFees: true }),
                }),
            );

            await expect(patchOrganization({ patch, organization, token })).rejects.toThrow(
                STExpect.simpleError({ code: 'permission_denied' }),
            );

            await webshop.refresh();
            expect(webshop.meta.noServiceFees).toBe(false);
        });

        test('Domain activation and DNS records are ignored', async () => {
            const { organization, webshop, token } = await createWebshopAdmin();

            const patch = webshopPatch(
                organization,
                WebshopPreview.patch({
                    id: webshop.id,
                    meta: WebshopMetaData.patch({ domainActive: true }),
                    privateMeta: WebshopPrivateMetaData.patch({
                        dnsRecords: [
                            DNSRecord.create({
                                type: DNSRecordType.CNAME,
                                name: 'shop.example.com.',
                                value: 'attacker.example.com.',
                            }),
                        ],
                    }),
                }),
            );

            await patchOrganization({ patch, organization, token });

            await webshop.refresh();
            expect(webshop.meta.domainActive).toBe(false);
            expect(webshop.privateMeta.dnsRecords).toEqual([]);
        });

        test('A webshop admin can still change the default email', async () => {
            const { organization, webshop, token } = await createWebshopAdmin();

            const patch = webshopPatch(
                organization,
                WebshopPreview.patch({
                    id: webshop.id,
                    privateMeta: WebshopPrivateMetaData.patch({ defaultEmailId: 'email-id' }),
                }),
            );

            await patchOrganization({ patch, organization, token });

            await webshop.refresh();
            expect(webshop.privateMeta.defaultEmailId).toEqual('email-id');
        });
    });
});
