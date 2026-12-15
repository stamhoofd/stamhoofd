import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import { DeleteObjectCommand } from '@aws-sdk/client-s3';
import { Image } from '@stamhoofd/models';
import { UploadedFile } from '@stamhoofd/models/models/UploadedFile.js';
import { UploadedFileReference } from '@stamhoofd/models/models/UploadedFileReference.js';
import type { ModelEvent } from '@stamhoofd/node-database';
import { Database, Model } from '@stamhoofd/node-database';
import { File, Image as ImageStruct } from '@stamhoofd/structures';
import { FileSignService } from './FileSignService.js';

const logger = logs.getLogger('@stamhoofd/backend');

const day = 24 * 60 * 60 * 1000;

/**
 * Keeps track of the files we stored and of the resources that use them, and deletes the files
 * that are no longer used.
 *
 * - Every upload is registered (register).
 * - When a model with a file in one of its JSON columns is saved, the model gets a reference to
 *   that file (listen). This works for every model, so new places that store files are covered
 *   without extra code.
 * - References are only removed by the nightly cron, never while saving: two saves of the same
 *   resource can overlap, and a reference that is removed too early means a file that is still
 *   used gets deleted. A save that removes a file only asks to check the resource (requestCheck).
 *   The cron compares the references with the stored row, removes the references of resources
 *   that no longer exist, and deletes the files nothing refers to anymore.
 *
 * Only files that were registered get references. The location of a file in a request is
 * client-supplied and is never trusted.
 */
export class UploadedFileService {
    /**
     * An upload that never got used is deleted after this period. It has to be long enough for
     * someone who uploaded a file in a form and only submits it later.
     */
    static readonly keepUnusedDays = 30;

    /**
     * These models describe the files themselves
     */
    private static readonly ignoredModels: (typeof Model)[] = [
        Image,
        UploadedFile,
        UploadedFileReference,
    ];

    private static listening = false;

    static async register(
        file: File,
        owner: {
            organizationId: string | null;
            userId: string | null;
            isPrivate?: boolean;
            id?: string;
        },
    ) {
        const model = new UploadedFile();
        model.id = owner.id ?? file.id;
        model.server = file.server;
        model.path = file.path;
        model.isPrivate = owner.isPrivate ?? file.isPrivate;
        model.organizationId = owner.organizationId;
        model.userId = owner.userId;
        model.size = file.size;
        await model.save();
        return model;
    }

    /**
     * Returns all the files in a structure (e.g. the details of a member), including the files of
     * images.
     */
    static findFiles(data: unknown): File[] {
        return this.findInstances(data, File);
    }

    static findImages(data: unknown): ImageStruct[] {
        return this.findInstances(data, ImageStruct);
    }

    private static findInstances<T>(
        data: unknown,
        type: new (...args: any[]) => T,
        looped = new Set<unknown>(),
    ): T[] {
        if (typeof data !== 'object' || data === null || looped.has(data) || data instanceof Date) {
            return [];
        }
        looped.add(data);

        if (data instanceof type) {
            return [data];
        }

        const values =
            Array.isArray(data) || data instanceof Set
                ? [...data]
                : data instanceof Map
                  ? [...data.values()]
                  : Object.values(data);

        return values.flatMap((value) => this.findInstances(value, type, looped));
    }

    private static getJsonColumns(model: typeof Model): string[] {
        return [...model.columns.values()]
            .filter((column) => column.type === 'json')
            .map((column) => column.name);
    }

    /**
     * The files in the JSON columns of a model that are stored on our own storage
     */
    private static getFiles(model: Model, columns: string[]): File[] {
        return columns
            .flatMap((column) => this.findFiles((model as any)[column]))
            .filter((file) => FileSignService.isStoredOnOwnServer(file));
    }

    static listen() {
        if (this.listening) {
            return;
        }
        this.listening = true;

        // Transactional: the references are saved or rolled back together with the resource
        Model.modelEventBus.addListener(this, (event) => this.onModelEvent(event), {
            transactional: true,
        });
    }

