import logoUrl from '@stamhoofd/assets/images/logo/logo-small.png?url';
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { ObjectData } from '@stamhoofd/common-encoding';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { Customer, DocumentStatus, DocumentTemplatePrivate, EmailPreview, EmailRecipientFilter, EmailRecipientSubfilter, EmailStatus, File, Group, GroupPrice, GroupSettings, GroupType, Image, MemberDetails, MemberResponsibility, MembersBlob, MemberWithRegistrationsBlob, mergeFilters, OrderData, OrderStatus, Organization, OrganizationMetaData, OrganizationRegistrationPeriod, OrganizationTag, PaymentMethod, Permissions, Platform, PlatformConfig, PrivateOrder, ReceivableBalanceType, RegistrationPeriod, RegistrationPeriodBase, RegistrationPeriodList, RegistrationsBlob, Resolution, TranslatedString, UserPermissions, UserWithMembers, Version, WebshopMetaData, WebshopPreview } from '@stamhoofd/structures';
import { createResponsibleMembersSubfilter } from '@stamhoofd/structures/email/createResponsibleMembersSubfilter.js';
import { EmailRecipientFilterType } from '@stamhoofd/structures/email/EmailRecipientFilterType.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { describe, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { computed, defineComponent, h, provide } from 'vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import TestAppWithModalStackComponent from '../../tests/helpers/TestAppWithModalStackComponent.vue';
import type { UIFilterPillData } from '../filters/UIFilterPillData';
import EmailRecipientsDefinitionItems from './components/EmailRecipientsDefinitionItems.vue';
import type { EmailRecipientSelection } from './emailRecipientPills';
import { getStoredFilterPills } from './emailRecipientPills';
import { useEmailRecipientSelections } from './hooks/useEmailRecipientPills';

const period = RegistrationPeriod.create({ startDate: new Date(Date.UTC(2025, 8, 1, 12)), endDate: new Date(Date.UTC(2026, 7, 31, 12)) });
const previousPeriod = RegistrationPeriod.create({ startDate: new Date(Date.UTC(2024, 8, 1, 12)), endDate: new Date(Date.UTC(2025, 7, 31, 12)) });
const leaderPrice = GroupPrice.create({ name: new TranslatedString('Leiding') });
const kapoenen = Group.create({ periodId: period.id, settings: GroupSettings.create({ name: new TranslatedString('Kapoenen'), prices: [GroupPrice.create({ name: new TranslatedString('Standaard') }), leaderPrice] }) });
const welpen = Group.create({ periodId: period.id, settings: GroupSettings.create({ name: new TranslatedString('Welpen') }) });
const jonggivers = Group.create({ periodId: period.id, settings: GroupSettings.create({ name: new TranslatedString('Jonggivers') }) });
const webshop = WebshopPreview.create({ meta: WebshopMetaData.create({ name: TranslatedString.create('Spaghettiavond') }) });
const groepsleiding = MemberResponsibility.create({ name: 'Groepsleiding', organizationBased: true });
const penningmeester = MemberResponsibility.create({ name: 'Penningmeester', organizationBased: true });
const gouwGent = OrganizationTag.create({ name: 'Gouw Gent' });
const gouwLimburg = OrganizationTag.create({ name: 'Gouw Limburg' });

const organization = Organization.create({
    name: 'Scouts Gent',
    period: OrganizationRegistrationPeriod.create({ period, groups: [kapoenen, welpen, jonggivers] }),
    webshops: [webshop],
});
// The periods the organization loaded before
organization.periods = RegistrationPeriodList.create({ periods: [period, previousPeriod] });
kapoenen.organizationId = organization.id;
welpen.organizationId = organization.id;
jonggivers.organizationId = organization.id;

const platform = Platform.create({
    period,
    config: PlatformConfig.create({
        responsibilities: [groepsleiding, penningmeester],
        tags: [gouwGent, gouwLimburg],
    }),
});

type Selection = { title: string; description?: string; pills: string[] };
type StoredFilter = { type: EmailRecipientFilterType; filter?: StamhoofdFilter | null; search?: string | null; subfilter?: StamhoofdFilter | null };
type RequestOptions = { path: string; query?: { filter: StamhoofdFilter } };
type Options = { inOrganization?: boolean; responses?: Record<string, unknown>; handleRequest?: (request: RequestOptions) => unknown };

function getPillText(pill: UIFilterPillData): string {
    const name = pill.namePrefix ? `${pill.namePrefix} › ${pill.name}` : pill.name;
    const conditions = pill.conditions?.map(condition => [condition.name, condition.operator, condition.value].filter(Boolean).join(' ')).join(` ${pill.connector} `);
    // Like UIFilterPill: a read-only filter group only shows en/of between its conditions
    const parts = pill.conditions ? [name ? pill.operator : undefined, name, conditions] : [name, pill.operator, pill.value];
    return parts.filter(Boolean).join(' ').replace(/\u00A0/g, ' ');
}

function describeSelection({ summary, pills }: EmailRecipientSelection): Selection {
    return { title: summary.title, description: summary.description, pills: pills.map(getPillText) };
}

/**
 * A session that answers requests with the given results (or a promise of them) per path, and with no results for other paths.
 */
function createSession({ inOrganization = true, responses = {}, handleRequest }: Options = {}) {
    TestUtils.setEnvironment('userMode', inOrganization ? 'organization' : 'platform');
    const context = new SessionContext(inOrganization ? organization : null, platform);
    context.user = UserWithMembers.create({
        email: 'admin@example.com',
        permissions: UserPermissions.create({ globalPermissions: Permissions.create({ level: PermissionLevel.Full }) }),
    });
    const empty: Record<string, unknown> = { '/members': MembersBlob.create({}), '/registrations': RegistrationsBlob.create({}) };
    const request = vi.fn(async (options: RequestOptions) => ({ data: { results: await Promise.resolve(handleRequest?.(options) ?? responses[options.path] ?? empty[options.path] ?? []) } }));
    const server = { request } as unknown as SessionContext['authenticatedServer'];
    vi.spyOn(context, 'authenticatedServer', 'get').mockReturnValue(server);
    vi.spyOn(context, 'getAuthenticatedServerForOrganization').mockReturnValue(server);
    return { request, global: { provide: { $context: context, stamhoofd_app: inOrganization ? 'dashboard' : 'admin' } } };
}

function createEmail(filters: EmailRecipientSubfilter[], data: Partial<EmailPreview> = {}): EmailPreview {
    return EmailPreview.create({ organizationId: organization.id, recipientFilter: EmailRecipientFilter.create({ filters }), ...data });
}

function renderSelections(filters: EmailRecipientSubfilter[], options: Options = {}, organizationId = options.inOrganization === false ? null : organization.id) {
    let result: ReturnType<typeof useEmailRecipientSelections> | null = null;
    const { request, global } = createSession(options);
    render(defineComponent({
        setup() {
            result = useEmailRecipientSelections(() => createEmail(filters, { organizationId }));
            return () => null;
        },
    }), { global });
    const { selections, loading } = result!;
    return { request, loading, selections: computed(() => selections.value.map(describeSelection)) };
}

