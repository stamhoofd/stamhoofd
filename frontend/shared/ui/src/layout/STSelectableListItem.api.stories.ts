import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { useArgs } from 'storybook/preview-api';
import { expect, fireEvent, waitFor, within } from 'storybook/test';
import { ref, watch } from 'vue';
import STListItemSummary from './STListItemSummary.vue';
import STSelectableListItem from './STSelectableListItem.vue';

const meta = {
    title: 'Layout/STSelectableListItem API',
    component: STSelectableListItem,
    tags: ['autodocs'],
    parameters: {
        docs: {
            description: {
                component: 'Plaats niet-interactieve inhoud in het standaardslot en bind de selectie met v-model:selected. De checkbox en de rijactie hebben elk een eigen label. Zie Layout → STSelectableListItem voor bereikselectie en het contextmenu met meerdere rijen.',
            },
        },
    },
    args: {
        label: 'Acties voor Lotte Peeters',
        selectionLabel: 'Selecteer Lotte Peeters',
        tooltip: 'Lotte Peeters #1047',
        selected: false,
        contextual: false,
    },
    render: (args, { viewMode }) => {
        const [, updateArgs] = useArgs();
        return {
            components: { STSelectableListItem, STListItemSummary },
            setup: () => {
                // Inline Docs examples can share a story ID with the primary example.
                const selected = ref(args.selected);
                watch(() => args.selected, (value) => {
                    selected.value = value;
                });
                function select(value: boolean) {
                    selected.value = value;
                    if (viewMode !== 'docs') {
                        updateArgs({ selected: value });
                    }
                }
                return { args, selected, select };
            },
            template: `
                <STSelectableListItem v-bind="args" :selected="selected" @update:selected="select" @range="select(!selected)">
                    <STListItemSummary title="Lotte Peeters" suffix="#1047" value="€ 42,00" />
                </STSelectableListItem>
            `,
        };
    },
} satisfies Meta<typeof STSelectableListItem>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Contextual: Story = { args: { contextual: true } };

export const SingleRange: Story = {
    play: async ({ canvasElement }: { canvasElement: HTMLElement }) => {
        const canvas = within(canvasElement);
        const box = canvas.getByRole('checkbox') as HTMLInputElement;
        const initial = box.checked;
        for (const checked of [!initial, initial]) {
            await fireEvent.click(canvas.getByRole('checkbox'), { shiftKey: true });
            await waitFor(async () => {
                await expect((canvas.getByRole('checkbox') as HTMLInputElement).checked).toBe(checked);
            }, { timeout: 5000 });
        }
    },
};
