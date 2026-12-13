// first import nock
import nock from 'nock';

import { Column, Database } from '@stamhoofd/node-database';
import { Request } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import { Email, EmailMocker } from '@stamhoofd/email';
import { AuditLog } from '@stamhoofd/models';
import { QueueHandler } from '@stamhoofd/queues';
import { Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { sleep } from '@stamhoofd/utility';
import * as jose from 'jose';
import { GlobalHelper } from '../src/helpers/GlobalHelper.js';
import { AuditLogService } from '../src/services/AuditLogService.js';
import { BalanceItemService } from '../src/services/BalanceItemService.js';
import { WebshopCrowdfundingService } from '../src/services/WebshopCrowdfundingService.js';
import { FileStorageMocker } from './helpers/FileStorageMocker.js';
import { UploadedFileService } from '../src/services/UploadedFileService.js';
import { PayconiqMocker } from './helpers/PayconiqMocker.js';
import { resetNock } from './helpers/resetNock.js';
import { I18n } from '@stamhoofd/backend-i18n';
import { loadTestLocales } from './test-locales.js';

Error.stackTraceLimit = 100;

// Set version of saved structures
Column.setJSONVersion(Version);

// Disable network requests
nock.disableNetConnect();

// Automatically set endpoint default version to latest one (only in tests!)
Request.defaultVersion = Version;

// Set timezone!
process.env.TZ = 'UTC';

// Quick check
if (new Date().getTimezoneOffset() !== 0) {
    throw new Error('Process should always run in UTC timezone');
}

console.log = () => {};

beforeAll(async () => {
    resetNock();
    nock.disableNetConnect();

    await Database.delete('DELETE FROM `tokens`');
    await Database.delete('DELETE FROM `users`');
    await Database.delete('DELETE FROM `registrations`');
    await Database.delete('DELETE FROM `members`');
    await Database.delete('DELETE FROM `postal_codes`');
    await Database.delete('DELETE FROM `cities`');
    await Database.delete('DELETE FROM `provinces`');
    await Database.delete('DELETE FROM `email_recipients`');
    await Database.delete('DELETE FROM `emails`');
    await Database.delete('DELETE FROM `email_templates`');

    await Database.delete('DELETE FROM `webshop_orders`');
    await Database.delete('DELETE FROM `webshops`');
    await Database.delete('DELETE FROM `groups`');
    await Database.delete('DELETE FROM `email_addresses`');
    await Database.delete('DELETE FROM `encrypted_data`');
    await Database.delete('DELETE FROM `encryption_keys`');

    // invoiced_balance_items and application_fees restrict deleting balance items, which blocks the
    // organizations cascade below, so they have to be cleared first
    await Database.delete('DELETE FROM `invoiced_balance_items`');
    await Database.delete('DELETE FROM `application_fees`');
    await Database.delete('DELETE FROM `invoices`');

    // payments restrict deleting stripe accounts (which cascade from organizations), and a payment
    // can reference a stripe account of a different organization, so payments have to be cleared first
    await Database.delete('DELETE FROM `payments`');
    await Database.update(
        'UPDATE registration_periods set organizationId = null, customName = ? where organizationId is not null',
        ['delete'],
    );
    await Database.delete('DELETE FROM `organizations`');
    await Database.delete('DELETE FROM `registration_periods` where customName = ?', ['delete']);

    // Use random file keys in tests
    const alg = 'ES256';
    (STAMHOOFD as any).FILE_SIGNING_ALG = alg;

    const { publicKey, privateKey } = await jose.generateKeyPair(alg);

    const exportedPublicKey = await jose.exportJWK(publicKey);
    const exportedPrivateKey = await jose.exportJWK(privateKey);

    TestUtils.setPermanentEnvironment('FILE_SIGNING_PUBLIC_KEY', exportedPublicKey);
    TestUtils.setPermanentEnvironment('FILE_SIGNING_PRIVATE_KEY', exportedPrivateKey);

    const localeLoader = vi.spyOn(I18n, 'load').mockImplementation(async () => loadTestLocales());
    try {
        await GlobalHelper.load();
    } finally {
        localeLoader.mockRestore();
    }

    // Override default $t handlers
    TestUtils.loadEnvironment();
});

afterAll(async () => {
    // Call twice to also wait on items that are scheduled withing scheduled tasks
    await BalanceItemService.flushAll();
    await BalanceItemService.flushAll();
    await WebshopCrowdfundingService.flush();
    QueueHandler.abortAll(
        new SimpleError({
            code: 'SHUTDOWN',
            message: 'Shutting down',
            statusCode: 503,
        }),
    );
    await QueueHandler.awaitAll();
    QueueHandler.abortAll(
        new SimpleError({
            code: 'SHUTDOWN',
            message: 'Shutting down',
            statusCode: 503,
        }),
    );
    await QueueHandler.awaitAll();

    // Wait for email queue etc
    while (Email.currentQueue.length > 0) {
        console.info('Emails still in queue. Waiting...');
        await sleep(100);
    }
    await Database.end();
});

afterEach(async () => {
    await QueueHandler.awaitAll();
});

// Never use the real file storage in tests
const fileStorage = new FileStorageMocker();
beforeEach(() => {
    fileStorage.start();
});

// Mirrors boot.ts
UploadedFileService.listen();

TestUtils.setup();
EmailMocker.infect();

// Mirrors boot.ts
AuditLog.requestIpResolver = () => AuditLogService.getRequestIp();

// should be mocked first (before node https imports)
PayconiqMocker.setup();
PayconiqMocker.infect();
