import { useContext } from '#hooks/useContext';
import { Column } from '#tables/classes/Column';
import { useTableViewPreferences } from '#tables/hooks/useTableViewPreferences';
import TableDisplayButton from '#tables/TableDisplayButton.vue';
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { ContextPermissions } from '@stamhoofd/frontend-session/ContextPermissions';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { GenericBalance, Group, GroupOption, GroupOptionMenu, GroupPrice, judicialRecordFeatureFlag, MemberDetails, MemberResponsibility, MemberResponsibilityRecord, MemberWithRegistrationsBlob, Permissions, Platform, PlatformFamily, PlatformMember, PlatformRegistration, RecordCategory, RecordCheckboxAnswer, RecordSettings, RecordType, RegisterItemOption, SortItemDirection, TranslatedString, UserPermissions, UserWithMembers } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import STTableRowFooter from '@stamhoofd/ui/layout/STTableRowFooter.vue';
import STTableRowTitle from '@stamhoofd/ui/layout/STTableRowTitle.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTag from '@stamhoofd/ui/typography/STTag.vue';
import { Formatter } from '@stamhoofd/utility';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { defineComponent, h, ref } from 'vue';
import { renderInModalStack } from '../../tests/helpers/openFilterSheet';
import { getMemberColumns } from './helpers/getMemberColumns';
import { getRegistrationColumns } from './helpers/getRegistrationColumns';
import MemberListRow from './MemberListRow.vue';

enableAutoUnmount(afterEach);
afterEach(() => {
    vi.restoreAllMocks();
    // Some tests make the page narrower
    document.body.style.width = '';
});

function createRows() {
    const platform = Platform.create({});
    const family = new PlatformFamily({ platform });
    const member = new PlatformMember({
        family,
        member: MemberWithRegistrationsBlob.create({
            details: MemberDetails.create({ firstName: 'Anne', lastName: 'Peeters', memberNumber: '0012', birthDay: new Date(2012, 1, 2) }),
            lastRegisteredAt: new Date(2025, 8, 1),
            balances: [GenericBalance.create({ amountOpen: 120000 })],
        }),
    });
    family.add(member);
    const group = Group.create({});
    group.settings.name = TranslatedString.create('Welpen');
    const registration = PlatformRegistration.create({
        group, groupPrice: group.settings.prices[0], organizationId: group.organizationId, registeredAt: new Date(2025, 7, 9),
        balances: [GenericBalance.create({ amountOpen: 50000 })],
    });
    registration.member = member;
    const settings = {
        platform, organization: null, groups: [], filterPeriodId: group.periodId, dateRange: null,
        auth: new ContextPermissions(UserWithMembers.create({ email: 'test@example.com' }), null, platform),
        app: 'dashboard' as const, waitingList: false, financialRead: false,
    };
    return { member, registration, settings };
}

test('uses the tracked year and the corresponding filter on both lists', () => {
    const { member, registration, settings } = createRows();
    const members = getMemberColumns(settings).find(c => c.id === 'birthYear')!.group!;
    const registrations = getRegistrationColumns(settings).find(c => c.id === 'member.birthYear')!.group!;
    member.member.details.birthDay = new Date('2014-12-31T23:00:00Z');
    member.member.details.trackingYear = 0;
    expect(members.getKey(member)).toBe(2015);
    expect(registrations.getKey(registration)).toBe(2015);
    member.member.details.trackingYear = 2013;
    expect(members.getFilter(members.getKey(member))).toEqual({ birthYear: 2013 });
    expect(registrations.getFilter(registrations.getKey(registration))).toEqual({ 'member.birthYear': 2013 });
    member.member.details.trackingYear = null;
    member.member.details.birthDay = null;
    expect(members.getName(members.getKey(member))).toBe('Onbekend');
    expect(registrations.getFilter(registrations.getKey(registration))).toEqual({ 'member.birthYear': null });
});

