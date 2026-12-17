import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { defineComponent, provide } from 'vue';
import STInheritComponent from './STInheritComponent.vue';

const OrganizationSwitcher = defineComponent({
    props: { name: { type: String, required: true } },
    template: '<button class="button text" type="button"><span class="icon home" /><span>{{ name }}</span></button>',
});

/**
 * Shows a component that a parent provided under `reactive_components`, e.g. the organization switcher that the app
 * places in the navigation bar. Shows nothing when no parent provided a component with that name.
 */
const meta = {
    title: 'Containers/STInheritComponent',
    component: STInheritComponent,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
    },
    args: {
        name: 'tabbar-left',
    },
    decorators: [
        () => ({
            setup: () => {
                provide('reactive_components', new Map([
                    ['tabbar-left', new ComponentWithProperties(OrganizationSwitcher, { name: 'Scouts Sint-Jan' })],
                ]));
            },
            template: '<story />',
        }),
    ],
} satisfies Meta<typeof STInheritComponent>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const OverrideProps: Story = {
    args: {
        overrideProps: { name: 'Chiro Sint-Pieter' },
    },
};

export const NotProvided: Story = {
    args: {
        name: 'tabbar-right',
    },
};