/**
 * Reads the stored recipient filters of an email like the email overview does.
 */
function readSelections(filters: StoredFilter[], options?: Options): Selection[] {
    return renderSelections(filters.map(filter => EmailRecipientSubfilter.create(filter)), options).selections.value;
}

function readSelection(filter: StoredFilter, options?: Options): Selection {
    const selections = readSelections([filter], options);
    expect(selections).toHaveLength(1);
    return selections[0];
}

// The filters below are the ones the tables and the email composer create. Each one names the code that creates it.

describe('members (MembersTableView + MemberActionBuilder.openMail)', () => {
    const type = EmailRecipientFilterType.Members;

    // MembersTableView.getRequiredFilter
    const organizationMembers: StamhoofdFilter = { registrations: { $elemMatch: { organizationId: organization.id, periodId: period.id, group: { type: GroupType.Membership } } } };
    const periodMembers: StamhoofdFilter = { registrations: { $elemMatch: { periodId: period.id } } };
    const groupMembers: StamhoofdFilter = [{ registrations: { $elemMatch: { groupId: kapoenen.id } } }];
    const categoryMembers: StamhoofdFilter = [{ registrations: { $elemMatch: { groupId: { $in: [kapoenen.id, welpen.id, jonggivers.id] } } } }];

    test.each([
        [EmailRecipientFilterType.Members, 'leden'],
        [EmailRecipientFilterType.MemberParents, 'ouders'],
        [EmailRecipientFilterType.MemberUnverified, 'niet-geverifieerde adressen'],
    ])('%s says who gets the email, in what they were selected in', (type, recipients) => {
        const capitalized = recipients[0].toUpperCase() + recipients.slice(1);
        expect(readSelection({ type })).toEqual({ title: `Alle ${recipients}`, pills: [] });
        expect(readSelection({ type, filter: {} })).toEqual({ title: `Alle ${recipients}`, pills: [] });
        expect(readSelection({ type, filter: mergeFilters([null, organizationMembers]) })).toEqual({ title: 'Werkjaar 2025 - 2026', description: `Alle ${recipients}`, pills: [] });
        expect(readSelection({ type, filter: mergeFilters([null, groupMembers]) })).toEqual({ title: 'Kapoenen', description: capitalized, pills: [] });
    });

    test('shows the period of the members table of the platform', () => {
        expect(readSelection({ type, filter: periodMembers }, { inOrganization: false })).toEqual({ title: 'Werkjaar 2025 - 2026', description: 'Alle leden', pills: [] });
    });

    test('names two groups of a category and counts the others', () => {
        expect(readSelection({ type, filter: mergeFilters([null, categoryMembers]) })).toEqual({ title: 'Kapoenen, Welpen +1', description: 'Leden', pills: [] });
    });

    test('counts the groups and periods that do not exist anymore after the others', () => {
        expect(readSelection({ type, filter: [{ registrations: { $elemMatch: { groupId: 'deleted-group' } } }] }).title).toBe('Onbekende groep');
        expect(readSelection({ type, filter: [{ registrations: { $elemMatch: { groupId: { $in: [kapoenen.id, 'deleted-group', 'other-deleted-group'] } } } }] }).title).toBe('Kapoenen, 2 onbekende groepen');
        expect(readSelection({ type, filter: { registrations: { $elemMatch: { periodId: 'deleted-period' } } } }).title).toBe('Onbekend werkjaar');
    });

    test('shows the periods a group of another organization requires a membership in (useRequiredRegistrationsFilter)', () => {
        const filter = mergeFilters([null, [
            { registrations: { $elemMatch: { groupId: kapoenen.id } } },
            { registrations: { $elemMatch: { organizationId: organization.id, periodId: { $in: [previousPeriod.id, period.id] }, group: { type: GroupType.Membership } } } },
        ]]);
        expect(readSelection({ type, filter })).toEqual({ title: 'Kapoenen', description: 'Leden', pills: ['2024 - 2025, 2025 - 2026'] });
    });

    test('shows the filters the administrator chose as pills', () => {
        const filter = mergeFilters([{ $and: [{ lastName: { $contains: 'peeters' } }, { firstName: { $contains: 'jan' } }] }, groupMembers]);
        expect(readSelection({ type, filter })).toEqual({ title: 'Kapoenen', description: 'Leden', pills: ['Achternaam bevat peeters', 'Voornaam bevat jan'] });
    });

    test('does not say “all members” when a filter leaves some of them out', () => {
        const filter = mergeFilters([{ $or: [{ lastName: { $contains: 'peeters' } }, { firstName: { $contains: 'jan' } }] }, organizationMembers]);
        expect(readSelection({ type, filter })).toEqual({ title: 'Werkjaar 2025 - 2026', description: 'Leden', pills: ['Achternaam bevat peeters of Voornaam bevat jan'] });
    });

    test('reads a filter on the current registration with the period of the table, also when that is not the current period', () => {
        const currentRegistration = (periodId: string): StamhoofdFilter => ({ registrations: { $elemMatch: { $and: [{ groupId: { $: '$rel', name: 'Akabe', value: 'old-group', type: GroupType.Membership } }, { periodId }] } } });
        const tableOfPeriod = (periodId: string): StamhoofdFilter => ({ registrations: { $elemMatch: { organizationId: organization.id, periodId, group: { type: GroupType.Membership } } } });
        const pills = ['Heeft huidige inschrijving Inschrijvingsgroep is Akabe'];

        for (const [periodId, name] of [[period.id, '2025 - 2026'], [previousPeriod.id, '2024 - 2025']]) {
            const filter = mergeFilters([currentRegistration(periodId), tableOfPeriod(periodId)]);
            expect(readSelection({ type, filter })).toEqual({ title: `Werkjaar ${name}`, description: 'Leden', pills });
        }
        // The table of a group does not store its period
        const groupTable: StamhoofdFilter = [{ registrations: { $elemMatch: { groupId: 'old-group' } } }];
        expect(readSelection({ type, filter: mergeFilters([currentRegistration(previousPeriod.id), groupTable]) }).pills).toEqual(pills);
    });

    test('shows the search query', () => {
        expect(readSelection({ type, filter: mergeFilters([null, groupMembers]), search: ' jan ' }).pills).toEqual(['“jan”']);
        expect(readSelection({ type, filter: null, search: 'jan' })).toEqual({ title: 'Leden', pills: ['“jan”'] });
        expect(readSelection({ type, filter: null, search: '' })).toEqual({ title: 'Alle leden', pills: [] });
    });

    describe('the options of the composer, which stores the filter again for each kind of recipient', () => {
        const tableFilter = mergeFilters([{ firstName: { $contains: 'jan' } }, groupMembers]);
        const adults: StamhoofdFilter = { age: { $gt: 17 } };
        const minors: StamhoofdFilter = { age: { $lt: 18 } };

        test('shows the filter once', () => {
            expect(readSelections([
                { type: EmailRecipientFilterType.Members, filter: tableFilter, search: 'gent' },
                { type: EmailRecipientFilterType.MemberParents, filter: tableFilter, search: 'gent' },
            ])).toEqual([{ title: 'Kapoenen', description: 'Leden en ouders', pills: ['“gent”', 'Voornaam bevat jan'] }]);
        });

        test('shows the adults and minors as a part of who gets the email', () => {
            expect(readSelections([
                { type: EmailRecipientFilterType.Members, filter: mergeFilters([tableFilter, adults]) },
                { type: EmailRecipientFilterType.MemberParents, filter: mergeFilters([tableFilter, minors]) },
                { type: EmailRecipientFilterType.MemberUnverified, filter: mergeFilters([tableFilter, minors]) },
            ])).toEqual([{ title: 'Kapoenen', description: 'Volwassen leden, ouders van minderjarige leden en niet-geverifieerde adressen van minderjarige leden', pills: ['Voornaam bevat jan'] }]);
        });

        test('combines the option with the same filter on age of the administrator', () => {
            const minorsTable = mergeFilters([minors, groupMembers]);
            expect(readSelections([
                { type: EmailRecipientFilterType.Members, filter: minorsTable },
                { type: EmailRecipientFilterType.MemberParents, filter: mergeFilters([minorsTable, minors]) },
            ])).toEqual([{ title: 'Kapoenen', description: 'Minderjarige leden en ouders van minderjarige leden', pills: [] }]);
        });

        test('keeps a filter on the other age of the administrator', () => {
            const { description, pills } = readSelection({ type, filter: mergeFilters([mergeFilters([minors, groupMembers]), adults]) });
            expect(description).toBe('Leden');
            expect(pills).toHaveLength(2);
        });

        test('shows recipients with other filters apart', () => {
            expect(readSelections([
                { type: EmailRecipientFilterType.Members, filter: groupMembers },
                { type: EmailRecipientFilterType.MemberParents, filter: categoryMembers },
            ])).toEqual([
                { title: 'Kapoenen', description: 'Leden', pills: [] },
                { title: 'Kapoenen, Welpen +1', description: 'Ouders', pills: [] },
            ]);
        });
    });

    describe('selected rows (useTableSelection.buildSelectionObject)', () => {
        const tableFilter = mergeFilters([null, groupMembers]);
        const members = ['Jan', 'An', 'Els'].map(firstName => MemberWithRegistrationsBlob.create({ details: MemberDetails.create({ firstName, lastName: 'Peeters' }) }));
        const responses = { '/members': MembersBlob.create({ members }) };

        test('names the selected members instead of the group they were selected in', async () => {
            const { loading, request, selections } = renderSelections([EmailRecipientSubfilter.create({ type, filter: mergeFilters([{ id: { $in: members.map(member => member.id) } }, tableFilter]) })], { responses });
            expect(selections.value).toHaveLength(1);
            await vi.waitFor(() => expect(selections.value).toEqual([{ title: 'Jan Peeters, An Peeters +1', description: 'Leden', pills: [] }]));
            await vi.waitFor(() => expect(loading.value).toBe(false));
            expect(request).toHaveBeenCalledTimes(1);
        });

        test('counts the selected members that do not exist anymore', async () => {
            const { selections } = renderSelections([EmailRecipientSubfilter.create({ type, filter: { id: { $in: [members[0].id, 'deleted-member'] } } })], { responses: { '/members': MembersBlob.create({ members: members.slice(0, 1) }) } });
            await vi.waitFor(() => expect(selections.value[0].title).toBe('Jan Peeters, onbekend lid'));
        });

        test('counts every member that is not named', async () => {
            const ids = [...members.map(member => member.id).slice(0, 2), 'a', 'b', 'c'];
            const { selections } = renderSelections([EmailRecipientSubfilter.create({ type, filter: { id: { $in: ids } } })], { responses: { '/members': MembersBlob.create({ members: members.slice(0, 2) }) } });
            await vi.waitFor(() => expect(selections.value[0].title).toBe('Jan Peeters, An Peeters +3'));
        });

        test('looks up the members in their group, for an administrator who can only read that group, and then the others', async () => {
            const [inGroup, movedMember] = members;
            const handleRequest = vi.fn(({ query }: RequestOptions) => MembersBlob.create({ members: JSON.stringify(query!.filter).includes(kapoenen.id) ? [inGroup] : [movedMember] }));
            const { selections } = renderSelections([EmailRecipientSubfilter.create({ type, filter: mergeFilters([{ id: { $in: [inGroup.id, movedMember.id] } }, tableFilter]) })], { handleRequest });
            await vi.waitFor(() => expect(selections.value[0].title).toBe('Jan Peeters, An Peeters'));
            expect(handleRequest.mock.calls.map(([{ query }]) => query!.filter)).toEqual([
                { $and: [{ id: { $in: [inGroup.id, movedMember.id] } }, { registrations: { $elemMatch: { groupId: { $in: [kapoenen.id] } } } }] },
                { id: { $in: [movedMember.id] } },
            ]);
        });

        test('keeps the names it found when the other members cannot be read', async () => {
            const handleRequest = ({ query }: RequestOptions) => JSON.stringify(query!.filter).includes(kapoenen.id) ? MembersBlob.create({ members: members.slice(0, 1) }) : Promise.reject(new Error('No access'));
            const { loading, selections } = renderSelections([EmailRecipientSubfilter.create({ type, filter: mergeFilters([{ id: { $in: [members[0].id, 'other'] } }, tableFilter]) })], { handleRequest });
            await vi.waitFor(() => expect(selections.value[0].title).toBe('Jan Peeters, onbekend lid'));
            await vi.waitFor(() => expect(loading.value).toBe(false));
        });

        test('counts the members when none of them can be read', () => {
            expect(readSelection({ type, filter: mergeFilters([{ id: { $in: ['a', 'b', 'c'] } }, tableFilter]) })).toEqual({ title: 'Kapoenen', description: 'Leden', pills: ['3 leden geselecteerd'] });
            expect(readSelection({ type, filter: { id: { $in: ['a'] } } }).pills).toEqual(['één lid geselecteerd']);
        });

        test('shows how many members are left out of select all', () => {
            expect(readSelection({ type, filter: mergeFilters([tableFilter, { $not: { id: { $in: ['a', 'b'] } } }]) })).toEqual({ title: 'Kapoenen', description: 'Leden', pills: ['2 leden uitgezonderd'] });
        });

        test('counts a selection of more than 1,000 members, which is stored in parts, without loading their names', () => {
            const ids = (start: number, amount: number) => Array.from({ length: amount }, (_, index) => `member-${start + index}`);
            const selection: StamhoofdFilter = { $or: [{ id: { $in: ids(0, 1000) } }, { id: { $in: ids(1000, 250) } }] };
            const { request, selections } = renderSelections([EmailRecipientSubfilter.create({ type, filter: mergeFilters([selection, tableFilter]) })]);
            expect(selections.value[0].pills).toEqual(['1.250 leden geselecteerd']);
            expect(request).not.toHaveBeenCalled();
            expect(readSelection({ type, filter: mergeFilters([tableFilter, { $not: selection }]) }).pills).toEqual(['1.250 leden uitgezonderd']);
        });

        test('shows an empty selection when no selected member matches the search', () => {
            expect(readSelection({ type, filter: mergeFilters([{ id: { $in: [] } }, tableFilter]), search: 'jan' }).pills).toEqual(['0 leden geselecteerd', '“jan”']);
        });
    });

    describe('members with a responsibility in the organizations of the organizations table (OrganizationsTableView.openMail)', () => {
        test('shows the responsibilities as who gets the email', () => {
            const filter: StamhoofdFilter = { responsibilities: { $elemMatch: { responsibilityId: { $in: [groepsleiding.id, penningmeester.id] }, endDate: null } } };
            expect(readSelection({ type, filter }, { inOrganization: false })).toEqual({ title: 'Groepsleiding, Penningmeester van groepen', pills: [] });
        });

        test('shows the filter on the organizations', () => {
            const organizationFilter = mergeFilters([{ name: { $contains: 'gent' } }, { tags: { $eq: gouwGent.id } }]);
            const { filter, search } = createResponsibleMembersSubfilter({ responsibilityIds: [groepsleiding.id], filter: organizationFilter, search: 'scouts' });
            expect(readSelection({ type, filter, search }, { inOrganization: false })).toEqual({ title: 'Gouw Gent', description: 'Groepsleiding van groepen', pills: ['“scouts”', 'Naam bevat gent'] });
        });

        test('shows a search for an email address', () => {
            const { filter, search } = createResponsibleMembersSubfilter({ responsibilityIds: [groepsleiding.id], filter: null, search: 'info@scouts.be' });
            expect(readSelection({ type, filter, search }, { inOrganization: false }).pills).toEqual(['“info@scouts.be”']);
        });

        test('does not show another filter with the same name as a search', () => {
            const organization: StamhoofdFilter = { $or: [{ name: { $contains: 'gent' } }, { uri: 'antwerpen' }] };
            const filter: StamhoofdFilter = { responsibilities: { $elemMatch: { responsibilityId: { $in: [groepsleiding.id] }, endDate: null, organization } } };
            expect(readSelection({ type, filter }, { inOrganization: false }).pills).not.toContain('“gent”');
        });

        test('shows an email that was stored with the search on the members', () => {
            const filter: StamhoofdFilter = { responsibilities: { $elemMatch: { responsibilityId: { $in: [groepsleiding.id] }, endDate: null, organization: { tags: { $eq: gouwGent.id } } } } };
            expect(readSelection({ type, filter, search: 'scouts' }, { inOrganization: false })).toEqual({ title: 'Gouw Gent', description: 'Groepsleiding van groepen', pills: ['“scouts”'] });
        });
    });

    test('shows a filter on responsibilities in the members table as a pill', () => {
        const responsibility: StamhoofdFilter = { responsibilities: { $elemMatch: { responsibilityId: { $in: [groepsleiding.id] }, endDate: null } } };
        const pills = [expect.stringContaining('Groepsleiding')];
        expect(readSelections([
            { type, filter: mergeFilters([responsibility, groupMembers]) },
            { type: EmailRecipientFilterType.MemberParents, filter: mergeFilters([responsibility, groupMembers]) },
        ], { inOrganization: false })).toEqual([{ title: 'Onbekende groep', description: 'Leden en ouders', pills }]);
        expect(readSelection({ type: EmailRecipientFilterType.MemberParents, filter: responsibility }, { inOrganization: false })).toEqual({ title: 'Ouders', pills });
    });

    test('leaves a filter of the administrator that looks like a condition of a table to the filters of the table', () => {
        // Historische functie: without an end date it also matches responsibilities that ended
        const historic: StamhoofdFilter = { responsibilities: { $elemMatch: { responsibilityId: { $in: [groepsleiding.id] } } } };
        const { title, pills } = readSelection({ type, filter: historic }, { inOrganization: false });
        expect(title).toBe('Leden');
        expect(pills).toEqual([expect.stringMatching(/^Heeft .*Groepsleiding$/)]);

        // Conditions that name no group, period or responsibility are never dropped
        expect(readSelection({ type, filter: { responsibilities: { $elemMatch: { endDate: null } } } }).pills).toHaveLength(1);
        expect(readSelection({ type, filter: { registrations: { $elemMatch: { organizationId: organization.id, group: { type: GroupType.Membership } } } } }).pills).toHaveLength(1);
    });

    test('shows other conditions for a custom filter of the table that no filter reads', () => {
        // The members that got an email (EmailOverview)
        const gotEmail: StamhoofdFilter = { emails: { $elemMatch: { id: 'email-id' } } };
        expect(readSelection({ type, filter: gotEmail })).toEqual({ title: 'Leden', pills: ['Andere voorwaarden'] });
        expect(readSelection({ type, filter: mergeFilters([{ firstName: { $contains: 'jan' } }, gotEmail]) }).pills).toEqual(['Voornaam bevat jan', 'Andere voorwaarden']);
    });
});

