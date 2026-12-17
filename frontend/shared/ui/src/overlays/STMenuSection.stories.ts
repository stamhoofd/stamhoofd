import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { menuSurface } from '../../tests/menuExamples.ts';
import STMenu from './STMenu.vue';
import STMenuItem from './STMenuItem.vue';
import STMenuSection from './STMenuSection.vue';

const meta = {
    title: 'Overlays/STMenuSection',
    component: STMenuSection,
    tags: ['autodocs'],
    decorators: [menuSurface],
    parameters: {
        layout: 'fullscreen',
        docs: {
            description: {
                component: 'Groepeert rijen in een [STMenu](/docs/overlays-stmenu--docs). Een lijn van rand tot rand scheidt een sectie van de sectie ervoor. `title` toont een kleine grijze titel.',
            },
        },
    },
} satisfies Meta<typeof STMenuSection>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Sections: Story = {
    render: () => ({
        components: { STMenu, STMenuSection, STMenuItem },
        template: `
            <STMenu label="Filters">
                <STMenuSection>
                    <STMenuItem label="Leeftijd" icon="history" arrow />
                    <STMenuItem label="Geboortedatum" icon="calendar" arrow />
                </STMenuSection>
                <STMenuSection>
                    <STMenuItem label="Naam" icon="text-style" arrow />
                    <STMenuItem label="E-mailadres" icon="email" arrow />
                </STMenuSection>
                <STMenuSection title="Geavanceerd">
                    <STMenuItem label="Filtergroep (en/of)" icon="category" arrow />
                    <STMenuItem label="Inschrijving waarvoor…" icon="links" arrow />
                </STMenuSection>
            </STMenu>`,
    }),
};
