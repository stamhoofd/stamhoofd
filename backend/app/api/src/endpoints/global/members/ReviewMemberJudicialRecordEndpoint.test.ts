import { Request } from '@stamhoofd/node-endpoints';
import { EmailMocker } from '@stamhoofd/email';
import {
    EncryptedData,
    EmailRecipient,
    EmailTemplateFactory,
    EncryptionKey,
    Image,
    JudicialRecord,
    MemberFactory,
    OrganizationFactory,
    OrganizationTagFactory,
    Platform,
    RegistrationFactory,
    UserFactory,
} from '@stamhoofd/models';
import {
    EmailTemplateType,
    JudicialRecordReviewDecision,
    MemberDetails,
    PermissionRoleDetailed,
    Permissions,
    ResourcePermissions,
    Version,
} from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { EncryptionKeyTestHelper } from '../../../../tests/helpers/EncryptionKeyTestHelper.js';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { EncryptedDataService } from '../../../services/EncryptedDataService.js';
import { SessionService } from '../../../services/SessionService.js';
import { GetMemberJudicialRecordDocumentEndpoint } from './GetMemberJudicialRecordDocumentEndpoint.js';
import { GetMemberJudicialRecordReviewEndpoint } from './GetMemberJudicialRecordReviewEndpoint.js';
import { ReviewMemberJudicialRecordEndpoint } from './ReviewMemberJudicialRecordEndpoint.js';

const reviewEndpoint = new ReviewMemberJudicialRecordEndpoint();
const documentEndpoint = new GetMemberJudicialRecordDocumentEndpoint();
const getReviewEndpoint = new GetMemberJudicialRecordReviewEndpoint();

/** A real extract holds someone's name, birth date and address, so one is never committed. */
const PDF = new TextEncoder().encode('Dit is geen pdf.');

