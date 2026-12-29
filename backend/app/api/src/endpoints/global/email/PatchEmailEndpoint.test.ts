import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { PatchMap } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/node-endpoints';
import type { Organization, RegistrationPeriod, User, Token } from '@stamhoofd/models';
import {
    Email,
    EmailRecipient,
    GroupFactory,
    MemberFactory,
    OrganizationFactory,
    RegistrationFactory,
    RegistrationPeriodFactory,
    UserFactory,
} from '@stamhoofd/models';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import {
    EmailContent,
    EmailRecipientFilter,
    EmailRecipientSubfilter,
    EmailStatus,
    Email as EmailStruct,
    OrganizationEmail,
    Parent,
    Permissions,
    ResourcePermissions,
    UserPermissions,
    Version,
} from '@stamhoofd/structures';
import { Language } from '@stamhoofd/types/Language';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { PatchEmailEndpoint } from './PatchEmailEndpoint.js';
import { EmailRecipientFilterType } from '@stamhoofd/structures/email/EmailRecipientFilterType.js';
import { SessionService } from '../../../services/SessionService.js';

// Import recipient loaders to initialize them
import { Formatter } from '@stamhoofd/utility';
import '../../../email-recipient-loaders/members.js';
import '../../../email-recipient-loaders/orders.js';
import '../../../email-recipient-loaders/receivable-balances.js';
import '../../../email-recipient-loaders/registrations.js';
import { EmailMocker } from '@stamhoofd/email';
import { vi } from 'vitest';
import { QueueHandler } from '@stamhoofd/queues';

const baseUrl = `/v${Version}/email`;

