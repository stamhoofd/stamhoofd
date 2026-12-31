// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { Organization, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { appToUri, DNSRecord, DNSRecordType, Permissions, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { WorkerData } from '../helpers/index.js';

test.describe('Sharing a mail domain', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    test('Stamhoofd staff can let an organization use the mail domain of another one', async ({ page }) => {
        const mailDomain = 'gedeeld-voorbeeld.be';
        const owner = await new OrganizationFactory({ name: 'Jeugdhuis De Zwaluw' }).create();
        owner.serverMeta.privateDKIMKey = 'owner-private-key';
        owner.serverMeta.publicDKIMKey = 'owner-public-key';
        owner.privateMeta.mailDomain = mailDomain;
        owner.privateMeta.mailFromDomain = 'stamhoofd.' + mailDomain;
        owner.privateMeta.dnsRecords = [
            DNSRecord.create({ type: DNSRecordType.TXT, name: `stamhoofd._domainkey.${mailDomain}.`, value: 'v=DKIM1; k=rsa; p=owner-public-key' }),
        ];
        await owner.save();
        const organization = await new OrganizationFactory({ name: 'Jeugdkoor De Zwaluw' }).create();

        const staff = await new UserFactory({
            email: `share-mail-domain-${WorkerData.id}@stamhoofd.be`,
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = JSON.stringify(new TokenStruct(await SessionService.createSession(staff)).encode({ version: Version }));
        await page.addInitScript(value => window.localStorage.setItem('token-platform', value), token);

        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/instellingen/personaliseren`);
        await page.getByRole('button', { name: 'Domeinnaam instellen' }).click();

        const view = page.locator('#settings-view').last();
        await view.locator('input[type=text]').first().fill(mailDomain);
        await view.getByTestId('share-mail-domain').click();
        await view.getByRole('button', { name: 'Volgende' }).click();

        await expect(page.locator('#dns-records-view')).toContainText('p=owner-public-key');
        await expect.poll(async () => (await Organization.getByID(organization.id))?.serverMeta.privateDKIMKey).toBe('owner-private-key');
    });
});