test('only groups prices for registrations limited to one group, including historical prices', () => {
    const { registration, settings } = createRows();
    const group = registration.group;
    const scoped = { ...settings, group, groups: [group] };
    expect(getMemberColumns(scoped).some(c => c.id === 'groupPrice' && c.group)).toBe(false);
    for (const options of [settings, { ...settings, groups: [group] }, { ...scoped, hasCustomFilter: true }]) {
        expect(getRegistrationColumns(options).find(c => c.id === 'groupPrice')!.group).toBeUndefined();
    }
    group.settings.prices = [GroupPrice.create({ id: 'b' }), GroupPrice.create({ id: 'a' })];
    const column = getRegistrationColumns(scoped).find(c => c.id === 'groupPrice')!;
    const price = column.group!;
    registration.groupPrice = GroupPrice.create({ name: new TranslatedString('Oud tarief') });
    const key = price.getKey(registration);
    expect(price.sortKey).toBe('groupPriceOrder:b;a');
    expect(price.getFilter(key)).toEqual({ groupPrice: { id: registration.groupPrice.id } });
    expect(price.getName(key)).toBe('Oud tarief');
    expect(column.compare!(key, registration.groupPrice.patch({ name: new TranslatedString('Nieuw') }))).toBe(0);
    expect(column.compare!(key, GroupPrice.create({ name: registration.groupPrice.name }))).not.toBe(0);
    const sorted = ['d', 'a', 'c', 'b'].map(id => GroupPrice.create({ id })).sort(column.compare!);
    expect(sorted.map(p => p.id)).toEqual(['b', 'a', 'c', 'd']);
    expect(column.compare!(GroupPrice.create({ id: 'A' }), GroupPrice.create({ id: 'a' }))).toBe(0);
    group.settings.prices = Array.from({ length: 40 }, () => GroupPrice.create({}));
    expect(getRegistrationColumns(scoped).find(c => c.id === 'groupPrice')!.group).toBeDefined();
    group.settings.prices.push(GroupPrice.create({}));
    expect(getRegistrationColumns(scoped).find(c => c.id === 'groupPrice')).toMatchObject({ enabled: true, group: undefined });
});

test('keeps the name when changing visible member fields and uses the column formatters', async () => {
    const { member, settings } = createRows();
    const columns = getMemberColumns(settings).filter(c => ['memberNumber', 'age', 'lastRegisteredAt', 'birthDay'].includes(c.id));
    const wrapper = mount(MemberListRow<PlatformMember>, { props: { row: member, columns } });
    expect(wrapper.getComponent(STTableRowTitle).props()).toMatchObject({
        title: 'Anne Peeters', suffix: '#0012', value: columns.find(c => c.id === 'age')!.getFormattedValue(member),
    });
    const date = columns.find(c => c.id === 'lastRegisteredAt')!;
    expect(wrapper.getComponent(STSecondaryText).props('label')).toBe(date.name + ': ' + date.getFormattedValue(member));
    expect(wrapper.getComponent(STTag).text()).toContain(Formatter.dateNumber(member.member.details.birthDay!, true));
    await wrapper.setProps({ columns: [] });
    expect(wrapper.text()).toBe('Anne Peeters');
    expect(wrapper.findComponent(STTableRowFooter).exists()).toBe(false);
});

test('shows the registration group and date before answers and optional financial fields', async () => {
    const { registration, settings } = createRows();
    const ids = ['member.memberNumber', 'group.name', 'registeredAt', 'registrationCachedBalance.toPay'];
    const columns = getRegistrationColumns(settings).filter(c => ids.includes(c.id));
    const answer = new Column<PlatformRegistration, string>({ id: 'record-1', name: 'Opmerking', getValue: () => '  Eigen vervoer  ' });
    const wrapper = mount(MemberListRow<PlatformRegistration>, { props: { row: registration, columns: [answer, ...columns] } });
    expect(wrapper.getComponent(STTableRowTitle).props()).toMatchObject({ title: 'Anne Peeters', suffix: '#0012' });
    const date = columns.find(c => c.id === 'registeredAt')!;
    expect(wrapper.findAllComponents(STSecondaryText).map(text => text.props('label'))).toEqual([
        'Welpen', date.name + ': ' + date.getFormattedValue(registration), 'Opmerking: Eigen vervoer',
    ]);
    expect(wrapper.findComponent(STTableRowFooter).exists()).toBe(false);
    const allowed = getRegistrationColumns({ ...settings, financialRead: true });
    await wrapper.setProps({ columns: allowed.filter(c => c.id === 'registrationCachedBalance.toPay') });
    expect(wrapper.getComponent(STSecondaryText).text()).toBe('Te betalen: ' + Formatter.price(50000));
    await wrapper.setProps({ columns: [] });
    expect(wrapper.text()).toBe('Anne Peeters');
});

