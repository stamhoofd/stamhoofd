import { ComponentWithProperties, ModalStackComponent } from '@stamhoofd/browser-navigation';
import { useIsPhone } from '@stamhoofd/web-environment/WebEnvironment';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { computed, defineComponent, provide, reactive, ref, watch } from 'vue';
import STFilterButton from '#actions/STFilterButton.vue';
import STDropdown from '#inputs/STDropdown.vue';
import STSearchBar from '#inputs/STSearchBar.vue';
import STSegmentedControl from '#inputs/STSegmentedControl.vue';
import STView from '#layout/STView.vue';
import STTableGroupHeader from '#layout/STTableGroupHeader.vue';
import STTableRow from '#layout/STTableRow.vue';
import STTableRowFooter from '#layout/STTableRowFooter.vue';
import STTableRowTitle from '#layout/STTableRowTitle.vue';
import STSecondaryText from '#typography/STSecondaryText.vue';
import STTag from '#typography/STTag.vue';
import STTitle from '#typography/STTitle.vue';
import STBottomSheet from './STBottomSheet.vue';
import STMenu from './STMenu.vue';
import STMenuItem from './STMenuItem.vue';
import STMenuSection from './STMenuSection.vue';
import './Weergave.stories.scss';
import STSheet from './STSheet.vue';

const WeergaveDropdown = {
    components: { STDropdown },
    inheritAttrs: false,
    props: { label: { type: String, required: true } },
    template: `
        <label class="display-field">
            <span>{{ label }}</span>
            <STDropdown v-bind="$attrs" :label="label" width="full">
                <slot />
            </STDropdown>
        </label>
    `,
};

const tagFields = ['Status', 'Tijdstip', 'Methode', 'Betaalmethode', 'E-mailadres', 'Telefoon', 'Besteldatum'];
const fields = ['Artikels', 'Opmerking', ...tagFields, 'Totaal', 'Te betalen'];
const columns = ['#', 'Naam', ...fields];
const orders = ['Lotte Peeters', 'Jan De Smet', 'Familie Janssens-Verbruggen', 'Sofie Maes', 'Pieter Vermeulen', 'An Lambrechts', 'Tom Claes'].map((name, i): Record<string, string> => ({
    '#': String([1047, 1046, 1045, 1043, 1044, 1042, 1041][i]),
    'Naam': name,
    'Artikels': ['2× Spaghetti · Volwassene\n1× Spaghetti · Kind\n2× Dessertbuffet', '1× Spaghetti · Vegetarisch', '4× Spaghetti · Volwassene\n3× Spaghetti · Kind\n1× Spaghetti · Vegetarisch\n+ 2 andere artikels'][i] ?? '2× Spaghetti · Volwassene',
    'Opmerking': i === 2 ? 'We komen met acht personen, graag één lange tafel.' : '',
    'Status': i < 3 ? 'Nieuw' : i < 5 ? 'In behandeling' : 'Voltooid',
    'Tijdstip': i % 2 ? 'za 14 dec, 19:30 – 20:00' : 'za 14 dec, 18:00 – 18:30',
    'Methode': i % 2 ? 'Ter plaatse' : 'Afhalen',
    'Betaalmethode': i === 1 || i === 4 ? 'Overschrijving' : 'Bancontact',
    'E-mailadres': 'gast' + i + '@example.com',
    'Telefoon': '04•• •• •• 33',
    'Besteldatum': 'Vandaag, 19:0' + (7 - i),
    'Totaal': '€ ' + [42, 12, 134, 24, 17, 40, 22][i] + ',00',
    'Te betalen': i === 1 ? 'Niet betaald' : i === 4 ? 'Nog € 5,00' : '',
}));

