import { ObjectData } from '@stamhoofd/common-encoding';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { DocumentStatus, EmailRecipientFilter, EmailRecipientSubfilter, Group, GroupPrice, GroupSettings, GroupType, MemberResponsibility, mergeFilters, OrderStatus, Organization, OrganizationRegistrationPeriod, OrganizationTag, PaymentMethod, Permissions, Platform, PlatformConfig, ReceivableBalanceType, RegistrationPeriod, RegistrationPeriodList, TranslatedString, UserPermissions, UserWithMembers, Version, WebshopMetaData, WebshopPreview } from '@stamhoofd/structures';
import { EmailRecipientFilterType } from '@stamhoofd/structures/email/EmailRecipientFilterType.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { describe, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { defineComponent } from 'vue';
import type { UIFilterPillData } from '../filters/UIFilterPillData';
import { clearOrganizationPeriodsCache } from '../hooks/networking/useFetchOrganizationRegistrationPeriods';
import EmailRecipientPillsComponent from './components/EmailRecipientPills.vue';
import type { EmailRecipientPills } from './emailRecipientPills';
import { getEmailRecipientPills, getStoredFilterPills } from './emailRecipientPills';
import { useEmailRecipientPills, useRecipientFilterNames } from './hooks/useEmailRecipientPills';

const period = RegistrationPeriod.create({ startDate: new Date(Date.UTC(2025, 8, 1, 12)), endDate: new Date(Date.UTC(2026, 7, 31, 12)) });
const previousPeriod = RegistrationPeriod.create({ startDate: new Date(Date.UTC(2024, 8, 1, 12)), endDate: new Date(Date.UTC(2025, 7, 31, 12)) });
const leaderPrice = GroupPrice.create({ name: new TranslatedString('Leiding') });
const kapoenen = Group.create({ periodId: period.id, settings: GroupSettings.create({ name: new TranslatedString('Kapoenen'), prices: [GroupPrice.create({ name: new TranslatedString('Standaard') }), leaderPrice] }) });
const welpen = Group.create({ periodId: period.id, settings: GroupSettings.create({ name: new TranslatedString('Welpen') }) });
const jonggivers = Group.create({ periodId: period.id, settings: GroupSettings.create({ name: new TranslatedString('Jonggivers') }) });
const webshop = WebshopPreview.create({ meta: WebshopMetaData.create({ name: 'Spaghettiavond' }) });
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

type Recipient = { title: string; pills: string[]; contacts: string[] };

function getPillText(pill: UIFilterPillData): string {
    const name = pill.namePrefix ? `${pill.namePrefix} › ${pill.name}` : pill.name;
    const conditions = pill.conditions?.map(condition => [condition.name, condition.operator, condition.value].filter(Boolean).join(' ')).join(` ${pill.connector} `);
    // A relation or group pill shows its operator before its name
    // Like UIFilterPill: a read-only filter group only shows en/of between its conditions
    const parts = pill.conditions ? [name ? pill.operator : undefined, name, conditions] : [name, pill.operator, pill.value];
    return parts.filter(Boolean).join(' ').replace(/\u00A0/g, ' ');
}

function describeRecipient(recipient: EmailRecipientPills): Recipient {
    return {
        title: recipient.title,
        pills: recipient.pills.map(getPillText),
        contacts: recipient.contactPills.map(getPillText),
    };
}

function createContext({ inOrganization = true }: { inOrganization?: boolean } = {}) {
    TestUtils.setEnvironment('userMode', inOrganization ? 'organization' : 'platform');
    const context = new SessionContext(inOrganization ? organization : null, platform);
    context.user = UserWithMembers.create({
        email: 'admin@example.com',
        permissions: UserPermissions.create({ globalPermissions: Permissions.create({ level: PermissionLevel.Full }) }),
    });
    return context;
}

/**
 * Reads a stored recipient filter like the email overview does: with the filters of the table of its type.
 */
function readRecipient(data: { type: EmailRecipientFilterType; filter?: StamhoofdFilter | null; search?: string | null; subfilter?: StamhoofdFilter | null }, options: { inOrganization?: boolean } = {}): Recipient {
    const subfilter = EmailRecipientSubfilter.create(data);
    let recipient: EmailRecipientPills | null = null;
    render(defineComponent({
        setup() {
            recipient = useEmailRecipientPills(() => subfilter, () => options.inOrganization === false ? null : organization.id, useRecipientFilterNames()).value;
            return () => null;
        },
    }), {
        global: {
            provide: {
                $context: createContext(options),
                stamhoofd_app: options.inOrganization === false ? 'admin' : 'dashboard',
            },
        },
    });
    if (!recipient) {
        throw new Error('The recipient was not read');
    }
    return describeRecipient(recipient);
}

const periodName = '2025 - 2026';
// The tests run with the words of a platform: an organization is a “groep”
const organizations = 'Groepen';
const organizationPayments = 'Betalingen van groepen';

// The filters below are the ones the tables and the email composer create. Each one names the code that creates it.

