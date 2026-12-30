import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STDropdownButton from './STDropdownButton.vue';

const meta = {
    title: 'Actions/STDropdownButton',
    component: STDropdownButton,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Een tekstknop met een pijltje die een menu met opties opent, voor een keuze boven de inhoud waarop ze van toepassing is, zoals de periode van een grafiek. Ziet eruit als [STFilterButton](/docs/actions-stfilterbutton--docs) en past er dus naast.',
                    '',
                    'De knop opent zelf niets: luister naar `click` en open een `STMenu` met `usePositionableSheet()`. Gebruik in een formulier [STDropdown](/docs/inputs-stdropdown--docs).',
                    '',
                    '```vue',
                    '<STDropdownButton icon="calendar" text="7 dagen" label="Periode: 7 dagen" @click="openMenu" />',
                    '```',
                ].join('\n'),
            },
        },
    },
    args: { icon: 'calendar', text: '7 dagen', label: 'Periode: 7 dagen' },
} satisfies Meta<typeof STDropdownButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithoutIcon: Story = {
    args: { icon: undefined, text: 'vs Toneel 2026', label: 'Vergelijken met: vs Toneel 2026' },
};

/** Without a text, for a choice that is not used yet. */
export const IconOnly: Story = {
    args: { icon: 'sync', text: undefined, label: 'Vergelijken met' },
};

/** The button keeps its width and keeps working while the choice loads. */
export const Loading: Story = {
    args: { icon: undefined, text: 'vs Toneel 2026', label: 'Vergelijken met: vs Toneel 2026', loading: true },
};

export const Disabled: Story = {
    args: { icon: 'sync', text: undefined, label: 'Vergelijken met', disabled: true },
};
