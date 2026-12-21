import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import { menuSurface } from '../../tests/menuExamples.ts';
import STMenu from './STMenu.vue';
import STMenuItem from './STMenuItem.vue';
import STMenuSearch from './STMenuSearch.vue';

const meta = {
    title: 'Overlays/STMenuSearch',
    component: STMenuSearch,
    tags: ['autodocs'],
    decorators: [menuSurface],
    parameters: {
        layout: 'fullscreen',
        docs: {
            description: {
                component: 'Het zoekveld bovenaan een [STMenu](/docs/overlays-stmenu--docs), in `#prefix`: zonder rand, met een lijn eronder. Het krijgt de focus wanneer de view verschijnt, behalve op een touchscreen (daar zou het toetsenbord de lijst bedekken), en houdt die terwijl de pijltjes de selectie in de lijst verplaatsen. Na een nieuwe zoekopdracht is het eerste resultaat geselecteerd.',
            },
        },
    },
} satisfies Meta<typeof STMenuSearch>;

export default meta;
type Story = StoryObj<typeof meta>;

const names = ['Kapoenen', 'Welpen', 'Jonggivers', 'Givers', 'Jins', 'Leiding'];

export const Default: Story = {
    render: args => ({
        components: { STMenu, STMenuSearch, STMenuItem },
        setup: () => {
            const query = ref('');
            return { args, query, names, matches: (name: string) => name.toLocaleLowerCase().includes(query.value.trim().toLocaleLowerCase()) };
        },
        template: `
            <STMenu label="Leeftijdsgroepen">
                <template #prefix>
                    <STMenuSearch v-bind="args" v-model="query" />
                </template>
                <template v-for="name of names" :key="name">
                    <STMenuItem v-if="matches(name)" :label="name" :highlight="query" />
                </template>
            </STMenu>`,
    }),
};

export const Placeholder: Story = {
    ...Default,
    args: { placeholder: 'Filter op…' },
};
