import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STTooltip from './STTooltip.vue';

const meta = {
    title: 'Overlays/STTooltip',
    component: STTooltip,
    tags: ['autodocs'],
    parameters: {
        layout: 'fullscreen',
        docs: {
            // The tooltip is fixed to the window, so every story gets its own frame
            story: { inline: false, height: '160px' },
            description: {
                component: [
                    'De ballon met een korte toelichting bij een element: “Bewerken” bij een knop met alleen een icoon. Geef de plaats in het venster door met `x` en `y`. De tooltip blijft 15 px van de rand van het venster en schuift op wanneer er rechts of onderaan geen plaats is.',
                    '',
                    'In de apps gebruik je `v-tooltip="$t(…)"` van `@stamhoofd/components`: die toont deze component bij hover of toetsenbordfocus en verbergt hem weer. STTooltip zelf toont of verbergt niets.',
                ].join('\n'),
            },
        },
    },
    args: { label: 'Bewerken', x: 30, y: 30 },
} satisfies Meta<typeof STTooltip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Hoogstens 350 px breed; langere tekst loopt door op de volgende regel. */
export const LongText: Story = {
    args: {
        label: 'Deze leden hebben nog een openstaand bedrag. Je kan hen een herinnering sturen via e-mail, of het bedrag manueel als betaald markeren.',
    },
};

/** Zonder plaats rechts schuift de tooltip naar links tot hij past. */
export const NearRightEdge: Story = {
    args: { label: 'Gekopieerd naar klembord', x: 100000 },
};

/** Zonder plaats onderaan komt de tooltip boven zijn element te staan, als je `anchorHeight` meegeeft. */
export const AboveElement: Story = {
    render: () => ({
        components: { STTooltip },
        setup: () => ({ y: window.innerHeight - 10 }),
        template: `
            <div :style="{ position: 'fixed', left: '30px', top: y - 40 + 'px', height: '40px', width: '120px', border: '1px dashed gray', boxSizing: 'border-box' }" />
            <STTooltip label="Exporteren naar Excel" :x="30" :y="y" :anchor-height="40" />`,
    }),
};
