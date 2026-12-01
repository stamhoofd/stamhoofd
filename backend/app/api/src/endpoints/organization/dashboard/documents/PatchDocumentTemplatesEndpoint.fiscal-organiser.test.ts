import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { PatchableArray, PatchMap } from '@stamhoofd/common-encoding';
import type { Endpoint } from '@stamhoofd/node-endpoints';
import { Request } from '@stamhoofd/node-endpoints';
import type { Organization } from '@stamhoofd/models';
import {
    DocumentTemplate,
    DocumentTemplateFactory,
    OrganizationFactory,
    UserFactory,
} from '@stamhoofd/models';
import { QueueHandler } from '@stamhoofd/queues';
import type { PatchAnswers } from '@stamhoofd/structures';
import {
    DocumentSettings,
    DocumentStatus,
    DocumentTemplatePrivate,
    FiscalOrganiserField,
    Permissions,
    RecordSettings,
    RecordTextAnswer,
    RecordType,
} from '@stamhoofd/structures';
import { STExpect } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../../services/SessionService.js';
import { PatchDocumentTemplatesEndpoint } from './PatchDocumentTemplatesEndpoint.js';

const endpoint = new PatchDocumentTemplatesEndpoint();
type Body = typeof endpoint extends Endpoint<any, any, infer B, any> ? B : never;

function textAnswer(id: string, value: string) {
    return RecordTextAnswer.create({
        settings: RecordSettings.create({ id, type: RecordType.Text }),
        value,
    });
}

describe('Endpoint.PatchDocumentTemplatesEndpoint.fiscalOrganiser', () => {
    let organization: Organization;
    let accessToken: string;

    beforeEach(async () => {
        organization = await new OrganizationFactory({}).create();
        const admin = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        accessToken = (await SessionService.createSession(admin)).accessToken;
    });

    async function createTemplate({
        status,
        year,
        answers = [],
    }: {
        status: DocumentStatus;
        year: number;
        answers?: RecordTextAnswer[];
    }) {
        const template = await new DocumentTemplateFactory({
            groups: [],
            organizationId: organization.id,
            type: 'fiscal',
            status,
            year,
        }).createWithoutSave();
        for (const answer of answers) {
            template.settings.fieldAnswers.set(answer.settings.id, answer);
        }
        await template.save();
        return template;
    }

    async function patch(
        template: DocumentTemplate,
        put: AutoEncoderPatchType<DocumentTemplatePrivate>,
    ) {
        const arr: Body = new PatchableArray();
        put.id = template.id;
        arr.addPatch(put);
        const request = Request.buildJson(
            'PATCH',
            '/organization/document-templates',
            organization.getApiHost(),
            arr,
        );
        request.headers.authorization = 'Bearer ' + accessToken;
        const response = await testServer.test(endpoint, request);
        await QueueHandler.awaitAll();
        return response;
    }

    function patchAnswer(template: DocumentTemplate, answer: RecordTextAnswer) {
        const fieldAnswers = new PatchMap() as PatchAnswers;
        fieldAnswers.set(answer.settings.id, answer);
        return patch(
            template,
            DocumentTemplatePrivate.patch({ settings: DocumentSettings.patch({ fieldAnswers }) }),
        );
    }

    async function reloadAnswer(template: DocumentTemplate, id: string) {
        const reloaded = (await DocumentTemplate.getByID(template.id))!;
        return (reloaded.settings.fieldAnswers.get(id) as RecordTextAnswer | undefined)?.value;
    }

    describe('the company number', () => {
        test('cannot change on a published template', async () => {
            const template = await createTemplate({
                status: DocumentStatus.Published,
                year: 2025,
                answers: [textAnswer(FiscalOrganiserField.CompanyNumber, '0123456749')],
            });

            await expect(
                patchAnswer(template, textAnswer(FiscalOrganiserField.CompanyNumber, '0987654321')),
            ).rejects.toThrow(STExpect.errorWithCode('company_number_locked'));
            await expect(
                patchAnswer(template, textAnswer(FiscalOrganiserField.CompanyNumber, '')),
            ).rejects.toThrow(STExpect.errorWithCode('company_number_locked'));

            expect(await reloadAnswer(template, FiscalOrganiserField.CompanyNumber)).toBe(
                '0123456749',
            );
        });

        test('can be saved again unchanged on a published template', async () => {
            const template = await createTemplate({
                status: DocumentStatus.Published,
                year: 2025,
                answers: [textAnswer(FiscalOrganiserField.CompanyNumber, '0123456749')],
            });

            const response = await patchAnswer(
                template,
                textAnswer(FiscalOrganiserField.CompanyNumber, ' 0123456749 '),
            );
            expect(response.status).toBe(200);
        });

        test('can change on a draft template', async () => {
            const template = await createTemplate({
                status: DocumentStatus.Draft,
                year: 2025,
                answers: [textAnswer(FiscalOrganiserField.CompanyNumber, '0123456749')],
            });

            await patchAnswer(
                template,
                textAnswer(FiscalOrganiserField.CompanyNumber, '0987654321'),
            );

            expect(await reloadAnswer(template, FiscalOrganiserField.CompanyNumber)).toBe(
                '0987654321',
            );
        });
    });

    describe('the contact person from income year 2026', () => {
        const publish = (template: DocumentTemplate) =>
            patch(template, DocumentTemplatePrivate.patch({ status: DocumentStatus.Published }));

        const contact = [
            textAnswer(FiscalOrganiserField.ContactName, 'Jane Doe'),
            textAnswer(FiscalOrganiserField.Email, 'jane@example.com'),
        ];

        test('is required to publish', async () => {
            for (const answers of [[], [contact[0]], [contact[1]]]) {
                const template = await createTemplate({
                    status: DocumentStatus.Draft,
                    year: 2026,
                    answers,
                });

                await expect(publish(template)).rejects.toThrow(
                    STExpect.errorWithCode('missing_fiscal_contact'),
                );
                expect((await DocumentTemplate.getByID(template.id))!.status).toBe(
                    DocumentStatus.Draft,
                );
            }
        });

        test('publishes without a phone number', async () => {
            const template = await createTemplate({
                status: DocumentStatus.Draft,
                year: 2026,
                answers: contact,
            });

            await publish(template);

            expect((await DocumentTemplate.getByID(template.id))!.status).toBe(
                DocumentStatus.Published,
            );
        });

        test('is not required before 2026, where the XML export asks for it', async () => {
            const template = await createTemplate({ status: DocumentStatus.Draft, year: 2025 });

            await publish(template);

            expect((await DocumentTemplate.getByID(template.id))!.status).toBe(
                DocumentStatus.Published,
            );
        });
    });
});