describe('registrations (RegistrationsTableView + RegistrationActionBuilder.openMail)', () => {
    const type = EmailRecipientFilterType.RegistrationMembers;

    // RegistrationsTableView.getRequiredFilter
    const notDeleted = { deactivatedAt: null, group: { $elemMatch: { deletedAt: null } } };
    const organizationRegistrations: StamhoofdFilter = { organizationId: organization.id, periodId: period.id, ...notDeleted };
    const groupRegistrations: StamhoofdFilter = [{ groupId: kapoenen.id, deactivatedAt: null }];
    const categoryRegistrations: StamhoofdFilter = [{ groupId: { $in: [kapoenen.id, welpen.id] }, ...notDeleted }];

    test.each([
        [EmailRecipientFilterType.RegistrationMembers, 'Leden'],
        [EmailRecipientFilterType.RegistrationParents, 'Ouders'],
        [EmailRecipientFilterType.RegistrationUnverified, 'Niet-geverifieerde adressen'],
    ])('%s says who gets the email, like the members table', (type, recipients) => {
        expect(readSelection({ type, filter: mergeFilters([null, groupRegistrations]) })).toEqual({ title: 'Kapoenen', description: recipients, pills: [] });
    });

    test('shows the period of the table of an organization or the platform', () => {
        expect(readSelection({ type, filter: organizationRegistrations })).toEqual({ title: 'Werkjaar 2025 - 2026', description: 'Alle leden', pills: [] });
        expect(readSelection({ type, filter: { periodId: period.id, ...notDeleted } }, { inOrganization: false })).toEqual({ title: 'Werkjaar 2025 - 2026', description: 'Alle leden', pills: [] });
        expect(readSelection({ type, filter: { ...notDeleted } })).toEqual({ title: 'Alle leden', pills: [] });
    });

    test('shows the filters of one group, such as its prices, for the table of that group', () => {
        const priceFilter: StamhoofdFilter = { groupPrice: { id: { $in: [leaderPrice.id] } } };
        expect(readSelection({ type, filter: mergeFilters([priceFilter, groupRegistrations]) })).toEqual({ title: 'Kapoenen', description: 'Leden', pills: ['Tarief is Leiding'] });
        // The prices of a group are not known in the table of a category
        expect(readSelection({ type, filter: mergeFilters([priceFilter, categoryRegistrations]) })).toEqual({ title: 'Kapoenen, Welpen', description: 'Leden', pills: ['Andere voorwaarden'] });
    });

    test('shows the periods a group of another organization requires a membership in (useRequiredRegistrationsFilter)', () => {
        const filter = mergeFilters([null, [
            { groupId: kapoenen.id, deactivatedAt: null },
            { member: { registrations: { $elemMatch: { organizationId: organization.id, periodId: { $in: [period.id] }, group: { type: GroupType.Membership } } } } },
        ]]);
        expect(readSelection({ type, filter })).toEqual({ title: 'Kapoenen', description: 'Leden', pills: ['Lid › 2025 - 2026'] });
    });

    test('shows the filters on the member of a registration like the filters of the members table', () => {
        const tableFilter = mergeFilters([{ member: { $elemMatch: { firstName: { $contains: 'jan' } } } }, groupRegistrations]);
        expect(readSelection({ type, filter: tableFilter, search: 'peeters' })).toEqual({ title: 'Kapoenen', description: 'Leden', pills: ['“peeters”', 'Voornaam bevat jan'] });
        expect(readSelection({ type, filter: mergeFilters([{ id: { $in: ['a', 'b'] } }, tableFilter]) }).pills).toEqual(['2 leden geselecteerd', 'Voornaam bevat jan']);
    });

    test('shows the adults and minors options of the composer', () => {
        expect(readSelections([
            { type: EmailRecipientFilterType.RegistrationMembers, filter: mergeFilters([groupRegistrations, { member: { $elemMatch: { age: { $gt: 17 } } } }]) },
            { type: EmailRecipientFilterType.RegistrationParents, filter: mergeFilters([groupRegistrations, { member: { $elemMatch: { age: { $lt: 18 } } } }]) },
        ])).toEqual([{ title: 'Kapoenen', description: 'Volwassen leden en ouders van minderjarige leden', pills: [] }]);
    });
});

