import {
    Address,
    DocumentStatus,
    FiscalOrganiserField,
    GroupSettings,
    MemberDetails,
    NationalRegisterNumberOptOut,
    Parent,
    PropertyFilter,
    RecordCategory,
    RecordChoice,
    RecordAddressAnswer,
    RecordChooseOneAnswer,
    RecordSettings,
    RecordTextAnswer,
    RecordType,
    TranslatedString,
} from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { DocumentTemplateFactory } from '../factories/DocumentTemplateFactory.js';
import { getTaxDependentDebtors, splitPrice } from './DocumentTemplate.js';
import { Group } from './Group.js';
import { Member } from './Member.js';
import { Registration } from './Registration.js';

describe('Model.DocumentTemplate', () => {
    it('clones linked default answers and retains built-in answers not listed in the template', async () => {
        const group = new Group();
        group.id = 'group';
        group.organizationId = 'organization';
        group.settings = GroupSettings.create({ name: TranslatedString.create('Camp') });
        const member = new Member();
        member.details = MemberDetails.create({ firstName: 'Jane', lastName: 'Doe' });
        const registration = Object.assign(new Registration(), {
            member,
            group,
            groupId: group.id,
        });
        const template = await new DocumentTemplateFactory({ groups: [group] }).createWithoutSave();
        const requiredUnknown = RecordSettings.create({
            id: 'unknown',
            type: RecordType.Text,
            required: true,
        });
        template.privateSettings.templateDefinition.documentFieldCategories.push(
            RecordCategory.create({ records: [requiredUnknown] }),
        );

        const fieldAnswers = await template.buildAnswers(registration, {
            balance: { items: [], payments: [], balanceItemPayments: [] },
        });

        expect(fieldAnswers.get('member.firstName')?.objectValue).toBe('Jane');
        expect(fieldAnswers.get('renamedValue')?.objectValue).toBe('Jane');
        expect(fieldAnswers.get('renamedValue')).not.toBe(fieldAnswers.get('member.firstName'));
        expect(fieldAnswers.get('renamedValue')?.settings.id).toBe('renamedValue');
        expect(fieldAnswers.get('member.firstName')?.settings.id).toBe('member.firstName');
        expect(fieldAnswers.get('registration.priceOriginal')?.objectValue).toBe(0);
        expect(fieldAnswers.get('unknown')?.isEmpty).toBe(true);
        expect(template.areAnswersComplete(fieldAnswers)).toBe(false);
    });

    // Same shape as the certifier of the fiscal template, which is only asked for some types of certification
    it('only checks the template fields that the template shows for its own answers', async () => {
        const group = new Group();
        group.id = 'group';
        group.organizationId = 'organization';
        group.settings = GroupSettings.create({ name: TranslatedString.create('Camp') });
        const member = new Member();
        member.details = MemberDetails.create({ firstName: 'Jane', lastName: 'Doe' });
        const registration = Object.assign(new Registration(), {
            member,
            group,
            groupId: group.id,
        });
        const template = await new DocumentTemplateFactory({ groups: [group] }).createWithoutSave();
        const type = RecordSettings.create({
            id: 'certification.type',
            type: RecordType.ChooseOne,
            required: true,
        });
        template.privateSettings.templateDefinition.fieldCategories.push(
            RecordCategory.create({ records: [type] }),
            RecordCategory.create({
                records: [
                    RecordSettings.create({
                        id: 'certification.name',
                        type: RecordType.Text,
                        required: true,
                    }),
                ],
                filter: new PropertyFilter(
                    { fieldAnswers: { 'certification.type': { $in: ['authorities'] } } },
                    null,
                ),
            }),
        );
        const isCompleteFor = async (certificationType: string) => {
            template.settings.fieldAnswers.set(
                type.id,
                RecordChooseOneAnswer.create({
                    settings: type,
                    selectedChoice: RecordChoice.create({ id: certificationType }),
                }),
            );
            const fieldAnswers = await template.buildAnswers(registration, {
                balance: { items: [], payments: [], balanceItemPayments: [] },
            });
            return template.areAnswersComplete(fieldAnswers);
        };

        expect(await isCompleteFor('exception')).toBe(true);
        expect(await isCompleteFor('authorities')).toBe(false);
    });

    /**
     * Belcotax zone 2.032: without a company number, the address, postal code, city and country of the organiser
     * are required.
     */
    describe('the address of a fiscal organiser without company number', () => {
        const companyNumber = (value: string) =>
            RecordTextAnswer.create({
                settings: RecordSettings.create({
                    id: FiscalOrganiserField.CompanyNumber,
                    type: RecordType.Text,
                }),
                value,
            });
        const address = (address: Partial<Address> | null) =>
            RecordAddressAnswer.create({
                settings: RecordSettings.create({
                    id: FiscalOrganiserField.CompanyAddress,
                    type: RecordType.Address,
                }),
                address: address
                    ? Address.create({
                          street: 'Demostraat',
                          number: '12',
                          postalCode: '9000',
                          city: 'Gent',
                          country: Country.Belgium,
                          ...address,
                      })
                    : null,
            });

        async function isComplete(
            type: string,
            answers: (RecordTextAnswer | RecordAddressAnswer)[],
        ) {
            const template = await new DocumentTemplateFactory({
                groups: [],
                type,
            }).createWithoutSave();
            template.privateSettings.templateDefinition.documentFieldCategories = [];
            return template.areAnswersComplete(new Map(answers.map((a) => [a.settings.id, a])));
        }

        it('is required in full', async () => {
            expect(await isComplete('fiscal', [companyNumber(''), address({})])).toBe(true);
            expect(await isComplete('fiscal', [companyNumber(''), address(null)])).toBe(false);
            expect(await isComplete('fiscal', [address({ street: ' ' })])).toBe(false);
            expect(await isComplete('fiscal', [address({ postalCode: '' })])).toBe(false);
            expect(await isComplete('fiscal', [address({ city: '' })])).toBe(false);
        });

        it('is not checked with a company number or for other types of documents', async () => {
            expect(
                await isComplete('fiscal', [companyNumber('0123456749'), address({ city: '' })]),
            ).toBe(true);
            expect(await isComplete('participation', [address({ city: '' })])).toBe(true);
        });
    });

    it('PublishedAt should be set if status is published and publishedAt is null', async () => {
        const documentTemplate = await new DocumentTemplateFactory({
            status: DocumentStatus.Published,
            groups: [],
        }).create();

        expect(documentTemplate.publishedAt).not.toBeNull();
    });

    it('PublishedAt should not change if status is published and publishedAt is already set', async () => {
        const documentTemplate = await new DocumentTemplateFactory({
            status: DocumentStatus.Published,
            publishedAt: new Date(2025, 5, 1),
            groups: [],
        }).create();

        expect(documentTemplate.publishedAt?.getTime()).toBe(new Date(2025, 5, 1).getTime());
    });

    it('PublishedAt should be set to null if status is draft', async () => {
        const documentTemplate = await new DocumentTemplateFactory({
            status: DocumentStatus.Draft,
            publishedAt: new Date(2025, 5, 1),
            groups: [],
        }).create();

        expect(documentTemplate.publishedAt).toBeNull();
    });

    // should probably never happen
    it('PublishedAt should be not change if status is not draft or published', async () => {
        const documentTemplate1 = await new DocumentTemplateFactory({
            status: DocumentStatus.Deleted,
            publishedAt: new Date(2025, 5, 1),
            groups: [],
        }).create();

        const documentTemplate2 = await new DocumentTemplateFactory({
            status: DocumentStatus.Deleted,
            publishedAt: null,
            groups: [],
        }).create();

        const documentTemplate3 = await new DocumentTemplateFactory({
            status: DocumentStatus.MissingData,
            publishedAt: new Date(2025, 5, 1),
            groups: [],
        }).create();

        const documentTemplate4 = await new DocumentTemplateFactory({
            status: DocumentStatus.MissingData,
            publishedAt: null,
            groups: [],
        }).create();

        expect(documentTemplate1.publishedAt?.getTime()).toBe(new Date(2025, 5, 1).getTime());
        expect(documentTemplate2.publishedAt).toBeNull();
        expect(documentTemplate3.publishedAt?.getTime()).toBe(new Date(2025, 5, 1).getTime());
        expect(documentTemplate4.publishedAt).toBeNull();
    });
});

