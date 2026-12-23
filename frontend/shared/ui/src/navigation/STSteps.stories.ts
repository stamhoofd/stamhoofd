import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STSteps from './STSteps.vue';

const meta = {
    title: 'Navigation/STSteps',
    component: STSteps,
    tags: ['autodocs'],
    parameters: {
        layout: 'fullscreen',
        docs: {
            description: {
                component: 'Toont bovenaan een reeks views hoe ver je bent, zoals bij het afrekenen in een webshop. Klik op een vorige stap om terug te gaan. Met `canContinue` kan je ook op de volgende stap klikken: voer dan dezelfde actie uit als de knop van de view. Als de titels niet passen, staat er "Stap 2 van 4". Een menu met alle stappen opent dan als je er met de muis over gaat of erop klikt. De ouder bepaalt de hoogte: de lijn staat bovenaan, de stappen onderaan.',
            },
        },
    },
    args: { titles: ['Gegevens', 'Website', 'Betaalmethodes', 'Activiteit'], current: 1, canContinue: true },
    render: args => ({
        components: { STSteps },
        setup: () => ({ args, current: ref(args.current) }),
        template: '<STSteps v-bind="args" :current="current" style="height: 44px" @select="current = $event" />',
    }),
} satisfies Meta<typeof STSteps>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const FirstStep: Story = { args: { current: 0 } };

export const LastStep: Story = { args: { current: 3 } };

/** The next step can't be clicked, for example because the view is not complete yet. */
export const CannotContinue: Story = { args: { canContinue: false } };

/** Without enough room for all titles, only the number of the step is shown. Hover or click it for a menu with all steps. */
export const Compact: Story = {
    render: args => ({
        components: { STSteps },
        setup: () => ({ args }),
        template: '<div style="width: 320px"><STSteps v-bind="args" style="height: 44px" /></div>',
    }),
};

/** A logo stays visible when the steps are hidden. */
export const Logo: Story = {
    render: args => ({
        components: { STSteps },
        setup: () => ({ args }),
        template: `
            <STSteps v-for="hideSteps of [false, true]" :key="String(hideSteps)" v-bind="args" :hide-steps="hideSteps" style="height: 44px">
                <template #left>
                    <div style="width: 28px; height: 28px; border-radius: 5px; background: var(--color-primary)" />
                </template>
            </STSteps>`,
    }),
};