describe('orders (WebshopOrdersView + OrderActionBuilder.openMail)', () => {
    const type = EmailRecipientFilterType.Orders;
    // OrderRequiredFilterHelper.getDefault
    const webshopOrders: StamhoofdFilter = { webshopId: webshop.id, status: { $neq: OrderStatus.Deleted } };

    test('shows the webshop', () => {
        expect(readSelection({ type, filter: webshopOrders })).toEqual({ title: 'Spaghettiavond', description: 'Bestellers', pills: [] });
        expect(readSelection({ type, filter: { webshopId: 'deleted-webshop', status: { $neq: OrderStatus.Deleted } } }).title).toBe('Onbekende webshop');
    });

    test('shows the filters the administrator chose and the search query', () => {
        const filter = mergeFilters([{ status: { $in: [OrderStatus.Created, OrderStatus.Prepared] } }, webshopOrders]);
        expect(readSelection({ type, filter, search: 'jan' })).toEqual({ title: 'Spaghettiavond', description: 'Bestellers', pills: ['“jan”', 'Status is Nieuw, Verwerkt'] });
    });

    test('[Regression] shows the articles that the orders were filtered on', () => {
        const filter = mergeFilters([{ items: { $elemMatch: { product: { id: { $: '$rel', name: 'Toegang', value: 'product' } } } } }, webshopOrders]);
        expect(readSelection({ type, filter }).pills).toEqual(['Artikel is Toegang']);
    });

    test('names the customers of the selected orders, with the webshop', async () => {
        const orders = [['Jan', 'Peeters'], ['An', 'Claes']].map(([firstName, lastName], index) => PrivateOrder.create({ id: `order-${index}`, number: index + 1, webshopId: webshop.id, payment: null, data: OrderData.create({ customer: Customer.create({ firstName, lastName }) }) }));
        const read = (selected: PrivateOrder[]) => renderSelections([EmailRecipientSubfilter.create({ type, filter: mergeFilters([{ id: { $in: selected.map(order => order.id) } }, webshopOrders]) })], { responses: { '/webshop/orders': selected } }).selections;

        const several = read(orders);
        await vi.waitFor(() => expect(several.value).toEqual([{ title: 'Jan Peeters, An Claes', description: 'Bestellers van Spaghettiavond', pills: [] }]));
        const one = read(orders.slice(0, 1));
        await vi.waitFor(() => expect(one.value).toEqual([{ title: 'Jan Peeters', description: 'Besteller van Spaghettiavond', pills: [] }]));
    });

    test('counts the selected orders for an administrator who cannot read them', () => {
        expect(readSelection({ type, filter: mergeFilters([{ id: { $in: ['a'] } }, webshopOrders]) })).toEqual({ title: 'Spaghettiavond', description: 'Bestellers', pills: ['één bestelling geselecteerd'] });
    });
});

