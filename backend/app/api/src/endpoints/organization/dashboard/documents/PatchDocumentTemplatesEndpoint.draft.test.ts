import { PatchableArray } from '@stamhoofd/common-encoding';
import type { Endpoint } from '@stamhoofd/node-endpoints';
import { Request } from '@stamhoofd/node-endpoints';
import type { DocumentTemplate, Member, Organization } from '@stamhoofd/models';
import {
    BalanceItemFactory,
    Document,
    DocumentTemplateFactory,
    GroupFactory,
    MemberFactory,
    OrganizationFactory,
    RegistrationFactory,
    UserFactory,
} from '@stamhoofd/models';
import { QueueHandler } from '@stamhoofd/queues';
import {
    Address,
    MemberDetails,
    Parent,
    DocumentStatus,
    DocumentTemplatePrivate,
    Permissions,
    RecordAddressAnswer,
    RecordCategory,
    RecordSettings,
    RecordTextAnswer,
    RecordType,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { Country } from '@stamhoofd/types/Country';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../../services/SessionService.js';
import { GetDocumentHtml } from '../../shared/GetDocumentHtml.js';
import { PatchDocumentTemplatesEndpoint } from './PatchDocumentTemplatesEndpoint.js';

const endpoint = new PatchDocumentTemplatesEndpoint();
type Body = typeof endpoint extends Endpoint<any, any, infer B, any> ? B : never;

describe('Endpoint.PatchDocumentTemplatesEndpoint.draft', () => {
    let organization: Organization;
    let member: Member;
    let template: DocumentTemplate;
    let accessToken: string;

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');

        organization = await new OrganizationFactory({}).create();
        const group = await new GroupFactory({ organization }).create();
        // From 2026 a certificate is only complete with what Belcotax needs, such as the name and address of the debtor
        const address = Address.create({
            street: 'Kerkstraat',
            number: '2',
            postalCode: '9000',
            city: 'Gent',
            country: Country.Belgium,
        });
        member = await new MemberFactory({
            organization,
            details: MemberDetails.create({
                firstName: 'Noah',
                lastName: 'Claes',
                birthDay: new Date(2018, 4, 5),
                address,
                parents: [Parent.create({ firstName: 'An', lastName: 'Claes', address })],
            }),
        }).create();
        const registration = await new RegistrationFactory({ member, group }).create();
        await new BalanceItemFactory({
            organizationId: organization.id,
            memberId: member.id,
            registrationId: registration.id,
            amount: 1,
            unitPrice: 100_0000,
            pricePaid: 100_0000,
        }).create();

        const admin = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        accessToken = (await SessionService.createSession(admin)).accessToken;

        // The template-wide fields of the fiscal template that matter here
        template = await new DocumentTemplateFactory({
            groups: [group],
            type: 'fiscal',
            status: DocumentStatus.Draft,
        }).createWithoutSave();
        template.privateSettings.templateDefinition.documentFieldCategories.push(
            RecordCategory.create({
                id: 'debtor',
                records: [
                    RecordSettings.create({
                        id: 'debtor.firstName',
                        type: RecordType.Text,
                        required: true,
                    }),
                    RecordSettings.create({
                        id: 'debtor.lastName',
                        type: RecordType.Text,
                        required: true,
                    }),
                    RecordSettings.create({
                        id: 'debtor.address',
                        type: RecordType.Address,
                        required: true,
                    }),
                ],
            }),
        );
        template.privateSettings.templateDefinition.fieldCategories.push(
            RecordCategory.create({
                id: 'organization',
                records: [
                    RecordSettings.create({
                        id: 'organization.companyName',
                        type: RecordType.Text,
                        required: true,
                    }),
                    RecordSettings.create({
                        id: 'organization.companyNumber',
                        type: RecordType.Text,
                        required: false,
                    }),
                ],
            }),
        );
    });

    /**
     * The template editor stores the answer of a template-wide field with the settings of the Belcotax export field
     * with the same id, and that one is required.
     */
    function setTemplateAnswer(id: string, value: string, { required }: { required: boolean }) {
        template.settings.fieldAnswers.set(
            id,
            RecordTextAnswer.create({
                settings: RecordSettings.create({ id, type: RecordType.Text, required }),
                value,
            }),
        );
    }

    async function patchTemplates(arr: Body) {
        const request = Request.buildJson(
            'PATCH',
            '/organization/document-templates',
            organization.getApiHost(),
            arr,
        );
        request.headers.authorization = 'Bearer ' + accessToken;
        const response = await testServer.test(endpoint, request);

        // New certificates are built in the background
        await QueueHandler.awaitAll();
        return response.body[0] as DocumentTemplatePrivate;
    }

    async function createTemplate() {
        const arr: Body = new PatchableArray();
        arr.addPut(template.getPrivateStructure());
        return await patchTemplates(arr);
    }

    async function publishTemplate(id: string) {
        const arr: Body = new PatchableArray();
        arr.addPatch(DocumentTemplatePrivate.patch({ id, status: DocumentStatus.Published }));
        await patchTemplates(arr);
    }

    /**
     * An organization without a company number got every new certificate as incomplete, without a warning. The
     * dashboard refuses to download incomplete certificates, so the drafts could not be checked.
     */
    test('An empty company number does not make the certificates of a new draft incomplete', async () => {
        // Up to 2025 the template cannot be saved without company number, see FiscalOrganiser.isCompanyNumberRequired
        template.year = 2026;
        setTemplateAnswer('organization.companyName', 'Scouts', { required: true });
        setTemplateAnswer('organization.companyNumber', '', { required: true });
        // Without a company number, Belcotax needs the full address of the organiser instead
        template.settings.fieldAnswers.set(
            'organization.companyAddress',
            RecordAddressAnswer.create({
                settings: RecordSettings.create({
                    id: 'organization.companyAddress',
                    type: RecordType.Address,
                }),
                address: Address.create({
                    street: 'Kerkstraat',
                    number: '1',
                    postalCode: '9000',
                    city: 'Gent',
                    country: Country.Belgium,
                }),
            }),
        );

        const created = await createTemplate();

        const documents = await Document.where({ templateId: created.id });
        expect(documents).toHaveLength(1);
        expect(documents[0].status).toBe(DocumentStatus.Draft);

        const html = await testServer.test(
            new GetDocumentHtml(),
            Request.get({
                path: `/documents/${documents[0].id}/html`,
                host: organization.getApiHost(),
                headers: { authorization: 'Bearer ' + accessToken },
            }),
        );
        expect(html.status).toBe(200);
        expect(html.body.toString()).toContain(member.details.firstName);
    });

    /**
     * Only the creation of a certificate checked the template-wide answers, so publishing completed it anyway.
     */
    test('An empty required template answer keeps the certificates incomplete after publishing', async () => {
        setTemplateAnswer('organization.companyName', '', { required: true });
        setTemplateAnswer('organization.companyNumber', '0123456749', { required: true });

        const created = await createTemplate();

        const [document] = await Document.where({ templateId: created.id });
        expect(document.status).toBe(DocumentStatus.MissingData);

        await publishTemplate(created.id);

        const documents = await Document.where({ templateId: created.id });
        expect(documents.map((d) => d.id)).toEqual([document.id]);
        expect(documents[0].status).toBe(DocumentStatus.MissingData);
    });
});