const directions: Record<string, string[]> = {
    'Status': ['Nieuw eerst', 'Voltooid eerst'],
    'Tijdstip': ['Vroegste eerst', 'Laatste eerst'],
    'Besteldatum': ['Nieuwste eerst', 'Oudste eerst'],
    '#': ['Hoogste eerst', 'Laagste eerst'],
};
const statusStyles = {
    'Nieuw': { icon: 'new', variant: 'primary' },
    'In behandeling': { icon: 'clock', variant: 'tertiary' },
    'Voltooid': { icon: 'success', variant: 'success' },
} as const;
const icons = {
    'Tijdstip': 'date-time',
    'Methode': 'location',
    'Betaalmethode': 'card',
    'E-mailadres': 'email',
    'Telefoon': 'smartphone',
    'Besteldatum': 'calendar',
};

function preferences(checked: string[], sort: string) {
    return { visible: Object.fromEntries(columns.map(field => [field, checked.includes(field)])), sort, order: '0' };
}

type Example = { grouped: boolean; columnsOnly: boolean; columnsSelected: boolean; selectionMode: boolean; openOrder: (number: string) => void };

function example(args: Example) {
    return defineComponent({
        components: { STView, STSheet, STFilterButton, STSearchBar, WeergaveDropdown, STSegmentedControl, STTableRow, STMenu, STMenuItem, STMenuSection, STTitle, STTableRowTitle, STTableRowFooter, STSecondaryText, STTag, STTableGroupHeader },
        setup() {
            const phone = useIsPhone();
            const anchor = ref<HTMLElement>();
            const open = ref(false);
            watch(open, (visible) => {
                if (!visible) {
                    anchor.value?.focus();
                }
            }, { flush: 'post' });
            const mode = ref(args.columnsSelected ? 'Kolommen' : 'Lijst');
            const list = computed(() => !args.columnsOnly && (phone || mode.value === 'Lijst'));
            const layouts = reactive({
                list: preferences(['Artikels', 'Opmerking', 'Tijdstip', 'Methode', 'Totaal', 'Te betalen', ...args.grouped ? [] : ['Status']], 'Besteldatum'),
                columns: preferences(['#', 'Naam', 'Status', 'Tijdstip', 'Methode', 'Te betalen'], '#'),
            });
            const current = computed(() => list.value ? layouts.list : layouts.columns);
            const visibleColumns = computed(() => columns.filter(field => layouts.columns.visible[field]));
            const group = ref(args.grouped ? 'Status' : '');
            const groupOrder = ref('0');
            const grouped = computed(() => list.value && !!group.value);
            const search = ref('');
            const selected = reactive<Record<string, boolean>>({});
            const selectsOnClick = computed(() => phone && args.selectionMode);
            function clickRow(number: string) {
                if (selectsOnClick.value) {
                    selected[number] = !selected[number];
                } else {
                    args.openOrder(number);
                }
            }

            const matches = computed(() => orders.filter(row => row.Naam.toLowerCase().includes(search.value.toLowerCase())));
            const count = computed(() => matches.value.length);
            const groups = computed(() => {
                const { sort, order } = current.value;
                const rows = [...matches.value];
                rows.sort((a, b) => b[sort].localeCompare(a[sort], 'nl', { numeric: true }));
                if (order === '1') {
                    rows.reverse();
                }
                const key = grouped.value ? group.value : '';
                const names = key === 'Status'
                    ? Object.keys(statusStyles)
                    : Array.from(new Set(rows.map(row => row[key] ?? ''))).sort();
                if (groupOrder.value === '1') {
                    names.reverse();
                }
                return names.map(name => ({
                    name,
                    rows: rows.filter(row => !key || row[key] === name),
                })).filter(section => section.rows.length);
            });
            return { count, anchor, open, phone, args, mode, list, current, fields, tagFields, columns, visibleColumns, directions, group, groupOrder, grouped, statusStyles, icons, search, selected, groups, selectsOnClick, clickRow };
        },
        template: `
            <STView title="Bestellingen" width="full" disable-pop disable-dismiss>
                <template #title><STTitle>Bestellingen<template #suffix>{{ count }}</template></STTitle></template>
                <STSearchBar v-model="search" placeholder="Zoeken">
                    <STFilterButton disabled />
                    <STFilterButton label="Weergave" icon="sliders" :active="grouped" active-description="Groepering actief" aria-haspopup="dialog"
                        :aria-expanded="open" @click="anchor = $event.currentTarget; open = true" />
                </STSearchBar>
                <template v-for="section in groups" :key="section.name">
                    <STTableGroupHeader v-if="grouped" :label="section.name" :count="section.rows.length"
                        v-bind="group === 'Status' ? statusStyles[section.name] : {}" />
                    <template v-if="list">
                        <STTableRow v-for="row in section.rows" :key="row['#']" v-model:selected="selected[row['#']]"
                            :label="(selectsOnClick ? (selected[row['#']] ? 'Deselecteer ' : 'Selecteer ') : 'Open ') + row.Naam"
                            :selection-label="!phone || args.selectionMode ? 'Selecteer ' + row.Naam : undefined"
                            @click="clickRow(row['#'])">
                            <STTableRowTitle :title="row.Naam" :suffix="'#' + row['#']" :value="current.visible.Totaal ? row.Totaal : ''">
                                <template v-if="current.visible['Te betalen'] && row['Te betalen']" #right>
                                    <STSecondaryText icon="warning" variant="warning" :label="row['Te betalen']" />
                                </template>
                            </STTableRowTitle>
                            <STSecondaryText v-if="current.visible.Artikels" :label="row.Artikels" />
                            <STSecondaryText v-if="current.visible.Opmerking && row.Opmerking" :label="row.Opmerking" />
                            <STTableRowFooter v-if="tagFields.some(field => current.visible[field])">
                                <template v-for="field in tagFields" :key="field">
                                    <STTag v-if="current.visible[field]" v-bind="field === 'Status' ? statusStyles[row.Status] : { icon: icons[field] }" :label="row[field]" />
                                </template>
                            </STTableRowFooter>
                        </STTableRow>
                    </template>
                    <div v-else style="overflow: auto">
                        <table class="display-columns">
                            <thead><tr><th v-for="field in visibleColumns" :key="field">{{ field }}</th></tr></thead>
                            <tbody><tr v-for="row in section.rows" :key="row['#']">
                                <td v-for="field in visibleColumns" :key="field">{{ row[field] }}</td>
                            </tr></tbody>
                        </table>
                    </div>
                </template>
            </STView>
            <STSheet v-if="open" v-model:open="open" :anchor="anchor" title="Weergave" close-label="Sluiten" :variant="phone ? 'bottom-sheet' : 'menu'" @keydown.esc.stop.prevent="open = false">
                <STMenu label="Weergave" disable-pop>
                    <template #prefix>
                        <div class="display-settings">
                            <STSegmentedControl v-if="!phone && !args.columnsOnly" v-model="mode" size="small" :items="['Kolommen', 'Lijst']" />
                            <div class="display-fields">
                                <WeergaveDropdown :model-value="list ? group : ''" label="Groeperen op" :disabled="!list" @update:model-value="group = $event; groupOrder = '0'">
                                    <option value="">Niet groeperen</option>
                                    <option v-for="field in ['Status', 'Methode', 'Tijdstip', 'Betaalmethode']" :key="field">{{ field }}</option>
                                </WeergaveDropdown>
                                <WeergaveDropdown :model-value="grouped ? groupOrder : '0'" @update:model-value="groupOrder = $event" label="Volgorde groepen" :disabled="!grouped">
                                    <option v-for="(label, i) in grouped ? directions[group] || ['A tot Z', 'Z tot A'] : ['–']" :key="label" :value="String(i)">{{ label }}</option>
                                </WeergaveDropdown>
                                <WeergaveDropdown v-model="current.sort" label="Sorteren op">
                                    <option>Besteldatum</option><option>#</option>
                                </WeergaveDropdown>
                                <WeergaveDropdown v-model="current.order" label="Volgorde rijen">
                                    <option v-for="(label, i) in directions[current.sort]" :key="label" :value="String(i)">{{ label }}</option>
                                </WeergaveDropdown>
                            </div>
                        </div>
                    </template>
                    <STMenuSection :title="list ? 'Zichtbare gegevens' : 'Kolommen'">
                        <STMenuItem v-for="field in list ? fields : columns" :key="field" :label="field" :aria-label="field"
                            check="checkbox" :checked="current.visible[field]"
                            :disabled="!list && visibleColumns.length === 1 && current.visible[field]"
                            @click="current.visible[field] = !current.visible[field]" />
                    </STMenuSection>
                </STMenu>
            </STSheet>
        `,
    });
}

