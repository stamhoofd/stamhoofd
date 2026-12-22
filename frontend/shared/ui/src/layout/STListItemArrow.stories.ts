import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STList from './STList.vue';
import STListItem from './STListItem.vue';
import STListItemArrow from './STListItemArrow.vue';
import STListItemTitle from './STListItemTitle.vue';

const meta = {
    title: 'Layout/STListItemArrow',
    component: STListItemArrow,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: 'De grijze pijl rechts in een selecteerbare rij die een volgend scherm opent. Vervangt `<span class="icon arrow-right-small gray" />`. De pijl is decoratief: de rij zelf is de knop.',
            },
        },
    },
    render: () => ({
        components: { STList, STListItem, STListItemArrow, STListItemTitle },
        template: `
            <STList>
                <STListItem :selectable="true">
                    <STListItemTitle title="Kapoenen" />
                    <template #right><STListItemArrow /></template>
                </STListItem>
                <STListItem :selectable="true">
                    <STListItemTitle title="Welpen" />
                    <template #right><STListItemArrow /></template>
                </STListItem>
            </STList>`,
    }),
} satisfies Meta<typeof STListItemArrow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