    private static async onModelEvent(event: ModelEvent) {
        if (event.type === 'deleted') {
            // The cron removes the references of resources that no longer exist
            return;
        }

        const model = event.model.static as typeof Model;
        if (this.ignoredModels.includes(model)) {
            return;
        }

        const columns = this.getJsonColumns(model);
        const id: unknown = (event.model as any).id;
        if (columns.length === 0 || typeof id !== 'string') {
            return;
        }

        if (event.type === 'created') {
            const files = this.getFiles(event.model, columns);
            await this.addReferences(model.table, id, new Set(files.map((file) => file.path)));
            return;
        }

        const changed = columns.filter((column) => column in event.changedFields);
        if (changed.length === 0) {
            return;
        }

        const files = this.getFiles(event.model, columns);
        const paths = new Set(files.map((file) => file.path));

        // The files that were in the changed columns before this save. Null when we can't tell,
        // for example for a model that was not loaded from the database completely.
        const oldPaths = this.getOldPaths(model, changed, event.originalFields);

        // The original of a private image is not marked as private itself. An image without
        // resolutions can be private too: we can't tell.
        const privateImageSources = new Set(
            columns
                .flatMap((column) => this.findImages((event.model as any)[column]))
                .filter(
                    (image) =>
                        image.resolutions.length === 0 ||
                        image.resolutions.some((resolution) => resolution.file.isPrivate),
                )
                .map((image) => image.source.path),
        );

        // The new files of the changed columns, and the private files again: when adding a
        // reference failed after an earlier save, this save repairs it. Only private files can be
        // deleted, and adding all public files again would cost a query for every order of a
        // webshop with images.
        const changedPaths = new Set(this.getFiles(event.model, changed).map((file) => file.path));
        const added = files.filter(
            (file) =>
                file.isPrivate ||
                privateImageSources.has(file.path) ||
                (changedPaths.has(file.path) && !oldPaths?.has(file.path)),
        );
        await this.addReferences(model.table, id, new Set(added.map((file) => file.path)));

        if (!oldPaths || [...oldPaths].some((path) => !paths.has(path))) {
            await this.requestCheck(model.table, id, columns);
        }
    }

    private static getOldPaths(
        model: typeof Model,
        columns: string[],
        originalFields: Extract<ModelEvent, { type: 'updated' }>['originalFields'],
    ): Set<string> | null {
        const paths = new Set<string>();
        try {
            for (const name of columns) {
                if (!(name in originalFields)) {
                    return null;
                }
                const value = model.columns.get(name)!.from(originalFields[name]);
                for (const file of this.findFiles(value)) {
                    if (FileSignService.isStoredOnOwnServer(file)) {
                        paths.add(file.path);
                    }
                }
            }
        } catch (e) {
            void reportException('backend.uploaded_file.read_previous', e);
            logger.emit({
                severityNumber: SeverityNumber.ERROR,
                body: 'Failed to read previous uploaded files',
                attributes: { errorType: errorDiagnostics(e).errorType },
            });
            return null;
        }
        return paths;
    }

    /**
     * Makes the resource refer to the registered files with these paths, next to the files it
     * already refers to.
     *
     * One statement without a read before it: it sees the files and references as they are now,
     * also inside a transaction that started earlier. It reads the files with a lock, so it waits
     * for a file that is being deleted at this moment (deleteFile). The index is forced because
     * deleteFile locks in the same order, which rules out a deadlock between the two.
     */
    static async addReferences(resourceType: string, resourceId: string, paths: Set<string>) {
        if (paths.size === 0) {
            return;
        }

        await Database.instance.insert(
            'INSERT IGNORE INTO `uploaded_file_references` (`id`, `fileId`, `resourceType`, `resourceId`, `createdAt`) SELECT UUID(), `id`, ?, ?, ? FROM `uploaded_files` FORCE INDEX (`path`) WHERE `path` IN (?)',
            [resourceType, resourceId, new Date(), [...paths]],
        );
    }

