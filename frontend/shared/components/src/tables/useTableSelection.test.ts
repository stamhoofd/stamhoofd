import type { EmailRecipientSubfilter, StamhoofdFilter } from '@stamhoofd/structures';
import { baseInMemoryFilterCompilers, compileToInMemoryFilter, createInMemoryFilterCompiler, MemberDetails, MemberWithRegistrationsBlob, Platform, PlatformFamily, PlatformMember } from '@stamhoofd/structures';
import { expect, onTestFinished, test, vi } from 'vitest';
import { createApp, reactive, ref } from 'vue';
import { MemberActionBuilder } from '#members/classes/MemberActionBuilder.ts';
import type { TableActionSelection } from './classes/TableAction';
import { TableObjectFetcher } from './classes/TableObjectFetcher';
import { useTableSelection, VisibleRow } from './useTableSelection';

const camp = ['Kamp An', 'Kamp Bo', 'Kamp Cas'];
const others = ['Dirk', 'Els', 'Fien', 'Gust', 'Hanne'];

const filterCompilers = new Map([...baseInMemoryFilterCompilers, ['id', createInMemoryFilterCompiler('id')]]);

function createMember(name: string) {
    const family = new PlatformFamily({ platform: Platform.create({}) });
    const member = new PlatformMember({
        family,
        member: MemberWithRegistrationsBlob.create({ id: name, details: MemberDetails.create({ firstName: name }) }),
    });
    family.add(member);
    return member;
}

/** A members table of which the search and filter run in memory, like the server does. */
function useMembersTable(names = [...camp, ...others]) {
    const members = names.map(createMember);
    const matches = ({ filter, search }: { filter: StamhoofdFilter; search?: string | null }) => {
        const matchesFilter = compileToInMemoryFilter(filter, filterCompilers);
        return members.filter(member => matchesFilter(member) && member.id.includes(search ?? ''));
    };
    const table = reactive<object>(new TableObjectFetcher<PlatformMember>({
        objectFetcher: {
            fetch: async request => ({ results: matches(request) }),
            fetchCount: async request => matches(request).length,
        },
    })) as TableObjectFetcher<PlatformMember>;

    /** `loaded` limits the rows in the table: with 0 the count is not known yet either. */
    function show({ search = '', filter = null, loaded }: { search?: string; filter?: StamhoofdFilter; loaded?: number }) {
        table.searchQuery = search;
        table.baseFilter = filter;
        const results = matches({ search, filter });
        table.totalFilteredCount = loaded === 0 ? null : results.length;
        table.objects = results.slice(0, loaded);
    }
    show({});

    let selection!: ReturnType<typeof useTableSelection<PlatformMember>>;
    const app = createApp({
        setup() {
            selection = useTableSelection({ tableObjectFetcher: table, actions: [] }, ref(false), ref(true), vi.fn());
            return () => null;
        },
    });
    app.provide('reactive_navigation_present', vi.fn());
    app.mount(document.createElement('div'));
    onTestFinished(() => app.unmount());

    function toggle(names: string[], selected: boolean) {
        for (const name of names) {
            const row = new VisibleRow<PlatformMember>();
            row.value = members.find(member => member.id === name)!;
            selection.toggleRow(row, selected);
        }
    }

    return { selection, show, toggle, matches };
}

/** Runs the real SMS and mail actions, and returns the members they would reach. */
async function runActions(selection: TableActionSelection<PlatformMember>, matches: ReturnType<typeof useMembersTable>['matches']) {
    const present = vi.fn().mockResolvedValue(undefined);
    const builder = new MemberActionBuilder({
        present,
        context: { organization: null, platform: { language: null } },
        groups: [], organizations: [], categories: [], owner: {},
    } as unknown as ConstructorParameters<typeof MemberActionBuilder>[0]);

    await builder['getSmsAction']().handle(selection);
    const view = present.mock.calls[0][0];
    // The first time, the view can still be loading
    const { properties: { members } } = view.properties.promise ? await view.properties.promise() : view;
    const sms = members.map((member: MemberWithRegistrationsBlob) => member.id);

    await builder.openMail(selection);
    const { properties } = await present.mock.calls[1][0].components[0].properties.root.properties.promise();
    const allMembers: EmailRecipientSubfilter = properties.recipientFilterOptions[0].options[0].value[0];
    return { sms, mail: matches(allMembers).map(member => member.id) };
}

const campFilter = { id: { $in: camp } };