describe('Endpoint.ReviewMemberJudicialRecord', () => {
    let objects: Map<string, Uint8Array>;

    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'organization');
        TestUtils.setEnvironment('SPACES_BUCKET', 'test-bucket');
        TestUtils.setEnvironment('SPACES_ENDPOINT', 'test.digitaloceanspaces.com');
        TestUtils.setEnvironment('SPACES_KEY', 'test-key');
        TestUtils.setEnvironment('SPACES_SECRET', 'test-secret');

        objects = new Map();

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
                        return body === undefined
                            ? Promise.reject(Object.assign(new Error(), { name: 'NoSuchKey' }))
                            : Promise.resolve({
                                  Body: { transformToByteArray: () => Promise.resolve(body) },
                              });
                    }

                    case 'DeleteObjectCommand':
                        objects.delete(key);
                        return Promise.resolve({});

                    default:
                        return Promise.reject(new Error('Unexpected command'));
                }
            },
        } as any;
    });

    afterEach(() => {
        Image.s3Client = null;
    });

    /**
     * A member with an extract waiting for a reviewer. The row is written here rather than by delivering one,
     * because what this endpoint does with a record does not depend on how the record got there.
     */
    async function setup() {
        const organization = await new OrganizationFactory({}).create();

        const member = await new MemberFactory({
            organization,
            details: MemberDetails.create({
                firstName: 'Jan',
                lastName: 'Janssens',
                birthDay: new Date(Date.UTC(1990, 3, 5)),
            }),
        }).create();

        const key = 'judicial-records/' + member.id + '/document.pdf';
        objects.set(key, PDF);

        const record = new JudicialRecord();
        record.memberId = member.id;
        record.reviewDecision = JudicialRecordReviewDecision.UnderReview;
        record.identityHash = member.identityHash!;
        record.file = { reference: key, removedAt: null, removedReason: null } as never;
        await record.save();

        return { organization, member, record, key };
    }

    async function createReviewer(organization: Awaited<ReturnType<typeof setup>>['organization']) {
        const user = await new UserFactory({
            organization,
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        return { user, token: (await SessionService.createSession(user)).accessToken };
    }

    function reviewRequest({
        token,
        host,
        memberId,
        body,
        version = 1,
    }: {
        token: string;
        host: string;
        memberId: string;
        body: unknown;
        version?: number;
    }) {
        const request = Request.buildJson(
            'POST',
            `/v${version}/members/${memberId}/judicial-record/review`,
            host,
            body,
        );
        request.headers.authorization = 'Bearer ' + token;
        return request;
    }

    test('NotAdmitted removes the document and record without retaining a decision', async () => {
        const { organization, member, key } = await setup();
        const { token } = await createReviewer(organization);
        const response = await testServer.test(
            reviewEndpoint,
            reviewRequest({
                token,
                host: organization.getApiHost(),
                memberId: member.id,
                body: { reviewDecision: 'NotAdmitted', comment: null },
            }),
        );

        expect(response.body.members.map((m) => m.id)).toEqual([member.id]);
        expect(await JudicialRecord.select().where('memberId', member.id).fetch()).toHaveLength(0);
        expect(objects.has(key)).toBe(false);
    });

    test('refuses a decision on an extract that was replaced by a newer one, and keeps the newer one', async () => {
        const { organization, member, record, key } = await setup();
        const { token } = await createReviewer(organization);
        const decide = async (recordId: string) =>
            await testServer.test(
                reviewEndpoint,
                reviewRequest({
                    token,
                    host: organization.getApiHost(),
                    memberId: member.id,
                    body: {
                        reviewDecision: JudicialRecordReviewDecision.Ok,
                        comment: null,
                        recordId,
                    },
                    version: Version,
                }),
            );

        // What the reviewer still has open: rejected by a colleague, after which the member delivered `record`
        await expect(decide('0b0c4c5e-6a0f-4d56-9d3f-0c8b4f7a1e22')).rejects.toThrow(
            STExpect.simpleError({ code: 'judicial_record_already_reviewed' }),
        );
        expect((await JudicialRecord.getByID(record.id))?.reviewDecision).toBe(
            JudicialRecordReviewDecision.UnderReview,
        );
        expect(objects.has(key)).toBe(true);

        await decide(record.id);
        expect((await JudicialRecord.getByID(record.id))?.reviewDecision).toBe(
            JudicialRecordReviewDecision.Ok,
        );
    });

    test('a reviewer records an outcome, and the document is gone afterwards', async () => {
        const { organization, member, key } = await setup();
        const { token, user } = await createReviewer(organization);

        await testServer.test(
            reviewEndpoint,
            reviewRequest({
                token,
                host: organization.getApiHost(),
                memberId: member.id,
                body: {
                    reviewDecision: JudicialRecordReviewDecision.TemporarilyRejected,
                    comment: 'Dit is het verkeerde model.',
                },
            }),
        );

        const records = await JudicialRecord.select().where('memberId', member.id).fetch();

        expect(records[0].reviewDecision).toBe(JudicialRecordReviewDecision.TemporarilyRejected);
        expect(records[0].reviewDetails?.userId).toBe(user.id);
        expect(records[0].reviewDetails?.comment).toBe('Dit is het verkeerde model.');
        expect(objects.has(key)).toBe(false);
    });

    test.each([
        { reviewDecision: JudicialRecordReviewDecision.TemporarilyRejected, sent: 1 },
        { reviewDecision: JudicialRecordReviewDecision.Ok, sent: 0 },
    ])('sends $sent emails to the member on $reviewDecision', async ({ reviewDecision, sent }) => {
        await new EmailTemplateFactory({ type: EmailTemplateType.JudicialRecordRejected }).create();
        const { organization, member } = await setup();
        member.details.email = 'nora@example.com';
        await member.save();
        const { token } = await createReviewer(organization);

        await testServer.test(
            reviewEndpoint,
            reviewRequest({
                token,
                host: organization.getApiHost(),
                memberId: member.id,
                body: { reviewDecision, comment: 'Verkeerd model <b>596.1</b>' },
            }),
        );

        const emails = await EmailMocker.transactional.getSucceededEmails();
        expect(emails).toHaveLength(sent);

        for (const email of emails) {
            expect(email.to).toContain('nora@example.com');
            expect(email.html).toContain('Verkeerd model &lt;b&gt;596.1&lt;/b&gt;');
            expect(email.html).toContain(`/start/strafregister/${member.id}`);
        }

        // The comment is not readable for everyone with access to the sent emails
        expect(await EmailRecipient.select().where('memberId', member.id).fetch()).toHaveLength(0);
    });

    test.each([JudicialRecordReviewDecision.TemporarilyRejected])(
        'refuses %s without a comment',
        async (reviewDecision) => {
            const { organization, member } = await setup();
            const { token } = await createReviewer(organization);

            await expect(
                testServer.test(
                    reviewEndpoint,
                    reviewRequest({
                        token,
                        host: organization.getApiHost(),
                        memberId: member.id,
                        body: { reviewDecision, comment: null },
                    }),
                ),
            ).rejects.toThrow(STExpect.simpleError({ code: 'invalid_field', field: 'comment' }));
        },
    );

    test.each([JudicialRecordReviewDecision.Ok])(
        'keeps no comment on %s',
        async (reviewDecision) => {
            const { organization, member } = await setup();
            const { token } = await createReviewer(organization);

            await testServer.test(
                reviewEndpoint,
                reviewRequest({
                    token,
                    host: organization.getApiHost(),
                    memberId: member.id,
                    body: { reviewDecision, comment: 'Niet in orde.' },
                }),
            );

            const records = await JudicialRecord.select().where('memberId', member.id).fetch();

            expect(records[0].reviewDecision).toBe(reviewDecision);
            expect(records[0].reviewDetails?.comment).toBeNull();
        },
    );

    /**
     * In organization mode there is no second organization for a review to bind, so the right is one a full
     * administrator of the organization holds. Platform mode still refuses them, which the structures tests pin.
     */
    test('a full administrator reviews their own member in organization mode', async () => {
        const { organization, member } = await setup();

        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = (await SessionService.createSession(user)).accessToken;

        await testServer.test(
            reviewEndpoint,
            reviewRequest({
                token,
                host: organization.getApiHost(),
                memberId: member.id,
                body: { reviewDecision: JudicialRecordReviewDecision.Ok, comment: null },
            }),
        );

        const records = await JudicialRecord.select().where('memberId', member.id).fetch();

        expect(records[0].reviewDecision).toBe(JudicialRecordReviewDecision.Ok);
        expect(records[0].reviewDetails?.userId).toBe(user.id);
    });

    test('a full administrator reads the document in organization mode', async () => {
        const { organization, member } = await setup();

        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = (await SessionService.createSession(user)).accessToken;

        const request = Request.buildJson(
            'GET',
            `/v1/members/${member.id}/judicial-record/document`,
            organization.getApiHost(),
            undefined,
        );
        request.headers.authorization = 'Bearer ' + token;

        const response = await testServer.test(documentEndpoint, request);

        expect(response.status).toBe(200);
    });

    describe('the keys that open the document', () => {
        async function getReview(token: string, host: string, memberId: string) {
            const request = Request.buildJson(
                'GET',
                `/v1/members/${memberId}/judicial-record/review`,
                host,
                undefined,
            );
            request.headers.authorization = 'Bearer ' + token;
            return (await testServer.test(getReviewEndpoint, request)).body;
        }

        afterEach(async () => {
            await EncryptionKey.delete();
        });

        test('a reviewer of an individual organization receives the wrap of its key', async () => {
            const { organization, member, record } = await setup();
            await EncryptionKeyTestHelper.createUnlockableKey(null);
            const { key } = await EncryptionKeyTestHelper.createUnlockableKey(organization);
            await EncryptedDataService.encrypt({
                organizationId: organization.id,
                dataId: record.id,
                data: PDF,
            });
            const admin = await EncryptionKeyTestHelper.admin(organization);
            const { accessToken } = await SessionService.createSession(admin);

            const review = await getReview(accessToken, organization.getApiHost(), member.id);

            expect(review.encryption?.dataId).toBe(record.id);
            expect(review.encryption?.organizationId).toBe(organization.id);
            expect(review.encryption?.wrappedKeys.map((w) => w.keyId)).toEqual([key.id]);
        });

        test('a platform reviewer who works inside an organization receives the wrap of the platform key', async () => {
            const { organization, member, record } = await setup();
            TestUtils.setEnvironment('userMode', 'platform');
            const { key } = await EncryptionKeyTestHelper.createUnlockableKey(null);
            await EncryptedDataService.encrypt({
                organizationId: null,
                dataId: record.id,
                data: PDF,
            });
            const reviewer = await EncryptionKeyTestHelper.admin(null);
            const { accessToken } = await SessionService.createSession(reviewer);

            const review = await getReview(accessToken, organization.getApiHost(), member.id);

            expect(review.encryption?.wrappedKeys.map((w) => w.keyId)).toEqual([key.id]);
        });

        test('an extract delivered before documents were encrypted has none', async () => {
            const { organization, member } = await setup();
            const admin = await EncryptionKeyTestHelper.admin(organization);
            const { accessToken } = await SessionService.createSession(admin);

            const review = await getReview(accessToken, organization.getApiHost(), member.id);

            expect(review.hasDocument).toBe(true);
            expect(review.encryption).toBeNull();
        });
    });

    /** Holding the right is not enough: the reviewer still has to be able to read the member. */
    test.each([JudicialRecordReviewDecision.Ok, 'NotAdmitted'])(
        'an administrator of another organization cannot submit %s',
        async (reviewDecision) => {
            const { member } = await setup();

            const other = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization: other,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = (await SessionService.createSession(user)).accessToken;

            await expect(
                testServer.test(
                    reviewEndpoint,
                    reviewRequest({
                        token,
                        host: other.getApiHost(),
                        memberId: member.id,
                        body: { reviewDecision, comment: null },
                    }),
                ),
            ).rejects.toThrow(STExpect.errorWithCode('not_found'));
        },
    );

    test('a reviewer reads the document, and it is not served as a pdf', async () => {
        const { organization, member } = await setup();
        const { token } = await createReviewer(organization);

        const request = Request.buildJson(
            'GET',
            `/v1/members/${member.id}/judicial-record/document`,
            organization.getApiHost(),
            undefined,
        );
        request.headers.authorization = 'Bearer ' + token;

        const response = await testServer.test(documentEndpoint, request);

        expect(new Uint8Array(response.body as Buffer)).toEqual(PDF);

        // Nothing that came from outside is ever rendered on the api origin
        expect(response.headers['content-type']).toBe('application/octet-stream');
        expect(response.headers['x-content-type-options']).toBe('nosniff');
    });

    test('the document is no longer readable once a decision was recorded', async () => {
        const { organization, member } = await setup();
        const { token } = await createReviewer(organization);

        await testServer.test(
            reviewEndpoint,
            reviewRequest({
                token,
                host: organization.getApiHost(),
                memberId: member.id,
                body: { reviewDecision: JudicialRecordReviewDecision.Ok, comment: null },
            }),
        );

        const request = Request.buildJson(
            'GET',
            `/v1/members/${member.id}/judicial-record/document`,
            organization.getApiHost(),
            undefined,
        );
        request.headers.authorization = 'Bearer ' + token;

        await expect(testServer.test(documentEndpoint, request)).rejects.toThrow(
            STExpect.errorWithCode('judicial_record_document_removed'),
        );
    });

    test('a document that is gone from the bucket is recorded as removed, so the member can upload again', async () => {
        const { organization, member, record, key } = await setup();
        await EncryptionKeyTestHelper.createUnlockableKey(organization);
        await EncryptedDataService.encrypt({
            organizationId: organization.id,
            dataId: record.id,
            data: PDF,
        });
        const { token } = await createReviewer(organization);
        objects.delete(key);

        const request = Request.buildJson(
            'GET',
            `/v1/members/${member.id}/judicial-record/document`,
            organization.getApiHost(),
            undefined,
        );
        request.headers.authorization = 'Bearer ' + token;

        await expect(testServer.test(documentEndpoint, request)).rejects.toThrow(
            STExpect.errorWithCode('judicial_record_document_removed'),
        );

        const saved = await JudicialRecord.getByID(record.id);
        expect(saved?.reviewDecision).toBe(JudicialRecordReviewDecision.UnderReview);
        expect(saved?.file?.reference).toBeNull();
        expect(saved?.file?.removedAt).not.toBeNull();
        expect(await EncryptedData.getByID(record.id)).toBeUndefined();
        await EncryptionKey.delete();
    });

    test('a bucket that cannot be reached does not touch the record', async () => {
        const { organization, member, record, key } = await setup();
        const { token } = await createReviewer(organization);
        Image.s3Client = { send: () => Promise.reject(new Error('Unavailable')) } as never;

        const request = Request.buildJson(
            'GET',
            `/v1/members/${member.id}/judicial-record/document`,
            organization.getApiHost(),
            undefined,
        );
        request.headers.authorization = 'Bearer ' + token;

        await expect(testServer.test(documentEndpoint, request)).rejects.toThrow('Unavailable');
        expect((await JudicialRecord.getByID(record.id))?.file?.reference).toBe(key);
    });

    describe('only an extract that still waits for a reviewer is reviewed', () => {
        async function expectRefused(
            organization: Awaited<ReturnType<typeof setup>>['organization'],
            memberId: string,
            code: string,
        ) {
            const { token } = await createReviewer(organization);

            await expect(
                testServer.test(
                    reviewEndpoint,
                    reviewRequest({
                        token,
                        host: organization.getApiHost(),
                        memberId,
                        body: { reviewDecision: JudicialRecordReviewDecision.Ok, comment: null },
                    }),
                ),
            ).rejects.toThrow(STExpect.simpleError({ code, statusCode: 409 }));
        }

        /** Two reviewers with the same queue open would otherwise silently overwrite each other. */
        test('refuses a second decision on an extract that was already decided', async () => {
            const { organization, member } = await setup();
            const { token, user } = await createReviewer(organization);

            await testServer.test(
                reviewEndpoint,
                reviewRequest({
                    token,
                    host: organization.getApiHost(),
                    memberId: member.id,
                    body: {
                        reviewDecision: JudicialRecordReviewDecision.TemporarilyRejected,
                        comment: 'Dit is het verkeerde model.',
                    },
                }),
            );

            await expectRefused(organization, member.id, 'judicial_record_already_reviewed');

            const records = await JudicialRecord.select().where('memberId', member.id).fetch();
            expect(records[0].reviewDecision).toBe(
                JudicialRecordReviewDecision.TemporarilyRejected,
            );
            expect(records[0].reviewDetails?.userId).toBe(user.id);
        });

        test('refuses a decision on an extract whose document is no longer stored', async () => {
            const { organization, member, record } = await setup();
            record.file = {
                reference: null,
                removedAt: new Date(),
                removedReason: 'Retention',
            } as never;
            await record.save();

            await expectRefused(organization, member.id, 'judicial_record_document_removed');

            const records = await JudicialRecord.select().where('memberId', member.id).fetch();
            expect(records[0].reviewDecision).toBe(JudicialRecordReviewDecision.UnderReview);
            expect(records[0].reviewDetails).toBeNull();
        });

        /** The extract says nothing about who the member is now, so to a reviewer there is nothing delivered. */
        test('shows a reviewer nothing of an extract delivered under a former name', async () => {
            const { organization, member, record, key } = await setup();
            record.identityHash = 'the hash of a name the member no longer has';
            await record.save();

            const { token } = await createReviewer(organization);
            const notFound = STExpect.simpleError({
                code: 'judicial_record_not_found',
                statusCode: 404,
            });

            await expect(
                testServer.test(
                    reviewEndpoint,
                    reviewRequest({
                        token,
                        host: organization.getApiHost(),
                        memberId: member.id,
                        body: { reviewDecision: JudicialRecordReviewDecision.Ok, comment: null },
                    }),
                ),
            ).rejects.toThrow(notFound);

            const getRequest = (path: string) => {
                const request = Request.buildJson(
                    'GET',
                    `/v1/members/${member.id}/judicial-record/${path}`,
                    organization.getApiHost(),
                    undefined,
                );
                request.headers.authorization = 'Bearer ' + token;
                return request;
            };

            await expect(testServer.test(getReviewEndpoint, getRequest('review'))).rejects.toThrow(
                notFound,
            );
            await expect(testServer.test(documentEndpoint, getRequest('document'))).rejects.toThrow(
                notFound,
            );

            const records = await JudicialRecord.select().where('memberId', member.id).fetch();
            expect(records[0].reviewDecision).toBe(JudicialRecordReviewDecision.UnderReview);
            expect(objects.has(key)).toBe(true);
        });
    });

    /**
     * Who holds the review right differs per mode. In both, the reviewer still has to be able to read the
     * member, and refusing looks the same as a member that does not exist.
     */
    describe('who may review', () => {
        async function expectReviews(token: string, host: string, memberId: string) {
            await testServer.test(
                reviewEndpoint,
                reviewRequest({
                    token,
                    host,
                    memberId,
                    body: { reviewDecision: JudicialRecordReviewDecision.Ok, comment: null },
                }),
            );

            const records = await JudicialRecord.select().where('memberId', memberId).fetch();
            expect(records[0].reviewDecision).toBe(JudicialRecordReviewDecision.Ok);
        }

        async function expectRefused(token: string, host: string, memberId: string) {
            const getRequest = (path: string) => {
                const request = Request.buildJson(
                    'GET',
                    `/v1/members/${memberId}/judicial-record/${path}`,
                    host,
                    undefined,
                );
                request.headers.authorization = 'Bearer ' + token;
                return request;
            };

            await expect(
                testServer.test(
                    reviewEndpoint,
                    reviewRequest({
                        token,
                        host,
                        memberId,
                        body: { reviewDecision: JudicialRecordReviewDecision.Ok, comment: null },
                    }),
                ),
            ).rejects.toThrow(STExpect.errorWithCode('not_found'));
            await expect(testServer.test(getReviewEndpoint, getRequest('review'))).rejects.toThrow(
                STExpect.errorWithCode('not_found'),
            );
            await expect(testServer.test(documentEndpoint, getRequest('document'))).rejects.toThrow(
                STExpect.errorWithCode('not_found'),
            );

            const records = await JudicialRecord.select().where('memberId', memberId).fetch();
            expect(records[0].reviewDecision).toBe(JudicialRecordReviewDecision.UnderReview);
        }

        async function createOrganizationReviewer(
            organization: Awaited<ReturnType<typeof setup>>['organization'],
        ) {
            const role = PermissionRoleDetailed.create({
                name: 'Strafregister',
                accessRights: [AccessRight.MemberReviewJudicialRecord],
            });
            organization.privateMeta.roles.push(role);
            await organization.save();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Read, roles: [role] }),
            }).create();

            return (await SessionService.createSession(user)).accessToken;
        }

        test('a role of the organization reviews in organization mode', async () => {
            const { organization, member } = await setup();
            const token = await createOrganizationReviewer(organization);

            await expectReviews(token, organization.getApiHost(), member.id);
        });

        describe('userMode platform', () => {
            beforeEach(() => {
                TestUtils.setEnvironment('userMode', 'platform');
            });

            /** A member registered in an organization with a tag, so a grant for that tag reaches them. */
            async function setupTagged() {
                const created = await setup();
                const tag = await new OrganizationTagFactory({}).create();
                created.organization.meta.tags = [tag.id];
                await created.organization.save();
                await new RegistrationFactory({
                    member: created.member,
                    organization: created.organization,
                }).create();

                return { ...created, tag };
            }

            async function createPlatformReviewer(level: PermissionLevel) {
                const role = PermissionRoleDetailed.create({
                    name: 'Strafregister',
                    accessRights: [AccessRight.MemberReviewJudicialRecord],
                });
                const platform = await Platform.getForEditing();
                platform.privateConfig.roles.push(role);
                await platform.save();

                const user = await new UserFactory({
                    globalPermissions: Permissions.create({ level, roles: [role] }),
                }).create();

                return (await SessionService.createSession(user)).accessToken;
            }

            test('a role of the platform reviews', async () => {
                const { organization, member } = await setupTagged();
                const token = await createPlatformReviewer(PermissionLevel.Read);

                await expectReviews(token, organization.getApiHost(), member.id);
            });

            test('a role of the platform is refused for a member it may not read', async () => {
                const { organization, member } = await setupTagged();
                const token = await createPlatformReviewer(PermissionLevel.None);

                await expectRefused(token, organization.getApiHost(), member.id);
            });

            /** A review binds every organization the member is registered in, not just the reviewing one. */
            test('a role of the organization is refused', async () => {
                const { organization, member } = await setupTagged();
                const token = await createOrganizationReviewer(organization);

                await expectRefused(token, organization.getApiHost(), member.id);
            });

            test('a grant for the tag of the organization is refused', async () => {
                const { organization, member, tag } = await setupTagged();
                const user = await new UserFactory({
                    globalPermissions: Permissions.create({
                        level: PermissionLevel.None,
                        resources: new Map([
                            [
                                PermissionsResourceType.OrganizationTags,
                                new Map([
                                    [
                                        tag.id,
                                        ResourcePermissions.create({
                                            level: PermissionLevel.Full,
                                            accessRights: [AccessRight.MemberReviewJudicialRecord],
                                        }),
                                    ],
                                ]),
                            ],
                        ]),
                    }),
                }).create();
                const token = (await SessionService.createSession(user)).accessToken;

                await expectRefused(token, organization.getApiHost(), member.id);
            });
        });
    });
});