    /**
     * Asks the cron to compare the references of a resource with the files in its stored row.
     */
    static async requestCheck(resourceType: string, resourceId: string, columns: string[]) {
        await Database.instance.insert(
            'INSERT INTO `uploaded_file_checks` (`resourceType`, `resourceId`, `columns`, `createdAt`) VALUES (?, ?, ?, ?) AS `new` ON DUPLICATE KEY UPDATE `columns` = `new`.`columns`',
            [resourceType, resourceId, columns.join(','), new Date()],
        );
    }

    /**
     * Handles the requested checks: removes the references to files a resource no longer contains.
     */
    static async checkReferences() {
        let last = { resourceType: '', resourceId: '' };

        while (true) {
            // Continues after the last one, so a check that keeps failing doesn't stop the others
            const [rows] = await Database.instance.select(
                'SELECT `resourceType`, `resourceId`, `columns` FROM `uploaded_file_checks` WHERE (`resourceType`, `resourceId`) > (?, ?) ORDER BY `resourceType`, `resourceId` LIMIT 100',
                [last.resourceType, last.resourceId],
            );
            if (rows.length === 0) {
                return;
            }

            for (const row of rows) {
                const check = Object.values(row)[0] as {
                    resourceType: string;
                    resourceId: string;
                    columns: string;
                };
                last = check;

                try {
                    await this.checkReferencesOf(check);
                } catch (e) {
                    // Tried again the next run
                    void reportException('backend.uploaded_file.check_references', e);
                    logger.emit({
                        severityNumber: SeverityNumber.ERROR,
                        body: 'Failed to check uploaded files',
                        attributes: { errorType: errorDiagnostics(e).errorType },
                    });
                }
            }
        }
    }

    private static async checkReferencesOf(check: {
        resourceType: string;
        resourceId: string;
        columns: string;
    }) {
        const columns = check.columns.split(',');
        if (![check.resourceType, ...columns].every((name) => /^\w+$/.test(name))) {
            throw new Error('Invalid table or column in uploaded file check');
        }

        const database = Database.instance;
        const unlinkedFiles: string[] = [];

        await database.beginTransaction(async () => {
            // Locks the row: a save of the resource waits until we are done, and adds its
            // references after that
            const [rows] = await database.select(
                'SELECT ' +
                    columns
                        .map((column) => 'CAST(`' + column + '` AS CHAR) AS `' + column + '`')
                        .join(', ') +
                    ' FROM `' +
                    check.resourceType +
                    '` WHERE `id` = ? FOR UPDATE',
                [check.resourceId],
            );

            // The JSON as text. A file is still used when its path is in there.
            const stored: string[] = [];
            for (const value of rows
                .flatMap((row) => Object.values(row))
                .flatMap((values) => Object.values(values as Record<string, unknown>))) {
                if (typeof value === 'string') {
                    stored.push(value);
                } else if (value !== null) {
                    // Never conclude a file is unused from a value we can't read
                    throw new Error('Unexpected value for a JSON column in uploaded file check');
                }
            }

            const references = await UploadedFileReference.select()
                .where('resourceType', check.resourceType)
                .where('resourceId', check.resourceId)
                .fetch();
            const files =
                references.length > 0
                    ? await UploadedFile.getByIDs(...references.map((r) => r.fileId))
                    : [];

            const removed = references.filter((reference) => {
                const file = files.find((file) => file.id === reference.fileId);
                // The path as it is written in JSON
                const path = file ? JSON.stringify(file.path).slice(1, -1) : null;
                return path !== null && !stored.some((json) => json.includes(path));
            });

            if (removed.length > 0) {
                await database.delete('DELETE FROM `uploaded_file_references` WHERE `id` IN (?)', [
                    removed.map((reference) => reference.id),
                ]);
                unlinkedFiles.push(...removed.map((reference) => reference.fileId));
            }

            await database.delete(
                'DELETE FROM `uploaded_file_checks` WHERE `resourceType` = ? AND `resourceId` = ?',
                [check.resourceType, check.resourceId],
            );
        });

        await this.markUnlinked(unlinkedFiles);
    }

