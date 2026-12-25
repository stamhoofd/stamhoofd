import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STFactLine from './STFactLine.vue';

const meta = {
    title: 'Typography/STFactLine',
    component: STFactLine,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: 'Korte gegevens op één grijze regel met een punt ertussen, onder de titel van een tabelrij. Een gegeven dat niet meer past, begint in zijn geheel op de volgende regel. Geef enkel een `label` als de waarde op zich niet duidelijk is. Gebruik STSecondaryText voor een zin of een tekst met een icoon.',
            },
        },
    },
    args: { facts: [{ value: 'Kapoenen' }, { value: 'Verminderd tarief' }] },
} satisfies Meta<typeof STFactLine>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Labels: Story = {
    args: { facts: [{ value: 'Kapoenen' }, { label: 'T-shirt', value: 'M' }, { label: 'Allergieën', value: 'noten' }] },
};
export const WithIcon: Story = {
    args: { facts: [{ value: '18 dec' }, { value: 'Mislukt', icon: 'error', iconVariant: 'error' }] },
};
export const Phone: Story = {
    args: { facts: [{ value: 'Kapoenen' }, { value: 'Verminderd tarief' }, { label: 'Inschrijvingsdatum', value: '12 sep 2026' }, { label: 'Opmerking', value: 'wordt op vrijdag altijd opgehaald door de grootouders, ook tijdens de vakantie' }] },
    globals: { viewport: { value: 'phone', isRotated: false } },
};
