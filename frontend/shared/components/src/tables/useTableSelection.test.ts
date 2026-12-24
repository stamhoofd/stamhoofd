import type { EmailRecipientSubfilter, StamhoofdFilter } from '@stamhoofd/structures';
import { baseInMemoryFilterCompilers, compileToInMemoryFilter, createInMemoryFilterCompiler, MemberDetails, MemberWithRegistrationsBlob, Platform, PlatformFamily, PlatformMember } from '@stamhoofd/structures';
import { expect, onTestFinished, test, vi } from 'vitest';
import { createApp, reactive, ref } from 'vue';
import { MemberActionBuilder } from '#members/classes/MemberActionBuilder.ts';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import type { TableActionSelection } from './classes/TableAction';
import { AsyncTableAction, InMemoryTableAction } from './classes/TableAction';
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
    const fetch = vi.fn(async (request: { filter: StamhoofdFilter; search?: string | null }) => ({ results: matches(request) }));
    const fetchCount = vi.fn(async (request: { filter: StamhoofdFilter; search?: string | null }) => matches(request).length);
    const assertActionAccess = vi.fn(async () => {});
    const present = vi.fn();
    const table = reactive<object>(new TableObjectFetcher<PlatformMember>({
        objectFetcher: {
            fetch,
            fetchCount,
            assertActionAccess,
        },
    })) as TableObjectFetcher<PlatformMember>;

    /** `loaded` limits the rows in the table: with 0 the count is not known yet either. `collapsed` rows only count for the total. */
    function show({ search = '', filter = null, loaded, collapsed = [] }: { search?: string; filter?: StamhoofdFilter; loaded?: number; collapsed?: string[] }) {
        table.searchQuery = search;
        table.baseFilter = filter;
        const results = matches({ search, filter: table.filter });
        table.totalFilteredCount = loaded === 0 ? null : results.length;
        table.objects = results.filter(member => !collapsed.includes(member.id)).slice(0, loaded);
    }
    show({});

    let selection!: ReturnType<typeof useTableSelection<PlatformMember>>;
    const app = createApp({
        setup() {
            selection = useTableSelection({ tableObjectFetcher: table, actions: [] }, ref(false), ref(true), vi.fn());
            return () => null;
        },
    });
    app.provide('reactive_navigation_present', present);
    app.mount(document.createElement('div'));
    onTestFinished(() => app.unmount());

    function toggle(names: string[], selected: boolean) {
        for (const name of names) {
            const row = new VisibleRow<PlatformMember>();
            row.value = members.find(member => member.id === name)!;
            selection.toggleRow(row, selected);
        }
    }

    return { selection, show, toggle, matches, fetch, fetchCount, assertActionAccess, present, members, fetcher: table };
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

test('does not show other search results as selected when the counts happen to match', () => {
    const { selection, show, toggle, matches } = useMembersTable();
    toggle(['Dirk', 'Els', 'Fien'], true);
    show({ search: 'Kamp' });

    expect(selection.isAllSelected.value).toBe(false);
    expect(selection.hasSelection.value).toBe(false);
    expect(matches(selection.buildSelectionObject().filter)).toEqual([]);
});

test('still uses every result when nothing was selected or unchecked', async () => {
    const { selection, show, matches } = useMembersTable();
    show({ search: 'Kamp' });

    expect(selection.hasSelection.value).toBe(false);
    expect(await runActions(selection.buildSelectionObject(), matches)).toEqual({ sms: camp, mail: camp });
});

/** Runs an action on the rows in memory and an action on the filter, and returns the members they reach. Answers the warning with `confirm`. */
function useSelectionActions(table: ReturnType<typeof useMembersTable>, { confirm = true } = {}) {
    const confirmSpy = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(confirm);
    const messages: CenteredMessage[] = [];
    CenteredMessage.addListener(messages, message => messages.push(message));
    onTestFinished(() => {
        confirmSpy.mockRestore();
        CenteredMessage.removeListener(messages);
    });

    async function run(build = () => table.selection.buildSelectionObject()) {
        const inMemory = vi.fn<(members: PlatformMember[]) => void>();
        const async = vi.fn<(selection: TableActionSelection<PlatformMember>) => void>();
        await new InMemoryTableAction<PlatformMember>({ allowAutoSelectAll: false, handler: inMemory }).handle(build());
        await new AsyncTableAction<PlatformMember>({ handler: async }).handle(build());
        return {
            inMemory: inMemory.mock.calls[0]?.[0].map(member => member.id) ?? null,
            async: async.mock.calls[0] ? table.matches(async.mock.calls[0][0].filter).map(member => member.id) : null,
        };
    }
    return { run, confirm: confirmSpy, messages };
}

const partlyVisible = [
    { name: 'fully loaded', query: { search: 'Kamp' } },
    { name: 'partly loaded', query: { search: 'Kamp', loaded: 1 } },
    { name: 'still loading', query: { search: 'Kamp', loaded: 0 } },
    { name: 'with a collapsed group', query: { search: 'Kamp', collapsed: ['Kamp Cas'] } },
    { name: 'a partly loaded filter', query: { filter: campFilter, loaded: 1 } },
];