test.each([
    { name: 'a search with fewer exclusions than results', excluded: ['Kamp An'], query: { search: 'Kamp' } },
    { name: 'a search with as many exclusions as results', excluded: ['Kamp An', 'Dirk', 'Els'], query: { search: 'Kamp' } },
    { name: 'a search with more exclusions than results', excluded: ['Kamp An', 'Dirk', 'Els', 'Fien', 'Gust'], query: { search: 'Kamp' } },
    { name: 'a filter with more exclusions than results', excluded: ['Kamp An', 'Dirk', 'Els', 'Fien', 'Gust'], query: { filter: campFilter } },
    { name: 'a search that is not fully loaded', excluded: ['Kamp An', 'Dirk', 'Els', 'Fien', 'Gust'], query: { search: 'Kamp', loaded: 1 } },
])('keeps unchecked members out of actions after $name', async ({ excluded, query }) => {
    const { selection, show, toggle, matches } = useMembersTable();
    selection.isAllSelected.value = true;
    toggle(excluded, false);
    show(query);

    expect(selection.hasSelection.value).toBe(true);
    expect(selection.isAllSelected.value).toBe(false);
    expect(selection.getExpectedSelectionLength()).toBe(2);
    expect(await runActions(selection.buildSelectionObject(), matches)).toEqual({ sms: ['Kamp Bo', 'Kamp Cas'], mail: ['Kamp Bo', 'Kamp Cas'] });
});

test.each([
    { name: 'fully loaded', query: { search: 'Kamp' } },
    { name: 'partly loaded', query: { search: 'Kamp', loaded: 1 } },
    { name: 'still loading', query: { search: 'Kamp', loaded: 0 } },
])('does not fall back to everybody when every result is unchecked ($name)', async ({ query }) => {
    const { selection, show, toggle, matches } = useMembersTable();
    selection.isAllSelected.value = true;
    toggle(camp, false);
    show(query);

    expect(selection.isAllSelected.value).toBe(false);
    expect(await runActions(selection.buildSelectionObject(), matches)).toEqual({ sms: [], mail: [] });
});

test('keeps excluding an unchecked member that only matches the filter later', () => {
    const { selection, show, toggle, matches } = useMembersTable();
    selection.isAllSelected.value = true;
    toggle(['Kamp An', 'Dirk'], false);
    show({ search: 'Kamp' });

    const { filter } = selection.buildSelectionObject().filter;
    expect(matches({ filter }).map(member => member.id)).toEqual(['Kamp Bo', 'Kamp Cas', 'Els', 'Fien', 'Gust', 'Hanne']);
});

test('does not select everybody after opening the actions of a large selection during a search', () => {
    const large = Array.from({ length: 11 }, (_, i) => `Kamp ${i}`);
    const unchecked = Array.from({ length: 16 }, (_, i) => `Lid ${i}`);
    const { selection, show, toggle, matches } = useMembersTable([...large, ...unchecked]);
    const selected = () => matches(selection.buildSelectionObject().filter).map(member => member.id);

    selection.isAllSelected.value = true;
    toggle(unchecked, false);
    expect(selected()).toEqual(large);
    show({ search: 'Kamp' });
    expect(selected()).toEqual(large);

    // Shorter than the 16 exclusions, so the action gets the rows that are left
    const { markedRows, markedRowsAreSelected } = selection.buildSelectionObject();
    expect(markedRowsAreSelected).toBe(true);
    expect([...markedRows.keys()]).toEqual(large);
    show({});
    expect(selected()).toEqual(large);

    // The same for members that were checked one by one during the search
    selection.isAllSelected.value = false;
    show({ search: 'Kamp' });
    toggle(large.slice(1), true);
    expect(selected()).toEqual(large.slice(1));
    show({});
    expect(selected()).toEqual(large.slice(1));
});

test('does not show other search results as selected when the counts happen to match', async () => {
    const { selection, show, toggle, matches } = useMembersTable();
    toggle(['Dirk', 'Els', 'Fien'], true);
    show({ search: 'Kamp' });

    expect(selection.isAllSelected.value).toBe(false);
    expect(selection.hasSelection.value).toBe(false);
    expect(await runActions(selection.buildSelectionObject(), matches)).toEqual({ sms: [], mail: [] });
});

test('still uses every result when nothing was selected or unchecked', async () => {
    const { selection, show, matches } = useMembersTable();
    show({ search: 'Kamp' });

    expect(selection.hasSelection.value).toBe(false);
    expect(await runActions(selection.buildSelectionObject(), matches)).toEqual({ sms: camp, mail: camp });
});