describe('members (MembersTableView + MemberActionBuilder.openMail)', () => {
    const memberTypes = [
        { type: EmailRecipientFilterType.Members, title: 'Leden' },
        { type: EmailRecipientFilterType.MemberParents, title: 'Ouders van leden' },
        { type: EmailRecipientFilterType.MemberUnverified, title: 'Niet-geverifieerde adressen van leden' },
    ];

    // MembersTableView.getRequiredFilter
    const organizationMembers: StamhoofdFilter = { registrations: { $elemMatch: { organizationId: organization.id, periodId: period.id, group: { type: GroupType.Membership } } } };
    const periodMembers: StamhoofdFilter = { registrations: { $elemMatch: { periodId: period.id } } };
    const groupMembers: StamhoofdFilter = [{ registrations: { $elemMatch: { groupId: kapoenen.id } } }];
    const categoryMembers: StamhoofdFilter = [{ registrations: { $elemMatch: { groupId: { $in: [kapoenen.id, welpen.id, jonggivers.id] } } } }];

    test.each(memberTypes)('$type without a filter goes to everyone', ({ type, title }) => {
        expect(readRecipient({ type })).toEqual({ title, pills: ['Geen filter'], contacts: [] });
        expect(readRecipient({ type, filter: {} })).toEqual({ title, pills: ['Geen filter'], contacts: [] });
    });

    test.each(memberTypes)('$type shows the period of the members table of an organization', ({ type, title }) => {
        expect(readRecipient({ type, filter: mergeFilters([null, organizationMembers]) })).toEqual({ title, pills: [`Werkjaar is ${periodName}`], contacts: [] });
    });

    test('shows the period of the members table of the platform', () => {
        expect(readRecipient({ type: EmailRecipientFilterType.Members, filter: periodMembers }, { inOrganization: false }).pills).toEqual([`Werkjaar is ${periodName}`]);
    });

    test('shows the group of the members table of a group', () => {
        expect(readRecipient({ type: EmailRecipientFilterType.Members, filter: mergeFilters([null, groupMembers]) }).pills).toEqual(['Inschrijvingsgroep is Kapoenen']);
    });

    test('shows the groups of the members table of a category', () => {
        expect(readRecipient({ type: EmailRecipientFilterType.Members, filter: mergeFilters([null, categoryMembers]) }).pills).toEqual(['Inschrijvingsgroep is Kapoenen, Welpen, Jonggivers']);
    });

    test('counts the groups that are not known in this context after the known ones', () => {
        expect(readRecipient({ type: EmailRecipientFilterType.Members, filter: [{ registrations: { $elemMatch: { groupId: 'deleted-group' } } }] }).pills).toEqual(['Inschrijvingsgroep is één onbekende groep']);
        expect(readRecipient({ type: EmailRecipientFilterType.Members, filter: [{ registrations: { $elemMatch: { groupId: { $in: [kapoenen.id, 'deleted-group'] } } } }] }).pills).toEqual(['Inschrijvingsgroep is Kapoenen, één onbekende groep']);
        expect(readRecipient({ type: EmailRecipientFilterType.Members, filter: { registrations: { $elemMatch: { periodId: 'old-period' } } } }).pills).toEqual(['Werkjaar is één onbekend werkjaar']);
    });

    test('shows the periods a group of another organization requires a membership in (useRequiredRegistrationsFilter)', () => {
        const filter = mergeFilters([null, [
            { registrations: { $elemMatch: { groupId: 'event-group' } } },
            { registrations: { $elemMatch: { organizationId: organization.id, periodId: { $in: [previousPeriod.id, period.id] }, group: { type: GroupType.Membership } } } },
        ]]);
        expect(readRecipient({ type: EmailRecipientFilterType.Members, filter }).pills).toEqual(['Inschrijvingsgroep is één onbekende groep', `Werkjaar is 2024 - 2025, ${periodName}`]);
    });

    test('shows the filters the administrator chose next to the required filter', () => {
        const filter = mergeFilters([{ $and: [{ lastName: { $contains: 'peeters' } }, { firstName: { $contains: 'jan' } }] }, groupMembers]);
        expect(readRecipient({ type: EmailRecipientFilterType.Members, filter }).pills).toEqual(['Inschrijvingsgroep is Kapoenen', 'Achternaam bevat peeters', 'Voornaam bevat jan']);
    });

    test('shows a filter group the administrator made as one pill', () => {
        const filter = mergeFilters([{ $or: [{ lastName: { $contains: 'peeters' } }, { firstName: { $contains: 'jan' } }] }, organizationMembers]);
        expect(readRecipient({ type: EmailRecipientFilterType.Members, filter }).pills).toEqual([`Werkjaar is ${periodName}`, 'Achternaam bevat peeters of Voornaam bevat jan']);
    });

    test('reads a filter on the current registration with the period of the table, also when that is not the current period', () => {
        const currentRegistration = (periodId: string): StamhoofdFilter => ({ registrations: { $elemMatch: { $and: [{ groupId: { $: '$rel', name: 'Akabe', value: 'old-group', type: GroupType.Membership } }, { periodId }] } } });
        const tableOfPeriod = (periodId: string): StamhoofdFilter => ({ registrations: { $elemMatch: { organizationId: organization.id, periodId, group: { type: GroupType.Membership } } } });

        for (const [periodId, name] of [[period.id, periodName], [previousPeriod.id, '2024 - 2025']]) {
            const pills = readRecipient({ type: EmailRecipientFilterType.Members, filter: mergeFilters([currentRegistration(periodId), tableOfPeriod(periodId)]) }).pills;
            expect(pills).toEqual([`Werkjaar is ${name}`, 'Heeft huidige inschrijving Inschrijvingsgroep is Akabe']);
        }
    });

    test('reads a filter on the current registration of a group or category table of another period, which does not store its period', () => {
        const currentRegistration: StamhoofdFilter = { registrations: { $elemMatch: { $and: [{ groupId: { $: '$rel', name: 'Akabe', value: 'old-group', type: GroupType.Membership } }, { periodId: previousPeriod.id }] } } };
        const groupTable: StamhoofdFilter = [{ registrations: { $elemMatch: { groupId: 'old-group' } } }];
        const categoryTable: StamhoofdFilter = [{ registrations: { $elemMatch: { groupId: { $in: ['old-group', 'other-old-group'] } } } }];

        expect(readRecipient({ type: EmailRecipientFilterType.Members, filter: mergeFilters([currentRegistration, groupTable]) }).pills).toEqual(['Inschrijvingsgroep is één onbekende groep', 'Heeft huidige inschrijving Inschrijvingsgroep is Akabe']);
        expect(readRecipient({ type: EmailRecipientFilterType.Members, filter: mergeFilters([currentRegistration, categoryTable]) }).pills).toEqual(['Inschrijvingsgroep is 2 onbekende groepen', 'Heeft huidige inschrijving Inschrijvingsgroep is Akabe']);
    });

    test('shows the search query', () => {
        expect(readRecipient({ type: EmailRecipientFilterType.Members, filter: mergeFilters([null, groupMembers]), search: ' jan ' }).pills).toEqual(['Zoeken jan', 'Inschrijvingsgroep is Kapoenen']);
        expect(readRecipient({ type: EmailRecipientFilterType.Members, filter: null, search: '' }).pills).toEqual(['Geen filter']);
    });

    test('shows the adults and minors options of the composer', () => {
        const tableFilter = mergeFilters([null, groupMembers]);
        expect(readRecipient({ type: EmailRecipientFilterType.Members, filter: mergeFilters([tableFilter, { age: { $gt: 17 } }]) }).pills).toEqual(['Inschrijvingsgroep is Kapoenen', 'Volwassenen']);
        expect(readRecipient({ type: EmailRecipientFilterType.MemberParents, filter: mergeFilters([tableFilter, { age: { $lt: 18 } }]) }).pills).toEqual(['Inschrijvingsgroep is Kapoenen', 'Minderjarigen']);
        expect(readRecipient({ type: EmailRecipientFilterType.MemberUnverified, filter: mergeFilters([tableFilter, { age: { $lt: 18 } }]) }).pills).toEqual(['Inschrijvingsgroep is Kapoenen', 'Minderjarigen']);
    });

    test('keeps both the filter of the administrator and the option of the composer', () => {
        const tableFilter = mergeFilters([{ firstName: { $contains: 'jan' } }, organizationMembers]);
        expect(readRecipient({ type: EmailRecipientFilterType.Members, filter: mergeFilters([tableFilter, { age: { $gt: 17 } }]) }).pills).toEqual([`Werkjaar is ${periodName}`, 'Volwassenen', 'Voornaam bevat jan']);
    });

    describe('selected rows (useTableSelection.buildSelectionObject)', () => {
        const tableFilter = mergeFilters([null, groupMembers]);

        test('shows how many members are selected', () => {
            expect(readRecipient({ type: EmailRecipientFilterType.Members, filter: mergeFilters([{ id: { $in: ['a', 'b', 'c'] } }, tableFilter]) }).pills).toEqual(['Geselecteerd 3 leden', 'Inschrijvingsgroep is Kapoenen']);
            expect(readRecipient({ type: EmailRecipientFilterType.Members, filter: { id: { $in: ['a'] } } }).pills).toEqual(['Geselecteerd één lid']);
        });

        test('shows how many members are left out of select all', () => {
            expect(readRecipient({ type: EmailRecipientFilterType.Members, filter: mergeFilters([tableFilter, { $not: { id: { $in: ['a', 'b'] } } }]) }).pills).toEqual(['Inschrijvingsgroep is Kapoenen', 'Uitgezonderd 2 leden']);
        });

        test('adds up a selection of more than 1,000 members that is stored in parts', () => {
            const ids = (start: number, amount: number) => Array.from({ length: amount }, (_, index) => `member-${start + index}`);
            const selection: StamhoofdFilter = { $or: [{ id: { $in: ids(0, 1000) } }, { id: { $in: ids(1000, 250) } }] };
            expect(readRecipient({ type: EmailRecipientFilterType.Members, filter: mergeFilters([selection, tableFilter]) }).pills).toEqual(['Geselecteerd 1.250 leden', 'Inschrijvingsgroep is Kapoenen']);
            expect(readRecipient({ type: EmailRecipientFilterType.Members, filter: mergeFilters([tableFilter, { $not: selection }]) }).pills).toEqual(['Inschrijvingsgroep is Kapoenen', 'Uitgezonderd 1.250 leden']);
        });

        test('shows an empty selection when no selected member matches the search', () => {
            expect(readRecipient({ type: EmailRecipientFilterType.Members, filter: mergeFilters([{ id: { $in: [] } }, tableFilter]), search: 'jan' }).pills).toEqual(['Zoeken jan', 'Geselecteerd 0 leden', 'Inschrijvingsgroep is Kapoenen']);
        });
    });

    describe('members with a responsibility in the organizations of the organizations table (OrganizationsTableView.openMail)', () => {
        test('shows the responsibilities', () => {
            const filter: StamhoofdFilter = { responsibilities: { $elemMatch: { responsibilityId: { $in: [groepsleiding.id, penningmeester.id] }, endDate: null } } };
            expect(readRecipient({ type: EmailRecipientFilterType.Members, filter }, { inOrganization: false })).toEqual({ title: 'Leden', pills: ['Functie is Groepsleiding, Penningmeester'], contacts: [] });
        });

        test('shows the filter on the organizations', () => {
            const organizationFilter = mergeFilters([{ name: { $contains: 'gent' } }, { tags: { $eq: gouwGent.id } }]);
            const filter: StamhoofdFilter = { responsibilities: { $elemMatch: { responsibilityId: { $in: [groepsleiding.id] }, endDate: null, organization: organizationFilter } } };
            expect(readRecipient({ type: EmailRecipientFilterType.Members, filter, search: 'scouts' }, { inOrganization: false }).pills).toEqual(['Zoeken scouts', 'Functie is Groepsleiding', 'Groep › Hiërarchie is Gouw Gent', 'Groep › Naam bevat gent']);
        });
    });

    test('leaves a filter of the administrator that looks like a condition of a table to the filters of the table', () => {
        // Historische functie: without an end date it also matches responsibilities that ended
        const historic: StamhoofdFilter = { responsibilities: { $elemMatch: { responsibilityId: { $in: [groepsleiding.id] } } } };
        const pills = readRecipient({ type: EmailRecipientFilterType.Members, filter: historic }, { inOrganization: false }).pills;
        expect(pills).toHaveLength(1);
        expect(pills[0]).not.toBe('Functie is Groepsleiding');
        expect(pills[0]).toMatch(/^Heeft .*Groepsleiding$/);

        // Conditions that name no group, period or responsibility are never dropped
        expect(readRecipient({ type: EmailRecipientFilterType.Members, filter: { responsibilities: { $elemMatch: { endDate: null } } } }).pills).not.toEqual(['Geen filter']);
        expect(readRecipient({ type: EmailRecipientFilterType.Members, filter: { registrations: { $elemMatch: { organizationId: organization.id, group: { type: GroupType.Membership } } } } }).pills).not.toEqual(['Geen filter']);
    });

    test('shows other conditions for a custom filter of the table that no filter reads', () => {
        // The members that got an email (EmailOverview)
        expect(readRecipient({ type: EmailRecipientFilterType.Members, filter: { emails: { $elemMatch: { id: 'email-id' } } } }).pills).toEqual(['Andere voorwaarden']);
        expect(readRecipient({ type: EmailRecipientFilterType.Members, filter: mergeFilters([{ firstName: { $contains: 'jan' } }, { emails: { $elemMatch: { id: 'email-id' } } }]) }).pills).toEqual(['Voornaam bevat jan', 'Andere voorwaarden']);
    });
});