test.each(partlyVisible)('warns about checked members outside the results and leaves them out ($name)', async ({ query }) => {
    const table = useMembersTable();
    const { run, confirm } = useSelectionActions(table);
    table.toggle(['Dirk', 'Kamp An', 'Kamp Cas'], true);
    table.show(query);

    expect(await run()).toEqual({ inMemory: ['Kamp An', 'Kamp Cas'], async: ['Kamp An', 'Kamp Cas'] });
    // Once per action
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(confirm.mock.calls[0][0]).toMatchObject({
        title: $t('1 aangevinkte rij wordt niet meegenomen'),
        confirmText: $t('Doorgaan met {count} rijen', { count: '2' }),
    });

    // The checks stay for after the search
    table.show({});
    expect(await run()).toEqual({ inMemory: ['Dirk', 'Kamp An', 'Kamp Cas'], async: ['Kamp An', 'Kamp Cas', 'Dirk'] });
    expect(confirm).toHaveBeenCalledTimes(2);
});

test('does nothing after cancelling the warning', async () => {
    const table = useMembersTable();
    const { run, confirm } = useSelectionActions(table, { confirm: false });
    table.toggle(['Dirk', 'Els', 'Kamp An'], true);
    table.show({ search: 'Kamp', loaded: 1 });

    expect(await run()).toEqual({ inMemory: null, async: null });
    expect(confirm.mock.calls[0][0]).toMatchObject({
        title: $t('{count} aangevinkte rijen worden niet meegenomen', { count: '2' }),
        confirmText: $t('Doorgaan met 1 rij'),
    });
    table.show({});
    expect([...table.selection.buildSelectionObject().markedRows.keys()]).toEqual(['Dirk', 'Els', 'Kamp An']);
});

test.each(partlyVisible)('does not warn when every checked member is in the results ($name)', async ({ query }) => {
    const table = useMembersTable();
    const { run, confirm } = useSelectionActions(table);
    table.toggle(['Kamp An', 'Kamp Cas'], true);
    table.show(query);

    expect(await run()).toEqual({ inMemory: ['Kamp An', 'Kamp Cas'], async: ['Kamp An', 'Kamp Cas'] });
    expect(confirm).not.toHaveBeenCalled();
});

test.each(partlyVisible)('explains that no checked member is in the results ($name)', async ({ query }) => {
    const table = useMembersTable();
    const { run, confirm, messages } = useSelectionActions(table);
    table.toggle(['Dirk', 'Els'], true);
    table.show(query);

    expect(table.selection.hasActionSelection.value).toBe(true);
    expect(await run()).toEqual({ inMemory: null, async: null });
    expect(confirm).not.toHaveBeenCalled();
    expect(messages).toHaveLength(2);
    expect(messages[0].title).toBe($t('Geen enkele aangevinkte rij voldoet aan je zoekopdracht of filters'));
    expect(messages[0].buttons.map(button => button.text)).toEqual([$t('%9b')]);
});

test('does nothing when the checked members cannot be compared with the search', async () => {
    const table = useMembersTable();
    const { run, confirm, messages } = useSelectionActions(table);
    table.toggle(['Dirk', 'Kamp An', 'Kamp Cas'], true);
    table.show({ search: 'Kamp', loaded: 1 });

    const handler = vi.fn();
    for (const action of [new InMemoryTableAction<PlatformMember>({ handler }), new AsyncTableAction<PlatformMember>({ handler })]) {
        for (const request of [table.fetch, table.fetchCount]) {
            request.mockRejectedValueOnce(new Error('Offline'));
            await expect(action.handle(table.selection.buildSelectionObject())).rejects.toThrow('Offline');
        }
    }
    expect(handler).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
    expect(messages).toEqual([]);

    // Trying again works
    expect(await run()).toEqual({ inMemory: ['Kamp An', 'Kamp Cas'], async: ['Kamp An', 'Kamp Cas'] });
});

test('does not hand on the filter of a member that was left out', async () => {
    const table = useMembersTable();
    useSelectionActions(table);
    table.toggle(['Dirk', 'Kamp An', 'Kamp Cas'], true);
    table.show({ search: 'Kamp', filter: campFilter, loaded: 1 });

    const handler = vi.fn<(selection: TableActionSelection<PlatformMember>) => void>();
    await new AsyncTableAction<PlatformMember>({ handler }).handle(table.selection.buildSelectionObject());
    const { filter } = handler.mock.calls[0][0].filter;
    expect(JSON.stringify(filter)).not.toContain('Dirk');
    expect(JSON.stringify(filter)).toContain(JSON.stringify(campFilter));
});