describe('an email of another organization, such as in the admin app', () => {
    const otherOrganization = Organization.create({ name: 'Andere vereniging' });

    test('does not say that its webshops, documents and orders do not exist', () => {
        const filters = [
            EmailRecipientSubfilter.create({ type: EmailRecipientFilterType.Orders, filter: { $and: [{ id: { $in: ['a', 'b'] } }, { webshopId: 'their-webshop' }] } }),
            EmailRecipientSubfilter.create({ type: EmailRecipientFilterType.Documents, filter: { templateId: 'their-template' } }),
        ];
        const { request, selections } = renderSelections(filters, { inOrganization: false }, otherOrganization.id);
        expect(selections.value).toEqual([
            { title: 'Webshop', description: 'Bestellers', pills: ['2 bestellingen geselecteerd'] },
            { title: 'Document', description: 'Leden met dit document', pills: [] },
        ]);
        expect(request).not.toHaveBeenCalled();
    });
});

describe('discount codes (DiscountCodeActionBuilder.openMail)', () => {
    test('shows the webshop and the selection', () => {
        const type = EmailRecipientFilterType.WebshopDiscountCodes;
        expect(readSelection({ type, filter: mergeFilters([null, { webshopId: webshop.id }]) })).toEqual({ title: 'Spaghettiavond', description: 'Ontvangers van kortingscodes', pills: [] });
        expect(readSelection({ type, filter: mergeFilters([{ id: { $in: ['a', 'b'] } }, { webshopId: webshop.id }]) }).pills).toEqual(['2 kortingscodes geselecteerd']);
    });
});

describe('documents (DocumentsView + DocumentActionBuilder.openMail)', () => {
    const type = EmailRecipientFilterType.Documents;
    const template = DocumentTemplatePrivate.create({ year: 2026 });
    template.settings.name = 'Fiscaal attest';
    // DocumentsView: the required filter and its default filter
    const templateDocuments: StamhoofdFilter = { templateId: template.id };
    const notDeleted: StamhoofdFilter = { status: { $in: Object.values(DocumentStatus).filter(status => status !== DocumentStatus.Deleted) } };

    test('shows the document, which loads when it is needed', async () => {
        const { selections } = renderSelections([EmailRecipientSubfilter.create({ type, filter: templateDocuments })], { responses: { '/organization/document-templates': [template] } });
        await vi.waitFor(() => expect(selections.value).toEqual([{ title: 'Fiscaal attest', description: 'Leden met dit document', pills: [] }]));
    });

    test('shows the filter on the status and the selection', () => {
        const { pills } = readSelection({ type, filter: mergeFilters([{ id: { $in: ['a', 'b'] } }, mergeFilters([notDeleted, templateDocuments])]) });
        expect(pills).toEqual(['2 documenten geselecteerd', expect.stringMatching(/^Status is /)]);
    });
});