describe('Endpoint.PatchEmailEndpoint', () => {
    const endpoint = new PatchEmailEndpoint();
    let period: RegistrationPeriod;
    let organization: Organization;
    let token: Token;
    let user: User;
    let sender: OrganizationEmail;
    let sender2: OrganizationEmail;

    let token2: Token;
    let user2: User;

    const patchEmail = async (
        email: AutoEncoderPatchType<EmailStruct>,
        token: Token,
        organization?: Organization,
    ) => {
        const id = email.id;
        const request = Request.buildJson(
            'PATCH',
            `${baseUrl}/${id}`,
            organization?.getApiHost(),
            email,
        );
        request.headers.authorization = 'Bearer ' + token.accessToken;
        return await testServer.test(endpoint, request);
    };

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    beforeAll(async () => {
        TestUtils.setEnvironment('userMode', 'platform');

        period = await new RegistrationPeriodFactory({
            startDate: new Date(2023, 0, 1),
            endDate: new Date(2023, 11, 31),
        }).create();

        organization = await new OrganizationFactory({ period }).create();

        sender = OrganizationEmail.create({
            email: 'groepsleiding@voorbeeld.com',
            name: 'Groepsleiding',
        });
        sender2 = OrganizationEmail.create({
            email: 'kapoenen@voorbeeld.com',
            name: 'Kapoenen',
        });

        organization.privateMeta.emails.push(sender);
        organization.privateMeta.emails.push(sender2);
        await organization.save();

        user = await new UserFactory({
            organization,
            permissions: Permissions.create({
                level: PermissionLevel.None,
                resources: new Map([
                    [
                        PermissionsResourceType.Senders,
                        new Map([
                            [
                                sender.id,
                                ResourcePermissions.create({
                                    resourceName: sender.name!,
                                    level: PermissionLevel.None,
                                    accessRights: [AccessRight.SendMessages],
                                }),
                            ],
                        ]),
                    ],
                ]),
            }),
        }).create();

        token = await SessionService.createSession(user);

        user2 = await new UserFactory({
            organization,
            permissions: Permissions.create({
                level: PermissionLevel.None,
                resources: new Map([
                    [
                        PermissionsResourceType.Senders,
                        new Map([
                            [
                                sender2.id,
                                ResourcePermissions.create({
                                    resourceName: sender.name!,
                                    level: PermissionLevel.Write,
                                    accessRights: [AccessRight.SendMessages],
                                }),
                            ],
                        ]),
                    ],
                ]),
            }),
        }).create();

        token2 = await SessionService.createSession(user2);
    });

    test('Should throw for invalid senderId', async () => {
        const email = new Email();
        email.subject = 'test subject';
        email.status = EmailStatus.Draft;
        email.text = 'test email {{unsubscribeUrl}}';
        email.html = `<!DOCTYPE html>
        <html>

        <head>
        <meta charset="utf-8" />
        <meta http-equiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width,initial-scale=1.0" />
        <title>test</title>
        </head>

        <body>
        <p style="margin: 0; padding: 0; line-height: 1.4;">test email</p>

        {{unsubscribeUrl}}
        </body>

        </html>`;
        email.json = {
            content: [
                {
                    content: [
                        {
                            text: 'test email',
                            type: 'text',
                        },
                    ],
                    type: 'paragraph',
                },
            ],
            type: 'doc',
        };
        email.userId = user.id;
        email.organizationId = organization.id;

        await email.save();

        const body = EmailStruct.patch({
            id: email.id,
            status: EmailStatus.Sending,
            senderId: 'invalid-sender-id',
        });

        await expect(patchEmail(body, token, organization)).rejects.toThrow(
            STExpect.errorWithCode('invalid_sender'),
        );
    });

    test('Should throw when patching other users email without sender id', async () => {
        const email = new Email();
        email.subject = 'test subject';
        email.status = EmailStatus.Draft;
        email.text = 'test email {{unsubscribeUrl}}';
        email.html = `<!DOCTYPE html>
        <html>

        <head>
        <meta charset="utf-8" />
        <meta http-equiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width,initial-scale=1.0" />
        <title>test</title>
        </head>

        <body>
        <p style="margin: 0; padding: 0; line-height: 1.4;">test email</p>

        {{unsubscribeUrl}}
        </body>

        </html>`;
        email.json = {
            content: [
                {
                    content: [
                        {
                            text: 'test email',
                            type: 'text',
                        },
                    ],
                    type: 'paragraph',
                },
            ],
            type: 'doc',
        };
        email.userId = user2.id;
        email.organizationId = organization.id;

        await email.save();

        const body = EmailStruct.patch({
            id: email.id,
            subject: 'new subject',
        });

        await expect(patchEmail(body, token, organization)).rejects.toThrow(
            STExpect.errorWithCode('permission_denied'),
        );
    });

    test('Should throw when patching other users email even when matching sender', async () => {
        const email = new Email();
        email.subject = 'test subject';
        email.status = EmailStatus.Draft;
        email.text = 'test email {{unsubscribeUrl}}';
        email.html = `<!DOCTYPE html>
        <html>

        <head>
        <meta charset="utf-8" />
        <meta http-equiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width,initial-scale=1.0" />
        <title>test</title>
        </head>

        <body>
        <p style="margin: 0; padding: 0; line-height: 1.4;">test email</p>

        {{unsubscribeUrl}}
        </body>

        </html>`;
        email.json = {
            content: [
                {
                    content: [
                        {
                            text: 'test email',
                            type: 'text',
                        },
                    ],
                    type: 'paragraph',
                },
            ],
            type: 'doc',
        };
        email.userId = user2.id;
        email.organizationId = organization.id;
        email.senderId = sender.id;

        await email.save();

        const body = EmailStruct.patch({
            id: email.id,
            subject: 'new subject',
        });

        await expect(patchEmail(body, token, organization)).rejects.toThrow(
            STExpect.errorWithCode('permission_denied'),
        );
    });

    test('Should not throw when patching other users email when having write access to sender', async () => {
        const email = new Email();
        email.subject = 'test subject';
        email.status = EmailStatus.Draft;
        email.text = 'test email {{unsubscribeUrl}}';
        email.html = `<!DOCTYPE html>
        <html>

        <head>
        <meta charset="utf-8" />
        <meta http-equiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width,initial-scale=1.0" />
        <title>test</title>
        </head>

        <body>
        <p style="margin: 0; padding: 0; line-height: 1.4;">test email</p>

        {{unsubscribeUrl}}
        </body>

        </html>`;
        email.json = {
            content: [
                {
                    content: [
                        {
                            text: 'test email',
                            type: 'text',
                        },
                    ],
                    type: 'paragraph',
                },
            ],
            type: 'doc',
        };
        email.userId = user.id; // other user
        email.organizationId = organization.id;
        email.senderId = sender2.id; // write access to this sender

        await email.save();

        const body = EmailStruct.patch({
            id: email.id,
            subject: 'new subject',
        });

        await expect(patchEmail(body, token2, organization)).toResolve();
    });

    test('Should throw when patching if no permission for sender', async () => {
        const email = new Email();
        email.subject = 'test subject';
        email.status = EmailStatus.Draft;
        email.text = 'test email {{unsubscribeUrl}}';
        email.html = `<!DOCTYPE html>
        <html>

        <head>
        <meta charset="utf-8" />
        <meta http-equiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width,initial-scale=1.0" />
        <title>test</title>
        </head>

        <body>
        <p style="margin: 0; padding: 0; line-height: 1.4;">test email</p>

        {{unsubscribeUrl}}
        </body>

        </html>`;
        email.json = {
            content: [
                {
                    content: [
                        {
                            text: 'test email',
                            type: 'text',
                        },
                    ],
                    type: 'paragraph',
                },
            ],
            type: 'doc',
        };
        email.userId = user.id;
        email.organizationId = organization.id;

        await email.save();

        const body = EmailStruct.patch({
            id: email.id,
            senderId: sender2.id,
        });

        await expect(patchEmail(body, token, organization)).rejects.toThrow(
            STExpect.errorWithCode('permission_denied'),
        );
    });

    test('Should throw when sending if no permission for sender', async () => {
        const email = new Email();
        email.subject = 'test subject';
        email.status = EmailStatus.Draft;
        email.text = 'test email {{unsubscribeUrl}}';
        email.html = `<!DOCTYPE html>
        <html>

        <head>
        <meta charset="utf-8" />
        <meta http-equiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width,initial-scale=1.0" />
        <title>test</title>
        </head>

        <body>
        <p style="margin: 0; padding: 0; line-height: 1.4;">test email</p>

        {{unsubscribeUrl}}
        </body>

        </html>`;
        email.json = {
            content: [
                {
                    content: [
                        {
                            text: 'test email',
                            type: 'text',
                        },
                    ],
                    type: 'paragraph',
                },
            ],
            type: 'doc',
        };
        email.userId = user.id;
        email.organizationId = organization.id;
        email.senderId = sender2.id;

        await email.save();

        const body = EmailStruct.patch({
            id: email.id,
            status: EmailStatus.Sending,
        });

        await expect(patchEmail(body, token, organization)).rejects.toThrow(
            STExpect.errorWithCode('permission_denied'),
        );
    });

    test('Should throw error if no unsubscribe button in email html', async () => {
        const email = new Email();
        email.subject = 'test subject';
        email.status = EmailStatus.Draft;
        email.text = 'test email {{unsubscribeUrl}}';
        email.html = `<!DOCTYPE html>
        <html>

        <head>
        <meta charset="utf-8" />
        <meta http-equiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width,initial-scale=1.0" />
        <title>test</title>
        </head>

        <body>
        <p style="margin: 0; padding: 0; line-height: 1.4;">test email</p>
        </body>

        </html>`;
        email.json = {
            content: [
                {
                    content: [
                        {
                            text: 'test email',
                            type: 'text',
                        },
                    ],
                    type: 'paragraph',
                },
            ],
            type: 'doc',
        };
        email.userId = user.id;
        email.organizationId = organization.id;

        await email.save();

        const body = EmailStruct.patch({
            id: email.id,
            senderId: sender.id,
            status: EmailStatus.Sending,
        });

        await expect(patchEmail(body, token, organization)).rejects.toThrow(
            STExpect.errorWithCode('missing_unsubscribe_button'),
        );
    });

    test('Should throw error if no unsubscribe button in email text', async () => {
        const email = new Email();
        email.subject = 'test subject';
        email.status = EmailStatus.Draft;
        email.text = 'test email';
        email.html = `<!DOCTYPE html>
        <html>

        <head>
        <meta charset="utf-8" />
        <meta http-equiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width,initial-scale=1.0" />
        <title>test</title>
        </head>

        <body>
        <p style="margin: 0; padding: 0; line-height: 1.4;">test email {{unsubscribeUrl}}</p>
        </body>

        </html>`;
        email.json = {
            content: [
                {
                    content: [
                        {
                            text: 'test email',
                            type: 'text',
                        },
                    ],
                    type: 'paragraph',
                },
            ],
            type: 'doc',
        };
        email.userId = user.id;
        email.organizationId = organization.id;

        await email.save();

        const body = EmailStruct.patch({
            id: email.id,
            senderId: sender.id,
            status: EmailStatus.Sending,
        });

        await expect(patchEmail(body, token, organization)).rejects.toThrow(
            STExpect.errorWithCode('missing_unsubscribe_button'),
        );
    });

    describe('Sending without an unsubscribe button', () => {
        const createEmailWithoutButton = async () => {
            const email = new Email();
            email.subject = 'test subject';
            email.status = EmailStatus.Draft;
            email.text = 'test email';
            email.html = '<!DOCTYPE html><html><body><p>test email</p></body></html>';
            email.json = {};
            email.userId = user.id;
            email.organizationId = organization.id;
            email.senderId = sender.id;
            await email.save();
            return email;
        };

        const sendWithoutButton = async (email: Email, token: Token) => {
            const request = Request.buildJson(
                'PATCH',
                `${baseUrl}/${email.id}?allowMissingUnsubscribeButton=true`,
                organization.getApiHost(),
                EmailStruct.patch({ id: email.id, status: EmailStatus.Sending }),
            );
            request.headers.authorization = 'Bearer ' + token.accessToken;
            return await testServer.test(endpoint, request);
        };

        const createPlatformAdminToken = async () => {
            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            return await SessionService.createSession(admin);
        };

        const createOrganizationAdminToken = async () => {
            const admin = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            return await SessionService.createSession(admin);
        };

        test('A platform admin can send the email', async () => {
            const adminToken = await createPlatformAdminToken();
            const email = await createEmailWithoutButton();

            // Still refused as long as the admin did not confirm it, without saving the other changes
            await expect(
                patchEmail(
                    EmailStruct.patch({
                        id: email.id,
                        subject: 'Changed',
                        status: EmailStatus.Sending,
                    }),
                    adminToken,
                    organization,
                ),
            ).rejects.toThrow(STExpect.errorWithCode('missing_unsubscribe_button'));
            await email.refresh();
            expect(email.subject).toBe('test subject');

            await sendWithoutButton(email, adminToken);
            await QueueHandler.awaitAll();

            await email.refresh();
            expect(email.status).toBe(EmailStatus.Sent);
            expect(email.allowMissingUnsubscribeButton).toBe(true);
        });

        test('An organization admin cannot send the email', async () => {
            const adminToken = await createOrganizationAdminToken();
            const email = await createEmailWithoutButton();

            await expect(sendWithoutButton(email, adminToken)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );

            await email.refresh();
            expect(email.status).toBe(EmailStatus.Draft);
        });

        test('An organization admin cannot send an approved email again', async () => {
            const adminToken = await createOrganizationAdminToken();
            const email = await createEmailWithoutButton();
            email.status = EmailStatus.Failed;
            email.allowMissingUnsubscribeButton = true;
            await email.save();

            await expect(
                patchEmail(
                    EmailStruct.patch({ id: email.id, status: EmailStatus.Queued }),
                    adminToken,
                    organization,
                ),
            ).rejects.toThrow(STExpect.errorWithCode('missing_unsubscribe_button'));
        });

        test('The approval expires when an organization admin changes the content', async () => {
            const adminToken = await createOrganizationAdminToken();
            const email = await createEmailWithoutButton();
            email.status = EmailStatus.Sent;
            email.allowMissingUnsubscribeButton = true;
            await email.save();

            await patchEmail(
                EmailStruct.patch({ id: email.id, showInMemberPortal: false }),
                adminToken,
                organization,
            );
            await email.refresh();
            expect(email.allowMissingUnsubscribeButton).toBe(true);

            await patchEmail(
                EmailStruct.patch({ id: email.id, text: 'Other content' }),
                adminToken,
                organization,
            );
            await email.refresh();
            expect(email.allowMissingUnsubscribeButton).toBe(false);
        });
    });

    test('Can send an email', async () => {
        const email = new Email();
        email.subject = 'test subject';
        email.status = EmailStatus.Draft;
        email.text = 'test email {{unsubscribeUrl}}';
        email.html = `<!DOCTYPE html>
        <html>

        <head>
        <meta charset="utf-8" />
        <meta http-equiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width,initial-scale=1.0" />
        <title>test</title>
        </head>

        <body>
        <p style="margin: 0; padding: 0; line-height: 1.4;">test email {{unsubscribeUrl}}</p>
        </body>

        </html>`;
        email.json = {
            content: [
                {
                    content: [
                        {
                            text: 'test email',
                            type: 'text',
                        },
                    ],
                    type: 'paragraph',
                },
            ],
            type: 'doc',
        };
        email.userId = user.id;
        email.organizationId = organization.id;
        email.senderId = sender.id;

        await email.save();

        const body = EmailStruct.patch({ id: email.id, status: EmailStatus.Sending });

        await expect(patchEmail(body, token, organization)).toResolve();
    });

    test('Should send email to members list with correct replacements and recipients', async () => {
        // Create test groups
        const testGroup = await new GroupFactory({
            organization,
        }).create();

        // Update the user to have group permissions
        if (!user.permissions) {
            user.permissions = UserPermissions.create({});
        }

        // Get existing organization permissions
        // Create new organization permissions if they don't exist
        user.permissions.organizationPermissions.set(
            organization.id,
            Permissions.create({
                level: PermissionLevel.None,
                resources: new Map([
                    [
                        PermissionsResourceType.Senders,
                        new Map([
                            [
                                sender.id,
                                ResourcePermissions.create({
                                    resourceName: sender.name!,
                                    level: PermissionLevel.None,
                                    accessRights: [AccessRight.SendMessages],
                                }),
                            ],
                        ]),
                    ],
                    [
                        PermissionsResourceType.Groups,
                        new Map([
                            [
                                testGroup.id,
                                ResourcePermissions.create({
                                    resourceName: testGroup.settings.name.toString(),
                                    level: PermissionLevel.Read, // Need at least Read access to access group members through registrations
                                    accessRights: [],
                                }),
                            ],
                        ]),
                    ],
                ]),
            }),
        );
        await user.save();

        // Create test users - one with email and one without
        const userWithEmail = await new UserFactory({
            organization,
            email: 'member-with-email@test.com',
        }).create();

        const userWithoutEmail = await new UserFactory({
            organization,
            email: 'user-without-email@test.com', // User has email but member won't
        }).create();

        // Create members - one with email address and one without
        const memberWithEmail = await new MemberFactory({
            organization,
            user: userWithEmail,
        }).create();
        memberWithEmail.details.email = 'member-with-email@test.com';
        await memberWithEmail.save();

        const memberWithoutEmail = await new MemberFactory({
            organization,
            user: userWithoutEmail,
        }).create();
        // Explicitly ensure this member has no email
        memberWithoutEmail.details.email = null;
        await memberWithoutEmail.save();

        await new RegistrationFactory({
            member: memberWithEmail,
            group: testGroup,
        }).create();

        await new RegistrationFactory({
            member: memberWithoutEmail,
            group: testGroup,
        }).create();

        // No mocking needed - we'll use the real recipient loading logic

        // Create an email with recipient filter targeting these specific members
        const email = new Email();
        email.subject = 'Test Email with Replacements {{firstName}}';
        email.status = EmailStatus.Draft;
        email.text =
            'Hello {{firstName}} {{lastName}}, this is a test email. {{unsubscribeUrl}} {{loginDetails}}';
        email.html = `<!DOCTYPE html>
        <html>
        <head>
        <meta charset="utf-8" />
        <title>Test Email</title>
        </head>
        <body>
        <p>{{greeting}}</p>
        <p>Hello {{firstName}} {{lastName}}, this is a test email.</p>
        <p>Login details: {{loginDetails}}</p>
        <p>Unsubscribe: <a href="{{unsubscribeUrl}}">Click here</a></p>
        <p>Member firstname: {{firstNameMember}}</p>
        <p>Balance table: {{balanceTable}}</p>
        <p>Outstanding balance: {{outstandingBalance}}</p>
        </body>
        </html>`;
        email.json = {};

        email.userId = user.id;
        email.organizationId = organization.id;
        email.senderId = sender.id;

        // Set up recipient filter to target our specific members
        email.recipientFilter = EmailRecipientFilter.create({
            filters: [
                EmailRecipientSubfilter.create({
                    type: EmailRecipientFilterType.Members,
                    filter: {
                        id: { $in: [memberWithEmail.id, memberWithoutEmail.id] },
                    },
                }),
            ],
        });

        await email.save();

        // First try to build recipients with proper context by calling through the endpoint
        const body = EmailStruct.patch({
            id: email.id,
            status: EmailStatus.Sending,
        });

        // This should start the recipient building process in the background
        const response = await patchEmail(body, token, organization);
        expect(response.status).toBe(200);

        await QueueHandler.awaitAll();

        // Refresh the email to check the status
        await email.refresh();

        // Check that EmailRecipient records were created correctly
        const recipients = await EmailRecipient.select().where('emailId', email.id).fetch();

        expect(recipients).toHaveLength(3);

        // Two recipients with null email for both members
        const recipientsWithoutEmail = recipients.filter((r) => r.email === null);
        expect(recipientsWithoutEmail).toHaveLength(2);

        // Check one extra recipient with the email = memberWithEmail's email
        const recipientWithEmail = recipients.find((r) => r.email === userWithEmail.email);
        expect(recipientWithEmail).toBeDefined();
        expect(recipientWithEmail?.memberId).toBe(memberWithEmail.id);

        for (const recipient of recipients) {
            // Check {{greeting}} replacement
            const greeting = recipient.replacements.find((r) => r.token === 'greeting');
            expect(greeting).toBeDefined();
            expect(greeting?.value).toEqual('Dag ' + recipient.firstName + ',');

            // loginDetails contains security codes and is only generated when sending
            expect(recipient.replacements.find((r) => r.token === 'loginDetails')).toBeUndefined();

            const balanceTable = recipient.replacements.find((r) => r.token === 'balanceTable');
            expect(balanceTable).toBeDefined();
            expect(balanceTable?.html).toMatch($t('%hX'));

            // Outstanding balance
            const outstandingBalance = recipient.replacements.find(
                (r) => r.token === 'outstandingBalance',
            );
            expect(outstandingBalance).toBeDefined();
            expect(outstandingBalance?.value).toBe(Formatter.price(0));

            // firstNameMember
            const firstNameMember = recipient.replacements.find(
                (r) => r.token === 'firstNameMember',
            );
            expect(firstNameMember).toBeDefined();
            if (recipient.memberId === memberWithEmail.id) {
                expect(firstNameMember?.value).toBe(memberWithEmail.details.firstName);
            } else if (recipient.memberId === memberWithoutEmail.id) {
                expect(firstNameMember?.value).toBe(memberWithoutEmail.details.firstName);
            } else {
                throw new Error('Recipient has unexpected memberId ' + recipient.memberId);
            }

            // Check lastNameMember is not present, because it is not used in the html
            const lastNameMember = recipient.replacements.find((r) => r.token === 'lastNameMember');
            expect(lastNameMember).toBeUndefined();
        }

        await vi.waitFor(async () => {
            await email.refresh();
            expect(email.status).toBe(EmailStatus.Sent);
        });
        const sentEmails = await EmailMocker.getSucceededEmails();
        const sentEmail = sentEmails.find((e) => e.to.includes(userWithEmail.email));
        expect(sentEmail).toBeDefined();
        expect(sentEmail?.html).toContain(
            `<strong>${Formatter.escapeHtml(userWithEmail.email)}</strong>`,
        );
    });

    test('Should merge identical emails', async () => {
        // When you have two members with the same email address
        // test that we only send a single email to this email address as long as we don't include replacements
        // that are different between the members (like firstNameMember)

        // Create test groups
        const testGroup = await new GroupFactory({
            organization,
        }).create();

        // Update the user to have group permissions
        if (!user.permissions) {
            user.permissions = UserPermissions.create({});
        }

        // Get existing organization permissions
        // Create new organization permissions if they don't exist
        user.permissions.organizationPermissions.set(
            organization.id,
            Permissions.create({
                level: PermissionLevel.None,
                resources: new Map([
                    [
                        PermissionsResourceType.Senders,
                        new Map([
                            [
                                sender.id,
                                ResourcePermissions.create({
                                    resourceName: sender.name!,
                                    level: PermissionLevel.None,
                                    accessRights: [AccessRight.SendMessages],
                                }),
                            ],
                        ]),
                    ],
                    [
                        PermissionsResourceType.Groups,
                        new Map([
                            [
                                testGroup.id,
                                ResourcePermissions.create({
                                    resourceName: testGroup.settings.name.toString(),
                                    level: PermissionLevel.Read, // Need at least Read access to access group members through registrations
                                    accessRights: [],
                                }),
                            ],
                        ]),
                    ],
                ]),
            }),
        );
        await user.save();

        const member1 = await new MemberFactory({
            organization,
        }).create();
        member1.details.parents = [
            Parent.create({
                firstName: 'Identical',
                lastName: 'Email',
                email: 'identical-email@test.com',
            }),
        ];

        await member1.save();

        const member2 = await new MemberFactory({
            organization,
        }).create();
        member2.details.parents = [
            Parent.create({
                firstName: 'Identical',
                lastName: 'Email',
                email: 'identical-email@test.com',
            }),
        ];
        await member2.save();

        await new RegistrationFactory({
            member: member1,
            group: testGroup,
        }).create();

        await new RegistrationFactory({
            member: member2,
            group: testGroup,
        }).create();

        const email = new Email();
        email.subject = 'Test Email with Replacements {{firstName}}';
        email.status = EmailStatus.Draft;
        email.text =
            'Hello {{firstName}} {{lastName}}, this is a test email. {{unsubscribeUrl}} {{loginDetails}}';
        email.html = `<!DOCTYPE html>
        <html>
        <head>
        <meta charset="utf-8" />
        <title>Test Email</title>
        </head>
        <body>
        <p>Hello {{firstName}} {{lastName}}, this is a test email.</p>
        <p>Login details: {{loginDetails}}</p>
        <p>Unsubscribe: <a href="{{unsubscribeUrl}}">Click here</a></p>
        </body>
        </html>`;
        email.json = {};

        email.userId = user.id;
        email.organizationId = organization.id;
        email.senderId = sender.id;

        // Set up recipient filter to target our specific members
        email.recipientFilter = EmailRecipientFilter.create({
            filters: [
                EmailRecipientSubfilter.create({
                    type: EmailRecipientFilterType.MemberParents,
                    filter: {
                        id: { $in: [member1.id, member2.id] },
                    },
                }),
            ],
        });

        await email.save();

        // First try to build recipients with proper context by calling through the endpoint
        const body = EmailStruct.patch({
            id: email.id,
            status: EmailStatus.Sending,
        });

        // This should start the recipient building process in the background
        const response = await patchEmail(body, token, organization);
        expect(response.status).toBe(200);

        // Wait for the background process to complete (or fail)
        await QueueHandler.awaitAll();

        // Refresh the email to check the status
        await email.refresh();

        expect(email.status).toBe(EmailStatus.Sent);

        // Check that EmailRecipient records were created correctly
        const recipients = await EmailRecipient.select().where('emailId', email.id).fetch();

        expect(recipients).toHaveLength(2);

        // No recipients with null, because we only targeted parents
        const recipientsWithoutEmail = recipients.filter((r) => r.email === null);
        expect(recipientsWithoutEmail).toHaveLength(0);

        const recipientsWithEmail = recipients.filter(
            (r) => r.email === 'identical-email@test.com',
        );
        expect(recipientsWithEmail).toHaveLength(2);

        // Check sentAt, only one
        const sentRecipients = recipients.filter((r) => r.sentAt !== null);
        expect(sentRecipients).toHaveLength(1);

        // Check one with duplicateOfId set
        const duplicateRecipients = recipientsWithEmail.filter(
            (r) => r.duplicateOfRecipientId !== null,
        );
        expect(duplicateRecipients).toHaveLength(1);
        expect(duplicateRecipients[0].duplicateOfRecipientId).toBe(sentRecipients[0].id);

        // Check only one email is sent
        expect(await EmailMocker.getSucceededCount()).toBe(1);
    });

    test('[Regression] Should merge identical emails to 3 members', async () => {
        // When you have 3 members with the same email address
        // test that we only send a single email to this email address as long as we don't include replacements
        // that are different between the members (like firstNameMember)

        // Create test groups
        const testGroup = await new GroupFactory({
            organization,
        }).create();

        // Update the user to have group permissions
        if (!user.permissions) {
            user.permissions = UserPermissions.create({});
        }

        // Get existing organization permissions
        // Create new organization permissions if they don't exist
        user.permissions.organizationPermissions.set(
            organization.id,
            Permissions.create({
                level: PermissionLevel.None,
                resources: new Map([
                    [
                        PermissionsResourceType.Senders,
                        new Map([
                            [
                                sender.id,
                                ResourcePermissions.create({
                                    resourceName: sender.name!,
                                    level: PermissionLevel.None,
                                    accessRights: [AccessRight.SendMessages],
                                }),
                            ],
                        ]),
                    ],
                    [
                        PermissionsResourceType.Groups,
                        new Map([
                            [
                                testGroup.id,
                                ResourcePermissions.create({
                                    resourceName: testGroup.settings.name.toString(),
                                    level: PermissionLevel.Read, // Need at least Read access to access group members through registrations
                                    accessRights: [],
                                }),
                            ],
                        ]),
                    ],
                ]),
            }),
        );
        await user.save();

        const member1 = await new MemberFactory({
            organization,
        }).create();
        member1.details.parents = [
            Parent.create({
                firstName: 'Identical',
                lastName: 'Email',
                email: 'identical-email@test.com',
            }),
        ];

        await member1.save();

        const member2 = await new MemberFactory({
            organization,
        }).create();
        member2.details.parents = [
            Parent.create({
                firstName: 'Identical',
                lastName: 'Email',
                email: 'identical-email@test.com',
            }),
        ];
        await member2.save();

        const member3 = await new MemberFactory({
            organization,
        }).create();
        member3.details.parents = [
            Parent.create({
                firstName: 'Identical',
                lastName: 'Email',
                email: 'identical-email@test.com',
            }),
        ];
        await member3.save();

        await new RegistrationFactory({
            member: member1,
            group: testGroup,
        }).create();

        await new RegistrationFactory({
            member: member2,
            group: testGroup,
        }).create();

        await new RegistrationFactory({
            member: member3,
            group: testGroup,
        }).create();

        const email = new Email();
        email.subject = 'Test Email with Replacements {{firstName}}';
        email.status = EmailStatus.Draft;
        email.text =
            'Hello {{firstName}} {{lastName}}, this is a test email. {{unsubscribeUrl}} {{loginDetails}}';
        email.html = `<!DOCTYPE html>
        <html>
        <head>
        <meta charset="utf-8" />
        <title>Test Email</title>
        </head>
        <body>
        <p>Hello {{firstName}} {{lastName}}, this is a test email.</p>
        <p>Login details: {{loginDetails}}</p>
        <p>Unsubscribe: <a href="{{unsubscribeUrl}}">Click here</a></p>
        </body>
        </html>`;
        email.json = {};

        email.userId = user.id;
        email.organizationId = organization.id;
        email.senderId = sender.id;

        // Set up recipient filter to target our specific members
        email.recipientFilter = EmailRecipientFilter.create({
            filters: [
                EmailRecipientSubfilter.create({
                    type: EmailRecipientFilterType.MemberParents,
                    filter: {
                        id: { $in: [member1.id, member2.id, member3.id] },
                    },
                }),
            ],
        });

        await email.save();

        // First try to build recipients with proper context by calling through the endpoint
        const body = EmailStruct.patch({
            id: email.id,
            status: EmailStatus.Sending,
        });

        // This should start the recipient building process in the background
        const response = await patchEmail(body, token, organization);
        expect(response.status).toBe(200);

        // Wait for the background process to complete (or fail)
        await QueueHandler.awaitAll();

        // Refresh the email to check the status
        await email.refresh();

        expect(email.status).toBe(EmailStatus.Sent);

        // Check that EmailRecipient records were created correctly
        const recipients = await EmailRecipient.select().where('emailId', email.id).fetch();

        expect(recipients).toHaveLength(3);

        // No recipients with null, because we only targeted parents
        const recipientsWithoutEmail = recipients.filter((r) => r.email === null);
        expect(recipientsWithoutEmail).toHaveLength(0);

        const recipientsWithEmail = recipients.filter(
            (r) => r.email === 'identical-email@test.com',
        );
        expect(recipientsWithEmail).toHaveLength(3);

        // Check sentAt, only one
        const sentRecipients = recipients.filter((r) => r.sentAt !== null);
        expect(sentRecipients).toHaveLength(1);

        // Check one with duplicateOfId set
        const duplicateRecipients = recipientsWithEmail.filter(
            (r) => r.duplicateOfRecipientId !== null,
        );
        expect(duplicateRecipients).toHaveLength(2);
        expect(duplicateRecipients[0].duplicateOfRecipientId).toBe(sentRecipients[0].id);
        expect(duplicateRecipients[1].duplicateOfRecipientId).toBe(sentRecipients[0].id);

        // Check only one email is sent
        expect(await EmailMocker.getSucceededCount()).toBe(1);
    });

    test('Should not merge emails to same email with different replacements', async () => {
        // When you have two members with the same email address
        // test that we only send a single email to this email address as long as we don't include replacements
        // that are different between the members (like firstNameMember)

        // Create test groups
        const testGroup = await new GroupFactory({
            organization,
        }).create();

        // Update the user to have group permissions
        if (!user.permissions) {
            user.permissions = UserPermissions.create({});
        }

        // Get existing organization permissions
        // Create new organization permissions if they don't exist
        user.permissions.organizationPermissions.set(
            organization.id,
            Permissions.create({
                level: PermissionLevel.None,
                resources: new Map([
                    [
                        PermissionsResourceType.Senders,
                        new Map([
                            [
                                sender.id,
                                ResourcePermissions.create({
                                    resourceName: sender.name!,
                                    level: PermissionLevel.None,
                                    accessRights: [AccessRight.SendMessages],
                                }),
                            ],
                        ]),
                    ],
                    [
                        PermissionsResourceType.Groups,
                        new Map([
                            [
                                testGroup.id,
                                ResourcePermissions.create({
                                    resourceName: testGroup.settings.name.toString(),
                                    level: PermissionLevel.Read, // Need at least Read access to access group members through registrations
                                    accessRights: [],
                                }),
                            ],
                        ]),
                    ],
                ]),
            }),
        );
        await user.save();

        const member1 = await new MemberFactory({
            organization,
        }).create();
        member1.details.parents = [
            Parent.create({
                firstName: 'Identical',
                lastName: 'Email',
                email: 'identical-email@test.com',
            }),
        ];

        await member1.save();

        const member2 = await new MemberFactory({
            organization,
        }).create();
        member2.details.parents = [
            Parent.create({
                firstName: 'Identical',
                lastName: 'Email',
                email: 'identical-email@test.com',
            }),
        ];
        await member2.save();

        await new RegistrationFactory({
            member: member1,
            group: testGroup,
        }).create();

        await new RegistrationFactory({
            member: member2,
            group: testGroup,
        }).create();

        const email = new Email();
        email.subject = 'Test Email with Replacements {{firstName}}';
        email.status = EmailStatus.Draft;
        email.text =
            'Hello {{firstName}} {{lastName}}, this is a test email. {{unsubscribeUrl}} {{loginDetails}}';
        email.html = `<!DOCTYPE html>
        <html>
        <head>
        <meta charset="utf-8" />
        <title>Test Email</title>
        </head>
        <body>
        <p>Hello {{firstName}} {{lastName}}, this is a test email.</p>
        <p>Login details: {{loginDetails}}</p>
        <p>Unsubscribe: <a href="{{unsubscribeUrl}}">Click here</a></p>
        <p>Member firstname: {{firstNameMember}}</p>
        </body>
        </html>`;
        email.json = {};

        email.userId = user.id;
        email.organizationId = organization.id;
        email.senderId = sender.id;

        // Set up recipient filter to target our specific members
        email.recipientFilter = EmailRecipientFilter.create({
            filters: [
                EmailRecipientSubfilter.create({
                    type: EmailRecipientFilterType.MemberParents,
                    filter: {
                        id: { $in: [member1.id, member2.id] },
                    },
                }),
            ],
        });

        await email.save();

        // First try to build recipients with proper context by calling through the endpoint
        const body = EmailStruct.patch({
            id: email.id,
            status: EmailStatus.Sending,
        });

        // This should start the recipient building process in the background
        const response = await patchEmail(body, token, organization);
        expect(response.status).toBe(200);

        // Wait for the background process to complete (or fail)
        await QueueHandler.awaitAll();

        // Refresh the email to check the status
        await email.refresh();

        expect(email.status).toBe(EmailStatus.Sent);

        // Check that EmailRecipient records were created correctly
        const recipients = await EmailRecipient.select().where('emailId', email.id).fetch();

        expect(recipients).toHaveLength(2);

        // No recipients with null, because we only targeted parents
        const recipientsWithoutEmail = recipients.filter((r) => r.email === null);
        expect(recipientsWithoutEmail).toHaveLength(0);

        const recipientsWithEmail = recipients.filter(
            (r) => r.email === 'identical-email@test.com',
        );
        expect(recipientsWithEmail).toHaveLength(2);

        // Check sentAt, only one
        const sentRecipients = recipients.filter((r) => r.sentAt !== null);
        expect(sentRecipients).toHaveLength(2);

        // Check one with duplicateOfId set
        const duplicateRecipients = recipientsWithEmail.filter(
            (r) => r.duplicateOfRecipientId !== null,
        );
        expect(duplicateRecipients).toHaveLength(0);

        // Check only one email is sent
        expect(await EmailMocker.getSucceededCount()).toBe(2);

        // Check content of each email is correct for each member. One should contain member1.firstName, other member2.firstName
        const sentEmails = await EmailMocker.getSucceededEmails();
        expect(sentEmails).toHaveLength(2);
        const emailWithMember1FirstName = sentEmails.find((e) =>
            e.html?.includes(member1.details.firstName!),
        );
        const emailWithMember2FirstName = sentEmails.find((e) =>
            e.html?.includes(member2.details.firstName!),
        );
        expect(emailWithMember1FirstName).toBeDefined();
        expect(emailWithMember2FirstName).toBeDefined();

        expect(emailWithMember1FirstName).not.toBe(emailWithMember2FirstName);

        // Check all emails contain Identical Email (name of the parent) in the body
        for (const sentEmail of sentEmails) {
            expect(sentEmail.html).toContain('Identical Email');
        }
    });

    describe('Translations', () => {
        const createDraftEmail = async (options: { language?: Language } = {}) => {
            const email = new Email();
            email.subject = 'Default subject';
            email.status = EmailStatus.Draft;
            email.text = 'Default text';
            email.html = '<p>Default html</p>';
            email.json = {};
            email.language = options.language ?? null;
            email.userId = user.id;
            email.organizationId = organization.id;
            email.senderId = sender.id;
            await email.save();
            return email;
        };

        test('the first language can be set without creating a translation', async () => {
            const email = await createDraftEmail();

            const body = EmailStruct.patch({
                id: email.id,
                language: Language.Dutch,
            });

            const response = await patchEmail(body, token, organization);
            expect(response.body.language).toBe(Language.Dutch);
            expect(response.body.translations.size).toBe(0);

            const saved = await Email.getByID(email.id);
            expect(saved!.language).toBe(Language.Dutch);
            expect(saved!.translations.size).toBe(0);
            expect(saved!.subject).toBe('Default subject');
        });

        test('a translation can be added to a draft email', async () => {
            const email = await createDraftEmail({ language: Language.Dutch });

            const body = EmailStruct.patch({
                id: email.id,
                translations: new PatchMap([
                    [
                        Language.French,
                        EmailContent.create({
                            subject: 'Sujet français',
                            html: '<p>Français</p>',
                            text: 'Français',
                        }),
                    ],
                ]),
            });

            const response = await patchEmail(body, token, organization);
            expect(response.body.translations.get(Language.French)!.subject).toBe('Sujet français');

            const saved = await Email.getByID(email.id);
            expect(saved!.translations.get(Language.French)!.subject).toBe('Sujet français');
            expect(saved!.subject).toBe('Default subject');
            expect(saved!.language).toBe(Language.Dutch);
        });

        test('a translation can be removed from a draft email', async () => {
            const email = await createDraftEmail({ language: Language.Dutch });
            email.translations = new Map([
                [Language.French, EmailContent.create({ subject: 'Sujet français' })],
                [Language.English, EmailContent.create({ subject: 'English subject' })],
            ]);
            await email.save();

            const body = EmailStruct.patch({
                id: email.id,
                translations: new PatchMap([[Language.French, null]]),
            });

            await patchEmail(body, token, organization);

            const saved = await Email.getByID(email.id);
            expect(saved!.translations.size).toBe(1);
            expect(saved!.translations.get(Language.English)!.subject).toBe('English subject');
            expect(saved!.language).toBe(Language.Dutch);
        });

        test('removing the default language applies the move-over patch atomically', async () => {
            const email = await createDraftEmail({ language: Language.Dutch });
            email.translations = new Map([
                [
                    Language.French,
                    EmailContent.create({
                        subject: 'Sujet français',
                        html: '<p>Français</p>',
                        text: 'Français',
                    }),
                ],
            ]);
            await email.save();

            // The UI removes the default language by moving the first remaining translation
            // into the default content in a single patch
            const body = EmailStruct.patch({
                id: email.id,
                language: Language.French,
                subject: 'Sujet français',
                html: '<p>Français</p>',
                text: 'Français',
                translations: new PatchMap([[Language.French, null]]),
            });

            await patchEmail(body, token, organization);

            const saved = await Email.getByID(email.id);
            expect(saved!.language).toBe(Language.French);
            expect(saved!.subject).toBe('Sujet français');
            expect(saved!.html).toBe('<p>Français</p>');
            expect(saved!.translations.size).toBe(0);
        });

        test('removing the last language keeps the content', async () => {
            const email = await createDraftEmail({ language: Language.Dutch });

            const body = EmailStruct.patch({
                id: email.id,
                language: null,
            });

            await patchEmail(body, token, organization);

            const saved = await Email.getByID(email.id);
            expect(saved!.language).toBeNull();
            expect(saved!.subject).toBe('Default subject');
            expect(saved!.html).toBe('<p>Default html</p>');
        });

        test('patching the subject keeps the translations', async () => {
            const email = await createDraftEmail({ language: Language.Dutch });
            email.translations = new Map([
                [Language.French, EmailContent.create({ subject: 'Sujet français' })],
            ]);
            await email.save();

            const body = EmailStruct.patch({
                id: email.id,
                subject: 'New default subject',
            });

            await patchEmail(body, token, organization);

            const saved = await Email.getByID(email.id);
            expect(saved!.subject).toBe('New default subject');
            expect(saved!.language).toBe(Language.Dutch);
            expect(saved!.translations.get(Language.French)!.subject).toBe('Sujet français');
        });

        test('rejects a translation without a default language', async () => {
            const email = await createDraftEmail();

            const body = EmailStruct.patch({
                id: email.id,
                translations: new PatchMap([
                    [Language.French, EmailContent.create({ subject: 'Sujet français' })],
                ]),
            });

            await expect(patchEmail(body, token, organization)).rejects.toThrow(
                STExpect.errorWithCode('invalid_translations'),
            );
        });

        test('rejects a translation for the default language itself', async () => {
            const email = await createDraftEmail({ language: Language.Dutch });

            const body = EmailStruct.patch({
                id: email.id,
                translations: new PatchMap([
                    [Language.Dutch, EmailContent.create({ subject: 'Nederlands onderwerp' })],
                ]),
            });

            await expect(patchEmail(body, token, organization)).rejects.toThrow(
                STExpect.errorWithCode('invalid_translations'),
            );
        });

        test('rejects clearing the default language while translations remain', async () => {
            const email = await createDraftEmail({ language: Language.Dutch });
            email.translations = new Map([
                [Language.French, EmailContent.create({ subject: 'Sujet français' })],
            ]);
            await email.save();

            const body = EmailStruct.patch({
                id: email.id,
                language: null,
            });

            await expect(patchEmail(body, token, organization)).rejects.toThrow(
                STExpect.errorWithCode('invalid_translations'),
            );
        });

        const createSendableEmail = async () => {
            const email = new Email();
            email.subject = 'Default subject';
            email.status = EmailStatus.Draft;
            email.text = 'Default text {{unsubscribeUrl}}';
            email.html =
                '<!DOCTYPE html><html><body><p>Default html</p>{{unsubscribeUrl}}</body></html>';
            email.json = {};
            email.language = Language.Dutch;
            email.userId = user.id;
            email.organizationId = organization.id;
            email.senderId = sender.id;
            return email;
        };

        test('cannot send an email with an incomplete translation', async () => {
            const email = await createSendableEmail();
            email.translations = new Map([
                [
                    Language.French,
                    EmailContent.create({ subject: 'Sujet français', text: '', html: '' }),
                ],
            ]);
            await email.save();

            const body = EmailStruct.patch({ id: email.id, status: EmailStatus.Sending });

            await expect(patchEmail(body, token, organization)).rejects.toThrow(
                STExpect.errorWithCode('invalid_field'),
            );
        });

        test('cannot send an email when a translation misses the unsubscribe button', async () => {
            const email = await createSendableEmail();
            email.translations = new Map([
                [
                    Language.French,
                    EmailContent.create({
                        subject: 'Sujet français',
                        text: 'Texte français',
                        html: '<!DOCTYPE html><html><body><p>Français</p></body></html>',
                    }),
                ],
            ]);
            await email.save();

            const body = EmailStruct.patch({ id: email.id, status: EmailStatus.Sending });

            await expect(patchEmail(body, token, organization)).rejects.toThrow(
                STExpect.errorWithCode('missing_unsubscribe_button'),
            );
        });
    });

    describe('Example recipients per language', () => {
        // The greeting translations looked up in shared/locales/dist/locales/digit/{nl,fr}-BE.json,
        // hardcoded on purpose so we don't verify $t with the same $t machinery we're testing
        const dutchGreeting = 'Dag';
        const frenchGreeting = 'Bonjour';

        const createDraftEmail = async (
            options: { language?: Language; translations?: Map<Language, EmailContent> } = {},
        ) => {
            const email = new Email();
            email.subject = 'Default subject';
            email.status = EmailStatus.Draft;
            email.text = 'Default text';
            email.html = '<p>Default html</p>';
            email.json = {};
            email.language = options.language ?? null;
            email.translations = options.translations ?? new Map();
            email.userId = user.id;
            email.organizationId = organization.id;
            email.senderId = sender.id;
            await email.save();
            return email;
        };

        const greetingOf = (recipient: { replacements: { token: string; value: string }[] }) => {
            return recipient.replacements.find((r) => r.token === 'greeting')?.value;
        };

        test('the same example recipient is returned with replacements in every supported language', async () => {
            TestUtils.setEnvironment('locales', { BE: [Language.Dutch, Language.French] });
            const email = await createDraftEmail();

            const response = await patchEmail(
                EmailStruct.patch({ id: email.id }),
                token,
                organization,
            );
            const preview = response.body;

            // The deprecated single example recipient is still returned
            expect(preview.exampleRecipient).not.toBeNull();
            expect(greetingOf(preview.exampleRecipient!)).toBe(
                `${dutchGreeting} ${preview.exampleRecipient!.firstName},`,
            );
        });

        test('every language the email has content for is included when it is supported', async () => {
            TestUtils.setEnvironment('locales', {
                BE: [Language.Dutch, Language.French, Language.English],
            });
            const email = await createDraftEmail({
                language: Language.Dutch,
                translations: new Map([
                    [
                        Language.English,
                        EmailContent.create({
                            subject: 'English subject',
                            html: '<p>English</p>',
                            text: 'English',
                        }),
                    ],
                ]),
            });

            const response = await patchEmail(
                EmailStruct.patch({ id: email.id }),
                token,
                organization,
            );
            const preview = response.body;

            expect([...preview.exampleRecipients.keys()].sort()).toEqual(
                [Language.Dutch, Language.English].sort(),
            );
            const english = preview.exampleRecipients.get(Language.English)!;
            expect(english.language).toBe(Language.English);

            // The exact English text is machine-generated and can change between locale builds:
            // assert it was generated in its own language (not in one of the other languages)
            expect(greetingOf(english)).toBeDefined();
            expect(greetingOf(english)).not.toBe(
                greetingOf(preview.exampleRecipients.get(Language.Dutch)!),
            );
        });
    });
});