test('omits empty member details and hides balances unless permitted and selected', async () => {
    const { member, settings } = createRows();
    member.member.details.birthDay = null;
    member.member.details.memberNumber = null;
    const ids = ['memberNumber', 'age', 'birthDay', 'memberCachedBalance.amountOpen'];
    const columns = getMemberColumns(settings).filter(c => ids.includes(c.id));
    const wrapper = mount(MemberListRow<PlatformMember>, { props: { row: member, columns } });
    expect(wrapper.text()).toBe('Anne Peeters');
    const allowed = getMemberColumns({ ...settings, financialRead: true });
    await wrapper.setProps({ columns: allowed.filter(c => ids.includes(c.id)) });
    expect(wrapper.getComponent(STSecondaryText).text()).toBe('Openstaand bedrag: ' + Formatter.price(120000));
});

test('shows free and paid registrations and unchecked answers in both lists, but omits unanswered questions', () => {
    const { member, registration, settings } = createRows();
    const group = registration.group;
    const records = ['Vervoer', 'Lunch'].map(name => RecordSettings.create({ name: TranslatedString.create(name), type: RecordType.Checkbox }));
    group.settings.recordCategories = [RecordCategory.create({ name: TranslatedString.create('Extra'), records })];
    registration.recordAnswers.set(records[0].id, RecordCheckboxAnswer.create({ settings: records[0], selected: false }));
    registration.balances = [];
    member.member.registrations = [registration];
    const options = { ...settings, group, groups: [group], financialRead: true };
    const members = getMemberColumns(options).filter(c => c.id.startsWith('record-') || c.name === 'Prijs' || c.name === 'Te betalen');
    const registrations = getRegistrationColumns(options).filter(c => c.id.startsWith('record-') || c.id.startsWith('registrationCachedBalance.'));
    const rows = [
        mount(MemberListRow<PlatformMember>, { props: { row: member, columns: members } }),
        mount(MemberListRow<PlatformRegistration>, { props: { row: registration, columns: registrations } }),
    ];
    for (const row of rows) {
        expect.soft(row.findAllComponents(STSecondaryText).map(text => text.text())).toEqual(['Vervoer: Niet aangevinkt', 'Prijs: Gratis', 'Te betalen: Betaald']);
    }
});

test('preserves the registration year after resizing recalculates the recommended width', () => {
    const { registration, settings } = createRows();
    registration.startDate = new Date(2026, 2, 10);
    const date = getRegistrationColumns(settings).find(c => c.id === 'startDate')!;
    const original = date.getFormattedValue(registration);
    expect(original).toContain('2026');
    date.renderWidth = 100;
    date.recommendedWidth = 115;
    expect(date.getFormattedValue(registration)).not.toContain('2026');
    const wrapper = mount(MemberListRow<PlatformRegistration>, { props: { row: registration, columns: [date] } });
    expect(wrapper.text()).toContain(original);
});

test('wraps the full outstanding balance on a narrow screen', () => {
    const { member, settings } = createRows();
    member.member.balances = [GenericBalance.create({ amountOpen: 12345678 })];
    const columns = getMemberColumns({ ...settings, financialRead: true }).filter(c => c.id === 'memberCachedBalance.amountOpen');
    const wrapper = mount(MemberListRow<PlatformMember>, { attachTo: document.body, props: { row: member, columns } });
    wrapper.element.parentElement!.style.width = '185px';
    const amount = Formatter.price(12345678);
    const text = wrapper.findAll('span').find(el => !el.element.childElementCount && el.text().includes(amount))!.element;
    expect(text.clientWidth).toBeGreaterThan(0);
    expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth);
});

