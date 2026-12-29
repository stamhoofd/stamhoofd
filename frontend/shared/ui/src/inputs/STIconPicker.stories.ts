import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import { materialIcons } from '../../tests/materialIcons.ts';
import { givers } from '../../tests/sampleImages.ts';
import { withNavigation } from '../../tests/withNavigation.ts';
import STIconPicker from './STIconPicker.vue';
import STInputBox from './STInputBox.vue';

const meta = {
    title: 'Inputs/STIconPicker',
    component: STIconPicker,
    tags: ['autodocs'],
    decorators: [withNavigation],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Een icoon en een kleur kiezen voor bijvoorbeeld een type activiteit, een categorie of een bewaarde weergave. Opent in een menu, of in een bottom sheet op een telefoon.',
                    '',
                    '- **Zoeken** gaat ook op synoniemen: “repetitie” vindt de muzieknoot. De iconen en hun zoekwoorden staan in `getPickerIcons.ts`.',
                    '- **Meer iconen**: geef `loadMoreIcons` mee om ook in een andere set te zoeken. Die laadt pas wanneer iemand zoekt.',
                    '- **Voorgesteld**: geef met `suggestions` de iconen mee die op deze plaats goed passen. Ze staan vooraan.',
                    '- **Eigen icoon**: een aparte stap legt uit welke bestanden werken en toont het resultaat. Een SVG krijgt de gekozen kleur en komt in `v-model`. Een andere afbeelding houdt haar eigen kleuren en komt binnen via `upload`: laad ze op en zet `v-model` op `{ src }`.',
                    '- **Optioneel**: met `optional` kan een gebruiker het icoon en de kleur weer wissen.',
                    '- **Geërfd**: geef het icoon en de kleur die gelden zolang er niets gekozen is mee als `placeholder` en `placeholderColor`. Ze zijn lichter tot iemand zelf iets kiest.',
                    '',
                    'Toon de keuze met `<STThumbnail v-bind="getPickedIconProps(icon)" :color="color" />`.',
                ].join('\n'),
            },
        },
    },
    args: { color: '#7c4dff', loadMoreIcons: () => Promise.resolve(materialIcons) },
    render: args => ({
        components: { STIconPicker },
        setup: () => ({ args, icon: ref(args.modelValue), color: ref(args.color) }),
        template: '<STIconPicker v-bind="args" v-model="icon" v-model:color="color" />',
    }),
} satisfies Meta<typeof STIconPicker>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { modelValue: { icon: 'music' } } };

/** Before an icon is chosen. */
export const Empty: Story = { args: { modelValue: null, color: null } };

/** With a button in the menu to remove the icon again. */
export const Optional: Story = { args: { modelValue: { icon: 'music' }, optional: true } };

/** The icon and color of, for example, the category, until the user chooses something else. */
export const Inherited: Story = { args: { modelValue: null, color: null, optional: true, placeholder: { icon: 'tent' }, placeholderColor: '#2fa84f' } };

/** Icons that fit well in this place show first, also ones that other places do not offer. */
export const Suggestions: Story = { args: { modelValue: { icon: 'emergency-exit' }, suggestions: [{ name: 'arrow-right', label: 'Pijl', keywords: 'richting' }, { name: 'emergency-exit', label: 'Nooduitgang', keywords: 'vluchtweg' }, { name: 'toilet', label: 'Toilet', keywords: 'wc' }] } };

/** An own svg gets the chosen color. */
export const OwnIcon: Story = { args: { modelValue: { svg: materialIcons[0].svg } } };

/** An image keeps its own colors, like the photo of an age group. */
export const OwnImage: Story = { args: { modelValue: { src: givers } } };

/** While an image is uploading. */
export const Loading: Story = { args: { modelValue: { src: givers }, loading: true } };

export const Disabled: Story = { args: { modelValue: { icon: 'music' }, disabled: true } };

/** In a form, with the label of an input box. */
export const InForm: Story = {
    args: { modelValue: { icon: 'tent' } },
    render: args => ({
        components: { STIconPicker, STInputBox },
        setup: () => ({ args, icon: ref(args.modelValue), color: ref(args.color) }),
        template: `
            <STInputBox v-slot="{ id }" label="Icoon">
                <STIconPicker v-bind="args" :id="id" label="Icoon" v-model="icon" v-model:color="color" />
            </STInputBox>`,
    }),
};
