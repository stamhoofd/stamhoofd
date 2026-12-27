import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import { givers, jins, kapoenen, welpen } from '../../tests/sampleImages.ts';
import STThumbnail from '../typography/STThumbnail.vue';
import STCheckTile from './STCheckTile.vue';

const meta = {
    title: 'Inputs/STCheckTile',
    component: STCheckTile,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Een ronde foto met een naam om aan te duiden in een raster, zoals wie aanwezig is. Zolang de tegel niet aangeduid is, blijft de foto grijs.',
                    '',
                    '```vue',
                    '<STCheckTile v-model="present" title="Amira" description="Benali">',
                    '    <STThumbnail :src="photo" initials="AB" variant="success" size="large" radius="circle" />',
                    '</STCheckTile>',
                    '```',
                    '',
                    'De tegel maakt de foto en de initialen zelf grijs. Geef de STThumbnail dus altijd dezelfde kleur, zoals `variant="success"`. De ouder bepaalt het raster: een tegel is minstens 80 px breed.',
                    '',
                    'Toon met `loading` dat de wijziging bewaard wordt en met `error` dat ze nog niet bewaard is. Je kan de tegel dan nog altijd aantikken.',
                ].join('\n'),
            },
        },
    },
    args: { modelValue: false, title: 'Amira', description: 'Benali' },
    render: args => ({
        components: { STCheckTile, STThumbnail },
        setup: () => ({ args, checked: ref(args.modelValue), welpen }),
        template: `
            <div style="width: 84px">
                <STCheckTile v-bind="args" v-model="checked">
                    <STThumbnail :src="welpen" initials="AB" variant="success" size="large" radius="circle" />
                </STCheckTile>
            </div>`,
    }),
} satisfies Meta<typeof STCheckTile>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Unchecked: Story = {};
export const Checked: Story = { args: { modelValue: true } };
export const Loading: Story = { args: { modelValue: true, loading: true, loadingLabel: 'Bezig met opslaan' } };
export const LoadingUnchecked: Story = { args: { loading: true, loadingLabel: 'Bezig met opslaan' } };
/** The change is not saved yet. */
export const WithError: Story = { args: { modelValue: true, error: 'Nog niet opgeslagen' } };
export const WithErrorUnchecked: Story = { args: { error: 'Nog niet opgeslagen' } };
export const LongName: Story = { args: { title: 'Maximiliaan-Alexander', description: 'Van den Broecke-Vandenberghe van Gent' } };

/** Photos and initials next to each other, in the grid of the view. */
export const Grid: Story = {
    render: () => ({
        components: { STCheckTile, STThumbnail },
        setup: () => ({
            people: ref([
                { title: 'Amira', description: 'Benali', src: welpen, checked: true },
                { title: 'Bram', description: 'Willems', src: givers, checked: true },
                { title: 'Daan', description: 'Verhoeven', initials: 'DV', checked: true },
                { title: 'Elise', description: 'Goossens', src: jins, checked: false },
                { title: 'Jasmien', description: 'Smets', initials: 'JS', checked: false },
                { title: 'Karel', description: 'Mertens', src: kapoenen, checked: false },
            ]),
        }),
        template: `
            <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 10px 4px">
                <STCheckTile v-for="person of people" :key="person.title" v-model="person.checked" :title="person.title" :description="person.description">
                    <STThumbnail :src="person.src" :initials="person.initials" variant="success" size="large" radius="circle" />
                </STCheckTile>
            </div>`,
    }),
};
