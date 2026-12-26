import { WorkerMetrics } from '@stamhoofd/node-application/worker-metrics';
import { logs, SeverityNumber } from '@opentelemetry/api';
import {
    DeleteObjectCommand,
    HeadObjectCommand,
    ListObjectsCommand,
    PutObjectCommand,
    S3Client,
} from '@aws-sdk/client-s3'; // ES Modules import
import { Upload } from '@aws-sdk/lib-storage';
import { Database } from '@stamhoofd/node-database';
import { putObject } from '@stamhoofd/node-s3';
import { AutoEncoder, field, StringDecoder } from '@stamhoofd/common-encoding';
import { QueueHandler } from '@stamhoofd/queues';
import { Formatter } from '@stamhoofd/utility';
import { exec } from 'child_process';
import fs from 'fs';
import { DateTime } from 'luxon';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import path from 'path';
import util from 'util';

const logger = logs.getLogger('@stamhoofd/backend-backup');
const execPromise = util.promisify(exec);

const MAX_BACKUPS = 90; // in days = ±270 GB
// A restore needs all the binary logs after the backup. One extra day, so they are never deleted before that backup
const MAX_BINARY_LOG_BACKUPS = MAX_BACKUPS + 1; // in days
const BACKUP_PREFIX = 'backup-';
const BINARY_LOG_PREFIX = 'binlog.';

/**
 * MySQL numbers its binary logs from 1 again after RESET BINARY LOGS AND GTIDS, such as after restoring a backup.
 * From then on we add this to the number of every upload (twice after the second reset...), so new logs don't get the
 * name of an older upload. The restore in the devops repository also uses this to keep both histories apart.
 */
const BINARY_LOG_SERIES_SIZE = 100_000_000;

/**
 * For the health endpoint
 */

let LAST_BINARY_BACKUP: { date: Date } | null = null;

let LAST_BACKUP: { date: Date; size: number } | null = null;

export class BackupDateSize extends AutoEncoder {
    @field({ decoder: StringDecoder })
    date: string;

    @field({ decoder: StringDecoder, optional: true })
    size?: string;
}

async function hashFile(path: string, algo = 'md5') {
    const hashFunc = createHash(algo); // you can also sha256, sha512 etc

    const contentStream = createReadStream(path);
    const updateDone = new Promise<void>((resolve, reject) => {
        contentStream.on('data', (data) => hashFunc.update(data));
        contentStream.on('close', resolve);
        contentStream.on('error', reject);
    });

    await updateDone;
    return hashFunc.digest('base64'); // will return hash, formatted to HEX
}

export class BackupHealth extends AutoEncoder {
    @field({ decoder: BackupDateSize, nullable: true })
    lastBackup: BackupDateSize | null;

    @field({ decoder: BackupDateSize, nullable: true })
    lastBinaryBackup: BackupDateSize | null;

    @field({ decoder: StringDecoder })
    status: 'ok' | 'error';
}

export function getHealth(): BackupHealth {
    const now = new Date();

    let status: 'ok' | 'error' = 'ok';

    if (!LAST_BINARY_BACKUP || !LAST_BACKUP) {
        status = 'error';
    } else {
        if (now.getTime() - LAST_BINARY_BACKUP.date.getTime() > 60 * 10 * 1000) {
            status = 'error';
        }
        if (now.getTime() - LAST_BACKUP.date.getTime() > 60 * 60 * 1000 * 25) {
            status = 'error';
        }
        if (LAST_BACKUP.size < (STAMHOOFD.MINIMUM_BACKUP_SIZE ?? 1 * 1000 * 1000)) {
            status = 'error';
        }
    }

    return BackupHealth.create({
        lastBinaryBackup: LAST_BINARY_BACKUP
            ? BackupDateSize.create({
                  date: Formatter.dateTimeIso(LAST_BINARY_BACKUP.date),
              })
            : null,
        lastBackup: LAST_BACKUP
            ? BackupDateSize.create({
                  date: Formatter.dateTimeIso(LAST_BACKUP.date),
                  size: Formatter.fileSize(LAST_BACKUP.size),
              })
            : null,
        status,
    });
}

