import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';
import { registerCron } from '@stamhoofd/crons';
import type { Dirent } from 'fs';
import fs from 'fs/promises';

const logger = logs.getLogger('@stamhoofd/backend');

const msIn22Hours = 79200000;
let lastExcelClear: number | null = null;

registerCron('clearExcelCache', clearExcelCache);

export async function clearExcelCache() {
    const now = new Date();

    const didClear = await clearExcelCacheHelper({
        lastExcelClear,
        now,
        cachePath: STAMHOOFD.CACHE_PATH,
        environment: STAMHOOFD.environment,
    });

    if (didClear) {
        lastExcelClear = now.getTime();
    }
}

export async function clearExcelCacheHelper({
    lastExcelClear,
    now,
    cachePath,
    environment,
}: {
    lastExcelClear: number | null;
    now: Date;
    cachePath: string;
    environment: 'production' | 'development' | 'staging' | 'test';
}): Promise<boolean> {
    if (environment === 'development') {
        return false;
    }

    const hour = now.getHours();

    // between 3 and 6 AM
    if (hour < 3 || hour > 5) {
        return false;
    }

    // only run once each day
    if (lastExcelClear !== null && lastExcelClear + msIn22Hours > now.getTime()) {
        return false;
    }

    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();
    const currentDay = now.getDate();

    const maxDaysInCache = 2;

    const dateLimit = new Date(currentYear, currentMonth, currentDay - maxDaysInCache, 0, 0, 0, 0);

    let files: Dirent[];
    try {
        files = await fs.readdir(cachePath, { withFileTypes: true });
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
            // The folder is only created by the first Excel export
            return true;
        }
        throw error;
    }

    for (const file of files) {
        if (file.isDirectory()) {
            try {
                const date = getDateFromDirectoryName(file.name);
                const shouldDelete = date < dateLimit;

                if (shouldDelete) {
                    const path = file.parentPath + '/' + file.name;
                    await fs.rm(path, { recursive: true, force: true });
                    logger.emit({
                        body: 'Removed expired Excel cache entry',
                        severityNumber: SeverityNumber.INFO,
                    });
                }
            } catch (error) {
                void reportException({
                    error,
                    boundary: 'backend.excel_cache.remove_expired',
                    logger,
                    body: 'Failed to remove expired Excel cache entry',
                });
            }
        }
    }

    return true;
}

function getDateFromDirectoryName(file: string): Date {
    const parts = file.split('-');

    if (parts.length !== 3) {
        throw new Error('Invalid Excel cache directory name');
    }

    const year = parseInt(parts[0]);
    if (isNaN(year)) {
        throw new Error('Invalid year in Excel cache directory name');
    }

    const month = parseInt(parts[1]);
    if (isNaN(month)) {
        throw new Error('Invalid month in Excel cache directory name');
    }

    const day = parseInt(parts[2]);
    if (isNaN(day)) {
        throw new Error('Invalid day in Excel cache directory name');
    }

    return new Date(year, month - 1, day);
}
