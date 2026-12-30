import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STTitle from '../typography/STTitle.vue';
import STList from './STList.vue';
import STListItem from './STListItem.vue';
import STSeparator from './STSeparator.vue';
import STView from './STView.vue';

const meta = {
    title: 'Layout/STSeparator',
    component: STSeparator,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'A line between two sections of a view. It replaces `<hr>` and `<hr class="style-hr">`.',
                    '',
                    'Put it between the sections, followed by the `STTitle` (level 2) of the next section. In an `STView` the line also covers the horizontal padding of the view, so it runs from edge to edge on a phone and in a popup or sheet, and the title after it gets extra room above. Elsewhere it is as wide as its parent.',
                    '',
                    'Use it between sections only: the rows of an `STList` already have their own lines.',
                ].join('\n'),
            },
        },
    },
} satisfies Meta<typeof STSeparator>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

const view: Story = {
    parameters: { layout: 'fullscreen' },
    decorators: [
        () => ({ template: '<div style="height: 100vh; display: grid;"><story /></div>' }),
    ],
    render: () => ({
        components: { STView, STTitle, STSeparator, STList, STListItem },
        template: `
            <STView title="Kapoenen">
                <p class="style-description-block">Kinderen van 6 en 7 jaar. Elke zaterdag van 14 tot 17 uur.</p>

                <STSeparator />
                <STTitle :level="2">Leiding</STTitle>
                <STList>
                    <STListItem><h3 class="style-title-list">Lotte Peeters</h3></STListItem>
                    <STListItem><h3 class="style-title-list">Jef Claes</h3></STListItem>
                </STList>

                <STSeparator />
                <STTitle :level="2">Lokaal</STTitle>
                <p class="style-description-block">Kerkstraat 12, 9000 Gent</p>
            </STView>`,
    }),
};

export const BetweenSections: Story = { ...view };

export const BetweenSectionsOnPhone: Story = {
    ...view,
    globals: { viewport: { value: 'phone', isRotated: false } },
};

/** Only visible on a phone: change the viewport to see it. */
export const SmartphoneOnly: Story = {
    args: { smartphoneOnly: true },
    globals: { viewport: { value: 'phone', isRotated: false } },
};