test('wraps the full judicial record status in both lists on a narrow screen', () => {
    const { member, registration, settings } = createRows();
    const responsibility = MemberResponsibility.create({ name: 'Leiding', judicialRecordMinimumAge: 18 });
    settings.platform.config.responsibilities = [responsibility];
    settings.platform.config.featureFlags.push(judicialRecordFeatureFlag);
    const user = UserWithMembers.create({ email: 'admin@example.com', permissions: UserPermissions.create({ globalPermissions: Permissions.create({ level: PermissionLevel.Full }) }) });
    settings.auth = new ContextPermissions(user, null, settings.platform);
    member.member.details.birthDay = new Date(1990, 0, 1);
    member.member.responsibilities = [MemberResponsibilityRecord.create({
        memberId: member.member.id, responsibilityId: responsibility.id, startDate: new Date(2024, 0, 1),
    })];

    const members = getMemberColumns(settings).filter(c => c.id === 'judicialRecordStatus');
    const registrations = getRegistrationColumns(settings).filter(c => c.id === 'member.judicialRecordStatus');
    const rows = [
        mount(MemberListRow<PlatformMember>, { attachTo: document.body, props: { row: member, columns: members } }),
        mount(MemberListRow<PlatformRegistration>, { attachTo: document.body, props: { row: registration, columns: registrations } }),
    ];
    for (const row of rows) {
        const detail = row.getComponent(STSecondaryText);
        detail.element.parentElement!.style.width = '200px';
        expect(detail.text()).toBe('Uittreksel uit het strafregister: Ontbreekt');
        const text = detail.element.lastElementChild!;
        expect(text.clientWidth).toBeGreaterThan(0);
        expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth);
        expect(text.scrollHeight).toBeLessThanOrEqual(text.clientHeight);
    }
});

test('lists all choices and quantities while columns keep the first choice per registration', () => {
    const { member, registration, settings } = createRows();
    const group = registration.group;
    const options = [GroupOption.create({ name: 'Soep' }), GroupOption.create({ name: 'Broodje', allowAmount: true })];
    const optionMenu = GroupOptionMenu.create({ name: 'Lunch', multipleChoice: true, options });
    group.settings.optionMenus = [optionMenu];
    registration.options = options.map((option, index) => RegisterItemOption.create({ optionMenu, option, amount: index + 1 }));
    member.member.registrations = [registration];
    const config = { ...settings, group, groups: [group] };
    const members = getMemberColumns(config).filter(c => c.id === 'optionMenu-' + optionMenu.id);
    const registrations = getRegistrationColumns(config).filter(c => c.id === 'optionMenu-' + optionMenu.id);
    expect(members[0].getFormattedValue(member)).toBe('Soep');
    expect(registrations[0].getFormattedValue(registration)).toBe('Soep');
    const rows = [
        mount(MemberListRow<PlatformMember>, { props: { row: member, columns: members } }),
        mount(MemberListRow<PlatformRegistration>, { props: { row: registration, columns: registrations } }),
    ];
    for (const row of rows) {
        expect.soft(row.getComponent(STSecondaryText).text()).toBe('Lunch: Soep, 2x Broodje');
    }
});

test('uses stable field IDs and keeps the previous translated column keys', () => {
    const { settings, registration } = createRows();
    registration.group.settings.trialDays = 7;
    const config = { ...settings, groups: [registration.group], financialRead: true };
    const members = getMemberColumns(config);
    const registrations = getRegistrationColumns(config);
    const keys = (columns: Column<any, any>[]) => columns.filter(c => c.legacyId).map((c) => {
        expect(c.legacyId).toBe(c.name);
        return c.id;
    });
    expect.soft(keys(members)).toEqual(['responsibilities', 'accounts', 'trialUntil', 'startDate', 'endDate', 'price', 'toPay']);
    expect.soft(keys(registrations)).toEqual(['member.responsibilities', 'member.accounts']);
    for (const columns of [getMemberColumns({ ...config, waitingList: true }), getRegistrationColumns({ ...config, waitingList: true })]) {
        expect.soft(keys(columns)).toContain('registrationInvitations');
    }
});

