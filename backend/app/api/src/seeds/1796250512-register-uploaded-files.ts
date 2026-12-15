import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import {
    Document,
    DocumentTemplate,
    Email,
    EmailRecipient,
    Event,
    EventNotification,
    Group,
    Image as ImageModel,
    Invoice,
    Member,
    MergedMember,
    Order,
    Organization,
    Platform,
    Registration,
    STInvoice,
    STPendingInvoice,
    Webshop,
} from '@stamhoofd/models';
import { UploadedFile } from '@stamhoofd/models/models/UploadedFile.js';
import type { Model } from '@stamhoofd/node-database';
import { Database, Migration } from '@stamhoofd/node-database';
import type { QueryableModel } from '@stamhoofd/node-sql';
import type { File } from '@stamhoofd/structures';
import { v4 as uuidv4 } from 'uuid';
import { FileSignService } from '../services/FileSignService.js';
import { UploadedFileService } from '../services/UploadedFileService.js';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * The models that can contain a file that was uploaded before uploads were registered.
 */
const models: (typeof QueryableModel)[] = [
    Member,
    MergedMember,
    Registration,
    Order,
    Webshop,
    Organization,
    Group,
    Event,
    EventNotification,
    Email,
    EmailRecipient,
    DocumentTemplate,
    Document,
    Platform,
    Invoice,
    STInvoice,
    STPendingInvoice,
];

/**
 * The original of an image is stored without a signature, so the one in the data can point
 * anywhere. It is only private when it is the original we saved ourselves for a private image.
 */
async function getPrivateImageSources(data: unknown): Promise<Set<string>> {
    const images = UploadedFileService.findImages(data);
    if (images.length === 0) {
        return new Set();
    }

    const saved = await ImageModel.getByIDs(...images.map((image) => image.id));
    const paths = new Set<string>();
    for (const image of images) {
        const model = saved.find((model) => model.id === image.id);
        if (
            model &&
            model.source.path === image.source.path &&
            model.resolutions.some((resolution) => resolution.file.isPrivate)
        ) {
            paths.add(model.source.path);
        }
    }
    return paths;
}

/**
 * The location of a file in existing data was supplied by a client. We only treat it as private
 * (which means it can be deleted) when we can prove we stored it as a private file. Everything
 * else on our storage is registered as public, and public files are never deleted.
 */
async function registerFile(
    file: File,
    options: { organizationId: string | null; privateImageSources: Set<string> },
): Promise<boolean> {
    if (!FileSignService.isStoredOnOwnServer(file)) {
        return false;
    }

    if (file.isPrivate && !(await file.verify())) {
        return false;
    }
    const isPrivate = file.isPrivate || options.privateImageSources.has(file.path);

    const existing = await UploadedFile.select().where('path', file.path).first(false);
    if (existing) {
        if (isPrivate && !existing.isPrivate) {
            existing.isPrivate = true;
            await existing.save();
        }
        return true;
    }

    const owner = {
        organizationId: options.organizationId,
        userId: /(?:^|\/)users\/([^/]+)\//.exec(file.path)?.[1] ?? null,
        isPrivate,
    };

    try {
        await UploadedFileService.register(file, owner);
        return true;
    } catch {
        // Registered by another server in the meantime
        if (await UploadedFile.select().where('path', file.path).first(false)) {
            return true;
        }

        // The id of a file in existing data comes from a client: it can be in use or invalid
        try {
            await UploadedFileService.register(file, { ...owner, id: uuidv4() });
            return true;
        } catch (error) {
            // A file that is not registered is never deleted, so skipping it is safe
            void reportException('backend.seed.register_uploaded_file', error);
            logger.emit({
                severityNumber: SeverityNumber.ERROR,
                body: 'Skipped an uploaded file that cannot be registered',
                attributes: { errorType: errorDiagnostics(error).errorType },
            });
            return false;
        }
    }
}

async function registerFilesOfResource(resource: Model, columns: string[]) {
    const row = resource as Model & { id: string; organizationId?: unknown };
    const data = columns.map((column) => (resource as any)[column] as unknown);
    const files = UploadedFileService.findFiles(data);
    if (files.length === 0) {
        return;
    }

    const options = {
        organizationId:
            resource instanceof Organization
                ? resource.id
                : typeof row.organizationId === 'string'
                  ? row.organizationId
                  : null,
        privateImageSources: await getPrivateImageSources(data),
    };

    const registered = new Set<string>();
    try {
        for (const file of files) {
            if (await registerFile(file, options)) {
                registered.add(file.path);
            }
        }
    } finally {
        // Also when a file failed: a registered private file without a reference gets deleted.
        // Never removes references: the resource can be saved with other files while this runs.
        await UploadedFileService.addReferences(
            (resource.static as typeof Model).table,
            row.id,
            registered,
        );
    }
}

/**
 * Registers the files that were uploaded before uploads were registered, with the resources that
 * use them. Files nothing refers to are not found by this and stay in the file storage.
 *
 * Can be run again.
 */
export async function registerUploadedFiles() {
    let failed = 0;

    for (const model of models) {
        const columns = [...model.columns.values()]
            .filter((column) => column.type === 'json')
            .map((column) => column.name);

        // Only decode the rows that contain a file
        const containsFile = columns
            .map((column) => 'CAST(`' + column + '` AS CHAR) LIKE \'%"path"%\'')
            .join(' OR ');
        let lastId = '';
        let resources = 0;

        while (true) {
            const [rows] = await Database.instance.select(
                'SELECT `id` FROM `' +
                    model.table +
                    '` WHERE `id` > ? AND (' +
                    containsFile +
                    ') ORDER BY `id` LIMIT 100',
                [lastId],
            );
            const ids = rows.map((row) => String(Object.values(row)[0]?.['id']));
            if (ids.length === 0) {
                break;
            }
            lastId = ids[ids.length - 1];

            for (const id of ids) {
                // One by one: a row that can't be decoded doesn't stop the others
                let resource: Model | undefined;
                try {
                    resource = await model.getByID(id);
                } catch (e) {
                    void reportException('backend.seed.read_uploaded_file_resource', e);
                    logger.emit({
                        severityNumber: SeverityNumber.ERROR,
                        body: 'Skipped a row that cannot be read',
                        attributes: { errorType: errorDiagnostics(e).errorType },
                    });
                }
                if (!resource) {
                    continue;
                }

                try {
                    await registerFilesOfResource(resource, columns);
                    resources++;
                } catch (e) {
                    failed++;
                    void reportException('backend.seed.register_resource_files', e);
                    logger.emit({
                        severityNumber: SeverityNumber.ERROR,
                        body: 'Failed to register uploaded files for row',
                        attributes: { errorType: errorDiagnostics(e).errorType },
                    });
                }
            }
        }

        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Registered uploaded files for existing rows',
            attributes: { count: resources },
        });
    }

    if (failed > 0) {
        // A file without all its references would be deleted while it is still used.
        // Failing keeps the crons off and runs the seed again at the next start.
        throw new Error('Failed to register the uploaded files of ' + failed + ' rows');
    }
}

export default new Migration(async () => {
    if (STAMHOOFD.environment === 'test') {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Skipped uploaded file registration in tests',
        });
        return;
    }

    await registerUploadedFiles();
});