describe('registrations (RegistrationsTableView + RegistrationActionBuilder.openMail)', () => {
    const registrationTypes = [
        { type: EmailRecipientFilterType.RegistrationMembers, title: 'Leden van inschrijvingen' },
        { type: EmailRecipientFilterType.RegistrationParents, title: 'Ouders van inschrijvingen' },
        { type: EmailRecipientFilterType.RegistrationUnverified, title: 'Niet-geverifieerde adressen van inschrijvingen' },
    ];

    // RegistrationsTableView.getRequiredFilter
    const notDeleted = { deactivatedAt: null, group: { $elemMatch: { deletedAt: null } } };
    const organizationRegistrations: StamhoofdFilter = { organizationId: organization.id, periodId: period.id, ...notDeleted };
    const periodRegistrations: StamhoofdFilter = { periodId: period.id, ...notDeleted };
    const allRegistrations: StamhoofdFilter = { ...notDeleted };
    const groupRegistrations: StamhoofdFilter = [{ groupId: kapoenen.id, deactivatedAt: null }];
    const categoryRegistrations: StamhoofdFilter = [{ groupId: { $in: [kapoenen.id, welpen.id] }, ...notDeleted }];

    test.each(registrationTypes)('$type shows the period of the registrations table of an organization', ({ type, title }) => {
        expect(readRecipient({ type, filter: mergeFilters([null, organizationRegistrations]) })).toEqual({ title, pills: [`Werkjaar is ${periodName}`], contacts: [] });
    });

    test('shows the period of the registrations table of the platform', () => {
        expect(readRecipient({ type: EmailRecipientFilterType.RegistrationMembers, filter: periodRegistrations }, { inOrganization: false }).pills).toEqual([`Werkjaar is ${periodName}`]);
    });

    test('shows no filter for the registrations table without a period', () => {
        expect(readRecipient({ type: EmailRecipientFilterType.RegistrationMembers, filter: allRegistrations }).pills).toEqual(['Geen filter']);
    });

    test('shows the group of the registrations table of a group or category', () => {
        expect(readRecipient({ type: EmailRecipientFilterType.RegistrationMembers, filter: mergeFilters([null, groupRegistrations]) }).pills).toEqual(['Inschrijvingsgroep is Kapoenen']);
        expect(readRecipient({ type: EmailRecipientFilterType.RegistrationMembers, filter: mergeFilters([null, categoryRegistrations]) }).pills).toEqual(['Inschrijvingsgroep is Kapoenen, Welpen']);
    });

    test('shows the filters of one group, such as its prices, for the registrations table of that group', () => {
        const filter = mergeFilters([{ groupPrice: { id: { $in: [leaderPrice.id] } } }, groupRegistrations]);
        expect(readRecipient({ type: EmailRecipientFilterType.RegistrationMembers, filter }).pills).toEqual(['Inschrijvingsgroep is Kapoenen', 'Tarief is Leiding']);
        // The prices of a group are not known in the table of a category
        expect(readRecipient({ type: EmailRecipientFilterType.RegistrationMembers, filter: mergeFilters([{ groupPrice: { id: { $in: [leaderPrice.id] } } }, categoryRegistrations]) }).pills).toEqual(['Inschrijvingsgroep is Kapoenen, Welpen', 'Andere voorwaarden']);
    });

    test('shows the periods a group of another organization requires a membership in (useRequiredRegistrationsFilter)', () => {
        const filter = mergeFilters([null, [
            { groupId: 'event-group', deactivatedAt: null },
            { member: { registrations: { $elemMatch: { organizationId: organization.id, periodId: { $in: [period.id] }, group: { type: GroupType.Membership } } } } },
        ]]);
        expect(readRecipient({ type: EmailRecipientFilterType.RegistrationMembers, filter }).pills).toEqual(['Inschrijvingsgroep is één onbekende groep', `Lid › Werkjaar is ${periodName}`]);
    });

    test('shows the filters the administrator chose, the search query and the selection', () => {
        const tableFilter = mergeFilters([{ member: { $elemMatch: { firstName: { $contains: 'jan' } } } }, groupRegistrations]);
        const filter = mergeFilters([{ id: { $in: ['a', 'b'] } }, tableFilter]);
        expect(readRecipient({ type: EmailRecipientFilterType.RegistrationMembers, filter, search: 'peeters' }).pills).toEqual(['Zoeken peeters', 'Geselecteerd 2 inschrijvingen', 'Inschrijvingsgroep is Kapoenen', 'Heeft Bijhorend lid Voornaam bevat jan']);
    });

    test('shows the adults and minors options of the composer', () => {
        const tableFilter = mergeFilters([null, groupRegistrations]);
        expect(readRecipient({ type: EmailRecipientFilterType.RegistrationMembers, filter: mergeFilters([tableFilter, { member: { $elemMatch: { age: { $gt: 17 } } } }]) }).pills).toEqual(['Inschrijvingsgroep is Kapoenen', 'Volwassenen']);
        expect(readRecipient({ type: EmailRecipientFilterType.RegistrationParents, filter: mergeFilters([tableFilter, { member: { $elemMatch: { age: { $lt: 18 } } } }]) }).pills).toEqual(['Inschrijvingsgroep is Kapoenen', 'Minderjarigen']);
    });
});