describe('payments (PaymentsTableView + PaymentActionBuilder.openMail)', () => {
    // PaymentsTableView.getRequiredFilter
    const transfers: StamhoofdFilter = { method: { $in: [PaymentMethod.Transfer] } };
    // PaymentActionBuilder.openMail
    const paidByOrganization: StamhoofdFilter = { $or: [{ payingOrganizationId: { $neq: null } }, { balanceItemPayments: { $elemMatch: { balanceItem: { payingOrganizationId: { $neq: null } } } } }] };
    const notPaidByOrganization: StamhoofdFilter = { $and: [{ payingOrganizationId: { $eq: null } }, { balanceItemPayments: { $elemMatch: { balanceItem: { payingOrganizationId: { $eq: null } } } } }] };

    test('shows the payment methods of the table and the selection', () => {
        const type = EmailRecipientFilterType.Payment;
        expect(readSelection({ type, filter: null })).toEqual({ title: 'Betalers', pills: [] });
        expect(readSelection({ type, filter: mergeFilters([{ id: { $in: ['a', 'b'] } }, transfers]) })).toEqual({ title: 'Betalers', pills: ['2 betalingen geselecteerd', 'Betaalmethode is Overschrijving'] });
    });

    test('shows the filter once for payers and organizations', () => {
        expect(readSelections([
            { type: EmailRecipientFilterType.Payment, filter: mergeFilters([transfers, notPaidByOrganization]) },
            { type: EmailRecipientFilterType.PaymentOrganization, filter: mergeFilters([transfers, paidByOrganization]), subfilter: { responsibilityId: { $in: [penningmeester.id] } } },
        ])).toEqual([{ title: 'Betalers en Penningmeester van groepen met een betaling', pills: ['Betaalmethode is Overschrijving'] }]);
    });
});

describe('outstanding balances (ReceivableBalancesTableView.openMail + balance-emails cron)', () => {
    const type = EmailRecipientFilterType.ReceivableBalances;
    // ReceivableBalancesTableView: the default filter and getRequiredFilter
    const defaultFilter: StamhoofdFilter = { $or: [{ $not: { amountOpen: { $eq: 0 } } }, { $not: { amountPending: { $eq: 0 } } }, { $not: { nextDueAt: { $eq: null } } }] };
    const withOrganizations: StamhoofdFilter = { objectType: { $in: [ReceivableBalanceType.member, ReceivableBalanceType.userWithoutMembers, ReceivableBalanceType.organization] } };
    const contacts: StamhoofdFilter = { meta: { responsibilityIds: { $in: [penningmeester.id] } } };

    test('shows the filter once for members and organizations', () => {
        const tableFilter = mergeFilters([defaultFilter, withOrganizations]);
        expect(readSelections([
            { type, filter: mergeFilters([tableFilter, { objectType: { $neq: ReceivableBalanceType.organization } }]) },
            { type, filter: mergeFilters([tableFilter, { objectType: ReceivableBalanceType.organization }]), subfilter: contacts },
        ])).toEqual([{
            title: 'Leden met een openstaand bedrag en Penningmeester van groepen met een openstaand bedrag',
            pills: ['Type is Groep, Lid, Account', 'Openstaand bedrag ≠ € 0 of Bedrag in verwerking ≠ € 0 of Volgende aanpassingsdatum is niet leeg'],
        }]);
    });

    test('shows the type of a table of one type and the selection', () => {
        const filter = mergeFilters([{ id: { $in: ['a'] } }, { objectType: ReceivableBalanceType.member }]);
        expect(readSelection({ type, filter: mergeFilters([filter, { objectType: { $neq: ReceivableBalanceType.organization } }]) }).pills).toEqual(['één openstaand bedrag geselecteerd', 'Type is Lid']);
    });

    test('describes the automatic emails instead of showing their technical conditions (balance-emails.ts)', () => {
        const cronFilter = (objectType: ReceivableBalanceType, filter: StamhoofdFilter): StamhoofdFilter => ({
            $and: [
                { amountOpen: { $gt: 0 }, objectType },
                { $or: [{ lastReminderEmail: null }, { lastReminderEmail: { $lt: new Date(0) } }] },
                filter,
            ],
        });
        const increased: StamhoofdFilter = { $or: [{ reminderAmountIncreased: true }, { reminderEmailCount: 0 }] };
        const reminder: StamhoofdFilter = { $and: [{ reminderEmailCount: { $gt: 0 } }, { reminderEmailCount: { $lt: 3 } }] };

        for (const [filter, title] of [[increased, 'Nieuw openstaand bedrag'], [reminder, 'Herinnering openstaand bedrag']] as const) {
            expect(readSelection({ type, filter: cronFilter(ReceivableBalanceType.user, filter) })).toEqual({ title, description: 'Automatisch verstuurd naar leden met een openstaand bedrag', pills: [] });
            // organizationContactsFilter of the balance notification settings
            expect(readSelection({ type, filter: cronFilter(ReceivableBalanceType.organization, filter), subfilter: contacts })).toEqual({ title, description: 'Automatisch verstuurd naar Penningmeester van groepen met een openstaand bedrag', pills: [] });
        }
    });
});

