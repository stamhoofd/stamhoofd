import type { DocumentTemplate } from '@stamhoofd/models';
import {
    Document,
    DocumentTemplateFactory,
    MemberFactory,
    OrganizationFactory,
} from '@stamhoofd/models';
import {
    Address,
    DocumentData,
    DocumentStatus,
    FiscalOrganiserField,
    MemberDetails,
    Parent,
    RecordAddressAnswer,
    RecordAnswer,
    RecordCategory,
    RecordDateAnswer,
    RecordPriceAnswer,
    RecordSettings,
    RecordTextAnswer,
    RecordType,
} from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';

import { recheckFiscalCertificates } from './1796142394-recheck-fiscal-certificates.js';

const address = Address.create({
    street: 'Kerkstraat',
    number: '1',
    postalCode: '9000',
    city: 'Gent',
    country: Country.Belgium,
});

type Value = string | Date | number | Address;

function toAnswers(values: Record<string, Value | null>): [string, RecordAnswer][] {
    return Object.entries(values).flatMap(([id, value]): [string, RecordAnswer][] => {
        if (value === null) {
            return [];
        }
        if (value instanceof Address) {
            const settings = RecordSettings.create({ id, type: RecordType.Address });
            return [[id, RecordAddressAnswer.create({ settings, address: value })]];
        }
        if (value instanceof Date) {
            const settings = RecordSettings.create({ id, type: RecordType.Date });
            return [[id, RecordDateAnswer.create({ settings, dateValue: value })]];
        }
        if (typeof value === 'number') {
            const settings = RecordSettings.create({ id, type: RecordType.Price });
            return [[id, RecordPriceAnswer.create({ settings, value })]];
        }
        const settings = RecordSettings.create({ id, type: RecordType.Text });
        return [[id, RecordTextAnswer.create({ settings, value })]];
    });
}

const certificate: Record<string, Value | null> = {
    'debtor.firstName': 'An',
    'debtor.lastName': 'Claes',
    'debtor.nationalRegisterNumber': '85.07.30-033.28',
    'debtor.address': address,
    'member.firstName': 'Noah',
    'member.lastName': 'Claes',
    'member.nationalRegisterNumber': '18.05.05-123.72',
    'member.birthDay': new Date(2018, 4, 5),
    'member.address': address,
    'registration.startDate': new Date(2026, 6, 1),
    'registration.endDate': new Date(2026, 6, 5),
    'registration.price': 75_0000,
};

// Belcotax needs the national register number of the debtor, or else a full address
const withoutDebtorNumber = {
    'debtor.nationalRegisterNumber': null,
    'debtor.address': null,
};

const updatedAt = new Date(2026, 10, 1, 12, 0, 0);