describe('orders (WebshopOrdersView + OrderActionBuilder.openMail)', () => {
    // OrderRequiredFilterHelper.getDefault
    const webshopOrders: StamhoofdFilter = { webshopId: webshop.id, status: { $neq: OrderStatus.Deleted } };

    test('shows the webshop', () => {
        expect(readRecipient({ type: EmailRecipientFilterType.Orders, filter: webshopOrders })).toEqual({ title: 'Bestellingen', pills: ['Webshop is Spaghettiavond'], contacts: [] });
    });

    test('counts the webshops when the webshop is not known in this context', () => {
        expect(readRecipient({ type: EmailRecipientFilterType.Orders, filter: { webshopId: 'deleted-webshop', status: { $neq: OrderStatus.Deleted } } }).pills).toEqual(['Webshop is één onbekende webshop']);
    });

    test('shows the filters the administrator chose, the search query and the selection', () => {
        const tableFilter = mergeFilters([{ status: { $in: [OrderStatus.Created, OrderStatus.Prepared] } }, webshopOrders]);
        expect(readRecipient({ type: EmailRecipientFilterType.Orders, filter: tableFilter, search: 'jan' }).pills).toEqual(['Zoeken jan', 'Webshop is Spaghettiavond', 'Status is Nieuw, Verwerkt']);
        expect(readRecipient({ type: EmailRecipientFilterType.Orders, filter: mergeFilters([{ id: { $in: ['a'] } }, tableFilter]) }).pills).toEqual(['Geselecteerd één bestelling', 'Webshop is Spaghettiavond', 'Status is Nieuw, Verwerkt']);
    });
});