    /**
     * Remembers that a resource stopped using these files: once nothing refers to them they are
     * deleted right away, without the waiting period of an upload that was never used.
     *
     * One row per statement and outside a transaction, so this never holds a lock on one file
     * while it waits for another.
     */
    private static async markUnlinked(fileIds: string[]) {
        for (const fileId of new Set(fileIds)) {
            await Database.instance.update(
                'UPDATE `uploaded_files` SET `unlinkedAt` = ? WHERE `id` = ? AND `unlinkedAt` IS NULL',
                [new Date(), fileId],
            );
        }
    }

    /**
     * Removes the references of resources that no longer exist.
     */
    static async deleteReferencesOfDeletedResources() {
        const [rows] = await Database.instance.select(
            'SELECT DISTINCT `resourceType` FROM `uploaded_file_references`',
        );

        for (const row of rows) {
            const table: unknown = Object.values(row)[0]?.['resourceType'];
            if (typeof table !== 'string' || !/^\w+$/.test(table)) {
                void reportException(
                    'backend.uploaded_file.invalid_reference_type',
                    new Error('Invalid resource type in uploaded file references'),
                );
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
                    body: 'Invalid resource type in uploaded file references',
                });
                continue;
            }

            try {
                await this.deleteReferencesOfDeletedRows(table);
            } catch (e) {
                void reportException('backend.uploaded_file.clean_up_references', e);
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
                    body: 'Failed to clean up uploaded file references',
                    attributes: { errorType: errorDiagnostics(e).errorType },
                });
            }
        }
    }

    /**
     * In small batches and without a join: this never locks the references for long.
     */
    private static async deleteReferencesOfDeletedRows(table: string) {
        const database = Database.instance;
        let lastId = '';

        while (true) {
            const [rows] = await database.select(
                'SELECT DISTINCT `resourceId` FROM `uploaded_file_references` WHERE `resourceType` = ? AND `resourceId` > ? ORDER BY `resourceId` LIMIT 500',
                [table, lastId],
            );
            const ids = rows.map((row) => Object.values(row)[0]?.['resourceId'] as string);
            if (ids.length === 0) {
                return;
            }
            lastId = ids[ids.length - 1];

            const [found] = await database.select(
                'SELECT `id` FROM `' + table + '` WHERE `id` IN (?)',
                [ids],
            );
            const existing = new Set(found.map((row) => Object.values(row)[0]?.['id'] as string));
            const deleted = ids.filter((id) => !existing.has(id));
            if (deleted.length === 0) {
                continue;
            }

            const references = await UploadedFileReference.select()
                .where('resourceType', table)
                .where('resourceId', deleted)
                .fetch();
            await database.delete(
                'DELETE FROM `uploaded_file_references` WHERE `resourceType` = ? AND `resourceId` IN (?)',
                [table, deleted],
            );
            await this.markUnlinked(references.map((reference) => reference.fileId));
        }
    }

    /**
     * Deletes the private files nothing refers to: files that were used before, and uploads that
     * were never used for a while.
     *
     * Public files are kept: they can be used in places we don't know, such as the html of an email
     * that was sent.
     *
     * A dry run deletes nothing: it logs the files and returns how many it would delete.
     */
    static async deleteUnusedFiles(
        now = new Date(),
        options: { dryRun?: boolean } = {},
    ): Promise<number> {
        const uploadedBefore = new Date(now.getTime() - this.keepUnusedDays * day);
        let deleted = 0;
        let lastId = '';

        while (true) {
            const [rows] = await Database.instance.select(
                'SELECT `f`.`id` FROM `uploaded_files` `f` WHERE `f`.`id` > ? AND `f`.`isPrivate` = 1 AND (`f`.`unlinkedAt` IS NOT NULL OR `f`.`createdAt` < ?) AND NOT EXISTS (SELECT 1 FROM `uploaded_file_references` `r` WHERE `r`.`fileId` = `f`.`id`) ORDER BY `f`.`id` LIMIT 500',
                [lastId, uploadedBefore],
            );
            const ids = rows.map((row) => Object.values(row)[0]?.['id'] as string);
            if (ids.length === 0) {
                break;
            }
            lastId = ids[ids.length - 1];

            for (const file of await UploadedFile.getByIDs(...ids)) {
                if (options.dryRun) {
                    if (this.canDeleteFromStorage(file)) {
                        logger.emit({
                            severityNumber: SeverityNumber.INFO,
                            body: '[Dry run] Would delete uploaded file',
                        });
                        deleted++;
                    }
                    continue;
                }

                try {
                    if (await this.deleteFile(file)) {
                        deleted++;
                    }
                } catch (e) {
                    // Tried again the next run
                    void reportException('backend.uploaded_file.delete', e);
                    logger.emit({
                        severityNumber: SeverityNumber.ERROR,
                        body: 'Failed to delete uploaded file',
                        attributes: { errorType: errorDiagnostics(e).errorType },
                    });
                }
            }
        }

        return deleted;
    }

    /**
     * Whether we are allowed to remove this file from the file storage.
     *
     * Outside production only files in the folder of the environment: an environment that runs on a
     * copy of the production database can never delete the files of production.
     */
    static canDeleteFromStorage(file: UploadedFile): boolean {
        if (
            !STAMHOOFD.SPACES_BUCKET ||
            !STAMHOOFD.SPACES_ENDPOINT ||
            !STAMHOOFD.SPACES_KEY ||
            !STAMHOOFD.SPACES_SECRET
        ) {
            return false;
        }

        if (!FileSignService.isStoredOnOwnServer(file)) {
            return false;
        }

        if (STAMHOOFD.environment === 'production') {
            return true;
        }

        const prefix = STAMHOOFD.SPACES_PREFIX ? STAMHOOFD.SPACES_PREFIX + '/' : '';
        if (STAMHOOFD.environment === (STAMHOOFD.SPACES_PREFIX ?? '')) {
            return file.path.startsWith(prefix);
        }
        return file.path.startsWith(prefix + STAMHOOFD.environment + '/');
    }

    private static async deleteFile(file: UploadedFile): Promise<boolean> {
        if (!this.canDeleteFromStorage(file)) {
            return false;
        }

        const database = Database.instance;

        return await database.beginTransaction(async () => {
            // Locks the file: a save that uses the file again (addReferences) waits until we are
            // done. When removing the file from the file storage fails, the transaction is rolled
            // back and that save gets its reference. When it succeeds, that save keeps a file that
            // no longer exists.
            // Selected by path, like addReferences, so both lock the indexes in the same order.
            const [locked] = await database.select(
                'SELECT `id` FROM `uploaded_files` WHERE `path` = ? FOR UPDATE',
                [file.path],
            );
            if (Object.values(locked[0] ?? {})[0]?.['id'] !== file.id) {
                // Deleted already, or registered again
                return false;
            }

            // Nothing can add a reference while we hold the lock, so this is final
            const [references] = await database.select(
                'SELECT `id` FROM `uploaded_file_references` WHERE `fileId` = ? LIMIT 1',
                [file.id],
            );
            if (references.length > 0) {
                return false;
            }

            // Stops well before a save that waits for the lock would time out
            await Image.getS3Client().send(
                new DeleteObjectCommand({
                    Bucket: STAMHOOFD.SPACES_BUCKET,
                    Key: file.path,
                }),
                { abortSignal: AbortSignal.timeout(20_000) },
            );
            await database.delete('DELETE FROM `uploaded_files` WHERE `id` = ?', [file.id]);
            return true;
        });
    }
}
