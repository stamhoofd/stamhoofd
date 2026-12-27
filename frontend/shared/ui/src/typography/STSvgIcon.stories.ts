import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { materialIcons } from '../../tests/materialIcons.ts';
import STSvgIcon from './STSvgIcon.vue';

const meta = {
    title: 'Typography/STSvgIcon',
    component: STSvgIcon,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: 'Tekent een SVG van een gebruiker in de kleur van de tekst, zo groot als het element errond. Veilig voor elke SVG: enkel de vormen worden getekend. Gebruik STIcon voor een icoon van Stamhoofd, en STThumbnail voor een icoon op een gekleurd vierkant.',
            },
        },
    },
    decorators: [() => ({ template: '<div style="width: 48px; height: 48px; color: #d6336c"><story /></div>' })],
    args: { svg: materialIcons[0].svg },
} satisfies Meta<typeof STSvgIcon>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Outline: Story = {
    args: { svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/></svg>' },
};
