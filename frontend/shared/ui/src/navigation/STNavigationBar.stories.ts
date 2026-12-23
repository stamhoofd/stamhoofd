import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STSearchBar from '../inputs/STSearchBar.vue';
import STBackButton from './STBackButton.vue';
import STNavigationBar from './STNavigationBar.vue';

const meta = {
    title: 'Navigation/STNavigationBar',
    component: STNavigationBar,
    tags: ['autodocs'],
    args: {
        title: 'Instellingen',
    },
    decorators: [
        // The bar watches the scroll position of the main element that follows it
        () => ({
            template: `
                <div style="height: 100vh; display: grid;"><div class="st-view">
                    <story />
                    <main>
                        <h1>Instellingen</h1>
                        <p class="style-description-block">Scroll om de achtergrond van de navigatiebalk te zien.</p>
                        <div style="height: 200vh;" />
                    </main>
                </div></div>`,
        }),
    ],
} satisfies Meta<typeof STNavigationBar>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Without buttons, the title only appears in the bar once the view scrolls. */
export const TitleOnly: Story = {};

export const WithButtons: Story = {
    render: args => ({
        components: { STNavigationBar, STBackButton },
        setup: () => ({ args }),
        template: `
            <STNavigationBar v-bind="args">
                <template #left>
                    <STBackButton />
                </template>
                <template #right>
                    <button class="button icon navigation add" type="button" aria-label="Toevoegen" />
                    <button class="button icon navigation more" type="button" aria-label="Meer opties" />
                </template>
            </STNavigationBar>`,
    }),
};

/** The default slot is shown below the bar once the view scrolls, e.g. for a search bar over the full width. */
export const WithFooter: Story = {
    render: args => ({
        components: { STNavigationBar, STSearchBar },
        setup: () => ({ args, query: ref('') }),
        template: `
            <STNavigationBar v-bind="args">
                <STSearchBar v-model="query" />
            </STNavigationBar>`,
    }),
};