describe('Migration.recheck-fiscal-certificates', () => {
    async function createTemplate({
        year = 2026,
        updatesEnabled = true,
        deleted = false,
        isLocked = false,
    } = {}) {
        const organization = await new OrganizationFactory({}).create();
        const template = await new DocumentTemplateFactory({
            organizationId: organization.id,
            groups: [],
            type: 'fiscal',
            year,
            status: DocumentStatus.Published,
            updatesEnabled,
        }).createWithoutSave();
        template.privateSettings.templateDefinition.documentFieldCategories.push(
            RecordCategory.create({
                records: [
                    RecordSettings.create({
                        id: 'debtor.firstName',
                        required: true,
                        type: RecordType.Text,
                    }),
                    RecordSettings.create({
                        id: 'debtor.lastName',
                        required: true,
                        type: RecordType.Text,
                    }),
                    RecordSettings.create({
                        id: 'debtor.nationalRegisterNumber',
                        required: false,
                        type: RecordType.Text,
                    }),
                ],
            }),
        );
        template.settings.fieldAnswers = new Map(
            toAnswers({
                [FiscalOrganiserField.CompanyName]: 'Jeugdhuis De Kelder vzw',
                [FiscalOrganiserField.CompanyNumber]: '0123456749',
                [FiscalOrganiserField.CompanyAddress]: address,
            }),
        );
        if (deleted) {
            template.deletedAt = new Date();
        }
        await template.save();
        if (isLocked) {
            template.isLocked = true;
            await template.save({ forceSave: true });
        }
        return template;
    }

    /**
     * Stored as it was before the Belcotax checks: only the fields of the template decide the status
     */
    async function createDocument(
        template: DocumentTemplate,
        values: Record<string, Value | null> = {},
        {
            status = DocumentStatus.Published,
            isLocked = false,
            memberId = null,
        }: { status?: DocumentStatus; isLocked?: boolean; memberId?: string | null } = {},
    ) {
        const emptyAnswers = template.privateSettings.templateDefinition.documentFieldCategories
            .flatMap((c) => c.getAllRecords())
            .map((settings) => [settings.id, RecordAnswer.createDefaultAnswer(settings)] as const);

        const document = new Document();
        document.organizationId = template.organizationId;
        document.templateId = template.id;
        document.status = status;
        document.isLocked = isLocked;
        document.memberId = memberId;
        document.data = DocumentData.create({
            name: 'Fiscaal attest 2026',
            fieldAnswers: new Map([
                ...emptyAnswers,
                ...template.settings.fieldAnswers,
                ...toAnswers({ ...certificate, ...values }),
            ]),
        });
        await document.save({ forceSave: true });
        await Document.update().set('updatedAt', updatedAt).where('id', document.id).update();
        return document;
    }

    async function createMember(parent: Partial<Parent>) {
        return await new MemberFactory({
            details: MemberDetails.create({
                firstName: 'Mila',
                lastName: 'Janssens',
                parents: [
                    Parent.create({ firstName: 'Sofie', lastName: 'Janssens', address, ...parent }),
                ],
            }),
        }).create();
    }

    async function reload(document: Document) {
        return (await Document.getByID(document.id))!;
    }

    test('marks certificates Belcotax would refuse incomplete, without changing them', async () => {
        const template = await createTemplate();
        const complete = await createDocument(template);
        const refused = await createDocument(template, withoutDebtorNumber);

        await recheckFiscalCertificates();

        expect((await reload(complete)).status).toBe(DocumentStatus.Published);
        const reloaded = await reload(refused);
        expect(reloaded.status).toBe(DocumentStatus.MissingData);
        expect(reloaded.updatedAt).toEqual(updatedAt);
        expect(reloaded.data.encode({ version: 0 })).toEqual(refused.data.encode({ version: 0 }));

        // Running it again changes nothing
        await recheckFiscalCertificates();
        expect((await reload(refused)).status).toBe(DocumentStatus.MissingData);
        expect((await reload(refused)).updatedAt).toEqual(updatedAt);
    });

    test('an incomplete certificate that is complete now gets the status of its template', async () => {
        const template = await createTemplate();
        const document = await createDocument(template, {}, { status: DocumentStatus.MissingData });

        await recheckFiscalCertificates();

        expect((await reload(document)).status).toBe(DocumentStatus.Published);
    });

    test('a debtor the family chose needs a national register number, also on certificates stored before', async () => {
        const template = await createTemplate();
        const chosen = await createMember({ isMemberTaxDependent: true });
        const picked = await createMember({ isMemberTaxDependent: null });

        // Before, a certificate stored the field settings for this number, which do not require it
        const withoutNumber = { 'debtor.nationalRegisterNumber': null };
        const refused = await createDocument(template, withoutNumber, { memberId: chosen.id });
        const complete = await createDocument(template, withoutNumber, { memberId: picked.id });

        await recheckFiscalCertificates();

        const reloaded = await reload(refused);
        expect(reloaded.status).toBe(DocumentStatus.MissingData);
        expect(reloaded.updatedAt).toEqual(updatedAt);
        expect(reloaded.data.encode({ version: 0 })).toEqual(refused.data.encode({ version: 0 }));
        expect((await reload(complete)).status).toBe(DocumentStatus.Published);
    });

    test('also checks templates without automatic changes', async () => {
        const template = await createTemplate({ updatesEnabled: false });
        const document = await createDocument(template, withoutDebtorNumber);

        await recheckFiscalCertificates();

        expect((await reload(document)).status).toBe(DocumentStatus.MissingData);
    });

    test('leaves deleted and locked templates, locked and deleted certificates and earlier years alone', async () => {
        const deletedTemplate = await createTemplate({ deleted: true });
        const lockedTemplate = await createTemplate({ isLocked: true });
        const earlier = await createTemplate({ year: 2025 });
        const template = await createTemplate();
        const documents = [
            await createDocument(deletedTemplate, withoutDebtorNumber),
            await createDocument(lockedTemplate, withoutDebtorNumber),
            await createDocument(earlier, withoutDebtorNumber),
            await createDocument(template, withoutDebtorNumber, { isLocked: true }),
        ];
        const deleted = await createDocument(template, withoutDebtorNumber, {
            status: DocumentStatus.Deleted,
        });

        await recheckFiscalCertificates();

        for (const document of documents) {
            expect((await reload(document)).status).toBe(DocumentStatus.Published);
        }
        expect((await reload(deleted)).status).toBe(DocumentStatus.Deleted);
    });
});
