import { SimpleError, isSimpleError } from '@stamhoofd/common-errors';
import { decryptItem } from '@stamhoofd/encryption';
import type { PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import {
    EncryptedData,
    EncryptedDataKey,
    EncryptionKey,
    Image,
    JudicialRecord,
    Member,
    MemberFactory,
    MemberResponsibilityRecordFactory,
    Organization,
    OrganizationFactory,
    Platform,
    PlatformResponsibilityFactory,
} from '@stamhoofd/models';
import { Request } from '@stamhoofd/node-endpoints';
import type { Organization as OrganizationStruct } from '@stamhoofd/structures';
import {
    JUDICIAL_RECORD_MAX_COMMENT_LENGTH,
    JudicialRecordCheck,
    JudicialRecordCheckReport,
    JudicialRecordCheckResult,
    JudicialRecordCheckStatus,
    JudicialRecordFile,
    JudicialRecordFileRemovedReason,
    JudicialRecordReviewAction,
    JudicialRecordReviewDecision,
    JudicialRecordStatus,
    judicialRecordChecksInOrder,
    judicialRecordFeatureFlag,
    MemberResponsibility,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { EncryptionKeyTestHelper } from '../../../tests/helpers/EncryptionKeyTestHelper.js';
import { testServer } from '../../../tests/helpers/TestServer.js';
import { PatchOrganizationsEndpoint } from '../../endpoints/admin/organizations/PatchOrganizationsEndpoint.js';
import { mergeTwoMembers } from '../../helpers/MemberMerger.js';
import { MemberDeletionService } from '../MemberDeletionService.js';
import { OrganizationAnonymizationService } from '../OrganizationAnonymizationService.js';
import { JudicialRecordFileStore } from './JudicialRecordFileStore.js';
import { JUDICIAL_RECORD_MAX_AGE_IN_DAYS, JudicialRecordService } from './JudicialRecordService.js';

const checkJudicialRecordMock = vi.hoisted(() => vi.fn());
const assertChainNotRevokedMock = vi.hoisted(() => vi.fn());

vi.mock('@stamhoofd/judicial-record-check', () => ({
    checkJudicialRecord: checkJudicialRecordMock,
}));

vi.mock('@stamhoofd/certificate-revocation', () => ({
    assertChainNotRevoked: assertChainNotRevokedMock,
}));

/** A real signed extract holds someone's name, birth date and address, so one is never committed. */
const PDF = new TextEncoder().encode('Dit is geen pdf.');

/** Stands in for the chain the signature validated, which only reaches the revocation call. */
const CERTIFICATE_PATH = [{ signer: true }];

function report(
    statuses: Partial<Record<JudicialRecordCheck, JudicialRecordCheckStatus>> = {},
): JudicialRecordCheckReport {
    return JudicialRecordCheckReport.create({
        checks: judicialRecordChecksInOrder.map((check) =>
            JudicialRecordCheckResult.create({
                check,
                status: statuses[check] ?? JudicialRecordCheckStatus.Passed,
                reason: 'Een reden.',
            }),
        ),
    });
}

/**
 * Stands in for the bucket. Keyed by object key, so a test can assert that the document is actually gone and
 * not merely unreferenced - which is the whole promise the review flow makes to the member.
 */
function useFakeBucket(): Map<string, Uint8Array> {
    const objects = new Map<string, Uint8Array>();

    beforeEach(() => {
        TestUtils.setEnvironment('SPACES_BUCKET', 'test-bucket');
        TestUtils.setEnvironment('SPACES_ENDPOINT', 'test.digitaloceanspaces.com');
        TestUtils.setEnvironment('SPACES_KEY', 'test-key');
        TestUtils.setEnvironment('SPACES_SECRET', 'test-secret');

        objects.clear();

        Image.s3Client = {
            send: (command: {
                constructor: { name: string };
                input: { Key: string; Body?: Uint8Array };
            }) => {
                const key = command.input.Key;

                switch (command.constructor.name) {
                    case 'PutObjectCommand':
                        objects.set(key, command.input.Body!);
                        return Promise.resolve({});

                    case 'GetObjectCommand': {
                        const body = objects.get(key);
                        if (body === undefined) {
                            return Promise.reject(new Error('NoSuchKey ' + key));
                        }
                        return Promise.resolve({
                            Body: { transformToByteArray: () => Promise.resolve(body) },
                        });
                    }

                    case 'DeleteObjectCommand':
                        objects.delete(key);
                        return Promise.resolve({});

                    default:
                        return Promise.reject(
                            new Error('Unexpected command ' + command.constructor.name),
                        );
                }
            },
        } as any;
    });

    afterEach(() => {
        Image.s3Client = null;
    });

    return objects;
}

type SecurityKey = Awaited<ReturnType<typeof EncryptionKeyTestHelper.createUnlockableKey>>;

/** Opens the stored document of a record like the browser of a reviewer does, with a touch of this key. */
async function openDocument(
    record: JudicialRecord,
    objects: Map<string, Uint8Array>,
    key: SecurityKey,
    organizationId: string | null,
) {
    const wrappedKey = await EncryptedDataKey.select()
        .where('dataId', record.id)
        .where('keyId', key.key.id)
        .first(true);

    return await decryptItem({
        ciphertext: new Uint8Array(objects.get(record.file!.reference!)!),
        organizationId,
        dataId: record.id,
        wrappedKey,
        privateKey: await key.unlock(),
    });
}

async function currentRecord(member: Member): Promise<JudicialRecord | null> {
    const records = await JudicialRecord.select().where('memberId', member.id).fetch();
    return records[0] ?? null;
}

describe('JudicialRecordService.deliver', () => {
    const objects = useFakeBucket();

    let organization: Organization;
    let responsibility: MemberResponsibility;
    let organizationResponsibility: MemberResponsibility;
    let originalResponsibilities: MemberResponsibility[];
    let originalFeatureFlags: string[];

    /** Holds a responsibility that asks for an extract, and is old enough for it to apply. */
    let member: Member;

    let memberWithoutResponsibility: Member;

    /** Holds a responsibility the organization defined itself, not a platform one. */
    let memberWithOrganizationResponsibility: Member;

    let platformKey: SecurityKey;
    let organizationKey: SecurityKey;

    beforeAll(async () => {
        organization = await new OrganizationFactory({}).create();
        organization.privateMeta.featureFlags = [judicialRecordFeatureFlag];
        await organization.save();
        await EncryptionKeyTestHelper.deletePlatformKeys();
        platformKey = await EncryptionKeyTestHelper.createUnlockableKey(null);
        organizationKey = await EncryptionKeyTestHelper.createUnlockableKey(organization);

        const platform = await Platform.getForEditing();
        originalResponsibilities = platform.config.responsibilities;
        originalFeatureFlags = platform.config.featureFlags;

        platform.config.featureFlags = [...originalFeatureFlags, judicialRecordFeatureFlag];
        await platform.save();
        await Platform.clearCache();

        responsibility = await new PlatformResponsibilityFactory({
            name: 'Judicial record needed',
            judicialRecordMinimumAge: 18,
        }).create();
        await Platform.clearCache();

        // Defined by the organization itself, so it lives in its privateMeta and not in the platform config
        organizationResponsibility = MemberResponsibility.create({
            name: 'Organization judicial record needed',
            organizationBased: true,
            judicialRecordMinimumAge: 18,
        });
        organization.privateMeta.responsibilities.push(organizationResponsibility);
        await organization.save();

        member = await new MemberFactory({
            organization,
            birthDay: { year: 1990, month: 1, day: 1 },
        }).create();
        memberWithoutResponsibility = await new MemberFactory({
            organization,
            birthDay: { year: 1990, month: 1, day: 1 },
        }).create();
        memberWithOrganizationResponsibility = await new MemberFactory({
            organization,
            birthDay: { year: 1990, month: 1, day: 1 },
        }).create();

        await new MemberResponsibilityRecordFactory({
            member,
            organizationId: organization.id,
            responsibility,
            startDate: new Date(2020, 0, 1),
        }).create();

        await new MemberResponsibilityRecordFactory({
            member: memberWithOrganizationResponsibility,
            organizationId: organization.id,
            responsibility: organizationResponsibility,
            startDate: new Date(2020, 0, 1),
        }).create();
    });

    afterAll(async () => {
        const platform = await Platform.getForEditing();
        platform.config.responsibilities = originalResponsibilities;
        platform.config.featureFlags = originalFeatureFlags;
        await platform.save();
        await Platform.clearCache();
        await EncryptionKey.delete();
    });

    beforeEach(async () => {
        checkJudicialRecordMock.mockReset();
        assertChainNotRevokedMock.mockReset();
        assertChainNotRevokedMock.mockResolvedValue(undefined);

        // Every test starts from a member who is asked for an extract, whatever the test before delivered
        for (const record of await JudicialRecord.select().where('memberId', member.id).fetch()) {
            await record.delete();
        }
    });

    function deliver(options: { member?: Member } = {}) {
        return JudicialRecordService.deliver(options.member ?? member, PDF);
    }

    async function setFeatureFlags(enabled: { platform: boolean; organization: boolean }) {
        const platform = await Platform.getForEditing();
        platform.config.featureFlags = enabled.platform
            ? [...originalFeatureFlags, judicialRecordFeatureFlag]
            : originalFeatureFlags;
        await platform.save();
        await Platform.clearCache();

        organization.privateMeta.featureFlags = enabled.organization
            ? [judicialRecordFeatureFlag]
            : [];
        await organization.save();
    }

    test('refuses a member no responsibility asks an extract of, without reading the document', async () => {
        TestUtils.setEnvironment('userMode', 'platform');
        checkJudicialRecordMock.mockResolvedValue({
            report: report(),
            certificatePath: CERTIFICATE_PATH,
        });

        const error = await deliver({ member: memberWithoutResponsibility }).then(
            () => null,
            (error: unknown) => error,
        );

        expect(isSimpleError(error) && error.code).toBe('judicial_record_not_required');
        expect(checkJudicialRecordMock).not.toHaveBeenCalled();
    });

    test('refuses a delivery while the feature flag is off, without reading the document', async () => {
        checkJudicialRecordMock.mockResolvedValue({
            report: report(),
            certificatePath: CERTIFICATE_PATH,
        });

        await setFeatureFlags({ platform: false, organization: false });

        try {
            const error = await deliver().then(
                () => null,
                (error: unknown) => error,
            );

            expect(isSimpleError(error) && error.code).toBe('judicial_record_feature_disabled');
            expect(checkJudicialRecordMock).not.toHaveBeenCalled();
        } finally {
            await setFeatureFlags({ platform: true, organization: true });
        }
    });

    test.each([
        ['organization', 'organization', JudicialRecordStatus.Ok],
        ['organization', 'platform', 'judicial_record_feature_disabled'],
        ['platform', 'organization', 'judicial_record_feature_disabled'],
        ['platform', 'platform', JudicialRecordStatus.Ok],
    ] as const)(
        'in userMode %s a delivery when only the %s turned the feature on gives %s',
        async (userMode, turnedOnBy, expected) => {
            TestUtils.setEnvironment('userMode', userMode);
            checkJudicialRecordMock.mockResolvedValue({
                report: report(),
                certificatePath: CERTIFICATE_PATH,
            });

            await setFeatureFlags({
                platform: turnedOnBy === 'platform',
                organization: turnedOnBy === 'organization',
            });

            try {
                const result = await deliver().catch((error: unknown) =>
                    isSimpleError(error) ? error.code : error,
                );
                expect(result).toBe(expected);
            } finally {
                await setFeatureFlags({ platform: true, organization: true });
            }
        },
    );

    test('answers Ok when every check passed', async () => {
        checkJudicialRecordMock.mockResolvedValue({
            report: report(),
            certificatePath: CERTIFICATE_PATH,
        });

        expect(await deliver()).toBe(JudicialRecordStatus.Ok);

        expect(checkJudicialRecordMock).toHaveBeenCalledWith({
            data: PDF,
            firstName: member.details.firstName,
            lastName: member.details.lastName,
            birthDay: member.details.birthDay,
            maxAgeInDays: JUDICIAL_RECORD_MAX_AGE_IN_DAYS,
        });
        expect(assertChainNotRevokedMock).toHaveBeenCalledWith(CERTIFICATE_PATH);
    });

    test('refuses a delivery whose certificate chain is revoked', async () => {
        checkJudicialRecordMock.mockResolvedValue({
            report: report(),
            certificatePath: CERTIFICATE_PATH,
        });
        assertChainNotRevokedMock.mockRejectedValue(
            new SimpleError({
                code: 'certificate_revoked',
                message: 'A certificate in the chain is revoked',
                human: 'Vraag een nieuw uittreksel aan bij FOD Justitie.',
                statusCode: 400,
            }),
        );

        const error = await deliver().then(
            () => null,
            (error: unknown) => error,
        );

        expect(isSimpleError(error) && error.code).toBe('certificate_revoked');
    });

    test('accepts a member whose responsibility the organization defined itself', async () => {
        TestUtils.setEnvironment('userMode', 'organization');
        checkJudicialRecordMock.mockResolvedValue({
            report: report(),
            certificatePath: CERTIFICATE_PATH,
        });

        expect(await deliver({ member: memberWithOrganizationResponsibility })).toBe(
            JudicialRecordStatus.Ok,
        );
    });

    /** On a platform only platform responsibilities ask for an extract, whatever age an organization's own one carries. */
    test('refuses a member whose only responsibility with an age is one the organization of a platform defined itself', async () => {
        TestUtils.setEnvironment('userMode', 'platform');
        // The test before delivered an extract for this member
        await JudicialRecord.delete().where('memberId', memberWithOrganizationResponsibility.id);
        checkJudicialRecordMock.mockResolvedValue({
            report: report(),
            certificatePath: CERTIFICATE_PATH,
        });

        const error = await deliver({ member: memberWithOrganizationResponsibility }).then(
            () => null,
            (error: unknown) => error,
        );

        expect(isSimpleError(error) && error.code).toBe('judicial_record_not_required');
        expect(checkJudicialRecordMock).not.toHaveBeenCalled();
    });

    test('answers UnderReview on a failed content check', async () => {
        checkJudicialRecordMock.mockResolvedValue({
            report: report({ [JudicialRecordCheck.EmptyRecord]: JudicialRecordCheckStatus.Failed }),
            certificatePath: CERTIFICATE_PATH,
        });

        expect(await deliver()).toBe(JudicialRecordStatus.UnderReview);
    });

    test('keeps no document for an extract the checks approved, and dates the approval', async () => {
        checkJudicialRecordMock.mockResolvedValue({
            report: report(),
            certificatePath: CERTIFICATE_PATH,
        });

        await deliver();

        const record = await currentRecord(member);

        expect(record?.reviewDecision).toBe(JudicialRecordReviewDecision.Ok);
        expect(record?.file).toBeNull();
        expect(await EncryptedData.getByID(record!.id)).toBeUndefined();
        expect(record?.identityHash).toBe(member.identityHash);

        // Expiry runs from this date, so an automatic approval without one would never expire
        expect(record?.reviewedAt).not.toBeNull();
        expect(objects.size).toBe(0);
    });

    test('on a platform, stores the document of an extract a reviewer has to look at, readable with a key of the platform only', async () => {
        TestUtils.setEnvironment('userMode', 'platform');
        checkJudicialRecordMock.mockResolvedValue({
            report: report({ [JudicialRecordCheck.EmptyRecord]: JudicialRecordCheckStatus.Failed }),
            certificatePath: CERTIFICATE_PATH,
        });

        await deliver();

        const record = await currentRecord(member);

        expect(record?.reviewDecision).toBe(JudicialRecordReviewDecision.UnderReview);
        expect(record?.reviewedAt).toBeNull();
        expect(record?.reviewDetails).toBeNull();

        const stored = Buffer.from(objects.get(record!.file!.reference!)!);
        expect(stored.includes(Buffer.from(PDF))).toBe(false);
        expect(await openDocument(record!, objects, platformKey, null)).toEqual(PDF);

        // A platform reviews on its own, so the organization of the member cannot open the document
        const wraps = await EncryptedDataKey.select().where('dataId', record!.id).fetch();
        expect(wraps.map((wrap) => wrap.keyId)).toEqual([platformKey.key.id]);
    });

    test('an individual organization opens the document with its own key', async () => {
        TestUtils.setEnvironment('userMode', 'organization');
        await JudicialRecord.delete().where('memberId', memberWithOrganizationResponsibility.id);
        checkJudicialRecordMock.mockResolvedValue({
            report: report({ [JudicialRecordCheck.EmptyRecord]: JudicialRecordCheckStatus.Failed }),
            certificatePath: CERTIFICATE_PATH,
        });

        await deliver({ member: memberWithOrganizationResponsibility });
        const record = (await currentRecord(memberWithOrganizationResponsibility))!;

        expect(await openDocument(record, objects, organizationKey, organization.id)).toEqual(PDF);
    });

    test.each(['platform', 'organization'] as const)(
        'refuses a delivery without a security key in %s mode, without reading the document',
        async (userMode) => {
            TestUtils.setEnvironment('userMode', userMode);
            const key = userMode === 'platform' ? platformKey.key : organizationKey.key;
            await JudicialRecord.delete().where(
                'memberId',
                memberWithOrganizationResponsibility.id,
            );
            key.approvedAt = null;
            await key.save();

            try {
                const error = await deliver({
                    member: userMode === 'platform' ? member : memberWithOrganizationResponsibility,
                }).then(
                    () => null,
                    (error: unknown) => error,
                );

                expect(isSimpleError(error) && error.code).toBe('no_active_encryption_key');
                expect(checkJudicialRecordMock).not.toHaveBeenCalled();
            } finally {
                key.approvedAt = new Date();
                await key.save();
            }
        },
    );

    test('replaces a delivery that was rejected for now with the new one', async () => {
        checkJudicialRecordMock.mockResolvedValue({
            report: report({ [JudicialRecordCheck.EmptyRecord]: JudicialRecordCheckStatus.Failed }),
            certificatePath: CERTIFICATE_PATH,
        });

        await deliver();
        const first = await currentRecord(member);

        await JudicialRecordService.review({
            member,
            outcome: JudicialRecordReviewDecision.TemporarilyRejected,
            comment: 'Niet leesbaar.',
            reviewer: {
                id: 'user-1',
                name: 'Simon',
                email: 'simon@example.com',
                organizationId: null,
            },
        });

        await deliver();
        const second = await currentRecord(member);

        expect(second?.id).not.toBe(first?.id);
        expect(second?.reviewDecision).toBe(JudicialRecordReviewDecision.UnderReview);
        expect(objects.has(second!.file!.reference!)).toBe(true);

        // One record per member, so the one before it is gone rather than kept as history
        expect(await JudicialRecord.getByID(first!.id)).toBeUndefined();
        expect(await EncryptedData.getByID(first!.id)).toBeUndefined();
    });

    describe('leaves no document behind that nothing points at', () => {
        beforeEach(() => {
            checkJudicialRecordMock.mockResolvedValue({
                report: report({
                    [JudicialRecordCheck.EmptyRecord]: JudicialRecordCheckStatus.Failed,
                }),
                certificatePath: CERTIFICATE_PATH,
            });
        });

        async function createDeliveredMember() {
            const created = await new MemberFactory({
                organization,
                birthDay: { year: 1990, month: 1, day: 1 },
            }).create();
            await new MemberResponsibilityRecordFactory({
                member: created,
                organizationId: organization.id,
                responsibility,
                startDate: new Date(2020, 0, 1),
            }).create();
            await deliver({ member: created });

            const record = (await currentRecord(created))!;
            expect(objects.has(record.file!.reference!)).toBe(true);
            expect(await EncryptedData.getByID(record.id)).toBeDefined();
            return { member: (await Member.getByIdWithUsersAndRegistrations(created.id))!, record };
        }

        test('when the member is deleted', async () => {
            const { member: deleted, record } = await createDeliveredMember();

            await MemberDeletionService.delete([deleted]);

            expect(await Member.getByID(deleted.id)).toBeUndefined();
            expect(objects.has(record.file!.reference!)).toBe(false);
            expect(await EncryptedData.getByID(record.id)).toBeUndefined();
        });

        test('when the organization is deleted', async () => {
            const { member: deleted, record } = await createDeliveredMember();
            const removed = await new OrganizationFactory({}).create();
            deleted.organizationId = removed.id;
            await deleted.save();

            const token = await EncryptionKeyTestHelper.freshToken(
                await EncryptionKeyTestHelper.admin(null),
            );
            const body: PatchableArrayAutoEncoder<OrganizationStruct> = new PatchableArray();
            body.addDelete(removed.id);
            await testServer.test(
                new PatchOrganizationsEndpoint(),
                EncryptionKeyTestHelper.bearer(
                    Request.patch({ path: '/admin/organizations', host: '', body }),
                    token,
                ),
            );

            expect(await Organization.getByID(removed.id)).toBeUndefined();
            expect(objects.has(record.file!.reference!)).toBe(false);
            expect(await EncryptedData.getByID(record.id)).toBeUndefined();
        });

        test('when the organization is anonymized, but keeps those of other organizations', async () => {
            const anonymized = await new OrganizationFactory({}).create();
            const { member: deleted, record } = await createDeliveredMember();
            const { record: kept } = await createDeliveredMember();
            deleted.organizationId = anonymized.id;
            await deleted.save();

            await OrganizationAnonymizationService.anonymize(anonymized);

            expect(await Member.getByID(deleted.id)).toBeUndefined();
            expect(objects.has(record.file!.reference!)).toBe(false);
            expect(await EncryptedData.getByID(record.id)).toBeUndefined();
            expect(objects.has(kept.file!.reference!)).toBe(true);
            expect(await EncryptedData.getByID(kept.id)).toBeDefined();
        });

        test('when the member is merged into another one, which keeps its own extract', async () => {
            const { member: duplicate, record } = await createDeliveredMember();
            const { member: base, record: kept } = await createDeliveredMember();

            await mergeTwoMembers(base, duplicate);

            expect(await Member.getByID(duplicate.id)).toBeUndefined();
            expect([...objects.keys()]).toEqual([kept.file!.reference!]);
            expect(await EncryptedData.getByID(record.id)).toBeUndefined();
            expect(await EncryptedData.getByID(kept.id)).toBeDefined();
        });

        test('when the record cannot be saved', async () => {
            const stored = await EncryptedData.select().count();
            const save = vi
                .spyOn(JudicialRecord.prototype, 'save')
                .mockRejectedValueOnce(new Error('Unavailable'));

            try {
                await expect(deliver()).rejects.toThrow('Unavailable');
            } finally {
                save.mockRestore();
            }

            expect(objects.size).toBe(0);
            expect(await EncryptedData.select().count()).toBe(stored);
        });
    });

    /**
     * A delivery is only taken while the member is asked for one: the two statuses the app shows the upload
     * button for. Anything else would replace a decision, or a review in progress, with a new delivery.
     */
    describe('only while the member is asked for an extract', () => {
        async function storeRecord(
            reviewDecision: JudicialRecordReviewDecision,
            reviewedAt: Date | null,
            {
                hasDocument = reviewDecision === JudicialRecordReviewDecision.UnderReview,
                identityHash = member.identityHash!,
            }: { hasDocument?: boolean; identityHash?: string } = {},
        ) {
            const record = new JudicialRecord();
            record.memberId = member.id;
            record.reviewDecision = reviewDecision;
            record.reviewedAt = reviewedAt;
            record.identityHash = identityHash;
            record.file = JudicialRecordFile.create({
                reference: hasDocument ? `judicial-records/${member.id}.pdf` : null,
            });
            await record.save();
            return record;
        }

        beforeEach(() => {
            checkJudicialRecordMock.mockResolvedValue({
                report: report(),
                certificatePath: CERTIFICATE_PATH,
            });
        });

        test.each([
            [JudicialRecordStatus.UnderReview, JudicialRecordReviewDecision.UnderReview, null],
            [JudicialRecordStatus.Ok, JudicialRecordReviewDecision.Ok, new Date()],
        ])(
            'refuses a delivery while the status is %s, and keeps the record',
            async (_status, reviewDecision, reviewedAt) => {
                const record = await storeRecord(reviewDecision, reviewedAt);

                const error = await deliver().then(
                    () => null,
                    (error: unknown) => error,
                );

                expect(isSimpleError(error) && error.code).toBe('judicial_record_not_expected');
                expect(isSimpleError(error) && error.statusCode).toBe(400);
                expect(checkJudicialRecordMock).not.toHaveBeenCalled();
                expect((await currentRecord(member))?.id).toBe(record.id);
            },
        );

        test('accepts a delivery while the status is TemporarilyRejected', async () => {
            await storeRecord(JudicialRecordReviewDecision.TemporarilyRejected, new Date());

            expect(await deliver()).toBe(JudicialRecordStatus.Ok);
        });

        test('accepts a delivery while the status is Required, also once an earlier decision expired', async () => {
            await storeRecord(JudicialRecordReviewDecision.Ok, new Date(2000, 0, 1));

            expect(await deliver()).toBe(JudicialRecordStatus.Ok);
        });

        test('accepts a delivery once retention took the document of a review nobody got to', async () => {
            await storeRecord(JudicialRecordReviewDecision.UnderReview, null, {
                hasDocument: false,
            });

            expect(await deliver()).toBe(JudicialRecordStatus.Ok);
        });

        test('accepts a delivery once the member is no longer the person an approval was given to', async () => {
            await storeRecord(JudicialRecordReviewDecision.Ok, new Date(), {
                identityHash: 'the hash of a name the member no longer has',
            });

            expect(await deliver()).toBe(JudicialRecordStatus.Ok);
        });
    });

    test('answers UnderReview on a failed Authentic check, rather than refusing the delivery', async () => {
        checkJudicialRecordMock.mockResolvedValue({
            report: report({
                [JudicialRecordCheck.Authentic]: JudicialRecordCheckStatus.Failed,
                [JudicialRecordCheck.Identity]: JudicialRecordCheckStatus.Pending,
                [JudicialRecordCheck.Model]: JudicialRecordCheckStatus.Pending,
                [JudicialRecordCheck.Age]: JudicialRecordCheckStatus.Pending,
                [JudicialRecordCheck.EmptyRecord]: JudicialRecordCheckStatus.Pending,
            }),
            certificatePath: null,
        });

        expect(await deliver()).toBe(JudicialRecordStatus.UnderReview);

        // There is no chain to ask about when the signature did not hold
        expect(assertChainNotRevokedMock).not.toHaveBeenCalled();
    });
});

describe('JudicialRecordService.review', () => {
    const objects = useFakeBucket();

    let organization: Organization;
    let responsibility: MemberResponsibility;
    let originalResponsibilities: MemberResponsibility[];
    let originalFeatureFlags: string[];
    let member: Member;

    const reviewer = {
        id: 'user-1',
        name: 'Simon',
        email: 'simon@example.com',
        organizationId: null,
    };

    beforeAll(async () => {
        organization = await new OrganizationFactory({}).create();
        organization.privateMeta.featureFlags = [judicialRecordFeatureFlag];
        await organization.save();
        await EncryptionKeyTestHelper.createUnlockableKey(organization);

        const platform = await Platform.getForEditing();
        originalResponsibilities = platform.config.responsibilities;
        originalFeatureFlags = platform.config.featureFlags;

        // Delivering is what puts a document in front of a reviewer, and that asks for the feature flag
        platform.config.featureFlags = [...originalFeatureFlags, judicialRecordFeatureFlag];
        await platform.save();
        await Platform.clearCache();

        responsibility = await new PlatformResponsibilityFactory({
            name: 'Review needed',
            judicialRecordMinimumAge: 18,
        }).create();
        await Platform.clearCache();

        member = await new MemberFactory({
            organization,
            birthDay: { year: 1990, month: 1, day: 1 },
        }).create();

        await new MemberResponsibilityRecordFactory({
            member,
            organizationId: organization.id,
            responsibility,
            startDate: new Date(2020, 0, 1),
        }).create();
    });

    afterAll(async () => {
        const platform = await Platform.getForEditing();
        platform.config.responsibilities = originalResponsibilities;
        platform.config.featureFlags = originalFeatureFlags;
        await platform.save();
        await Platform.clearCache();
        await EncryptionKey.delete();
    });

    /** Delivers an extract the checks could not approve, which is the only kind a reviewer ever sees. */
    async function deliverForReview(): Promise<JudicialRecord> {
        // A decision the test before took would refuse the delivery
        for (const record of await JudicialRecord.select().where('memberId', member.id).fetch()) {
            await record.delete();
        }

        checkJudicialRecordMock.mockReset();
        assertChainNotRevokedMock.mockReset();
        assertChainNotRevokedMock.mockResolvedValue(undefined);
        checkJudicialRecordMock.mockResolvedValue({
            report: report({ [JudicialRecordCheck.EmptyRecord]: JudicialRecordCheckStatus.Failed }),
            certificatePath: CERTIFICATE_PATH,
        });

        await JudicialRecordService.deliver(member, PDF);

        return (await currentRecord(member))!;
    }

    function review(options: { outcome: JudicialRecordReviewDecision; comment?: string | null }) {
        return JudicialRecordService.review({
            member,
            outcome: options.outcome,
            comment: options.comment ?? null,
            reviewer,
        });
    }

    test('records the decision, who took it, and deletes the document', async () => {
        const delivered = await deliverForReview();
        const reference = delivered.file!.reference!;
        expect(await EncryptedData.getByID(delivered.id)).toBeDefined();

        await review({
            outcome: JudicialRecordReviewDecision.TemporarilyRejected,
            comment: '  Niet leesbaar.  ',
        });

        const record = await currentRecord(member);

        expect(record?.reviewDecision).toBe(JudicialRecordReviewDecision.TemporarilyRejected);
        expect(record?.reviewedAt).not.toBeNull();
        expect(record?.reviewDetails?.userId).toBe(reviewer.id);
        expect(record?.reviewDetails?.name).toBe(reviewer.name);
        expect(record?.reviewDetails?.email).toBe(reviewer.email);
        expect(record?.reviewDetails?.comment).toBe('Niet leesbaar.');

        expect(record?.file?.reference).toBeNull();
        expect(record?.file?.removedReason).toBe(JudicialRecordFileRemovedReason.Reviewed);

        // The promise to the member is about the document, not about the reference to it
        expect(objects.has(reference)).toBe(false);
        expect(await EncryptedData.getByID(delivered.id)).toBeUndefined();
        expect(await EncryptedDataKey.select().where('dataId', delivered.id).count()).toBe(0);
    });

    test('of two reviewers who decide at the same time, only one decision is recorded', async () => {
        const delivered = await deliverForReview();

        const results = await Promise.allSettled([
            review({ outcome: JudicialRecordReviewDecision.Ok }),
            review({
                outcome: JudicialRecordReviewDecision.TemporarilyRejected,
                comment: 'Niet leesbaar.',
            }),
        ]);

        const rejected = results.filter((r) => r.status === 'rejected');
        expect(rejected).toHaveLength(1);
        expect(rejected[0].reason).toMatchObject({
            code: 'judicial_record_already_reviewed',
            statusCode: 409,
        });
        expect((await currentRecord(member))?.reviewDecision).toBe(
            results[0].status === 'fulfilled'
                ? JudicialRecordReviewDecision.Ok
                : JudicialRecordReviewDecision.TemporarilyRejected,
        );
        expect(objects.has(delivered.file!.reference!)).toBe(false);
    });

    test.each([
        {
            name: 'the decision cannot be saved',
            fail: () =>
                vi
                    .spyOn(JudicialRecord.prototype, 'save')
                    .mockRejectedValueOnce(new Error('Unavailable')),
        },
        {
            name: 'the document cannot be deleted',
            fail: () =>
                vi
                    .spyOn(JudicialRecordFileStore, 'remove')
                    .mockRejectedValueOnce(new Error('Unavailable')),
        },
    ])('when $name, the extract still waits for a review and can be opened', async ({ fail }) => {
        const delivered = await deliverForReview();
        const spy = fail();

        try {
            await expect(review({ outcome: JudicialRecordReviewDecision.Ok })).rejects.toThrow(
                'Unavailable',
            );
        } finally {
            spy.mockRestore();
        }

        const record = await currentRecord(member);
        expect(record?.reviewDecision).toBe(JudicialRecordReviewDecision.UnderReview);
        expect(objects.has(record!.file!.reference!)).toBe(true);
        expect(await EncryptedDataKey.select().where('dataId', delivered.id).count()).toBe(1);

        await review({ outcome: JudicialRecordReviewDecision.Ok });
        expect((await currentRecord(member))?.reviewDecision).toBe(JudicialRecordReviewDecision.Ok);
        expect(objects.has(delivered.file!.reference!)).toBe(false);
    });

    test('refuses a rejection for now without a reason, and keeps the document', async () => {
        const delivered = await deliverForReview();

        const error = await review({
            outcome: JudicialRecordReviewDecision.TemporarilyRejected,
        }).then(
            () => null,
            (error: unknown) => error,
        );

        expect(isSimpleError(error) && error.field).toBe('comment');
        expect(objects.has(delivered.file!.reference!)).toBe(true);
        expect((await currentRecord(member))?.reviewDecision).toBe(
            JudicialRecordReviewDecision.UnderReview,
        );
    });

    test('refuses UnderReview, which is the absence of a decision rather than one', async () => {
        const delivered = await deliverForReview();

        const error = await review({ outcome: JudicialRecordReviewDecision.UnderReview }).then(
            () => null,
            (error: unknown) => error,
        );

        expect(isSimpleError(error) && error.field).toBe('reviewDecision');
        expect(objects.has(delivered.file!.reference!)).toBe(true);
    });

    test('refuses a comment longer than the limit', async () => {
        await deliverForReview();

        const error = await review({
            outcome: JudicialRecordReviewDecision.Ok,
            comment: 'a'.repeat(JUDICIAL_RECORD_MAX_COMMENT_LENGTH + 1),
        }).then(
            () => null,
            (error: unknown) => error,
        );

        expect(isSimpleError(error) && error.field).toBe('comment');
    });

    test('refuses to review a member who delivered nothing', async () => {
        const other = await new MemberFactory({
            organization,
            birthDay: { year: 1990, month: 1, day: 1 },
        }).create();

        const error = await JudicialRecordService.review({
            member: other,
            outcome: JudicialRecordReviewDecision.Ok,
            comment: null,
            reviewer,
        }).then(
            () => null,
            (error: unknown) => error,
        );

        expect(isSimpleError(error) && error.code).toBe('judicial_record_not_found');
    });

    test('treats an extract delivered under a former name as never delivered, and keeps it untouched', async () => {
        const delivered = await deliverForReview();
        delivered.identityHash = 'the hash of a name the member no longer has';
        await delivered.save();

        const error = await review({ outcome: JudicialRecordReviewDecision.Ok }).then(
            () => null,
            (error: unknown) => error,
        );

        expect(isSimpleError(error) && error.code).toBe('judicial_record_not_found');
        expect((await currentRecord(member))?.reviewDecision).toBe(
            JudicialRecordReviewDecision.UnderReview,
        );
        expect(objects.has(delivered.file!.reference!)).toBe(true);
    });
});

describe('JudicialRecordService.review with NotAdmitted', () => {
    function notAdmit(member: Member) {
        return JudicialRecordService.review({
            member,
            outcome: JudicialRecordReviewAction.NotAdmitted,
            comment: null,
            reviewer: {
                id: 'user-1',
                name: 'Reviewer',
                email: 'reviewer@example.com',
                organizationId: null,
            },
        });
    }

    const objects = useFakeBucket();

    let organization: Organization;
    let responsibility: MemberResponsibility;
    let originalResponsibilities: MemberResponsibility[];
    let originalFeatureFlags: string[];

    beforeAll(async () => {
        organization = await new OrganizationFactory({}).create();
        organization.privateMeta.featureFlags = [judicialRecordFeatureFlag];
        await organization.save();
        await EncryptionKeyTestHelper.createUnlockableKey(organization);

        const platform = await Platform.getForEditing();
        originalResponsibilities = platform.config.responsibilities;
        originalFeatureFlags = platform.config.featureFlags;

        platform.config.featureFlags = [...originalFeatureFlags, judicialRecordFeatureFlag];
        await platform.save();
        await Platform.clearCache();

        responsibility = await new PlatformResponsibilityFactory({
            name: 'Removal needed',
            judicialRecordMinimumAge: 18,
        }).create();
        await Platform.clearCache();
    });

    afterAll(async () => {
        const platform = await Platform.getForEditing();
        platform.config.responsibilities = originalResponsibilities;
        platform.config.featureFlags = originalFeatureFlags;
        await platform.save();
        await Platform.clearCache();
    });

    /** A member with an extract waiting for a reviewer, delivered while a responsibility asked for one. */
    async function deliverForReview() {
        const member = await new MemberFactory({
            organization,
            birthDay: { year: 1990, month: 1, day: 1 },
        }).create();

        const responsibilityRecord = await new MemberResponsibilityRecordFactory({
            member,
            organizationId: organization.id,
            responsibility,
            startDate: new Date(2020, 0, 1),
        }).create();

        checkJudicialRecordMock.mockReset();
        assertChainNotRevokedMock.mockReset();
        assertChainNotRevokedMock.mockResolvedValue(undefined);
        checkJudicialRecordMock.mockResolvedValue({
            report: report({ [JudicialRecordCheck.EmptyRecord]: JudicialRecordCheckStatus.Failed }),
            certificatePath: CERTIFICATE_PATH,
        });

        await JudicialRecordService.deliver(member, PDF);

        return { member, responsibilityRecord, record: (await currentRecord(member))! };
    }

    test('refuses while a responsibility still asks for an extract, and keeps the record', async () => {
        const { member, record } = await deliverForReview();

        const error = await notAdmit(member).then(
            () => null,
            (error: unknown) => error,
        );

        expect(isSimpleError(error) && error.code).toBe('judicial_record_still_required');
        expect(isSimpleError(error) && error.statusCode).toBe(409);
        expect((await currentRecord(member))?.reviewDecision).toBe(
            JudicialRecordReviewDecision.UnderReview,
        );
        expect(objects.has(record.file!.reference!)).toBe(true);
    });

    test('removes the record and the document once no responsibility asks for an extract', async () => {
        const { member, responsibilityRecord, record } = await deliverForReview();
        const reference = record.file!.reference!;

        await expect(notAdmit(member)).rejects.toMatchObject({
            code: 'judicial_record_still_required',
        });
        responsibilityRecord.endDate = new Date(Date.now() - 1000);
        await responsibilityRecord.save();

        await notAdmit(member);

        // Nothing about the decision is kept
        expect(await currentRecord(member)).toBeNull();
        expect(objects.has(reference)).toBe(false);
        expect(await EncryptedData.getByID(record.id)).toBeUndefined();
    });

    test('refuses while a function the organization defines itself still asks for an extract', async () => {
        const { member, responsibilityRecord, record } = await deliverForReview();
        responsibilityRecord.endDate = new Date(Date.now() - 1000);
        await responsibilityRecord.save();

        const ownResponsibility = MemberResponsibility.create({
            name: 'Own function',
            judicialRecordMinimumAge: 18,
        });
        organization.privateMeta.responsibilities = [ownResponsibility];
        await organization.save();

        await new MemberResponsibilityRecordFactory({
            member,
            organizationId: organization.id,
            responsibility: ownResponsibility,
            startDate: new Date(2020, 0, 1),
        }).create();

        await expect(notAdmit(member)).rejects.toMatchObject({
            code: 'judicial_record_still_required',
        });
        expect(objects.has(record.file!.reference!)).toBe(true);
    });

    test('refuses an extract that was already decided', async () => {
        const { member, responsibilityRecord } = await deliverForReview();

        await JudicialRecordService.review({
            member,
            outcome: JudicialRecordReviewDecision.Ok,
            comment: null,
            reviewer: {
                id: 'user-1',
                name: 'Reviewer',
                email: 'reviewer@example.com',
                organizationId: null,
            },
        });

        responsibilityRecord.endDate = new Date(Date.now() - 1000);
        await responsibilityRecord.save();

        const error = await notAdmit(member).then(
            () => null,
            (error: unknown) => error,
        );

        expect(isSimpleError(error) && error.code).toBe('judicial_record_already_reviewed');
        expect((await currentRecord(member))?.reviewDecision).toBe(JudicialRecordReviewDecision.Ok);
    });

    test('refuses a member who delivered nothing', async () => {
        const member = await new MemberFactory({
            organization,
            birthDay: { year: 1990, month: 1, day: 1 },
        }).create();

        const error = await notAdmit(member).then(
            () => null,
            (error: unknown) => error,
        );

        expect(isSimpleError(error) && error.code).toBe('judicial_record_not_found');
    });
});
