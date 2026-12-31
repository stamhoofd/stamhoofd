import {
    Image as ImageModel,
    MemberFactory,
    OrganizationFactory,
    WebshopFactory,
} from '@stamhoofd/models';
import { UploadedFile } from '@stamhoofd/models/models/UploadedFile.js';
import { UploadedFileReference } from '@stamhoofd/models/models/UploadedFileReference.js';
import { Database } from '@stamhoofd/node-database';
import {
    File,
    Image,
    Policy,
    RecordFileAnswer,
    RecordImageAnswer,
    RecordSettings,
    RecordType,
    Resolution,
    TranslatedString,
} from '@stamhoofd/structures';
import { v4 as uuidv4 } from 'uuid';
import { FileStorageMocker } from '../../tests/helpers/FileStorageMocker.js';
import { deleteUnusedUploadedFiles } from '../crons/delete-unused-uploaded-files.js';
import { UploadedFileService } from '../services/UploadedFileService.js';
import { registerUploadedFiles } from './1796250512-register-uploaded-files.js';

describe('seed.register-uploaded-files', () => {
    const storage = new FileStorageMocker();
    const verifyFile = File.verifyFile;

    beforeEach(() => {
        storage.start();
        File.verifyFile = (file) => Promise.resolve(file.signature === 'valid');
    });

    afterEach(() => {
        File.verifyFile = verifyFile;
    });

    /**
     * A member with a file that was saved before uploads were registered.
     */
    async function createMember(file: File) {
        const organization = await new OrganizationFactory({}).create();
        const member = await new MemberFactory({ organization }).create();
        const record = RecordSettings.create({ type: RecordType.File });
        member.details.recordAnswers.set(
            record.id,
            RecordFileAnswer.create({ settings: record, file }),
        );
        await member.save();
        return member;
    }

    async function getRegistered(file: File) {
        return await UploadedFile.select().where('path', file.path).first(false);
    }

    test('registers an existing private file with the member that uses it', async () => {
        const file = storage.addFile('test/users/user-id/' + uuidv4() + '/medical.pdf');
        file.signature = 'valid';
        const member = await createMember(file);

        await registerUploadedFiles();

        const registered = (await getRegistered(file))!;
        expect(registered.id).toBe(file.id);
        expect(registered.isPrivate).toBe(true);
        expect(registered.userId).toBe('user-id');
        expect(registered.organizationId).toBe(member.organizationId);

        const references = await UploadedFileReference.select()
            .where('fileId', registered.id)
            .fetch();
        expect(references).toHaveLength(1);
        expect(references[0].resourceType).toBe('members');
        expect(references[0].resourceId).toBe(member.id);
    });

    test('the registered file is deleted once the member is gone', async () => {
        const file = storage.addFile('test/users/user-id/' + uuidv4() + '/medical.pdf');
        file.signature = 'valid';
        const member = await createMember(file);
        await registerUploadedFiles();

        await deleteUnusedUploadedFiles(new Date());
        expect(storage.has(file.path)).toBe(true);

        await Database.instance.delete('DELETE FROM `members` WHERE `id` = ?', [member.id]);
        await deleteUnusedUploadedFiles(new Date());
        expect(storage.has(file.path)).toBe(false);
    });

    test('registers a public file of a webshop', async () => {
        const organization = await new OrganizationFactory({}).create();
        const webshop = await new WebshopFactory({ organizationId: organization.id }).create();
        const file = storage.addFile('test/p/' + uuidv4() + '/policy.pdf', { isPrivate: false });
        webshop.meta.policies = [Policy.create({ name: TranslatedString.create('Policy'), file })];
        await webshop.save();

        await registerUploadedFiles();

        const registered = (await getRegistered(file))!;
        expect(registered.isPrivate).toBe(false);
        expect(registered.organizationId).toBe(organization.id);
    });

    test('ignores a private file with an invalid signature', async () => {
        const file = storage.addFile('test/users/user-id/' + uuidv4() + '/medical.pdf');
        file.signature = 'forged';
        await createMember(file);

        await registerUploadedFiles();

        expect(await getRegistered(file)).toBeNull();
    });

    test('never treats a file as private when its location only comes from the client', async () => {
        // A file without a signature can point anywhere on our storage
        const backup = storage.addFile('test/backups/' + uuidv4() + '.sql', { isPrivate: false });
        const someoneElse = storage.addFile('test/users/other/' + uuidv4() + '/medical.pdf', {
            isPrivate: false,
        });
        const member = await createMember(backup);
        const otherMember = await createMember(someoneElse);

        await registerUploadedFiles();
        expect((await getRegistered(backup))!.isPrivate).toBe(false);
        expect((await getRegistered(someoneElse))!.isPrivate).toBe(false);

        await Database.instance.delete('DELETE FROM `members` WHERE `id` IN (?)', [
            [member.id, otherMember.id],
        ]);
        await deleteUnusedUploadedFiles(new Date(Date.now() + 365 * 24 * 60 * 60 * 1000));

        expect(storage.has(backup.path)).toBe(true);
        expect(storage.has(someoneElse.path)).toBe(true);
    });

    test('ignores files on another server', async () => {
        const external = storage.addFile('test/p/' + uuidv4() + '/logo.png', { isPrivate: false });
        external.server = 'https://example.org';
        await createMember(external);

        await registerUploadedFiles();

        expect(await getRegistered(external)).toBeNull();
    });

    /**
     * A member with a private image answer. The original has no signature.
     */
    async function createMemberWithImage(options: { source: File; savedSource: File }) {
        const resolution = storage.addFile('test/users/user-id/' + uuidv4() + '/image.png');
        resolution.signature = 'valid';
        const resolutions = [new Resolution({ file: resolution, width: 100, height: 100 })];

        // What the upload saved
        const saved = new ImageModel();
        saved.source = options.savedSource;
        saved.resolutions = resolutions;
        await saved.save();

        const organization = await new OrganizationFactory({}).create();
        const member = await new MemberFactory({ organization }).create();
        const record = RecordSettings.create({ type: RecordType.Image });
        member.details.recordAnswers.set(
            record.id,
            RecordImageAnswer.create({
                settings: record,
                image: Image.create({ id: saved.id, source: options.source, resolutions }),
            }),
        );
        await member.save();
        return { member, resolution };
    }

    test('registers the original of a private image as private', async () => {
        const source = storage.addFile('test/users/user-id/test/' + uuidv4() + '/original.png', {
            isPrivate: false,
        });
        const { resolution } = await createMemberWithImage({ source, savedSource: source });

        await registerUploadedFiles();

        expect((await getRegistered(resolution))!.isPrivate).toBe(true);
        expect((await getRegistered(source))!.isPrivate).toBe(true);
    });

    test('never trusts the original of an image when it is not the one we saved', async () => {
        const savedSource = storage.addFile(
            'test/users/user-id/test/' + uuidv4() + '/original.png',
            {
                isPrivate: false,
            },
        );
        // The client replaced the original by a file of someone else
        const forged = storage.addFile('test/backups/' + uuidv4() + '.sql', { isPrivate: false });
        const { member } = await createMemberWithImage({ source: forged, savedSource });

        await registerUploadedFiles();
        expect((await getRegistered(forged))!.isPrivate).toBe(false);

        await Database.instance.delete('DELETE FROM `members` WHERE `id` = ?', [member.id]);
        await deleteUnusedUploadedFiles(new Date(Date.now() + 365 * 24 * 60 * 60 * 1000));
        expect(storage.has(forged.path)).toBe(true);
    });

    test('a file that was registered as public becomes private once we can prove it', async () => {
        const file = storage.addFile('test/users/user-id/' + uuidv4() + '/medical.pdf');
        file.signature = 'valid';

        // First found in data without a signature
        const unsigned = new File({ ...file, isPrivate: false, signature: null });
        await createMember(unsigned);
        await registerUploadedFiles();
        expect((await getRegistered(file))!.isPrivate).toBe(false);

        await createMember(file);
        await registerUploadedFiles();
        expect((await getRegistered(file))!.isPrivate).toBe(true);
    });

    test('keeps the references a resource got while the seed was running', async () => {
        const file = storage.addFile('test/users/user-id/' + uuidv4() + '/medical.pdf');
        file.signature = 'valid';
        const member = await createMember(file);

        // Registered and linked by a save that happened in the meantime
        const newFile = storage.addFile('test/users/user-id/' + uuidv4() + '/new.pdf');
        await UploadedFileService.register(newFile, { organizationId: null, userId: null });
        await UploadedFileService.addReferences('members', member.id, new Set([newFile.path]));

        await registerUploadedFiles();

        expect(
            await UploadedFileReference.select()
                .where('resourceType', 'members')
                .where('resourceId', member.id)
                .count(),
        ).toBe(2);
    });

    test('registers two files that have the same id', async () => {
        const file = storage.addFile('test/p/' + uuidv4() + '/first.pdf', { isPrivate: false });
        const other = storage.addFile('test/p/' + uuidv4() + '/second.pdf', { isPrivate: false });
        other.id = file.id;
        await createMember(file);
        await createMember(other);

        await registerUploadedFiles();

        expect(await getRegistered(file)).not.toBeNull();
        expect(await getRegistered(other)).not.toBeNull();
    });

    test('can run again', async () => {
        const file = storage.addFile('test/users/user-id/' + uuidv4() + '/medical.pdf');
        file.signature = 'valid';
        await createMember(file);

        await registerUploadedFiles();
        await registerUploadedFiles();

        expect(await UploadedFile.select().where('path', file.path).count()).toBe(1);
    });
});