describe('Model.getTaxDependentDebtors', () => {
    function parent({
        name,
        isMemberTaxDependent,
        nationalRegisterNumber,
    }: {
        name: string;
        isMemberTaxDependent?: boolean | null;
        nationalRegisterNumber?: string | typeof NationalRegisterNumberOptOut | null;
    }) {
        return Parent.create({
            firstName: name,
            lastName: 'Doe',
            isMemberTaxDependent: isMemberTaxDependent ?? null,
            nationalRegisterNumber: nationalRegisterNumber ?? null,
        });
    }

    test('falls back to the old debtor logic when nobody has the member tax dependent', () => {
        const parents = [parent({ name: 'Linda', nationalRegisterNumber: '93042012345' })];

        expect(getTaxDependentDebtors(parents)).toEqual([]);
    });

    test('picks the parent that has the member tax dependent', () => {
        const linda = parent({
            name: 'Linda',
            isMemberTaxDependent: true,
            nationalRegisterNumber: '93042012345',
        });
        const john = parent({ name: 'John', nationalRegisterNumber: '93042017297' });

        expect(getTaxDependentDebtors([john, linda])).toEqual([
            { debtor: linda, missingData: false },
        ]);
    });

    // The certificate has to carry the name the family chose, even though it cannot be completed
    test('keeps a tax dependent parent that opted out, instead of falling back to another parent', () => {
        const linda = parent({
            name: 'Linda',
            isMemberTaxDependent: true,
            nationalRegisterNumber: NationalRegisterNumberOptOut,
        });
        const john = parent({ name: 'John', nationalRegisterNumber: '93042017297' });

        expect(getTaxDependentDebtors([linda, john])).toEqual([
            { debtor: linda, missingData: true },
        ]);
    });

    test('reports missing data when the tax dependent parent has no number yet', () => {
        const linda = parent({ name: 'Linda', isMemberTaxDependent: true });

        expect(getTaxDependentDebtors([linda])).toEqual([{ debtor: linda, missingData: true }]);
    });

    test('with co-parenting, both parents become a debtor in the order of the parents', () => {
        const linda = parent({
            name: 'Linda',
            isMemberTaxDependent: true,
            nationalRegisterNumber: '93042012345',
        });
        const john = parent({
            name: 'John',
            isMemberTaxDependent: true,
            nationalRegisterNumber: '93042017297',
        });

        expect(getTaxDependentDebtors([linda, john])).toEqual([
            { debtor: linda, missingData: false },
            { debtor: john, missingData: false },
        ]);
    });

    test('with co-parenting, missing data is tracked per parent', () => {
        const linda = parent({
            name: 'Linda',
            isMemberTaxDependent: true,
            nationalRegisterNumber: NationalRegisterNumberOptOut,
        });
        const john = parent({
            name: 'John',
            isMemberTaxDependent: true,
            nationalRegisterNumber: '93042017297',
        });

        expect(getTaxDependentDebtors([linda, john])).toEqual([
            { debtor: linda, missingData: true },
            { debtor: john, missingData: false },
        ]);
    });
});

describe('Model.splitPrice', () => {
    test('splits an even amount in equal halves', () => {
        expect(splitPrice(1000000, 2, 0)).toBe(500000);
        expect(splitPrice(1000000, 2, 1)).toBe(500000);
    });

    test('gives the remaining cent to the first document', () => {
        expect(splitPrice(1234500, 2, 0)).toBe(617300);
        expect(splitPrice(1234500, 2, 1)).toBe(617200);
    });

    test('never splits below a whole cent', () => {
        expect(splitPrice(1234567, 2, 0)).toBe(617367);
        expect(splitPrice(1234567, 2, 1)).toBe(617200);
    });

    test('halves of a negative amount add up to the total', () => {
        expect(splitPrice(-500, 2, 0) + splitPrice(-500, 2, 1)).toBe(-500);
    });
});