test('calculates missing data once for each visible field and updates when the row changes', async () => {
    const { registration, settings } = createRows();
    const columns = getRegistrationColumns({ ...settings, groups: [registration.group] }).filter(c => c.id === 'missing-record-categories');
    const missing = vi.spyOn(registration, 'getMissingData').mockReturnValue(['telefoonnummer']);
    const wrapper = mount(MemberListRow<PlatformRegistration>, { props: { row: registration, columns } });
    expect(wrapper.getComponent(STSecondaryText).text()).toContain('Telefoonnummer');
    expect(missing).toHaveBeenCalledOnce();
    const next = createRows().registration;
    const complete = vi.spyOn(next, 'getMissingData').mockReturnValue([]);
    await wrapper.setProps({ row: next });
    expect(complete).toHaveBeenCalledOnce();
    expect(wrapper.text()).toBe('Anne Peeters');
});

test('keeps language visible as a field without offering unsupported sorting', () => {
    const { settings } = createRows();
    expect.soft(getMemberColumns(settings).find(c => c.id === 'language')?.allowSorting).toBe(false);
    expect.soft(getRegistrationColumns(settings).find(c => c.id === 'member.language')?.allowSorting).toBe(false);
});

test('shows age zero in the list while preserving the original registration column', () => {
    const { member, registration, settings } = createRows();
    member.member.details.birthDay = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const age = getRegistrationColumns(settings).find(c => c.id === 'member.age')!;
    expect.soft(age.getFormattedValue(registration)).toBe($t('%15v'));
    const rows = [
        mount(MemberListRow<PlatformMember>, { props: { row: member, columns: getMemberColumns(settings).filter(c => c.id === 'age') } }),
        mount(MemberListRow<PlatformRegistration>, { props: { row: registration, columns: [age] } }),
    ];
    for (const row of rows) {
        expect(row.getComponent(STTableRowTitle).props('value')).toBe('0 jaar');
    }
});

test('updates the registration row through Weergave without offering the title or restricted fields', async () => {
    vi.spyOn(Storage.keyValue, 'getItem').mockResolvedValue(null);
    vi.spyOn(Storage.keyValue, 'setItem').mockResolvedValue(undefined);
    const { registration, settings } = createRows();
    const columns = getRegistrationColumns(settings);
    const listFields = columns.filter(column => column.id !== 'member.name');
    const Table = defineComponent({
        setup() {
            useContext().value.platform.config.featureFlags.push('table-list-view');
            const preferences = useTableViewPreferences('registration-list-test', listFields, ref(false), { 'list-row': () => [] });
            return () => [
                h(TableDisplayButton<PlatformRegistration>, {
                    columns, listFields, preferences, mobile: false, hasListRow: true,
                    sortBy: columns.find(column => column.id === 'registeredAt'), sortDirection: SortItemDirection.DESC,
                }),
                h(MemberListRow<PlatformRegistration>, { row: registration, columns: preferences.listColumns.value }),
            ];
        },
    });
    await renderInModalStack(new ComponentWithProperties(Table));
    const group = page.getByText('Welpen');
    await expect.element(group).toBeVisible();
    await page.getByRole('button', { name: 'Weergave' }).click();
    const field = (name: string) => page.getByRole('listbox').getByRole('option', { name, exact: true });
    await expect.element(page.getByRole('listbox', { name: 'Weergave' })).toBeVisible();
    expect(field('Naam').query()).toBeNull();
    expect(field('Te betalen').query()).toBeNull();
    expect(field('Taal').query()).not.toBeNull();
    const sort = page.getByRole('combobox', { name: 'Sorteren op' });
    expect(sort.getByRole('option', { name: 'Leeftijd' }).query()).not.toBeNull();
    expect(sort.getByRole('option', { name: 'Taal' }).query()).toBeNull();
    await field('Inschrijvingsgroep').click();
    await expect.element(group).not.toBeInTheDocument();
    expect(document.querySelector('.st-table-row-title')?.textContent.trim()).toBe('Anne Peeters');
    await field('Inschrijvingsgroep').click();
    await expect.element(group).toBeVisible();
});
