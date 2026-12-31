import type { Organization } from '@stamhoofd/models';
import {
    Image as Image_,
    Member,
    MemberFactory,
    Order,
    OrderFactory,
    OrganizationFactory,
    RegistrationFactory,
    UserFactory,
    Webshop,
    WebshopFactory,
} from '@stamhoofd/models';
import { UploadedFile } from '@stamhoofd/models/models/UploadedFile.js';
import { UploadedFileReference } from '@stamhoofd/models/models/UploadedFileReference.js';
import { Database, Model } from '@stamhoofd/node-database';
import type { File } from '@stamhoofd/structures';
import {
    Image,
    OrderData,
    Permissions,
    Policy,
    Product,
    RecordFileAnswer,
    RecordImageAnswer,
    RecordSettings,
    RecordType,
    Resolution,
    TranslatedString,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { vi } from 'vitest';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { v4 as uuidv4 } from 'uuid';
import { FileStorageMocker } from '../../tests/helpers/FileStorageMocker.js';
import { deleteUnusedUploadedFiles } from '../crons/delete-unused-uploaded-files.js';
import { MemberDeletionService } from './MemberDeletionService.js';
import { OrganizationAnonymizationService } from './OrganizationAnonymizationService.js';
import { UploadedFileService } from './UploadedFileService.js';

const DAY = 24 * 60 * 60 * 1000;

describe('UploadedFileService', () => {
    const storage = new FileStorageMocker();

    beforeEach(() => {
        storage.start();
    });

    /**
     * Stores a file the way the upload endpoints do.
     */
    async function upload(options: { isPrivate?: boolean; path?: string } = {}) {
        const isPrivate = options.isPrivate ?? true;
        const path =
            options.path ??
            'test/' + (isPrivate ? 'users/123' : 'p') + '/' + uuidv4() + '/file.pdf';
        const file = storage.addFile(path, { isPrivate });
        await UploadedFileService.register(file, { organizationId: null, userId: null });
        return file;
    }

    function answer(file: File) {
        const record = RecordSettings.create({ type: RecordType.File });
        return [record.id, RecordFileAnswer.create({ settings: record, file })] as const;
    }

    async function createMember(file: File, organization?: Organization) {
        const member = await new MemberFactory({
            organization: organization ?? (await new OrganizationFactory({}).create()),
        }).create();
        member.details.recordAnswers.set(...answer(file));
        await member.save();
        return member;
    }

    async function deleteMember(member: Member) {
        await MemberDeletionService.delete([
            (await Member.getByIdWithUsersAndRegistrations(member.id))!,
        ]);
    }

    async function createOrder(file: File, organization: Organization) {
        const webshop = await new WebshopFactory({ organizationId: organization.id }).create();
        const data = OrderData.create({});
        data.recordAnswers.set(...answer(file));
        return await new OrderFactory({ webshop, data }).create();
    }

    async function getReferences(file: File) {
        return await UploadedFileReference.select().where('fileId', file.id).fetch();
    }

    describe('references', () => {
        test('a resource that is saved with a file refers to it', async () => {
            const file = await upload();
            const member = await createMember(file);

            const references = await getReferences(file);
            expect(references).toHaveLength(1);
            expect(references[0].resourceType).toBe('members');
            expect(references[0].resourceId).toBe(member.id);
        });

        test('removing the file from the resource removes the reference', async () => {
            const file = await upload();
            const member = await createMember(file);

            member.details.recordAnswers = new Map();
            await member.save();

            // References are only removed by the cron
            expect(await getReferences(file)).toHaveLength(1);
            await deleteUnusedUploadedFiles(new Date());

            expect(await getReferences(file)).toHaveLength(0);
            expect(storage.has(file.path)).toBe(false);
        });

        test('a file that was not uploaded through us is never referred to', async () => {
            const file = storage.addFile('test/users/123/' + uuidv4() + '/unknown.pdf');
            await createMember(file);

            expect(await UploadedFileReference.select().where('fileId', file.id).count()).toBe(0);
            await deleteUnusedUploadedFiles(new Date(Date.now() + 365 * DAY));
            expect(storage.has(file.path)).toBe(true);
        });
    });

    describe('deleting unused files', () => {
        test('deletes the file of a deleted member', async () => {
            const file = await upload();
            const otherFile = await upload();
            const member = await createMember(file);
            await createMember(otherFile);

            await deleteUnusedUploadedFiles(new Date());
            expect(storage.has(file.path)).toBe(true);

            await deleteMember(member);
            await deleteUnusedUploadedFiles(new Date());

            expect(storage.has(file.path)).toBe(false);
            expect(await UploadedFile.getByID(file.id)).toBeUndefined();
            expect(storage.has(otherFile.path)).toBe(true);
        });

        test('deletes the file of a registration when its member is deleted', async () => {
            const organization = await new OrganizationFactory({}).create();
            const member = await new MemberFactory({ organization }).create();
            const registration = await new RegistrationFactory({ member, organization }).create();
            const file = await upload();
            registration.recordAnswers.set(...answer(file));
            await registration.save();

            await deleteMember(member);
            await deleteUnusedUploadedFiles(new Date());

            expect(storage.has(file.path)).toBe(false);
        });

        test('keeps a file that is used by several resources until the last one is deleted', async () => {
            const file = await upload();
            const member = await createMember(file);
            const otherMember = await createMember(file);

            await deleteMember(member);
            await deleteUnusedUploadedFiles(new Date());
            expect(storage.has(file.path)).toBe(true);

            await deleteMember(otherMember);
            await deleteUnusedUploadedFiles(new Date());
            expect(storage.has(file.path)).toBe(false);
        });

        test('deletes the file of an order that is deleted with a raw query', async () => {
            const organization = await new OrganizationFactory({}).create();
            const file = await upload();
            const order = await createOrder(file, organization);
            expect(await getReferences(file)).toHaveLength(1);

            await Database.instance.delete('DELETE FROM `webshop_orders` WHERE `id` = ?', [
                order.id,
            ]);
            await deleteUnusedUploadedFiles(new Date());

            expect(storage.has(file.path)).toBe(false);
        });

        test('keeps a file that one of two resources stops using', async () => {
            const file = await upload();
            const member = await createMember(file);
            await createMember(file);

            member.details.recordAnswers = new Map();
            await member.save();
            await deleteUnusedUploadedFiles(new Date());

            expect(await getReferences(file)).toHaveLength(1);
            expect(storage.has(file.path)).toBe(true);
        });

        test('a check that fails is kept and does not stop the other checks', async () => {
            const file = await upload();
            const member = await createMember(file);
            member.details.recordAnswers = new Map();
            await member.save();

            // Sorted before the check of the member
            await UploadedFileService.requestCheck('a_table_that_does_not_exist', 'id', ['data']);

            try {
                await deleteUnusedUploadedFiles(new Date());

                expect(storage.has(file.path)).toBe(false);
                const [checks] = await Database.instance.select(
                    'SELECT `resourceId` FROM `uploaded_file_checks` WHERE `resourceType` = ?',
                    ['a_table_that_does_not_exist'],
                );
                expect(checks).toHaveLength(1);
            } finally {
                await Database.instance.delete(
                    'DELETE FROM `uploaded_file_checks` WHERE `resourceType` = ?',
                    ['a_table_that_does_not_exist'],
                );
            }
        });

        test('adds the reference of a private file again when it got lost', async () => {
            const file = await upload();
            const member = await createMember(file);
            await Database.instance.delete(
                'DELETE FROM `uploaded_file_references` WHERE `fileId` = ?',
                [file.id],
            );

            member.details.firstName = 'Changed';
            await member.save();

            expect(await getReferences(file)).toHaveLength(1);
        });

        test('does not add the public files of a column that did not change again', async () => {
            const source = await upload({ isPrivate: false });
            const resolution = await upload({ isPrivate: false });
            const created = await new WebshopFactory({
                products: [
                    Product.create({
                        images: [
                            Image.create({
                                source,
                                resolutions: [
                                    new Resolution({ file: resolution, width: 1, height: 1 }),
                                ],
                            }),
                        ],
                    }),
                ],
            }).create();
            expect(await getReferences(source)).toHaveLength(1);

            const webshop = (await Webshop.getByID(created.id))!;
            const addReferences = vi.spyOn(UploadedFileService, 'addReferences');
            try {
                webshop.meta.name = TranslatedString.create('Changed');
                await webshop.save();

                expect(addReferences).toHaveBeenCalled();
                expect(addReferences.mock.calls.flatMap(([, , paths]) => [...paths])).toEqual([]);
            } finally {
                addReferences.mockRestore();
            }
            expect(await getReferences(source)).toHaveLength(1);
        });

        test.each([
            { name: 'without resolutions', withResolution: false },
            { name: 'with a private resolution', withResolution: true },
        ])(
            'adds the reference of a private image $name again when another column changes',
            async ({ withResolution }) => {
                // The original of an image is not marked as private itself
                const source = storage.addFile('test/users/123/' + uuidv4() + '/photo.png', {
                    isPrivate: false,
                });
                await UploadedFileService.register(source, {
                    organizationId: null,
                    userId: null,
                    isPrivate: true,
                });
                const resolutions = withResolution
                    ? [new Resolution({ file: await upload(), width: 1, height: 1 })]
                    : [];
                const created = await new WebshopFactory({
                    products: [Product.create({ images: [Image.create({ source, resolutions })] })],
                }).create();
                await Database.instance.delete(
                    'DELETE FROM `uploaded_file_references` WHERE `fileId` = ?',
                    [source.id],
                );

                const webshop = (await Webshop.getByID(created.id))!;
                webshop.meta.name = TranslatedString.create('Changed');
                await webshop.save();

                expect(await getReferences(source)).toHaveLength(1);
            },
        );

        test('keeps an upload that is not used yet for 30 days', async () => {
            const file = await upload();

            await deleteUnusedUploadedFiles(new Date(Date.now() + 29 * DAY));
            expect(storage.has(file.path)).toBe(true);

            await deleteUnusedUploadedFiles(new Date(Date.now() + 31 * DAY));
            expect(storage.has(file.path)).toBe(false);
        });

        test('a dry run deletes nothing', async () => {
            const file = await upload();
            const member = await createMember(file);
            await deleteMember(member);

            await deleteUnusedUploadedFiles(new Date(), { dryRun: true });
            expect(storage.has(file.path)).toBe(true);
            expect(await UploadedFile.getByID(file.id)).toBeDefined();

            // The file is still deleted once the dry run is over
            await deleteUnusedUploadedFiles(new Date());
            expect(storage.has(file.path)).toBe(false);
        });

        test('never deletes a public file', async () => {
            const file = await upload({ isPrivate: false });

            await deleteUnusedUploadedFiles(new Date(Date.now() + 365 * DAY));

            expect(storage.has(file.path)).toBe(true);
        });

        test('only deletes files in the folder of its own environment', async () => {
            // Every environment except production stores its files in a folder with its name.
            // The tests run in the test environment, so these are files of other environments.
            const production = await upload({ path: 'users/123/' + uuidv4() + '/file.pdf' });
            const staging = await upload({ path: 'staging/users/123/' + uuidv4() + '/file.pdf' });
            const own = await upload({ path: 'test/users/123/' + uuidv4() + '/file.pdf' });

            await deleteUnusedUploadedFiles(new Date(Date.now() + 365 * DAY));

            expect(storage.has(production.path)).toBe(true);
            expect(storage.has(staging.path)).toBe(true);
            expect(storage.has(own.path)).toBe(false);
        });
    });

    describe('robustness', () => {
        test('refers to the original and the resolutions of an image', async () => {
            const source = await upload();
            const resolution = await upload();
            const member = await new MemberFactory({
                organization: await new OrganizationFactory({}).create(),
            }).create();
            const record = RecordSettings.create({ type: RecordType.Image });
            member.details.recordAnswers.set(
                record.id,
                RecordImageAnswer.create({
                    settings: record,
                    image: Image.create({
                        source,
                        resolutions: [new Resolution({ file: resolution, width: 1, height: 1 })],
                    }),
                }),
            );
            await member.save();

            expect(await getReferences(source)).toHaveLength(1);
            expect(await getReferences(resolution)).toHaveLength(1);
        });

        test('keeps a file that an outdated copy of the resource saves again', async () => {
            const file = await upload();
            const member = await createMember(file);
            const outdated = (await Member.getByID(member.id))!;

            member.details.recordAnswers = new Map();
            await member.save();

            // Changes something else, and writes the file back
            outdated.details.firstName = 'Changed';
            await outdated.save();

            await deleteUnusedUploadedFiles(new Date());
            expect(await getReferences(file)).toHaveLength(1);
            expect(storage.has(file.path)).toBe(true);
        });

        test('a save that is rolled back leaves no reference', async () => {
            const file = await upload();
            const member = await new MemberFactory({
                organization: await new OrganizationFactory({}).create(),
            }).create();

            await expect(
                Database.instance.beginTransaction(async () => {
                    member.details.recordAnswers.set(...answer(file));
                    await member.save();
                    expect(await getReferences(file)).toHaveLength(1);
                    throw new Error('Rolled back');
                }),
            ).rejects.toThrow('Rolled back');

            expect(await getReferences(file)).toHaveLength(0);
        });

        test('handles a save of a model whose old version cannot be built', async () => {
            const file = await upload();
            const member = await createMember(file);
            await Database.instance.delete(
                'DELETE FROM `uploaded_file_references` WHERE `fileId` = ?',
                [file.id],
            );

            // Happens for models that were not loaded from the database completely
            await Model.modelEventBus.sendEvent({
                type: 'updated',
                model: member,
                changedFields: { details: '{}' },
                originalFields: {},
                getOldModel: () => {
                    throw new Error('Failed to create old model: primary key might be missing');
                },
            });

            expect(await getReferences(file)).toHaveLength(1);

            // We don't know which files were removed, so the cron checks the member
            await deleteUnusedUploadedFiles(new Date());
            expect(storage.has(file.path)).toBe(true);
        });

        test('keeps the references of columns that were not loaded', async () => {
            const organization = await new OrganizationFactory({}).create();
            const webshop = await new WebshopFactory({ organizationId: organization.id }).create();
            const productImage = await upload({ isPrivate: false });
            const policy = await upload({ isPrivate: false });
            webshop.products = [
                Product.create({
                    name: TranslatedString.create('Product'),
                    images: [Image.create({ source: productImage, resolutions: [] })],
                }),
            ];
            webshop.meta.policies = [
                Policy.create({ name: TranslatedString.create('Policy'), file: policy }),
            ];
            await webshop.save();
            expect(await getReferences(productImage)).toHaveLength(1);

            const [partial] = await Webshop.select('id', 'meta').where('id', webshop.id).fetch();
            partial.meta.policies = [];
            await partial.save();
            await deleteUnusedUploadedFiles(new Date());

            expect(await getReferences(productImage)).toHaveLength(1);
            expect(await getReferences(policy)).toHaveLength(0);
        });

        test('tries again when the file storage fails', async () => {
            const file = await upload();
            const member = await createMember(file);
            await deleteMember(member);

            const send = vi
                .spyOn(Image_.s3Client as any, 'send')
                .mockRejectedValue(new Error('Unavailable'));
            await deleteUnusedUploadedFiles(new Date());
            send.mockRestore();

            expect(storage.has(file.path)).toBe(true);

            await deleteUnusedUploadedFiles(new Date());
            expect(storage.has(file.path)).toBe(false);
            expect(await UploadedFile.getByID(file.id)).toBeUndefined();
        });

        test('keeps a file that is used again after the file storage failed', async () => {
            const file = await upload();
            const member = await createMember(file);
            await deleteMember(member);

            const send = vi
                .spyOn(Image_.s3Client as any, 'send')
                .mockRejectedValue(new Error('Unavailable'));
            await deleteUnusedUploadedFiles(new Date());
            send.mockRestore();

            // A stale client saves the file again
            await createMember(file);
            expect(await getReferences(file)).toHaveLength(1);

            await deleteUnusedUploadedFiles(new Date());
            expect(storage.has(file.path)).toBe(true);
        });

        /**
         * Starts deleting the unused files and stops in the middle of the call that removes this
         * file from the file storage.
         */
        async function pauseInFileStorage(file: File) {
            let started = () => {};
            const isStarted = new Promise<void>((resolve) => (started = resolve));
            let finish = (_error?: Error) => {};
            const isFinished = new Promise<void>((resolve, reject) => {
                finish = (error) => (error ? reject(error) : resolve());
            });

            const send = vi.spyOn(Image_.s3Client as any, 'send').mockImplementation(((command: {
                input: { Key: string };
            }) => {
                if (command.input.Key !== file.path) {
                    // A file of another test
                    return Promise.resolve({});
                }
                started();
                return isFinished;
            }) as any);
            const cron = deleteUnusedUploadedFiles(new Date());
            await isStarted;

            return {
                async finish(error?: Error) {
                    finish(error);
                    await cron;
                    send.mockRestore();
                },
            };
        }

        test('a save that uses the file while it is deleted keeps the file when the file storage fails', async () => {
            const file = await upload();
            const member = await createMember(file);
            await deleteMember(member);

            const deletion = await pauseInFileStorage(file);
            const save = createMember(file);
            let saved = false;
            void save.then(() => (saved = true));
            await new Promise((resolve) => setTimeout(resolve, 300));
            expect(saved).toBe(false);
            await deletion.finish(new Error('Unavailable'));
            await save;

            expect(await getReferences(file)).toHaveLength(1);
            await deleteUnusedUploadedFiles(new Date());
            expect(storage.has(file.path)).toBe(true);
        });

        test('a save that uses the file while it is deleted gets no reference to the deleted file', async () => {
            const file = await upload();
            const member = await createMember(file);
            await deleteMember(member);

            const deletion = await pauseInFileStorage(file);
            const save = createMember(file);
            let saved = false;
            void save.then(() => (saved = true));
            await new Promise((resolve) => setTimeout(resolve, 300));
            expect(saved).toBe(false);
            await deletion.finish();
            await save;

            expect(await UploadedFile.getByID(file.id)).toBeUndefined();
            expect(await getReferences(file)).toHaveLength(0);
        });
    });

    describe('anonymizing an organization', () => {
        test('deletes the files of its members and orders', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            const organization = await new OrganizationFactory({}).create();
            const other = await new OrganizationFactory({}).create();
            await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const memberFile = await upload();
            const orderFile = await upload();
            const otherFile = await upload();
            await createMember(memberFile, organization);
            const order = await createOrder(orderFile, organization);
            await createMember(otherFile, other);

            await OrganizationAnonymizationService.anonymize(organization);
            await deleteUnusedUploadedFiles(new Date());

            expect(storage.has(memberFile.path)).toBe(false);
            expect(storage.has(orderFile.path)).toBe(false);
            expect(storage.has(otherFile.path)).toBe(true);

            // The order itself is kept
            expect(await Order.getByID(order.id)).toBeDefined();
        });
    });
});