describe('discount codes (DiscountCodeActionBuilder.openMail)', () => {
    test('shows the webshop and the selection', () => {
        expect(readRecipient({ type: EmailRecipientFilterType.WebshopDiscountCodes, filter: mergeFilters([null, { webshopId: webshop.id }]) })).toEqual({ title: 'Kortingscodes', pills: ['Webshop is Spaghettiavond'], contacts: [] });
        expect(readRecipient({ type: EmailRecipientFilterType.WebshopDiscountCodes, filter: mergeFilters([{ id: { $in: ['a', 'b'] } }, { webshopId: webshop.id }]) }).pills).toEqual(['Geselecteerd 2 kortingscodes', 'Webshop is Spaghettiavond']);
    });
});

describe('documents (DocumentsView + DocumentActionBuilder.openMail)', () => {
    // DocumentsView: the required filter and its default filter
    const templateDocuments: StamhoofdFilter = { templateId: 'template-id' };
    const notDeleted: StamhoofdFilter = { status: { $in: Object.values(DocumentStatus).filter(status => status !== DocumentStatus.Deleted) } };

    test('shows the status filter of the documents of a template', () => {
        const recipient = readRecipient({ type: EmailRecipientFilterType.Documents, filter: mergeFilters([notDeleted, templateDocuments]) });
        expect(recipient.title).toBe('Documenten');
        expect(recipient.pills).toHaveLength(1);
        expect(recipient.pills[0]).toMatch(/^Status is /);
    });

    test('shows the selection', () => {
        expect(readRecipient({ type: EmailRecipientFilterType.Documents, filter: mergeFilters([{ id: { $in: ['a', 'b'] } }, templateDocuments]) }).pills).toEqual(['Geselecteerd 2 documenten']);
        expect(readRecipient({ type: EmailRecipientFilterType.Documents, filter: templateDocuments }).pills).toEqual(['Geen filter']);
    });
});

