import { Request } from '@stamhoofd/node-endpoints';
import type { Organization, Token } from '@stamhoofd/models';
import {
    OrganizationFactory,
    Platform,
    RegistrationPeriod,
    RegistrationPeriodFactory,
    UserFactory,
} from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    DefaultAgeGroup,
    File,
    Image,
    MemberResponsibility,
    MemberResponsibilityRecordBase,
    PermissionRoleForResponsibility,
    Permissions,
    PlatformConfig,
    PlatformEventType,
    PlatformPolicy,
    PlatformPrivateConfig,
    Platform as PlatformStruct,
    PrivacySettings,
    responsibilityPermissionsStepFeatureFlag,
    RichText,
    Version,
} from '@stamhoofd/structures';
import {
    TranslatedRichText,
    TranslatedRichTextPatch,
} from '@stamhoofd/structures/TranslatedRichText.js';
import { v4 as uuidv4 } from 'uuid';
import { SessionService } from '../../../services/SessionService.js';

import type { AutoEncoderPatchType, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { CustomIcon } from '@stamhoofd/structures/files/CustomIcon.js';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { Language } from '@stamhoofd/types/Language';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { SetupStepUpdater } from '../../../helpers/SetupStepUpdater.js';
import { PatchPlatformEndpoint } from './PatchPlatformEnpoint.js';

const maliciousHtml =
    '<p>Welkom</p><img src="x" onerror="alert(1)"><script>alert(1)</script><p><a href="javascript:alert(1)" target="_blank">klik</a></p>';

describe('Endpoint.PatchPlatform', () => {
    // Test endpoint
    const endpoint = new PatchPlatformEndpoint();

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    const patchPlatform = async ({
        patch,
        organization,
        token,
    }: {
        patch: AutoEncoderPatchType<PlatformStruct>;
        organization: Organization;
        token: Token;
    }) => {
        const request = Request.buildJson(
            'PATCH',
            `/v${Version}/platform`,
            organization.getApiHost(),
            patch,
        );
        request.headers.authorization = 'Bearer ' + token.accessToken;
        return await testServer.test(endpoint, request);
    };

    test('Validates the icon and color of an event type', async () => {
        const organization = await new OrganizationFactory({}).create();
        const admin = await new UserFactory({
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(admin);
        const before = (await Platform.getForEditing()).config.clone();
        const add = async (type: PlatformEventType) => {
            const config = PlatformConfig.patch({});
            config.eventTypes.addPut(type);
            return await patchPlatform({
                patch: PlatformStruct.patch({ config }),
                organization,
                token,
            });
        };

        try {
            for (const look of [
                { icon: CustomIcon.create({ name: 'tent" onclick="alert(1)' }) },
                { icon: CustomIcon.create({ svg: '<svg>' + ' '.repeat(100_000) + '</svg>' }) },
                { color: 'red;background:url(x)' },
            ]) {
                await expect(
                    add(PlatformEventType.create({ name: 'Kamp', ...look })),
                ).rejects.toThrow('Invalid icon or color');
            }

            const icon = CustomIcon.create({ name: 'tent' });
            const type = PlatformEventType.create({ name: 'Kamp', icon, color: '#2fa84f' });
            await add(type);
            const { eventTypes } = (await Platform.getForEditing()).config;
            expect(eventTypes.find((t) => t.id === type.id)).toMatchObject({
                icon: { name: 'tent' },
                color: '#2fa84f',
            });
        } finally {
            const restore = await Platform.getForEditing();
            restore.config = before;
            await restore.save();
        }
    });

    test('Only Stamhoofd platform admins can change table-list-view platform-wide', async () => {
        const organization = await new OrganizationFactory({}).create();
        const globalPermissions = Permissions.create({ level: PermissionLevel.Full });
        const admin = await new UserFactory({ globalPermissions }).create();
        const staff = await new UserFactory({ globalPermissions, isStamhoofd: true }).create();
        const adminToken = await SessionService.createSession(admin);
        const staffToken = await SessionService.createSession(staff);
        const original = (await Platform.getForEditing()).config.featureFlags;

        const update = (token: Token, config: AutoEncoderPatchType<PlatformConfig>) =>
            patchPlatform({ organization, token, patch: PlatformStruct.patch({ config }) });

        try {
            const partial = PlatformConfig.patch({});
            partial.featureFlags.addPut('table-list-view');
            const restore = PlatformConfig.patch({ featureFlags: original });
            await expect(update(adminToken, partial)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
            await update(staffToken, partial);
            await expect(update(adminToken, restore)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
            const flags = [...original, 'table-list-view', 'other-flag'];
            await update(adminToken, PlatformConfig.patch({ featureFlags: flags }));
            expect((await Platform.getForEditing()).config.featureFlags).toEqual(flags);
            await update(staffToken, restore);
            expect((await Platform.getForEditing()).config.featureFlags).toEqual(original);
        } finally {
            const platform = await Platform.getForEditing();
            platform.config.featureFlags = original;
            await platform.save();
        }
    });

    const setPlatformRequiresTwoFactor = async (requireTwoFactor: boolean) => {
        const platform = await Platform.getForEditing();
        platform.privateConfig.requireTwoFactor = requireTwoFactor;
        await platform.save();
    };

    test('Should save whether two-factor authentication is required for platform admins', async () => {
        const organization = await new OrganizationFactory({}).create();

        const admin = await new UserFactory({
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(admin);

        try {
            const response = await patchPlatform({
                patch: PlatformStruct.patch({
                    privateConfig: PlatformPrivateConfig.patch({
                        requireTwoFactor: true,
                    }),
                }),
                organization,
                token,
            });

            expect(response.body.privateConfig?.requireTwoFactor).toBe(true);
            expect((await Platform.getForEditing()).privateConfig.requireTwoFactor).toBe(true);
        } finally {
            // The platform row is shared by every test file
            await setPlatformRequiresTwoFactor(false);
        }
    });

    test('Recalculates the setup steps when the responsibility permissions step is turned on or off', async () => {
        const organization = await new OrganizationFactory({}).create();
        const admin = await new UserFactory({
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(admin);
        const updateSteps = vi
            .spyOn(SetupStepUpdater, 'updateSetupStepsForAllOrganizationsInCurrentPeriod')
            .mockResolvedValue();

        const setFeatureFlags = async (featureFlags: string[]) => {
            await patchPlatform({
                patch: PlatformStruct.patch({
                    config: PlatformConfig.patch({ featureFlags: featureFlags as any }),
                }),
                organization,
                token,
            });
        };

        try {
            await setFeatureFlags([responsibilityPermissionsStepFeatureFlag]);
            expect(updateSteps).toHaveBeenCalledTimes(1);

            await setFeatureFlags([responsibilityPermissionsStepFeatureFlag, 'other']);
            expect(updateSteps).toHaveBeenCalledTimes(1);

            await setFeatureFlags([]);
            expect(updateSteps).toHaveBeenCalledTimes(2);
        } finally {
            updateSteps.mockRestore();
            // The platform row is shared by every test file
            const platform = await Platform.getForEditing();
            platform.config.featureFlags = [];
            await platform.save();
        }
    });

    describe('responsibilityEmailDomains', () => {
        afterEach(async () => {
            // The platform row is shared by every test file
            const platform = await Platform.getForEditing();
            platform.config.responsibilityEmailDomains = [];
            await platform.save();
        });

        test('Full platform admins can set normalized domains', async () => {
            const organization = await new OrganizationFactory({}).create();
            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);

            const response = await patchPlatform({
                patch: PlatformStruct.patch({
                    config: PlatformConfig.patch({
                        responsibilityEmailDomains: [
                            ' @KSA.be',
                            'gent.ksa.be',
                            'ksa.be',
                            '',
                        ] as any,
                    }),
                }),
                organization,
                token,
            });

            expect(response.body.config.responsibilityEmailDomains).toEqual([
                'ksa.be',
                'gent.ksa.be',
            ]);
        });

        test('Admins cannot exclude their own email domain', async () => {
            const organization = await new OrganizationFactory({}).create();

            const responsibility = MemberResponsibility.create({
                name: 'Koepelbeheerder',
                organizationBased: false,
                permissions: PermissionRoleForResponsibility.create({
                    level: PermissionLevel.Full,
                }),
            });
            const platform = await Platform.getForEditing();
            platform.config.responsibilities.push(responsibility);
            await platform.save();

            try {
                // This admin only has full access through the responsibility
                const admin = await new UserFactory({
                    email: `admin.${uuidv4()}@ksa.be`,
                    globalPermissions: Permissions.create({
                        responsibilities: [
                            MemberResponsibilityRecordBase.create({
                                responsibilityId: responsibility.id,
                                memberId: uuidv4(),
                                startDate: new Date(0),
                                endDate: null,
                            }),
                        ],
                    }),
                }).create();
                const token = await SessionService.createSession(admin);

                await expect(
                    patchPlatform({
                        patch: PlatformStruct.patch({
                            config: PlatformConfig.patch({
                                responsibilityEmailDomains: ['fos.be'] as any,
                            }),
                        }),
                        organization,
                        token,
                    }),
                ).rejects.toThrow(STExpect.errorWithCode('locked_out'));
                expect((await Platform.getForEditing()).config.responsibilityEmailDomains).toEqual(
                    [],
                );

                const response = await patchPlatform({
                    patch: PlatformStruct.patch({
                        config: PlatformConfig.patch({
                            responsibilityEmailDomains: ['fos.be', 'ksa.be'] as any,
                        }),
                    }),
                    organization,
                    token,
                });
                expect(response.body.config.responsibilityEmailDomains).toEqual([
                    'fos.be',
                    'ksa.be',
                ]);
            } finally {
                const platform = await Platform.getForEditing();
                platform.config.responsibilities = platform.config.responsibilities.filter(
                    (r) => r.id !== responsibility.id,
                );
                await platform.save();
            }
        });

        test('Invalid domains are rejected', async () => {
            const organization = await new OrganizationFactory({}).create();
            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);

            await expect(
                patchPlatform({
                    patch: PlatformStruct.patch({
                        config: PlatformConfig.patch({
                            responsibilityEmailDomains: ['john@ksa.be'] as any,
                        }),
                    }),
                    organization,
                    token,
                }),
            ).rejects.toThrow(/Invalid domain name/);

            // No wildcard support: subdomains need to be added one by one
            await expect(
                patchPlatform({
                    patch: PlatformStruct.patch({
                        config: PlatformConfig.patch({
                            responsibilityEmailDomains: ['*.ksa.be'] as any,
                        }),
                    }),
                    organization,
                    token,
                }),
            ).rejects.toThrow(/Invalid domain name/);
            expect((await Platform.getForEditing()).config.responsibilityEmailDomains).toEqual([]);
        });

        test('Platform admins without full access cannot change the domains', async () => {
            const organization = await new OrganizationFactory({}).create();
            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Write }),
            }).create();
            const token = await SessionService.createSession(admin);

            await expect(
                patchPlatform({
                    patch: PlatformStruct.patch({
                        config: PlatformConfig.patch({
                            responsibilityEmailDomains: ['ksa.be'] as any,
                        }),
                    }),
                    organization,
                    token,
                }),
            ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));
            expect((await Platform.getForEditing()).config.responsibilityEmailDomains).toEqual([]);
        });
    });

    test('Should save the platform language', async () => {
        const organization = await new OrganizationFactory({}).create();

        const admin = await new UserFactory({
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(admin);

        expect((await Platform.getForEditing()).language).toBeNull();

        try {
            const response = await patchPlatform({
                patch: PlatformStruct.patch({
                    language: Language.French,
                }),
                organization,
                token,
            });

            expect(response.body.language).toBe(Language.French);
            expect((await Platform.getForEditing()).language).toBe(Language.French);

            // Null means the platform supports multiple languages
            const cleared = await patchPlatform({
                patch: PlatformStruct.patch({ language: null }),
                organization,
                token,
            });
            expect(cleared.body.language).toBeNull();
            expect((await Platform.getForEditing()).language).toBeNull();
        } finally {
            // The platform row is shared by every test file
            const platform = await Platform.getForEditing();
            platform.language = null;
            await platform.save();
        }
    });

    test('Should save and remove the square photo of a default age group', async () => {
        const organization = await new OrganizationFactory({}).create();
        const admin = await new UserFactory({
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(admin);

        const squarePhoto = Image.create({
            source: new File({
                id: uuidv4(),
                server: 'https://files.example.com',
                path: 'welpen.png',
                size: 1000,
            }),
        });
        const defaultAgeGroup = DefaultAgeGroup.create({ names: ['Welpen'], squarePhoto });

        try {
            const defaultAgeGroups =
                new PatchableArray() as PatchableArrayAutoEncoder<DefaultAgeGroup>;
            defaultAgeGroups.addPut(defaultAgeGroup);
            const response = await patchPlatform({
                patch: PlatformStruct.patch({ config: PlatformConfig.patch({ defaultAgeGroups }) }),
                organization,
                token,
            });

            expect(
                response.body.config.defaultAgeGroups.find((g) => g.id === defaultAgeGroup.id)
                    ?.squarePhoto?.id,
            ).toBe(squarePhoto.id);
            const saved = (await Platform.getForEditing()).config.defaultAgeGroups.find(
                (g) => g.id === defaultAgeGroup.id,
            );
            expect(saved?.squarePhoto?.id).toBe(squarePhoto.id);
            expect(saved?.squarePhoto?.source.path).toBe('welpen.png');

            const removeSquarePhoto =
                new PatchableArray() as PatchableArrayAutoEncoder<DefaultAgeGroup>;
            removeSquarePhoto.addPatch(
                DefaultAgeGroup.patch({ id: defaultAgeGroup.id, squarePhoto: null }),
            );
            await patchPlatform({
                patch: PlatformStruct.patch({
                    config: PlatformConfig.patch({ defaultAgeGroups: removeSquarePhoto }),
                }),
                organization,
                token,
            });

            const removed = (await Platform.getForEditing()).config.defaultAgeGroups.find(
                (g) => g.id === defaultAgeGroup.id,
            );
            expect(removed).toBeDefined();
            expect(removed?.squarePhoto).toBeNull();
        } finally {
            // The platform row is shared by every test file
            const platform = await Platform.getForEditing();
            platform.config.defaultAgeGroups = platform.config.defaultAgeGroups.filter(
                (g) => g.id !== defaultAgeGroup.id,
            );
            await platform.save();
        }
    });

    test('Should not allow organization admins to change the platform language', async () => {
        const organization = await new OrganizationFactory({}).create();
        const admin = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(admin);

        await expect(
            patchPlatform({
                patch: PlatformStruct.patch({
                    language: Language.French,
                }),
                organization,
                token,
            }),
        ).rejects.toThrow(/permission/i);
        expect((await Platform.getForEditing()).language).toBeNull();
    });

    describe('userMode organization', () => {
        beforeEach(async () => {
            TestUtils.setEnvironment('userMode', 'organization');
        });

        test('Should return platform with global period', async () => {
            const organization = await new OrganizationFactory({}).create();

            const admin = await new UserFactory({
                organization,
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            admin.organizationId = null;
            await admin.save();

            const token = await SessionService.createSession(admin);

            const patch = PlatformStruct.patch({
                config: PlatformConfig.patch({
                    name: 'new name',
                }),
            });

            // make sure no platform exists
            await Platform.delete().where('id', '1');

            // create global registration period
            await new RegistrationPeriodFactory({}).create();

            const response = await patchPlatform({ patch, organization, token });
            const periodId = response.body.period.id;
            const period = await RegistrationPeriod.getByID(periodId);

            expect(period).toBeDefined();
            expect(period?.organizationId).toBeNull();
        });
    });

    test('Footer texts and policy texts are stored sanitized', async () => {
        const organization = await new OrganizationFactory({}).create();
        const admin = await new UserFactory({
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(admin);

        const sanitizedHtml = '<p>Welkom</p><p>klik</p>';
        const unsafe = () => RichText.create({ html: maliciousHtml, text: 'Welkom klik' });
        const maliciousText = () =>
            TranslatedRichText.create({
                [Language.Dutch]: unsafe(),
                [Language.French]: unsafe(),
            });
        const before = (await Platform.getForEditing()).config.clone();

        try {
            const response = await patchPlatform({
                patch: PlatformStruct.patch({
                    config: PlatformConfig.patch({
                        footerText: maliciousText(),
                        shopFooterText: maliciousText(),
                        privacy: PrivacySettings.create({
                            policies: [
                                PlatformPolicy.create({
                                    name: 'Privacy',
                                    richText: maliciousText(),
                                }),
                            ],
                        }),
                    }),
                }),
                organization,
                token,
            });

            for (const config of [response.body.config, (await Platform.getForEditing()).config]) {
                for (const value of [
                    config.footerText,
                    config.shopFooterText,
                    config.privacy.policies[0].richText,
                ]) {
                    for (const language of [Language.Dutch, Language.French]) {
                        expect(value.getIfExists(language)?.html).toBe(sanitizedHtml);
                        expect(value.getIfExists(language)?.text).toBe('Welkom klik');
                    }
                }
            }
        } finally {
            const platform = await Platform.getForEditing();
            platform.config = before;
            await platform.save();
        }
    });

    test('A patch without rich texts leaves stored footer and policy texts untouched', async () => {
        const legacyHtml = '<p>Oud</p><img src="x" onerror="alert(1)"><div>tekst</div>';
        const organization = await new OrganizationFactory({}).create();
        const admin = await new UserFactory({
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(admin);

        const platform = await Platform.getForEditing();
        const before = platform.config.clone();
        platform.config.footerText = TranslatedRichText.create(
            RichText.create({ html: legacyHtml, text: 'Oud' }),
        );
        platform.config.shopFooterText = TranslatedRichText.create(
            RichText.create({ html: legacyHtml, text: 'Oud' }),
        );
        platform.config.privacy = PrivacySettings.create({
            policies: [
                PlatformPolicy.create({
                    name: 'Privacy',
                    richText: TranslatedRichText.create(
                        RichText.create({ html: legacyHtml, text: 'Oud' }),
                    ),
                }),
            ],
        });
        await platform.save();

        try {
            const response = await patchPlatform({
                patch: PlatformStruct.patch({
                    config: PlatformConfig.patch({ color: '#ff0000' }),
                }),
                organization,
                token,
            });
            expect(response.body.config.color).toBe('#ff0000');

            const stored = await Platform.getForEditing();
            expect(stored.config.footerText.html).toBe(legacyHtml);
            expect(stored.config.shopFooterText.html).toBe(legacyHtml);
            expect(stored.config.privacy.policies[0].richText.html).toBe(legacyHtml);

            // Patching one rich text only sanitizes that one
            await patchPlatform({
                patch: PlatformStruct.patch({
                    config: PlatformConfig.patch({
                        footerText: TranslatedRichText.create(
                            RichText.create({ html: legacyHtml, text: 'Oud' }),
                        ),
                    }),
                }),
                organization,
                token,
            });

            const patched = await Platform.getForEditing();
            expect(patched.config.footerText.html).toBe('<p>Oud</p>tekst');
            expect(patched.config.shopFooterText.html).toBe(legacyHtml);
            expect(patched.config.privacy.policies[0].richText.html).toBe(legacyHtml);
        } finally {
            const restore = await Platform.getForEditing();
            restore.config = before;
            await restore.save();
        }
    });

    test('A policy text patched by id in one language is stored sanitized', async () => {
        const organization = await new OrganizationFactory({}).create();
        const admin = await new UserFactory({
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(admin);

        const platform = await Platform.getForEditing();
        const before = platform.config.clone();
        const policy = PlatformPolicy.create({
            name: 'Privacy',
            richText: TranslatedRichText.create({
                [Language.Dutch]: RichText.create({ html: '<p>Oud</p>', text: 'Oud' }),
            }),
        });
        platform.config.privacy = PrivacySettings.create({ policies: [policy] });
        await platform.save();

        try {
            const policies: PatchableArrayAutoEncoder<PlatformPolicy> = new PatchableArray();
            policies.addPatch(
                PlatformPolicy.patch({
                    id: policy.id,
                    richText: new TranslatedRichTextPatch({
                        [Language.French]: RichText.create({
                            html: maliciousHtml,
                            text: 'Welkom klik',
                        }),
                    }),
                }),
            );

            const response = await patchPlatform({
                patch: PlatformStruct.patch({
                    config: PlatformConfig.patch({
                        privacy: PrivacySettings.patch({ policies }),
                    }),
                }),
                organization,
                token,
            });
            expect(
                response.body.config.privacy.policies[0].richText.get(Language.French).html,
            ).toBe('<p>Welkom</p><p>klik</p>');

            const stored = await Platform.getForEditing();
            expect(stored.config.privacy.policies[0].richText.get(Language.French).html).toBe(
                '<p>Welkom</p><p>klik</p>',
            );
            expect(stored.config.privacy.policies[0].richText.get(Language.Dutch).html).toBe(
                '<p>Oud</p>',
            );
        } finally {
            const restore = await Platform.getForEditing();
            restore.config = before;
            await restore.save();
        }
    });
});
