import STButton from '#actions/STButton.vue';
import STSearchBar from '#inputs/STSearchBar.vue';
import STContextMenu from '#overlays/STContextMenu.vue';
import STListItemDetail from '#typography/STListItemDetail.vue';
import STTag from '#typography/STTag.vue';
import STTitle from '#typography/STTitle.vue';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { expect, fireEvent, userEvent, within } from 'storybook/test';
import { computed, ref } from 'vue';
import STGroupHeader from './STGroupHeader.vue';
import STListItemSummary from './STListItemSummary.vue';
import './STSelectableListItem.stories.scss';
import STSelectableListItem from './STSelectableListItem.vue';
import STView from './STView.vue';

const rows = [
    { name: 'Lotte Peeters', number: '#1047', total: '€ 42,00', lines: '2× Spaghetti · Volwassene\n1× Spaghetti · Kind\n2× Dessertbuffet', method: 'Afhalen' },
    { name: 'Jan De Smet', number: '#1046', total: '€ 12,00', lines: '1× Spaghetti · Vegetarisch', warning: 'Niet betaald', method: 'Ter plaatse', late: true },
    { name: 'Familie Janssens-Verbruggen', number: '#1045', total: '€ 134,00', lines: '4× Spaghetti · Volwassene\n3× Spaghetti · Kind\n1× Spaghetti · Vegetarisch\n+ 2 andere artikels', note: 'We komen met acht personen, graag één lange tafel. Eén van de kinderen heeft een notenallergie.', method: 'Ter plaatse' },
    { name: 'Sofie Maes', number: '#1044', total: '€ 24,00', lines: '2× Spaghetti · Volwassene', method: 'Levering · Kerkstraat 12, 9000 Gent' },
    { name: 'Pieter Vermeulen', number: '#1043', total: '€ 17,00', lines: '1× Spaghetti · Kind\n1× Dessertbuffet', warning: 'Nog € 5,00', method: 'Afhalen', late: true },
    { name: 'An Lambrechts', number: '#1042', total: '€ 40,00', lines: '2× Spaghetti · Volwassene\n2× Spaghetti · Kind', method: 'Afhalen' },
    { name: 'Tom Claes', number: '#1041', total: '€ 22,00', lines: '1× Spaghetti · Volwassene\n1× Drankkaart', method: 'Ter plaatse', late: true },
    { name: 'Els Wouters', number: '#1040', total: '€ 36,00', lines: '3× Spaghetti · Volwassene', method: 'Afhalen' },
];

const rowActions = [
    { id: 'view', label: 'Bekijken', icon: 'eye' },
    { id: 'status', label: 'Status wijzigen', icon: 'flag' },
    { id: 'email', label: 'E-mailen', icon: 'email' },
    { id: 'export', label: 'Exporteren', icon: 'download' },
    { id: 'remove', label: 'Verwijderen', icon: 'trash', separator: true, destructive: true },
];
const selectionActions = [
    { id: 'all', label: 'Alles selecteren', icon: 'check-box' },
    { id: 'none', label: 'Alles deselecteren', icon: 'canceled' },
];