describe('payments (PaymentsTableView + PaymentActionBuilder.openMail)', () => {
    // PaymentsTableView.getRequiredFilter
    const transfers: StamhoofdFilter = { method: { $in: [PaymentMethod.Transfer] } };
    // PaymentActionBuilder.openMail
    const paidByOrganization: StamhoofdFilter = { $or: [{ payingOrganizationId: { $neq: null } }, { balanceItemPayments: { $elemMatch: { balanceItem: { payingOrganizationId: { $neq: null } } } } }] };
    const notPaidByOrganization: StamhoofdFilter = { $and: [{ payingOrganizationId: { $eq: null } }, { balanceItemPayments: { $elemMatch: { balanceItem: { payingOrganizationId: { $eq: null } } } } }] };

    test('shows the payment methods of the table', () => {
        expect(readRecipient({ type: EmailRecipientFilterType.Payment, filter: transfers })).toEqual({ title: 'Betalingen', pills: ['Betaalmethode is Overschrijving'], contacts: [] });
        expect(readRecipient({ type: EmailRecipientFilterType.Payment, filter: null }).pills).toEqual(['Geen filter']);
    });

    test('shows the responsibilities that get the payments of organizations', () => {
        const recipient = readRecipient({
            type: EmailRecipientFilterType.PaymentOrganization,
            filter: mergeFilters([transfers, paidByOrganization]),
            subfilter: { responsibilityId: { $in: [penningmeester.id] } },
            search: 'gent',
        });
        expect(recipient).toEqual({ title: organizationPayments, pills: ['Zoeken gent', 'Betaalmethode is Overschrijving'], contacts: ['Functie is Penningmeester'] });
    });

    test('shows the payments of organizations without responsibilities', () => {
        expect(readRecipient({ type: EmailRecipientFilterType.PaymentOrganization, filter: mergeFilters([null, paidByOrganization]) })).toEqual({ title: organizationPayments, pills: ['Geen filter'], contacts: [] });
    });

    test('shows that the other payments are not paid by an organization', () => {
        expect(readRecipient({ type: EmailRecipientFilterType.Payment, filter: mergeFilters([transfers, notPaidByOrganization]) }).pills).toEqual(['Niet betaald door een vereniging', 'Betaalmethode is Overschrijving']);
        expect(readRecipient({ type: EmailRecipientFilterType.Payment, filter: mergeFilters([null, notPaidByOrganization]) }).pills).toEqual(['Niet betaald door een vereniging']);
    });

    test('shows the selection', () => {
        expect(readRecipient({ type: EmailRecipientFilterType.Payment, filter: mergeFilters([{ id: { $in: ['a', 'b'] } }, transfers]) }).pills).toEqual(['Geselecteerd 2 betalingen', 'Betaalmethode is Overschrijving']);
    });
});

describe('outstanding balances (ReceivableBalancesTableView.openMail + balance-emails cron)', () => {
    // ReceivableBalancesTableView: the default filter and getRequiredFilter
    const defaultFilter: StamhoofdFilter = { $or: [{ $not: { amountOpen: { $eq: 0 } } }, { $not: { amountPending: { $eq: 0 } } }, { $not: { nextDueAt: { $eq: null } } }] };
    const membersAndAccounts: StamhoofdFilter = { objectType: { $in: [ReceivableBalanceType.member, ReceivableBalanceType.userWithoutMembers] } };
    const withOrganizations: StamhoofdFilter = { objectType: { $in: [ReceivableBalanceType.member, ReceivableBalanceType.userWithoutMembers, ReceivableBalanceType.organization] } };
    const defaultPill = 'Openstaand bedrag ≠ € 0 of Bedrag in verwerking ≠ € 0 of Volgende aanpassingsdatum is niet leeg';

    test('shows the members option as one type pill', () => {
        const filter = mergeFilters([mergeFilters([defaultFilter, membersAndAccounts]), { objectType: { $neq: ReceivableBalanceType.organization } }]);
        expect(readRecipient({ type: EmailRecipientFilterType.ReceivableBalances, filter })).toEqual({ title: 'Openstaande bedragen', pills: ['Type is Lid, Account', defaultPill], contacts: [] });

        const withFlag = mergeFilters([mergeFilters([defaultFilter, withOrganizations]), { objectType: { $neq: ReceivableBalanceType.organization } }]);
        expect(readRecipient({ type: EmailRecipientFilterType.ReceivableBalances, filter: withFlag }).pills).toEqual(['Type is Lid, Account', defaultPill]);
    });

    test('shows the organizations option with the responsibilities that get the email', () => {
        const filter = mergeFilters([mergeFilters([null, withOrganizations]), { objectType: ReceivableBalanceType.organization }]);
        expect(readRecipient({ type: EmailRecipientFilterType.ReceivableBalances, filter, subfilter: { meta: { responsibilityIds: { $in: [penningmeester.id, groepsleiding.id] } } } })).toEqual({
            title: 'Openstaande bedragen',
            pills: ['Type is Groep'],
            contacts: ['Functie is Penningmeester, Groepsleiding'],
        });
    });

    test('shows the type of a table of one type and the selection', () => {
        const filter = mergeFilters([{ id: { $in: ['a'] } }, { objectType: ReceivableBalanceType.member }]);
        expect(readRecipient({ type: EmailRecipientFilterType.ReceivableBalances, filter: mergeFilters([filter, { objectType: { $neq: ReceivableBalanceType.organization } }]) }).pills).toEqual(['Geselecteerd één openstaand bedrag', 'Type is Lid']);
    });

    test('shows that nobody is left when the types exclude each other', () => {
        const filter = mergeFilters([{ objectType: ReceivableBalanceType.member }, { objectType: ReceivableBalanceType.organization }]);
        expect(readRecipient({ type: EmailRecipientFilterType.ReceivableBalances, filter }).pills).toEqual(['Type is Geen']);
    });

    test('shows the automatic emails of the cron (balance-emails.ts)', () => {
        const cronFilter = (objectType: ReceivableBalanceType, filter: StamhoofdFilter): StamhoofdFilter => ({
            $and: [
                { amountOpen: { $gt: 0 }, objectType },
                { $or: [{ lastReminderEmail: null }, { lastReminderEmail: { $lt: new Date(0) } }] },
                filter,
            ],
        });
        const increased: StamhoofdFilter = { $or: [{ reminderAmountIncreased: true }, { reminderEmailCount: 0 }] };
        const reminder: StamhoofdFilter = { $and: [{ reminderEmailCount: { $gt: 0 } }, { reminderEmailCount: { $lt: 3 } }] };

        for (const filter of [increased, reminder]) {
            expect(readRecipient({ type: EmailRecipientFilterType.ReceivableBalances, filter: cronFilter(ReceivableBalanceType.user, filter) })).toEqual({
                title: 'Openstaande bedragen',
                pills: ['Type is Account', 'Openstaand bedrag > € 0', 'Andere voorwaarden'],
                contacts: [],
            });
            // organizationContactsFilter of the balance notification settings
            expect(readRecipient({ type: EmailRecipientFilterType.ReceivableBalances, filter: cronFilter(ReceivableBalanceType.organization, filter), subfilter: { meta: { responsibilityIds: { $in: [penningmeester.id] } } } })).toEqual({
                title: 'Openstaande bedragen',
                pills: ['Type is Groep', 'Openstaand bedrag > € 0', 'Andere voorwaarden'],
                contacts: ['Functie is Penningmeester'],
            });
        }
    });
});