describe('organizations (OrganizationsTableView.openMail)', () => {
    const type = EmailRecipientFilterType.Organizations;
    const options = { inOrganization: false };

    test('shows the tag of the organizations table', () => {
        expect(readSelection({ type, filter: { tags: { $eq: gouwGent.id } } }, options)).toEqual({ title: 'Gouw Gent', description: 'Beheerders van verenigingen', pills: [] });
        expect(readSelection({ type, filter: { tags: { $in: [gouwGent.id, gouwLimburg.id] } } }, options).title).toBe('Gouw Gent, Gouw Limburg');
        expect(readSelection({ type, filter: { tags: { $eq: 'deleted-tag' } } }, options).title).toBe('Onbekende tag');
    });

    test('shows which administrators get the email', () => {
        const filter = mergeFilters([{ name: { $contains: 'gent' } }, { tags: { $eq: gouwGent.id } }]);
        const finance: StamhoofdFilter = { permissions: { $or: [{ level: PermissionLevel.Full }, { accessRights: { $elemMatch: AccessRight.OrganizationFinanceDirector } }] } };
        expect(readSelection({ type, filter, subfilter: { permissions: { level: PermissionLevel.Full } } }, options)).toEqual({ title: 'Gouw Gent', description: 'Hoofdbeheerders van groepen', pills: ['Naam bevat gent'] });
        expect(readSelection({ type, filter, subfilter: finance }, options).description).toBe('Beheerders met toegang tot de volledige boekhouding van groepen');
        // Administrators that are selected in a way that is not known here
        expect(readSelection({ type, filter, subfilter: { email: { $contains: 'gent' } } }, options).description).toBe('Contactpersonen van groepen');
    });

    describe('selected rows', () => {
        const [zwaluwen, meeuwen, spechten] = ['De Zwaluwen', 'De Meeuwen', 'De Spechten'].map(name => Organization.create({ name }));
        const subfilter: StamhoofdFilter = { permissions: { level: PermissionLevel.Full } };
        const select = (ids: string[]): StamhoofdFilter => ({ id: { $in: ids } });
        const respondWith = (...organizations: Organization[]) => ({ ...options, responses: { '/admin/organizations': organizations } });

        test('names the selected organization, with the search it was found with', async () => {
            const { loading, request, selections } = renderSelections([EmailRecipientSubfilter.create({ type, filter: select([zwaluwen.id]), subfilter, search: 'zwaluwen' })], respondWith(zwaluwen));
            await vi.waitFor(() => expect(selections.value).toEqual([{ title: 'De Zwaluwen', description: 'Hoofdbeheerders van groepen', pills: ['“zwaluwen”'] }]));
            await vi.waitFor(() => expect(loading.value).toBe(false));
            expect(request).toHaveBeenCalledTimes(1);
        });

        test('names two organizations and counts the others, instead of the tag they were selected in', async () => {
            const filter = mergeFilters([select([zwaluwen.id, meeuwen.id, spechten.id]), { tags: { $eq: gouwGent.id } }]);
            const { selections } = renderSelections([EmailRecipientSubfilter.create({ type, filter, subfilter })], respondWith(zwaluwen, meeuwen, spechten));
            await vi.waitFor(() => expect(selections.value).toEqual([{ title: 'De Zwaluwen, De Meeuwen +1', description: 'Hoofdbeheerders van groepen', pills: [] }]));
        });

        test('names the organizations when the email goes to the members with a responsibility there', async () => {
            const { filter, search } = createResponsibleMembersSubfilter({ responsibilityIds: [groepsleiding.id], filter: select([zwaluwen.id]), search: null });
            const { selections } = renderSelections([EmailRecipientSubfilter.create({ type: EmailRecipientFilterType.Members, filter, search })], respondWith(zwaluwen));
            await vi.waitFor(() => expect(selections.value).toEqual([{ title: 'De Zwaluwen', description: 'Groepsleiding van groepen', pills: [] }]));
        });

        test('counts the selected organizations that do not exist anymore', async () => {
            const { selections } = renderSelections([EmailRecipientSubfilter.create({ type, filter: select([zwaluwen.id, 'deleted-organization']), subfilter })], respondWith(zwaluwen));
            await vi.waitFor(() => expect(selections.value[0].title).toMatch(/^De Zwaluwen, onbekende /));
        });

        test('counts the organizations when none of them can be read', async () => {
            const handleRequest = () => Promise.reject(new Error('No access'));
            const { loading, request, selections } = renderSelections([EmailRecipientSubfilter.create({ type, filter: select(['a', 'b']), subfilter })], { ...options, handleRequest });
            // Reading the selections starts the request
            expect(selections.value).toHaveLength(1);
            await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
            await vi.waitFor(() => expect(loading.value).toBe(false));
            expect(selections.value).toEqual([{ title: 'Hoofdbeheerders van groepen', pills: [expect.stringMatching(/^2 .* geselecteerd$/)] }]);
        });
    });
});

describe('filters that cannot be read', () => {
    test.each(Object.values(EmailRecipientFilterType))('%s never throws on a filter in an unknown format', (type) => {
        const unreadable: unknown[] = ['text', 12, true, [], [[]], { $and: 'text' }, { $and: [null, 4] }, { $or: {} }, { $not: null }, { id: null }, { id: { $in: 'a' } }, { id: { $in: [1, 2] } }, { registrations: null }, { registrations: { $elemMatch: null } }, { responsibilities: { $elemMatch: { organization: 5 } } }, { objectType: { $in: ['unknown'] } }, { balanceItemPayments: { $elemMatch: null } }, { tags: {} }, { webshopId: 4 }, { unknown: { deeply: { nested: [{ value: new Date(0) }] } } }];
        for (const filter of unreadable) {
            for (const subfilter of [null, filter]) {
                const stored = EmailRecipientSubfilter.create({ type });
                stored.filter = filter as StamhoofdFilter;
                stored.subfilter = subfilter as StamhoofdFilter;
                expect(() => renderSelections([stored]).selections.value).not.toThrow();
            }
        }
    });

    test('shows other conditions once for everything that is not readable', () => {
        const filter: StamhoofdFilter = { $and: [{ unknownKey: 1 }, { otherKey: { $gt: 2 } }, { firstName: { $contains: 'jan' } }] };
        expect(readSelection({ type: EmailRecipientFilterType.Members, filter }).pills).toEqual(['Voornaam bevat jan', 'Andere voorwaarden']);
    });

    test('shows other conditions when the filters of the table are not known', () => {
        expect(getStoredFilterPills({ age: { $lt: 12 } }, null).map(getPillText)).toEqual(['Andere voorwaarden']);
        expect(getStoredFilterPills(null, null)).toEqual([]);
        expect(getStoredFilterPills({}, null)).toEqual([]);
    });

    test('shows other conditions when reading the filter fails', () => {
        const failingBuilder = {
            name: 'Failing',
            fromFilter() {
                throw new Error('Unreadable');
            },
            create() {
                throw new Error('Unreadable');
            },
        };
        expect(getStoredFilterPills({ age: { $lt: 12 } }, failingBuilder).map(getPillText)).toEqual(['Andere voorwaarden']);
    });

    test('reads a type of recipient that is added later', () => {
        const stored = EmailRecipientSubfilter.create({ filter: { age: { $lt: 12 } }, search: 'jan' });
        stored.type = 'FutureType' as EmailRecipientFilterType;
        expect(renderSelections([stored]).selections.value).toEqual([{ title: 'Andere ontvangers', pills: ['“jan”', 'Andere voorwaarden'] }]);
    });

    test('reads a recipient filter stored by a version without subfilters', () => {
        const stored = EmailRecipientSubfilter.decode(new ObjectData({ type: 'Members', filter: { registrations: { $elemMatch: { groupId: kapoenen.id } } }, search: null }, { version: 345 }));
        expect(stored.subfilter).toBeNull();
        const current = EmailRecipientSubfilter.decode(new ObjectData(stored.encode({ version: Version }), { version: Version }));
        for (const subfilter of [stored, current]) {
            expect(renderSelections([subfilter]).selections.value).toEqual([{ title: 'Kapoenen', description: 'Leden', pills: [] }]);
        }
    });
});