test('stops an action when access is lost while the warning is open', async () => {
    const table = useMembersTable();
    const { confirm } = useSelectionActions(table);
    table.toggle(['Dirk', 'Kamp An'], true);
    table.show({ search: 'Kamp' });
    confirm.mockImplementation(async () => {
        table.assertActionAccess.mockRejectedValue(new Error('No access'));
        return true;
    });

    const handler = vi.fn();
    for (const action of [new InMemoryTableAction<PlatformMember>({ handler }), new AsyncTableAction<PlatformMember>({ handler })]) {
        table.assertActionAccess.mockResolvedValue();
        await expect(action.handle(table.selection.buildSelectionObject())).rejects.toThrow('No access');
    }
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(handler).not.toHaveBeenCalled();
});

test('can clear the checks from the row menu without a warning', async () => {
    const table = useMembersTable();
    const { confirm } = useSelectionActions(table);
    table.toggle(['Dirk', 'Kamp An'], true);
    table.show({ search: 'Kamp' });
    const row = new VisibleRow<PlatformMember>();
    row.value = table.members[0];
    row.cachedSelectionValue = true;
    await table.selection.onRightClickRow(row, new MouseEvent('contextmenu'));

    const { actions, selection } = table.present.mock.calls[0][0].components[0].properties;
    await actions.find((action: AsyncTableAction<PlatformMember>) => action.name === $t('%12A')).handle(selection);
    expect(confirm).not.toHaveBeenCalled();
    table.show({});
    expect(table.selection.hasSelection.value).toBe(false);
});

test('leaves out checked members that are gone from the list, without blaming a search', async () => {
    const table = useMembersTable();
    const { run, confirm, messages } = useSelectionActions(table);
    table.toggle(['Dirk', 'Kamp An'], true);
    // Like an unsubscribed member: still exists, but not in this list
    table.fetcher.objectFetcher.requiredFilter = { id: { $neq: 'Kamp An' } };
    table.show({ loaded: 1 });
    expect(await run()).toEqual({ inMemory: ['Dirk'], async: ['Dirk'] });
    table.show({ search: 'D' });
    expect(await run()).toEqual({ inMemory: ['Dirk'], async: ['Dirk'] });
    expect(confirm).not.toHaveBeenCalled();

    table.members.splice(table.members.findIndex(member => member.id === 'Dirk'), 1);
    table.show({});
    expect(await run()).toEqual({ inMemory: null, async: null });
    expect(confirm).not.toHaveBeenCalled();
    expect(messages.map(message => message.title)).toEqual(Array(2).fill($t('De aangevinkte rijen staan niet meer in deze lijst')));
});

test('only checks members that are not loaded, and keeps the members in memory', async () => {
    const table = useMembersTable();
    const { run, confirm } = useSelectionActions(table);
    table.toggle(['Dirk', 'Kamp An'], true);
    const dirk = table.members.find(member => member.id === 'Dirk')!;

    // Loaded, a single unchecked row, and everything except
    table.show({ loaded: 5 });
    await run();
    table.show({ search: 'Kamp', loaded: 1 });
    expect(await run(() => table.selection.buildSelectionObject([dirk], true))).toMatchObject({ inMemory: ['Dirk'] });
    table.selection.isAllSelected.value = true;
    table.toggle(['Dirk', 'Kamp An'], false);
    await new AsyncTableAction<PlatformMember>({ handler: vi.fn() }).handle(table.selection.buildSelectionObject());
    expect(table.fetch).not.toHaveBeenCalled();
    expect(table.fetchCount).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();

    table.selection.isAllSelected.value = false;
    table.show({});
    table.toggle(['Kamp Bo'], true);
    const original = [...table.selection.buildSelectionObject().markedRows.values()];
    table.fetch.mockResolvedValueOnce({ results: [createMember('Kamp Bo')] });
    table.show({ search: 'Kamp', loaded: 1 });
    const handler = vi.fn();
    await new InMemoryTableAction<PlatformMember>({ handler }).handle(table.selection.buildSelectionObject());
    expect(handler.mock.calls[0][0][0]).toBe(original[0]);
});

test('checks a large selection in short requests', async () => {
    const large = Array.from({ length: 1_020 }, (_, i) => `Kamp ${i}`);
    const table = useMembersTable([...large, ...others]);
    const { run, confirm } = useSelectionActions(table);
    table.toggle([...large, 'Dirk'], true);
    table.show({ search: 'Kamp', loaded: 10 });

    expect((await run()).inMemory).toEqual(large);
    expect(confirm.mock.calls[0][0].confirmText).toBe($t('Doorgaan met {count} rijen', { count: '1020' }));
    for (const [request] of [...table.fetch.mock.calls, ...table.fetchCount.mock.calls]) {
        expect(JSON.stringify(request.filter).length).toBeLessThan(1_000);
    }
});

test('does not disable an action based on members that are not checked yet', () => {
    const table = useMembersTable();
    const action = new InMemoryTableAction<PlatformMember>({ allowAutoSelectAll: false, handler: vi.fn(), disableIfAll: member => member.id === 'Dirk' });
    table.toggle(['Dirk'], true);
    expect(action.isDisabled(true, table.selection.buildSelectionObject())).toBe(true);
    table.show({ search: 'Kamp', loaded: 1 });
    expect(action.isDisabled(true, table.selection.buildSelectionObject())).toBe(false);
});