describe('organizations (OrganizationsTableView.openMail)', () => {
    const type = EmailRecipientFilterType.Organizations;

    test('shows the tag of the organizations table', () => {
        expect(readRecipient({ type, filter: { tags: { $eq: gouwGent.id } } }, { inOrganization: false })).toEqual({ title: organizations, pills: ['Hiërarchie is Gouw Gent'], contacts: [] });
        expect(readRecipient({ type, filter: { tags: { $in: [gouwGent.id, gouwLimburg.id] } } }, { inOrganization: false }).pills).toEqual(['Hiërarchie is Gouw Gent, Gouw Limburg']);
        expect(readRecipient({ type, filter: { tags: { $eq: 'deleted-tag' } } }, { inOrganization: false }).pills).toEqual(['Hiërarchie is één onbekende tag']);
    });

    test('shows which administrators get the email', () => {
        const filter = mergeFilters([{ name: { $contains: 'gent' } }, { tags: { $eq: gouwGent.id } }]);
        expect(readRecipient({ type, filter, subfilter: { permissions: { level: PermissionLevel.Full } } }, { inOrganization: false })).toEqual({
            title: organizations,
            pills: ['Hiërarchie is Gouw Gent', 'Naam bevat gent'],
            contacts: ['Alle hoofdbeheerders'],
        });
        const finance: StamhoofdFilter = { permissions: { $or: [{ level: PermissionLevel.Full }, { accessRights: { $elemMatch: AccessRight.OrganizationFinanceDirector } }] } };
        expect(readRecipient({ type, filter, subfilter: finance }, { inOrganization: false }).contacts).toEqual(['Beheerders volledige boekhouding']);
        // All administrators
        expect(readRecipient({ type, filter, subfilter: null }, { inOrganization: false }).contacts).toEqual([]);
    });

    test('shows other conditions for administrators that are selected in another way', () => {
        expect(readRecipient({ type, filter: null, subfilter: { permissions: { level: PermissionLevel.Read } } }, { inOrganization: false })).toEqual({ title: organizations, pills: ['Geen filter'], contacts: ['Andere voorwaarden'] });
        expect(readRecipient({ type, filter: null, subfilter: { email: { $contains: 'gent' } } }, { inOrganization: false }).contacts).toEqual(['Andere voorwaarden']);
    });
});