export async function cleanBackups() {
    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Cleaning backups' });

    const client = getS3Client();

    // List all backup files on the server
    const allBackups = await listAllFiles(STAMHOOFD.objectStoragePath);

    // Delete backups older than MAX_BACKUPS days (not using count because we want to keep the last 30 days)
    const now = new Date();
    const boundaryDateTime = new Date(now.getTime() - 1000 * 60 * 60 * 24 * MAX_BACKUPS);
    const boundaryFileName = getBackupBaseFileName(boundaryDateTime) + '.gz.enc';
    let lastBackup: ObjectStorageFile | null = null;

    for (const file of allBackups) {
        const filename = path.basename(file.key);
        if (filename.startsWith(BACKUP_PREFIX) && filename.endsWith('.gz.enc')) {
            if (filename < boundaryFileName) {
                logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Deleting old backup' });

                await client.send(
                    new DeleteObjectCommand({
                        Bucket: STAMHOOFD.SPACES_BUCKET,
                        Key: file.key,
                    }),
                );
            } else {
                if (!lastBackup || lastBackup.key < file.key) {
                    lastBackup = file;
                }
            }
        }
    }

    if (!LAST_BACKUP && lastBackup) {
        // Read timestamp from last backup file
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Setting last backup timestamp from stored backup',
        });
        LAST_BACKUP = {
            date: getBackupFileDate(path.basename(lastBackup.key)),
            size: lastBackup.size,
        };
    }
}

/**
 * Restores the binlog timestamp for the health endpoint after a restart. Each binlog pass ends by
 * re-uploading the partial current log, so the newest upload marks the last completed pass.
 */
export async function refreshLastBinaryBackup() {
    const binaryLogs = await listAllFiles(STAMHOOFD.objectStoragePath + '/binlogs');
    let lastUpload: Date | null = null;

    for (const file of binaryLogs) {
        if (!path.basename(file.key).startsWith(BINARY_LOG_PREFIX) || !file.key.endsWith('.enc')) {
            continue;
        }
        if (!lastUpload || file.lastModified > lastUpload) {
            lastUpload = file.lastModified;
        }
    }

    // A binlog pass may have finished while listing
    if (lastUpload && (!LAST_BINARY_BACKUP || LAST_BINARY_BACKUP.date < lastUpload)) {
        LAST_BINARY_BACKUP = { date: lastUpload };
    }
}

export async function cleanBinaryLogBackups() {
    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Cleaning binary log backups' });

    const client = getS3Client();

    const boundary = new Date(Date.now() - 1000 * 60 * 60 * 24 * MAX_BINARY_LOG_BACKUPS);
    const expired = (await listAllFiles(STAMHOOFD.objectStoragePath + '/binlogs')).filter(
        (f) =>
            f.key.endsWith('.enc') &&
            path.basename(f.key).startsWith(BINARY_LOG_PREFIX) &&
            f.lastModified < boundary,
    );

    if (expired.length === 0) {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'No binary logs to delete' });
        return;
    }

    logger.emit({
        severityNumber: SeverityNumber.INFO,
        body: 'Cleaning up expired binary logs',
        attributes: { deleteCount: expired.length },
    });

    for (const file of expired) {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Deleting old binary log' });

        await client.send(
            new DeleteObjectCommand({
                Bucket: STAMHOOFD.SPACES_BUCKET,
                Key: file.key,
            }),
        );
    }
}

type ObjectStorageFile = { key: string; lastModified: Date; size: number };