const meta = {
    title: 'Layout/STSelectableListItem',
    parameters: { layout: 'fullscreen' },
    args: { grouped: true, initialSelection: false },
    argTypes: { initialSelection: { control: false } },
    render: args => ({
        components: { STView, STTitle, STButton, STSearchBar, STGroupHeader, STSelectableListItem, STListItemSummary, STListItemDetail, STTag, STContextMenu },
        setup() {
            const groups = [
                { label: 'Nieuw', icon: 'new', variant: 'primary', rows: rows.slice(0, 3) },
                { label: 'In behandeling', icon: 'clock', variant: 'secondary', rows: rows.slice(3, 5) },
                { label: 'Voltooid', icon: 'success', variant: 'success', rows: rows.slice(5) },
            ];
            const items = groups.flatMap(group => group.rows.map(row => ({ ...row, status: group })));
            type Row = typeof items[number];
            const expanded = ref(groups.map(() => true));
            const query = ref('');
            const visible = computed(() => items.filter(row => row.name.toLowerCase().includes(query.value.toLowerCase())));
            const sections = computed(() => args.grouped
                ? groups.map((group, index) => ({ ...group, index, rows: visible.value.filter(row => row.status === group) })).filter(group => group.rows.length)
                : [{ label: 'Alle', index: 0, rows: visible.value }]);
            const rendered = computed(() => sections.value.flatMap(group => !args.grouped || expanded.value[group.index] ? group.rows : []));
            const selected = ref(new Set(args.initialSelection ? items.slice(0, 2) : []));
            const context = ref('');
            let anchor: Row | undefined = args.initialSelection ? items[0] : undefined;

            function toggle(row: Row, range = false) {
                if (range && anchor) {
                    const start = rendered.value.indexOf(anchor);
                    const end = rendered.value.indexOf(row);
                    if (start >= 0 && end >= 0) {
                        for (const item of rendered.value.slice(Math.min(start, end), Math.max(start, end) + 1)) {
                            selected.value.add(item);
                        }
                        return;
                    }
                }
                anchor = row;
                if (!selected.value.delete(row)) {
                    selected.value.add(row);
                }
            }

            function select(id: string) {
                for (const item of visible.value) {
                    if (id === 'all') {
                        selected.value.add(item);
                    } else {
                        selected.value.delete(item);
                    }
                }
                anchor = undefined;
            }

            return { args, sections, expanded, query, visible, context, selected, toggle, select, rowActions, selectionActions };
        },
        template: `
            <STView width="full" disable-pop disable-dismiss>
                <template #navigation-right>
                    <STButton variant="icon" icon="more" label="Meer acties" class="navigation" @click="$refs.selection.open($event)" />
                </template>
                <template #title>
                    <STTitle>Bestellingen<template #suffix>{{ visible.length }}</template></STTitle>
                </template>
                <STSearchBar v-model="query" />
                <section v-for="group in sections" :key="group.label" class="selection-example">
                    <STGroupHeader v-if="args.grouped"
                        v-model:expanded="expanded[group.index]" :label="group.label" :icon="group.icon" :variant="group.variant"
                        :count="group.rows.length" />
                    <template v-if="!args.grouped || expanded[group.index]">
                        <STSelectableListItem v-for="row in group.rows" :key="row.number"
                            :label="'Acties voor ' + row.name" :selection-label="'Selecteer ' + row.name"
                            :tooltip="row.name + ' ' + row.number + ' · ' + row.method" :selected="selected.has(row)" :contextual="context === row.number"
                            @update:selected="toggle(row)" @range="toggle(row, true)"
                            @click="$event.shiftKey ? toggle(row, true) : (context = row.number, $refs.rowMenu.open($event))"
                            @contextmenu.prevent="context = row.number; $refs.rowMenu.open($event)">
                            <STListItemSummary :title="row.name" :suffix="row.number" :value="row.total">
                                <template v-if="row.warning" #right>
                                    <STListItemDetail icon="warning" variant="warning" :label="row.warning" />
                                </template>
                                <STListItemDetail :label="row.lines" />
                                <STListItemDetail v-if="row.note" icon="feedback-line" :label="row.note" />
                                <template #footer>
                                    <STTag v-if="!args.grouped" :icon="row.status.icon" :variant="row.status.variant" :label="row.status.label" />
                                    <STTag icon="date-time" :label="row.late ? 'za 14 dec, 19:30 – 20:00' : 'za 14 dec, 18:00 – 18:30'" />
                                    <STTag icon="location" :label="row.method" />
                                </template>
                            </STListItemSummary>
                        </STSelectableListItem>
                    </template>
                </section>
                <STContextMenu ref="selection" label="Selectie" :actions="selectionActions" @select="select" />
                <STContextMenu ref="rowMenu" label="Rijacties" :actions="rowActions" @close="context = ''" />
            </STView>
        `,
    }),
} satisfies Meta<{ grouped: boolean; initialSelection: boolean }>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = { args: { grouped: false } };
export const Grouped: Story = {};
export const Selected: Story = { args: { initialSelection: true } };

export const Interaction: Story = {
    args: { grouped: false },
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);
        const menus = within(canvasElement.ownerDocument.body);
        const delivery = canvas.getByRole('button', { name: /Acties voor Sofie/ });
        await expect(delivery).toHaveAttribute('title', 'Sofie Maes #1044 · Levering · Kerkstraat 12, 9000 Gent');
        const boxes = canvas.getAllByRole('checkbox');
        await userEvent.click(boxes[1]!);
        await fireEvent.click(boxes[3]!, { shiftKey: true });
        for (const box of boxes.slice(1, 4)) {
            await expect(box).toBeChecked();
        }
        const row = canvas.getByRole('button', { name: /Acties voor Lotte/ });
        for (const contextClick of [false, true]) {
            if (contextClick) {
                await fireEvent.contextMenu(row, { clientX: 60, clientY: 200 });
            } else {
                await userEvent.click(row);
            }
            const menu = await menus.findByRole('group', { name: 'Rijacties' });
            await expect(menu).toBeVisible();
            await userEvent.keyboard('{Escape}');
            await expect(menus.queryByRole('group', { name: 'Rijacties' })).toBeNull();
            await expect(boxes[0]!).not.toBeChecked();
            await expect(canvas.getAllByRole('checkbox', { checked: true })).toHaveLength(3);
        }
        const more = canvas.getByRole('button', { name: 'Meer acties' });
        for (const label of ['Alles selecteren', 'Alles deselecteren']) {
            await userEvent.click(more);
            const actions = within(menus.getByRole('group', { name: 'Selectie' }));
            await userEvent.click(actions.getByRole('button', { name: label }));
            await expect(canvas.queryAllByRole('checkbox', { checked: true })).toHaveLength(label === 'Alles selecteren' ? boxes.length : 0);
        }
        await userEvent.click(boxes[3]!);
        await fireEvent.click(row, { shiftKey: true });
        await expect(menus.queryByRole('group', { name: 'Rijacties' })).toBeNull();
        await expect(canvas.getAllByRole('checkbox', { checked: true })).toEqual(boxes.slice(0, 4));
    },
};