describe('filters that cannot be read', () => {
    const names = { group: () => null, period: () => null, webshop: () => null, tag: () => null, responsibility: () => null };
    const context = { names, organizationId: null };

    test.each(Object.values(EmailRecipientFilterType))('%s never throws on a filter in an unknown format', (type) => {
        const unreadable: unknown[] = ['text', 12, true, [], [[]], { $and: 'text' }, { $and: [null, 4] }, { $or: {} }, { $not: null }, { id: null }, { id: { $in: 'a' } }, { id: { $in: [1, 2] } }, { registrations: null }, { registrations: { $elemMatch: null } }, { responsibilities: { $elemMatch: { organization: 5 } } }, { objectType: { $in: ['unknown'] } }, { balanceItemPayments: { $elemMatch: null } }, { tags: {} }, { webshopId: 4 }, { unknown: { deeply: { nested: [{ value: new Date(0) }] } } }];
        for (const filter of unreadable) {
            for (const subfilter of [null, filter]) {
                const stored = EmailRecipientSubfilter.create({ type });
                stored.filter = filter as StamhoofdFilter;
                stored.subfilter = subfilter as StamhoofdFilter;
                expect(() => readRecipient(stored)).not.toThrow();
            }
        }
    });

    test('shows other conditions once for everything that is not readable', () => {
        const filter: StamhoofdFilter = { $and: [{ unknownKey: 1 }, { otherKey: { $gt: 2 } }, { firstName: { $contains: 'jan' } }] };
        expect(readRecipient({ type: EmailRecipientFilterType.Members, filter }).pills).toEqual(['Voornaam bevat jan', 'Andere voorwaarden']);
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

    test('shows the type of recipient of a type that is added later', () => {
        const stored = EmailRecipientSubfilter.create({ filter: { age: { $lt: 12 } }, search: 'jan' });
        stored.type = 'FutureType' as EmailRecipientFilterType;
        expect(describeRecipient(getEmailRecipientPills(stored, null, context))).toEqual({ title: 'E-mail ontvangers', pills: ['Zoeken jan', 'Andere voorwaarden'], contacts: [] });
    });

    test('reads a recipient filter stored by a version without subfilters', () => {
        const stored = EmailRecipientSubfilter.decode(new ObjectData({ type: 'Members', filter: { registrations: { $elemMatch: { groupId: kapoenen.id } } }, search: null }, { version: 345 }));
        expect(stored.subfilter).toBeNull();
        expect(readRecipient(stored).pills).toEqual(['Inschrijvingsgroep is Kapoenen']);

        const current = EmailRecipientSubfilter.decode(new ObjectData(stored.encode({ version: Version }), { version: Version }));
        expect(readRecipient(current).pills).toEqual(['Inschrijvingsgroep is Kapoenen']);
    });
});

describe('EmailRecipientPills', () => {
    function renderPills(subfilters: EmailRecipientSubfilter[], context = createContext()) {
        return render(EmailRecipientPillsComponent, {
            props: { recipientFilter: EmailRecipientFilter.create({ filters: subfilters }), organizationId: organization.id },
            global: {
                provide: {
                    $context: context,
                    stamhoofd_app: 'dashboard',
                },
            },
        });
    }

    test('loads the other periods of the organization for a group or period that is not in its current period', async () => {
        const oldGroup = Group.create({ periodId: previousPeriod.id, organizationId: organization.id, settings: GroupSettings.create({ name: new TranslatedString('Akabe') }) });
        const loadedPeriods = [organization.period, OrganizationRegistrationPeriod.create({ period: previousPeriod, groups: [oldGroup] })];
        const context = createContext();
        clearOrganizationPeriodsCache();
        const request = vi.fn(({ path }: { path: string }) => Promise.resolve({ data: { results: path === '/registration-periods' ? [period, previousPeriod] : loadedPeriods } }));
        vi.spyOn(context, 'getAuthenticatedServerForOrganization').mockReturnValue({ request } as unknown as ReturnType<SessionContext['getAuthenticatedServerForOrganization']>);

        const filter: StamhoofdFilter = [{ registrations: { $elemMatch: { groupId: oldGroup.id } } }];
        const screen = renderPills([
            EmailRecipientSubfilter.create({ type: EmailRecipientFilterType.Members, filter }),
            EmailRecipientSubfilter.create({ type: EmailRecipientFilterType.MemberParents, filter }),
        ], context);
        await expect.element(screen.getByTestId('email-recipient-section').first()).toHaveTextContent('Akabe');
        await expect.element(screen.getByTestId('email-recipient-section').last()).toHaveTextContent('Akabe');
        // The periods and the periods of the organization, once for both kinds of recipients
        expect(request).toHaveBeenCalledTimes(2);
        clearOrganizationPeriodsCache();
    });

    test('shows the type of recipient and the filter as read-only pills', async () => {
        const screen = renderPills([EmailRecipientSubfilter.create({
            type: EmailRecipientFilterType.MemberParents,
            filter: mergeFilters([{ firstName: { $contains: 'jan' } }, [{ registrations: { $elemMatch: { groupId: kapoenen.id } } }]]),
            search: 'peeters',
        })]);
        const pills = screen.getByTestId('email-recipient-pills');
        await expect.element(pills).toHaveTextContent('Ouders van leden');
        await expect.element(pills).toHaveTextContent('Zoeken');
        await expect.element(pills).toHaveTextContent('Inschrijvingsgroep');
        await expect.element(pills).toHaveTextContent('Kapoenen');
        await expect.element(pills).toHaveTextContent('Voornaam');
        // Read-only: no part of a pill can be clicked and no filter can be added or removed
        expect(pills.element().querySelectorAll('button')).toHaveLength(0);
    });

    test('shows the contacts that get the email in a section of their own', async () => {
        const screen = renderPills([EmailRecipientSubfilter.create({
            type: EmailRecipientFilterType.ReceivableBalances,
            filter: { objectType: ReceivableBalanceType.organization },
            subfilter: { meta: { responsibilityIds: { $in: [penningmeester.id] } } },
        })]);
        const pills = screen.getByTestId('email-recipient-pills');
        await expect.element(pills).toHaveTextContent('Openstaande bedragen');
        await expect.element(pills).toHaveTextContent('Naar');
        await expect.element(pills).toHaveTextContent('Penningmeester');
    });

    test('shows that there is no filter when everyone gets the email', async () => {
        const screen = renderPills([EmailRecipientSubfilter.create({ type: EmailRecipientFilterType.Members })]);
        const pills = screen.getByTestId('email-recipient-pills');
        await expect.element(pills).toHaveTextContent('Leden');
        await expect.element(pills).toHaveTextContent('Geen filter');
        expect(pills.element().querySelectorAll('.st-filter-pill')).toHaveLength(1);
    });
});