export async function listAllFiles(prefix: string): Promise<ObjectStorageFile[]> {
    const client = getS3Client();
    const files: ObjectStorageFile[] = [];
    let marker: string | undefined;

    // List all backup files on the server
    while (true) {
        const response = await client.send(
            new ListObjectsCommand({
                Bucket: STAMHOOFD.SPACES_BUCKET,
                Prefix: prefix + '/', // / suffix is required to make Delimiter work
                MaxKeys: 1000,
                Marker: marker,
                Delimiter: '/', // this makes sure we don't go into folders
            }),
        );

        if (response.Contents === undefined) {
            break;
        }

        for (const object of response.Contents) {
            if (files.find((f) => f.key === object.Key)) {
                throw new Error('Duplicate key found: ' + object.Key);
            }

            files.push({
                key: object.Key!,
                lastModified: object.LastModified!,
                size: object.Size!,
            });
        }

        if (!response.NextMarker) {
            break;
        }

        if (response.Contents.length < 1000) {
            break;
        }

        marker = response.NextMarker;
    }

    // Sort files: use the name
    files.sort((a, b) => {
        return a.key.localeCompare(b.key);
    });

    return files;
}

export function escapeShellArg(arg) {
    return `'${arg.replace(/'/g, `'\\''`)}'`;
}

export async function diskSpace(): Promise<number> {
    if (process.env.NODE_ENV === 'development') {
        // Not working in MacOS
        return 1000000000000;
    }

    const result = await execPromise('df --output=avail --block-size=1 /');
    const parts = result.stdout.trim().split('\n');
    if (parts.length !== 2 || parts[0].trim() !== 'Avail') {
        throw new Error('Unexected result for df cmd:' + result.stdout);
    }
    const size = parseInt(parts[1].trim());
    return size;
}

export function getS3Client() {
    return new S3Client({
        endpoint: 'https://' + STAMHOOFD.SPACES_ENDPOINT,
        region: STAMHOOFD.AWS_REGION,
        credentials: {
            accessKeyId: STAMHOOFD.SPACES_KEY,
            secretAccessKey: STAMHOOFD.SPACES_SECRET,
        },
    });
}

export function getBackupBaseFileName(date: Date) {
    const timestamp = Formatter.dateIso(date) + '-' + Formatter.timeIso(date).replace(':', 'h');
    const tmpFile = `${BACKUP_PREFIX}${timestamp}.sql`;
    return tmpFile;
}

export function getBackupFileDate(filename: string) {
    if (!filename.startsWith(BACKUP_PREFIX) || !filename.endsWith('.sql.gz.enc')) {
        throw new Error('Invalid backup filename: ' + filename);
    }

    const dateString = filename.substring(
        BACKUP_PREFIX.length,
        filename.length - '.sql.gz.enc'.length,
    );

    const year = parseInt(dateString.substring(0, 4));
    const month = parseInt(dateString.substring(5, 7));
    const day = parseInt(dateString.substring(8, 10));

    const hour = parseInt(dateString.substring(11, 13));
    const minute = parseInt(dateString.substring(14, 16));

    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Found date' });

    // Convert Brussels timeezone string to date object
    const date = DateTime.fromObject(
        {
            year,
            month,
            day,
            hour,
            minute,
        },
        { zone: 'Europe/Brussels' },
    ).toJSDate();

    // Check match
    const expected = getBackupBaseFileName(date) + '.gz.enc';
    if (expected !== filename) {
        throw new Error('Invalid backup filename: ' + filename + ' - expected ' + expected);
    }

    return date;
}

export const fullBackup = new WorkerMetrics('backup_full');

/** Upload a full backup. Returns `false` if the backup queue already has a running job. */
export async function backup(): Promise<boolean> {
    if (QueueHandler.isRunning({ queue: 'backup' })) {
        fullBackup.skip();
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Backup already running' });
        return false;
    }
    await fullBackup.run(createFullBackup);
    return true;
}

async function createFullBackup() {
    const runBackup = async () => {
        // Create a backup of the local server and stores it in a .sql.gz file
        const localBackupFolder = STAMHOOFD.localBackupFolder;

        if (!localBackupFolder.endsWith('/')) {
            throw new Error('Backup folder should end with a /');
        }

        if (!STAMHOOFD.DB_DATABASE) {
            throw new Error('DB_DATABASE not set');
        }

        if (!STAMHOOFD.DB_USER) {
            throw new Error('DB_USER not set');
        }

        if (!STAMHOOFD.DB_PASS) {
            throw new Error('DB_PASS not set');
        }

        if (!STAMHOOFD.keyFingerprint) {
            throw new Error('keyFingerprint not set');
        }

        const objectStoragePath = STAMHOOFD.objectStoragePath;

        if (!objectStoragePath) {
            throw new Error('No object storage path defined');
        }

        if (objectStoragePath.endsWith('/')) {
            throw new Error('Object storage path should not end with a /');
        }

        if (objectStoragePath.startsWith('/')) {
            throw new Error('Object storage path should not start with a /');
        }

        if (!STAMHOOFD.SPACES_ENDPOINT) {
            throw new Error('No SPACES_ENDPOINT defined');
        }

        if (!STAMHOOFD.SPACES_BUCKET) {
            throw new Error('No SPACES_BUCKET defined');
        }

        if (!STAMHOOFD.SPACES_KEY) {
            throw new Error('No SPACES_KEY defined');
        }

        if (!STAMHOOFD.SPACES_SECRET) {
            throw new Error('No SPACES_SECRET defined');
        }

        // Delete backups folder
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Deleting old backups' });
        await execPromise('rm -rf ' + escapeShellArg(localBackupFolder));
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Deleted old backups' });

        // Assert disk space
        const availableDiskSpace = (await diskSpace()) / 1000 / 1000 / 1000;
        const required = Math.max(
            10,
            LAST_BACKUP ? Math.ceil((LAST_BACKUP?.size * 15) / 1000 / 1000 / 1000) : 0,
        ); // Minimum disk size = 15 times size of a backup (uncompressed size of backup is a lot more than compressed size)
        if (availableDiskSpace < required) {
            throw new Error(
                `Less than ${required.toFixed(2)}GB disk space available. Avoid creating backups now until this has been resolved.`,
            );
        }

        // Recreate folder
        await execPromise('mkdir -p ' + escapeShellArg(localBackupFolder));

        const tmpFile = `${localBackupFolder}${getBackupBaseFileName(new Date())}`;
        const compressedFile = tmpFile + '.gz';

        const cmd =
            'mysqldump -u ' +
            escapeShellArg(STAMHOOFD.DB_USER) +
            ' -p' +
            escapeShellArg(STAMHOOFD.DB_PASS) +
            ' --flush-logs --single-transaction --quick --hex-blob --default-character-set=utf8mb4 --max_allowed_packet=1G --triggers --routines --events --lock-tables=false ' +
            escapeShellArg(STAMHOOFD.DB_DATABASE) +
            ' > ' +
            escapeShellArg(tmpFile);

        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Creating MySQL dump' });
        await execPromise(cmd);

        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'MySQL dump created' });

        // gzipping
        const cmd2 = `gzip -c ${escapeShellArg(tmpFile)} > ${escapeShellArg(compressedFile)}`;
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Compressing dump' });

        await execPromise(cmd2);
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'MySQL dump compressed' });

        // Delete the uncompressed file
        await execPromise('rm ' + escapeShellArg(tmpFile));

        // Encrypt the compressed file using the public key in STAMHOOFD.publicEncryptionKey
        const encryptedFile = compressedFile + '.enc';
        const cmd3 = `gpg --recipient ${escapeShellArg(STAMHOOFD.keyFingerprint)} --encrypt --output ${escapeShellArg(encryptedFile)} ${escapeShellArg(compressedFile)}`;

        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Encrypting dump' });
        await execPromise(cmd3);
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'MySQL dump encrypted' });

        // Delete the compressed file
        await execPromise('rm ' + escapeShellArg(compressedFile));

        // Upload
        const client = getS3Client();

        // Create read stream
        const stream = fs.createReadStream(encryptedFile);
        const key = objectStoragePath + '/' + encryptedFile.split('/').pop();
        const fileSize = fs.statSync(encryptedFile).size;

        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Uploading backup to object storage',
        });

        const upload = new Upload({
            client,
            params: {
                Bucket: STAMHOOFD.SPACES_BUCKET,
                Key: key,
                Body: stream,
                ContentType: 'application/octet-stream',
                ACL: 'private' as const,
                CacheControl: 'no-cache',
            },
            partSize: 20 * 1024 * 1024,
            queueSize: 5,
        });

        let lastLoggedPercentage = -1;
        upload.on('httpUploadProgress', (progress) => {
            if (progress.loaded === undefined) {
                return;
            }
            const percentage = Math.floor((progress.loaded / fileSize) * 100);
            if (percentage > lastLoggedPercentage) {
                lastLoggedPercentage = percentage;
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Uploading backup',
                    attributes: {
                        percentage,
                        uploadedBytes: progress.loaded,
                        totalBytes: fileSize,
                    },
                });
            }
        });

        const response = await upload.done();

        if (response.$metadata.httpStatusCode !== 200) {
            throw new Error('Failed to upload backup');
        }

        logger.emit({
            body: 'Uploaded backup to object storage',
            severityNumber: SeverityNumber.INFO,
        });

        LAST_BACKUP = {
            date: new Date(),
            size: fileSize,
        };
    };
    await QueueHandler.schedule({ queue: 'backup', handler: runBackup });
}

export async function backupBinlogs() {
    // Get all current binary logs
    // SHOW BINARY LOGS;

    const [firstRows] = await Database.select(`show variables like 'log_bin_basename'`);
    const logBinBaseName = firstRows[0]['session_variables']['Value'];

    if (!logBinBaseName || typeof logBinBaseName !== 'string') {
        throw new Error('log_bin_basename not found');
    }

    const binLogPath = path.dirname(logBinBaseName);

    const [rows] = await Database.select('SHOW BINARY LOGS');

    const allBinaryLogs = await listAllFiles(STAMHOOFD.objectStoragePath + '/binlogs');
    const series = await getBinaryLogSeries(
        rows.map((row) => binLogPath + '/' + row['']['Log_name']),
        allBinaryLogs,
    );

    const lastRow = rows.pop();

    for (const row of rows) {
        const data = row[''];
        const logName = data['Log_name'];

        const fullPath = binLogPath + '/' + logName;
        await uploadBinaryLog(fullPath, false, true, allBinaryLogs, series);
    }

    // Upload partial lastRow
    if (lastRow) {
        const data = lastRow[''];
        const logName = data['Log_name'];

        const fullPath = binLogPath + '/' + logName;
        await uploadBinaryLog(fullPath, true, true, allBinaryLogs, series);
    }

    LAST_BINARY_BACKUP = {
        date: new Date(),
    };
}

function getBinaryLogNumber(binaryLogPath: string) {
    const number = parseInt(path.basename(binaryLogPath).split('.')[1]);
    if (isNaN(number) || !isFinite(number)) {
        throw new Error('Invalid binary log name: ' + binaryLogPath);
    }
    return number;
}

/**
 * MySQL writes the creation time in the first event of a binary log: 4 bytes after the 4 magic bytes.
 */
async function getBinaryLogCreationDates(binaryLogPaths: string[]) {
    if (binaryLogPaths.length === 0) {
        return [];
    }
    const { stdout } = await execPromise(
        `for f in ${binaryLogPaths.map(escapeShellArg).join(' ')}; do ${STAMHOOFD.environment === 'development' ? '' : 'sudo '}head -c 8 "$f" || exit 1; done | base64`,
    );
    const headers = Buffer.from(stdout, 'base64');
    return binaryLogPaths.map((binaryLogPath, index) => {
        const header = headers.subarray(index * 8, (index + 1) * 8);
        if (header.length !== 8 || header.toString('hex', 0, 4) !== 'fe62696e') {
            throw new Error('Invalid binary log: ' + binaryLogPath);
        }
        return new Date(header.readUInt32LE(4) * 1000);
    });
}

/**
 * How many times MySQL restarted the numbering of its binary logs. We know this from the numbers of the uploads, and
 * from comparing the last ones with the logs that MySQL has now.
 */
async function getBinaryLogSeries(binaryLogPaths: string[], allBinaryLogs: ObjectStorageFile[]) {
    const uploads = new Map<number, Date>();
    for (const file of allBinaryLogs) {
        if (!path.basename(file.key).startsWith(BINARY_LOG_PREFIX) || !file.key.endsWith('.enc')) {
            continue;
        }
        const number = getBinaryLogNumber(file.key);
        const date = uploads.get(number);
        if (!date || file.lastModified > date) {
            uploads.set(number, file.lastModified);
        }
    }

    if (uploads.size === 0 || binaryLogPaths.length === 0) {
        return 0;
    }

    const lastUploadedNumber = [...uploads.keys()].reduce((a, b) => Math.max(a, b));
    const series = Math.floor(lastUploadedNumber / BINARY_LOG_SERIES_SIZE);
    const getUploadDate = (binaryLogPath: string) =>
        uploads.get(series * BINARY_LOG_SERIES_SIZE + getBinaryLogNumber(binaryLogPath));

    // A log that is newer than its own upload has the same number as a log from before the reset. Compare the oldest and
    // the newest: the date of the first log after a reset is always right, but MySQL uses an old date for logs it creates
    // while it applies older binary logs.
    const uploaded = binaryLogPaths.filter((p) => getUploadDate(p));
    const compare = [...new Set([...uploaded.slice(0, 1), ...uploaded.slice(-1)])];
    const creationDates = await getBinaryLogCreationDates(compare);

    const isReset =
        binaryLogPaths.every(
            (p) => getBinaryLogNumber(p) < lastUploadedNumber % BINARY_LOG_SERIES_SIZE,
        ) ||
        // One minute margin for a different clock in object storage
        compare.some(
            (p, index) => creationDates[index].getTime() > getUploadDate(p)!.getTime() + 60 * 1000,
        );

    if (!isReset) {
        return series;
    }

    logger.emit({
        severityNumber: SeverityNumber.WARN,
        body: 'MySQL restarted the numbering of its binary logs',
        attributes: { series: series + 1 },
    });
    return series + 1;
}

export async function uploadBinaryLog(
    binaryLogPath: string,
    partial: boolean,
    gzip = true,
    allBinaryLogs: ObjectStorageFile[],
    series = 0,
) {
    const client = getS3Client();

    const number = series * BINARY_LOG_SERIES_SIZE + getBinaryLogNumber(binaryLogPath);

    // Increase the padding to 10 digits so we never need to worry about number sorting issues in the long future
    const uploadedName = BINARY_LOG_PREFIX + number.toString().padStart(10, '0');

    if (!partial) {
        // Check if the file exists in S3
        const key =
            STAMHOOFD.objectStoragePath + '/binlogs/' + uploadedName + (gzip ? '.gz' : '') + '.enc';

        if (allBinaryLogs.find((f) => f.key === key)) {
            // Delete partial if found
            await deletePartial(client, uploadedName, gzip, allBinaryLogs);
            return;
        }

        // Double check using HEAD
        try {
            await client.send(
                new HeadObjectCommand({
                    Bucket: STAMHOOFD.SPACES_BUCKET,
                    Key: key,
                    ResponseCacheControl: 'no-cache',
                }),
            );
            logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Binary log already exists' });
            return;
        } catch (e) {
            if (e.name !== 'NotFound') {
                throw e;
            }
            logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Binary log does not exist' });
        }
    }

    // Copy file to local backup folder and change ownership
    const localBackupFolder = STAMHOOFD.localBackupFolder;

    if (!localBackupFolder.endsWith('/')) {
        throw new Error('Backup folder should end with a /');
    }

    let binaryLogPathMoved =
        localBackupFolder + 'binlogs/' + uploadedName + (partial ? '.partial' : '');

    // Mkdir
    await execPromise('mkdir -p ' + escapeShellArg(path.dirname(binaryLogPathMoved)));

    await execPromise(
        `${STAMHOOFD.environment === 'development' ? '' : 'sudo '}cp ${escapeShellArg(binaryLogPath)} ${escapeShellArg(binaryLogPathMoved)}`,
    );

    if (STAMHOOFD.environment !== 'development') {
        await execPromise(`sudo chown stamhoofd:stamhoofd ${escapeShellArg(binaryLogPathMoved)}`);
    }

    if (gzip) {
        // Compress the binary log
        const compressedFile = binaryLogPathMoved + '.gz';
        const cmd = `gzip -c ${escapeShellArg(binaryLogPathMoved)} > ${escapeShellArg(compressedFile)}`;
        logger.emit({ body: 'Compressing binary log', severityNumber: SeverityNumber.INFO });
        await execPromise(cmd);
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Binlog compressed' });

        // Delete the uncompressed file
        await execPromise('rm ' + escapeShellArg(binaryLogPathMoved));
        binaryLogPathMoved = compressedFile;
    }

    // Encrypt the compressed file using the public key in STAMHOOFD.publicEncryptionKey
    const encryptedFile = binaryLogPathMoved + '.enc';

    // Delete encrypted file if it exists
    try {
        await execPromise('rm ' + escapeShellArg(encryptedFile));
    } catch (e) {
        if (e.code !== 1) {
            throw e;
        }
    }

    const cmd3 = `gpg --recipient ${escapeShellArg(STAMHOOFD.keyFingerprint)} --encrypt --output ${escapeShellArg(encryptedFile)} ${escapeShellArg(binaryLogPathMoved)}`;

    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Encrypting binlog' });
    await execPromise(cmd3);
    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'MySQL binlog encrypted' });

    // Delete the compressed file
    await execPromise('rm ' + escapeShellArg(binaryLogPathMoved));

    // Calculate MD5
    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Calculating MD5' });
    const md5 = await hashFile(encryptedFile);

    // Create read stream
    const stream = fs.createReadStream(encryptedFile);

    const key = STAMHOOFD.objectStoragePath + '/binlogs/' + path.basename(encryptedFile);

    const params = {
        Bucket: STAMHOOFD.SPACES_BUCKET,
        Key: key,
        Body: stream,
        ContentType: 'application/octet-stream',
        ContentLength: fs.statSync(encryptedFile).size,
        ACL: 'private' as const,
        CacheControl: 'no-cache',
        ContentMD5: md5,
    };

    logger.emit({
        severityNumber: SeverityNumber.INFO,
        body: 'Uploading binlog to object storage',
    });
    const command = new PutObjectCommand(params);
    const response = await putObject(client, command);

    if (response.$metadata.httpStatusCode !== 200) {
        throw new Error('Failed to upload binlog');
    }

    logger.emit({
        body: 'Uploaded binary log to object storage',
        severityNumber: SeverityNumber.INFO,
    });

    // Rm encrypted file
    await execPromise('rm ' + escapeShellArg(encryptedFile));

    if (!partial) {
        await deletePartial(client, uploadedName, gzip, allBinaryLogs);
    }
}

async function deletePartial(
    client: S3Client,
    uploadedName: string,
    gzip: boolean,
    allBinaryLogs: ObjectStorageFile[],
) {
    // Check if a partial exists on the server and delete it to keep it clean
    const key =
        STAMHOOFD.objectStoragePath +
        '/binlogs/' +
        uploadedName +
        '.partial' +
        (gzip ? '.gz' : '') +
        '.enc';
    try {
        if (allBinaryLogs.find((f) => f.key === key)) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Partial binary log is no longer needed. Deleting',
            });

            await client.send(
                new DeleteObjectCommand({
                    Bucket: STAMHOOFD.SPACES_BUCKET,
                    Key: key,
                }),
            );

            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Partial binary log deleted',
            });
        }
    } catch (e) {
        if (e.name !== 'NotFound') {
            throw e;
        }
    }
}