const meta = {
    title: 'Overlays/Weergave',
    argTypes: { grouped: { control: false }, columnsSelected: { control: false } },
    args: { grouped: false, columnsOnly: false, columnsSelected: false, selectionMode: false, openOrder: fn() },
    render: (args: Example) => ({
        components: { ModalStackComponent },
        setup() {
            provide('navigation_bottomSheetSurface', STBottomSheet);
            return { root: new ComponentWithProperties(example(args)) };
        },
        template: '<KeepAlive><ModalStackComponent :root="root" /></KeepAlive>',
    }),
} satisfies Meta<Example>;

export default meta;
type Story = StoryObj<Example>;

export const Lijst: Story = {};
export const Statusgroepen: Story = { args: { grouped: true } };
export const Kolommen: Story = { args: { columnsSelected: true } };
export const ZonderEigenRij: Story = {
    args: { columnsOnly: true },
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);
        const trigger = canvas.getByRole('button', { name: 'Weergave' });
        await userEvent.click(trigger);
        const sheet = within(canvas.getByRole('dialog', { name: 'Weergave' }));
        await expect(sheet.queryByRole('radiogroup')).toBeNull();
        await expect(sheet.getByRole('combobox', { name: 'Groeperen op' })).toBeDisabled();
        await expect(sheet.getByRole('combobox', { name: 'Volgorde groepen' })).toBeDisabled();
        await userEvent.keyboard('{Escape}');
        await expect(canvas.queryByRole('dialog')).toBeNull();
        await expect(trigger).toHaveFocus();
        await expect(canvas.getByRole('table')).toBeVisible();
        for (const row of canvas.getAllByRole('row').slice(1, 3)) {
            const cell = within(row).getAllByRole('cell')[0]!;
            await expect(getComputedStyle(cell).borderTopStyle).toBe('solid');
        }
    },
};
export const Smartphone: Story = {
    args: { grouped: true, columnsSelected: true },
    globals: { viewport: { value: 'phone', isRotated: false } },
    play: async ({ canvasElement, args }) => {
        const canvas = within(canvasElement);
        const first = within(canvas.getAllByRole('article')[0]!);
        await expect(canvas.getAllByRole('heading', { level: 2 }).map(heading => heading.textContent?.replace(/\s/g, ''))).toEqual(['Nieuw3', 'Inbehandeling2', 'Voltooid2']);
        await expect(first.getByText('Afhalen')).toBeVisible();
        await expect(canvas.queryAllByRole('checkbox')).toHaveLength(args.selectionMode ? orders.length : 0);
        if (args.selectionMode) {
            const checkbox = first.getByRole('checkbox');
            await userEvent.click(first.getByRole('button', { name: /^Selecteer / }));
            await expect(checkbox).toBeChecked();
            await userEvent.click(first.getByRole('button', { name: /^Deselecteer / }));
            await expect(checkbox).not.toBeChecked();
        } else {
            await expect(canvas.getAllByRole('button', { name: /^Open / })).toHaveLength(orders.length);
        }
        const trigger = canvas.getByRole('button', { name: 'Weergave' });
        await userEvent.click(trigger);
        await expect(canvas.getByRole('combobox', { name: 'Groeperen op' })).not.toHaveFocus();
        await userEvent.click(canvas.getByTestId('bottom-sheet-backdrop'));
        await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull());
        await expect(trigger).toHaveFocus();
        for (const visible of [true, false]) {
            await userEvent.click(trigger);
            const sheet = within(canvas.getByRole('dialog', { name: 'Weergave' }));
            await expect(sheet.queryByRole('radiogroup')).toBeNull();
            await expect(within(sheet.getByRole('listbox')).getAllByRole('option')).toHaveLength(fields.length);
            const method = within(sheet.getByRole('listbox')).getByRole('option', { name: 'Methode' });
            await expect(method).toHaveAttribute('aria-checked', String(visible));
            await userEvent.click(method);
            await userEvent.click(canvas.getByTestId('bottom-sheet-backdrop'));
            await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull());
            await expect(trigger).toHaveFocus();
            await expect(first.queryByText('Afhalen') !== null).toBe(!visible);
        }
    },
};

