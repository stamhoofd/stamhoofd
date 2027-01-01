import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STFilterButton from '../actions/STFilterButton.vue';
import STSearchBar from '../inputs/STSearchBar.vue';
import STTitle from '../typography/STTitle.vue';
import STList from './STList.vue';
import STListItem from './STListItem.vue';
import STView from './STView.vue';

const meta = {
    title: 'Layout/STView',
    component: STView,
    tags: ['autodocs'],
    args: {
        title: 'Instellingen',
        width: 'default',
        hideTitle: false,
    },
    decorators: [
        () => ({ template: '<div style="height: 100vh; display: grid;"><story /></div>' }),
    ],
} satisfies Meta<typeof STView>;

export default meta;
type Story = StoryObj<typeof meta>;

const groups = ['Kapoenen', 'Welpen', 'Jonggivers', 'Givers', 'Jin', 'Leiding', 'Oudleiding', 'Vrienden'];

export const Default: Story = {
    render: args => ({
        components: { STView, STList, STListItem },
        setup: () => ({ args, groups }),
        template: `
            <STView v-bind="args">
                <p class="style-description-block">Beheer de groepen van je vereniging.</p>
                <STList>
                    <STListItem v-for="group of groups" :key="group" :selectable="true">
                        <h3 class="style-title-list">{{ group }}</h3>
                        <template #right><span class="icon arrow-right-small gray" /></template>
                    </STListItem>
                </STList>
            </STView>`,
    }),
};

export const WithToolbar: Story = {
    args: {
        title: 'Nieuwe groep',
        width: 'small',
    },
    render: args => ({
        components: { STView },
        setup: () => ({ args }),
        template: `
            <STView v-bind="args">
                <p>Vul de gegevens van de groep in.</p>
                <template #toolbar-right>
                    <button class="button secundary" type="button">Annuleren</button>
                    <button class="button primary" type="button">Opslaan</button>
                </template>
            </STView>`,
    }),
};

export const WithSearchAndNavigationButtons: Story = {
    args: {
        title: 'Leden',
        width: 'full',
        hideTitle: true,
    },
    render: args => ({
        components: { STView, STTitle, STSearchBar, STFilterButton, STList, STListItem },
        setup: () => ({ args, groups, query: ref('') }),
        template: `
            <STView v-bind="args">
                <template #navigation-right>
                    <button class="button icon navigation add" type="button" aria-label="Lid toevoegen" />
                    <button class="button icon navigation more" type="button" aria-label="Meer opties" />
                </template>
                <template #title>
                    <STTitle prefix="Werkjaar 2026-2027">
                        Leden
                        <template #suffix>214</template>
                    </STTitle>
                </template>
                <STSearchBar v-model="query">
                    <STFilterButton />
                </STSearchBar>
                <STList>
                    <STListItem v-for="group of groups.filter(g => g.toLowerCase().includes(query.toLowerCase()))" :key="group" :selectable="true">
                        <h3 class="style-title-list">{{ group }}</h3>
                    </STListItem>
                </STList>
            </STView>`,
    }),
};

/** The content gets the rest of the height and scrolls itself, such as an STStatusGrid. */
export const Fill: Story = {
    args: {
        title: 'Leden',
        fill: true,
    },
    render: args => ({
        components: { STView, STList, STListItem },
        setup: () => ({ args, groups }),
        template: `
            <STView v-bind="args" style="height: 400px">
                <div style="flex: 1; min-height: 0; overflow: auto">
                    <STList>
                        <STListItem v-for="index of 40" :key="index">
                            <h3 class="style-title-list">{{ groups[index % groups.length] }}</h3>
                        </STListItem>
                    </STList>
                </div>
            </STView>`,
    }),
};