export const CollapsedRange: Story = {
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);
        const header = canvas.getByRole('button', { name: /In behandeling/ });
        await userEvent.click(header);
        await userEvent.click(canvas.getByRole('checkbox', { name: /Jan De Smet/ }));
        await fireEvent.click(canvas.getByRole('checkbox', { name: /An Lambrechts/ }), { shiftKey: true });
        await userEvent.click(header);
        await expect(canvas.getByRole('checkbox', { name: /Familie/ })).toBeChecked();
        await expect(canvas.getByRole('checkbox', { name: /Sofie/ })).not.toBeChecked();
        await expect(canvas.getByRole('checkbox', { name: /Pieter/ })).not.toBeChecked();
    },
};

export const CollapsedAnchor: Story = {
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);
        const header = canvas.getByRole('button', { name: /Nieuw/ });
        const checkbox = (name: RegExp) => canvas.getByRole('checkbox', { name });
        await userEvent.click(checkbox(/Jan De Smet/));
        await userEvent.click(header);
        await expect(canvas.queryByRole('checkbox', { name: /Jan De Smet/ })).toBeNull();
        await fireEvent.click(checkbox(/Sofie/), { shiftKey: true });
        await userEvent.click(header);
        const jan = checkbox(/Jan De Smet/);
        const sofie = checkbox(/Sofie/);
        await expect(canvas.getAllByRole('checkbox', { checked: true })).toEqual([jan, sofie]);
        const an = checkbox(/An Lambrechts/);
        await fireEvent.click(an, { shiftKey: true });
        await expect(canvas.getAllByRole('checkbox', { checked: true })).toEqual([jan, sofie, checkbox(/Pieter/), an]);
    },
};

export const FilteredRange: Story = {
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);
        const search = canvas.getByRole('searchbox');
        await userEvent.click(canvas.getByRole('checkbox', { name: /Lotte/ }));
        await userEvent.type(search, 'p');
        await expect(canvas.getAllByRole('checkbox')).toHaveLength(2);
        await fireEvent.click(canvas.getByRole('checkbox', { name: /Pieter/ }), { shiftKey: true });
        await userEvent.clear(search);
        await expect(canvas.getAllByRole('checkbox')).toHaveLength(rows.length);
        await expect(canvas.getAllByRole('checkbox', { checked: true })).toEqual([
            canvas.getByRole('checkbox', { name: /Lotte/ }),
            canvas.getByRole('checkbox', { name: /Pieter/ }),
        ]);
    },
};

export const FilteredSelection: Story = {
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);
        const menus = within(canvasElement.ownerDocument.body);
        const search = canvas.getByRole('searchbox');
        const more = canvas.getByRole('button', { name: 'Meer acties' });
        await userEvent.click(canvas.getByRole('checkbox', { name: /Lotte/ }));
        for (const label of ['Alles selecteren', 'Alles deselecteren']) {
            await userEvent.type(search, 'Jan');
            await expect(canvas.getAllByRole('checkbox')).toHaveLength(2);
            await userEvent.click(more);
            const actions = within(menus.getByRole('group', { name: 'Selectie' }));
            await userEvent.click(actions.getByRole('button', { name: label }));
            await userEvent.clear(search);
            await expect(canvas.getAllByRole('checkbox')).toHaveLength(rows.length);
            const checked = canvas.getAllByRole('checkbox', { checked: true });
            await expect(checked.map(box => box.getAttribute('aria-label'))).toEqual(label === 'Alles selecteren'
                ? ['Selecteer Lotte Peeters', 'Selecteer Jan De Smet', 'Selecteer Familie Janssens-Verbruggen']
                : ['Selecteer Lotte Peeters']);
        }
    },
};

export const CollapsedSelection: Story = {
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);
        const menus = within(canvasElement.ownerDocument.body);
        const header = canvas.getByRole('button', { name: /In behandeling/ });
        await userEvent.click(header);
        await expect(canvas.queryByRole('checkbox', { name: /Sofie/ })).toBeNull();
        await userEvent.click(canvas.getByRole('button', { name: 'Meer acties' }));
        const actions = within(menus.getByRole('group', { name: 'Selectie' }));
        await userEvent.click(actions.getByRole('button', { name: 'Alles selecteren' }));
        await userEvent.click(header);
        await expect(canvas.getAllByRole('checkbox', { checked: true })).toHaveLength(rows.length);
    },
};