export const SmartphoneSelectie: Story = {
    ...Smartphone,
    args: { ...Smartphone.args, selectionMode: true },
};

export const EigenVoorkeuren: Story = {
    globals: { viewport: { value: 'desktop', isRotated: false } },
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);
        const trigger = canvas.getByRole('button', { name: 'Weergave' });
        await expect(canvas.getByRole('button', { name: 'Filter' })).toBeDisabled();
        const open = () => userEvent.click(trigger);
        const close = async () => {
            await userEvent.keyboard('{Escape}');
            await expect(canvas.queryByRole('dialog')).toBeNull();
            await expect(trigger).toHaveFocus();
        };
        const field = (name: string) => within(canvas.getByRole('listbox')).getByRole('option', { name });
        const mode = (name: string) => userEvent.click(canvas.getByRole('radio', { name }));
        const group = () => canvas.getByRole('combobox', { name: 'Groeperen op' });
        const groupOrder = () => canvas.getByRole('combobox', { name: 'Volgorde groepen' });
        const groupHeadings = () => canvas.queryAllByRole('heading', { level: 2 }).map(heading => heading.textContent?.replace(/\s/g, ''));
        const tableNames = () => canvas.getAllByRole('cell', { name: /Sofie Maes|Pieter Vermeulen/ }).map(cell => cell.textContent);
        const sort = () => canvas.getByRole('combobox', { name: 'Sorteren op' });
        const rowOrder = () => canvas.getByRole('combobox', { name: 'Volgorde rijen' });

        await open();
        await userEvent.click(canvas.getByText('Groeperen op'));
        await expect(group()).toHaveFocus();
        await expect(group().closest('label')?.querySelector('div')).toBeNull();
        await userEvent.selectOptions(group(), 'Status');
        await userEvent.selectOptions(groupOrder(), '1');
        await userEvent.selectOptions(rowOrder(), '1');
        await userEvent.click(field('Status'));
        await mode('Kolommen');
        await expect(sort()).toHaveValue('#');
        await expect(rowOrder()).toHaveValue('0');
        await expect(field('Status')).toHaveAttribute('aria-checked', 'true');
        for (const name of ['Methode', '#', 'Naam', 'Tijdstip', 'Te betalen']) {
            await userEvent.click(field(name));
        }
        await expect(field('Status')).toHaveAttribute('aria-disabled', 'true');
        await userEvent.click(field('Naam'));
        await expect(field('Status')).not.toHaveAttribute('aria-disabled', 'true');
        await close();
        await expect(canvas.getByRole('columnheader', { name: 'Status' })).toBeVisible();
        await expect(canvas.queryByRole('columnheader', { name: 'Methode' })).toBeNull();
        await expect(tableNames()).toEqual(['Pieter Vermeulen', 'Sofie Maes']);
        await expect(trigger).not.toHaveAccessibleDescription();

        await open();
        await mode('Lijst');
        await expect(sort()).toHaveValue('Besteldatum');
        await expect(rowOrder()).toHaveValue('1');
        await expect(group()).toHaveValue('Status');
        await expect(field('Status')).toHaveAttribute('aria-checked', 'false');
        await expect(field('Methode')).toHaveAttribute('aria-checked', 'true');
        await close();
        await expect(trigger).toHaveAccessibleDescription('Groepering actief');
        await expect(groupHeadings()).toEqual(['Voltooid2', 'Inbehandeling2', 'Nieuw3']);
        const first = within(canvas.getAllByRole('article')[0]!);
        await expect(first.getByText('Tom Claes')).toBeVisible();
        await expect(first.getByText('Afhalen')).toBeVisible();
        await expect(first.queryByText('Voltooid')).toBeNull();

        const processingRows = () => canvas.getAllByRole('article').slice(2, 4).map(row => row.textContent?.match(/#\d+/)?.[0]);
        await expect(processingRows()).toEqual(['#1044', '#1043']);
        await open();
        await userEvent.selectOptions(sort(), '#');
        await mode('Kolommen');
        await userEvent.selectOptions(sort(), 'Besteldatum');
        await close();
        await expect(tableNames()).toEqual(['Sofie Maes', 'Pieter Vermeulen']);
        await open();
        await mode('Lijst');
        await expect(sort()).toHaveValue('#');
        await close();
        await expect(processingRows()).toEqual(['#1043', '#1044']);

        const search = canvas.getByRole('searchbox', { name: 'Zoeken' });
        const title = canvas.getByRole('heading', { level: 1, name: /Bestellingen.*7/ });
        const selection = () => canvas.getByRole('checkbox', { name: 'Selecteer An Lambrechts' });
        await userEvent.click(selection());
        await userEvent.type(search, 'Tom');
        await expect(title).toHaveTextContent(/Bestellingen\s*1$/);
        await expect(canvas.getAllByRole('article')).toHaveLength(1);
        await expect(groupHeadings()).toEqual(['Voltooid1']);
        await userEvent.type(search, 'x');
        await expect(title).toHaveTextContent(/Bestellingen\s*0$/);
        await expect(canvas.queryByRole('article')).toBeNull();
        await expect(groupHeadings()).toEqual([]);
        await userEvent.clear(search);
        await expect(title).toHaveTextContent(/Bestellingen\s*7$/);
        await expect(selection()).toBeChecked();

        await open();
        await expect(groupOrder()).toHaveValue('1');
        await userEvent.selectOptions(group(), 'Tijdstip');
        await expect(groupOrder()).toHaveDisplayValue('Vroegste eerst');
        await close();
        const timeGroups = canvas.getAllByRole('heading', { level: 2 });
        await expect(timeGroups).toHaveLength(2);
        await expect(timeGroups[0]).toHaveTextContent('18:00 – 18:30');
        await expect(timeGroups[1]).toHaveTextContent('19:30 – 20:00');
        await open();
        await userEvent.selectOptions(group(), 'Methode');
        await expect(groupOrder()).toHaveDisplayValue('A tot Z');
        await close();
        await expect(groupHeadings()).toEqual(['Afhalen4', 'Terplaatse3']);
        await open();
        await userEvent.selectOptions(groupOrder(), 'Z tot A');
        await close();
        await expect(groupHeadings()).toEqual(['Terplaatse3', 'Afhalen4']);
        await open();
        await userEvent.selectOptions(group(), 'Betaalmethode');
        await close();
        await expect(groupHeadings()).toEqual(['Bancontact5', 'Overschrijving2']);
        const payments = canvas.getAllByRole('article');
        await expect(payments.slice(5).map(row => row.textContent?.match(/#\d+/)?.[0])).toEqual(['#1044', '#1046']);
        await open();
        await userEvent.selectOptions(group(), '');
        await expect(groupOrder()).toBeDisabled();
        await close();
        await expect(trigger).not.toHaveAccessibleDescription();
        await expect(canvas.queryByRole('heading', { level: 2 })).toBeNull();
    },
};