describe('EmailRecipientsDefinitionItems', () => {
    const inGroups = (...groups: Group[]): StamhoofdFilter => [{ registrations: { $elemMatch: { groupId: { $in: groups.map(group => group.id) } } } }];
    const toMembers = (filter: StamhoofdFilter, search: string | null = null) => EmailRecipientSubfilter.create({ type: EmailRecipientFilterType.Members, filter, search });

    function renderItems(email: EmailPreview, options: Options = {}) {
        const onOpen = vi.fn();
        const { request, global } = createSession(options);
        const root = new ComponentWithProperties(defineComponent({
            setup() {
                // Instead of the session of the test app
                for (const [key, value] of Object.entries(global.provide)) {
                    provide(key, value);
                }
                return () => h(STDefinitionList, () => h(EmailRecipientsDefinitionItems, { email, onOpen }));
            },
        }), {});
        const screen = render(TestAppWithModalStackComponent, {
            props: { root },
            global: { config: { globalProperties: { $t, $isMobile: false, STAMHOOFD } as any }, directives: { tooltip: {} } },
        });
        return { screen, onOpen, request };
    }

    function getMenuItems() {
        return [...document.querySelectorAll('[data-testid="context-menu-item-title"]')].map(title => title.textContent!.trim());
    }

    test('loads a group of another period when it is needed, without showing it as unknown first', async () => {
        const oldPeriod = RegistrationPeriod.create({ startDate: new Date(Date.UTC(2023, 8, 1, 12)), endDate: new Date(Date.UTC(2024, 7, 31, 12)) });
        const oldGroup = Group.create({ periodId: oldPeriod.id, organizationId: organization.id, settings: GroupSettings.create({ name: new TranslatedString('Akabe'), period: RegistrationPeriodBase.create(oldPeriod) }) });
        let respond!: (groups: Group[]) => void;
        const response = new Promise<Group[]>((resolve) => {
            respond = resolve;
        });
        const { screen, request } = renderItems(createEmail([toMembers(inGroups(oldGroup))]), { responses: { '/groups': response } });
        await vi.waitFor(() => expect(screen.container.querySelector('.st-skeleton')).not.toBeNull());
        expect(screen.container.textContent).not.toContain('nbekende groep');

        respond([oldGroup]);
        await expect.element(screen.getByTestId('email-recipients')).toHaveTextContent('Akabe (2023 - 2024)');
        expect(request).toHaveBeenCalledTimes(1);
    });

    test('opens the recipients of a sent email with a click on the names, and lists all names with the button next to it', async () => {
        const { screen, onOpen } = renderItems(createEmail([toMembers(inGroups(kapoenen, welpen, jonggivers))], { status: EmailStatus.Sent, sendAsEmail: true, emailRecipientsCount: 24 }));
        const row = screen.getByTestId('email-recipients');
        await expect.element(row).toHaveTextContent('24 ontvangers');
        await row.getByText('Kapoenen, Welpen +1').click();
        expect(onOpen).toHaveBeenCalledTimes(1);

        await row.getByRole('button', { name: 'Toon alle 3' }).click();
        await vi.waitFor(() => expect(getMenuItems()).toEqual(['Kapoenen', 'Welpen', 'Jonggivers']));
        expect(onOpen).toHaveBeenCalledTimes(1);
    });

    test('lists all values of a pill in a menu, without opening the recipients', async () => {
        const statuses = [OrderStatus.Created, OrderStatus.Prepared, OrderStatus.Collect, OrderStatus.Completed];
        const filter = mergeFilters([{ status: { $in: statuses } }, { webshopId: webshop.id }]);
        const { screen, onOpen } = renderItems(createEmail([EmailRecipientSubfilter.create({ type: EmailRecipientFilterType.Orders, filter })], { status: EmailStatus.Sent, sendAsEmail: true, emailRecipientsCount: 24 }));
        await screen.getByTestId('email-recipients').getByRole('button', { name: /Nieuw, Verwerkt \+2/ }).click();
        await vi.waitFor(() => expect(getMenuItems()).toHaveLength(4));
        expect(getMenuItems().slice(0, 2)).toEqual(['Nieuw', 'Verwerkt']);
        expect(onOpen).not.toHaveBeenCalled();
    });

    test('shows the logo of a selected organization, or its initials without a logo', async () => {
        // A bundled image, so it loads in the browser
        const file = new File({ id: 'logo', server: location.origin, path: logoUrl.replace(/^\//, ''), size: 1000 });
        const logo = Image.create({ source: file, resolutions: [new Resolution({ file, width: 250, height: 250 })] });
        const withLogo = Organization.create({ name: 'De Zwaluwen', meta: OrganizationMetaData.create({ squareLogo: logo }) });
        const withoutLogo = Organization.create({ name: 'De Meeuwen' });
        const email = createEmail([EmailRecipientSubfilter.create({ type: EmailRecipientFilterType.Organizations, filter: { id: { $in: [withLogo.id, withoutLogo.id] } } })], { organizationId: null });
        const { screen } = renderItems(email, { inOrganization: false, responses: { '/admin/organizations': [withLogo, withoutLogo] } });
        const row = screen.getByTestId('email-recipients');
        await expect.element(row).toHaveTextContent('De Zwaluwen, De Meeuwen');
        const thumbnails = [...row.element().querySelectorAll('.st-thumbnail')];
        expect(thumbnails).toHaveLength(2);
        expect(thumbnails[0].querySelector('img')?.src).toBe(logo.getPathForSize(20, 20));
        expect(thumbnails[1].querySelector('img')).toBeNull();
        expect(thumbnails[1].querySelector('.initials')?.getAttribute('data-initials')).toBe('DM');
    });

    test('lists the organizations that were left out of select all', async () => {
        const [zwaluwen, meeuwen] = ['De Zwaluwen', 'De Meeuwen'].map(name => Organization.create({ name }));
        const email = createEmail([EmailRecipientSubfilter.create({ type: EmailRecipientFilterType.Organizations, filter: { $not: { id: { $in: [zwaluwen.id, meeuwen.id] } } } })], { organizationId: null });
        const { screen } = renderItems(email, { inOrganization: false, responses: { '/admin/organizations': [zwaluwen, meeuwen] } });
        await screen.getByTestId('email-recipients').getByRole('button').click();
        await vi.waitFor(() => expect(getMenuItems()).toEqual(['De Zwaluwen', 'De Meeuwen']));
    });

    test('has no recipients to open for a draft', async () => {
        const { screen } = renderItems(createEmail([toMembers(inGroups(kapoenen), 'jan')], { status: EmailStatus.Draft, sendAsEmail: true, emailRecipientsCount: 1 }));
        const row = screen.getByTestId('email-recipients');
        await expect.element(row).toHaveTextContent('1 ontvanger');
        await expect.element(row).toHaveTextContent('“jan”');
        expect(row.element().querySelectorAll('button')).toHaveLength(0);
    });

    test('shows the total first when recipients were selected in several ways', async () => {
        const { screen, onOpen } = renderItems(createEmail([
            toMembers(inGroups(kapoenen)),
            EmailRecipientSubfilter.create({ type: EmailRecipientFilterType.Orders, filter: { webshopId: webshop.id } }),
        ], { status: EmailStatus.Sent, sendAsEmail: true, emailRecipientsCount: 1200 }));
        const selections = screen.getByTestId('email-recipient-selection');
        expect(selections.elements().map(element => element.textContent)).toEqual([expect.stringContaining('Kapoenen'), expect.stringContaining('Spaghettiavond')]);
        await screen.getByTestId('email-recipients').getByText('1.200 ontvangers').click();
        expect(onOpen).toHaveBeenCalledTimes(1);
    });
});
