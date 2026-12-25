import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import { portraitPhoto, landscapePhoto } from '../../tests/sampleImages.ts';
import type { ImageCrop } from './imageCrop.ts';
import STImageCropper from './STImageCropper.vue';

const meta = {
    title: 'Inputs/STImageCropper',
    component: STImageCropper,
    tags: ['autodocs'],
    args: { src: landscapePhoto },
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Kiest welk deel van een foto zichtbaar blijft. De waarde is een rechthoek in pixels van de foto: de component knipt zelf niets.',
                    '',
                    'Met `aspect-ratio` ligt het formaat vast en beweegt de foto onder een vast kader, zoals bij een profielfoto. De component heeft geen achtergrond en vult de hoogte van de container: toon hem in een donkere view. De rest van de foto is donker en loopt door tot buiten de component: de container of view knipt die af. Zonder `aspect-ratio` kiest de gebruiker het formaat met de randen en hoeken; een hoek behoudt altijd de verhouding, een rand enkel als je tijdens het slepen shift ingedrukt houdt. Na het loslaten vult de uitsnede opnieuw het vlak. `shape="circle"` toont een rond kader.',
                    '',
                    'Slepen en scrollen verplaatsen de foto. Zoomen kan met twee vingers, een trackpad, shift of ctrl met het scrollwiel, en met eigen knoppen via `zoomIn` en `zoomOut` op de component. `changeRatio` verandert het formaat in één keer. Met het toetsenbord verplaatsen de pijltjes de uitsnede en zoomen plus en min; de randen en hoeken zijn bereikbaar met Tab en volgen ook de pijltjes.',
                ].join('\n'),
            },
        },
    },
    render: args => ({
        components: { STImageCropper },
        setup: () => ({ args, crop: ref((args as { modelValue?: ImageCrop | null }).modelValue ?? null) }),
        template: '<div style="height: 420px; background: black; overflow: hidden"><STImageCropper v-bind="args" v-model="crop" /></div>',
    }),
} satisfies Meta<typeof STImageCropper>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Free: Story = {};

export const Circle: Story = {
    args: { src: portraitPhoto, aspectRatio: 1, shape: 'circle', maxZoom: 8 },
};

export const FixedFormat: Story = {
    args: { aspectRatio: 16 / 9 },
};

/** Opens with an earlier crop. */
export const Cropped: Story = {
    args: { modelValue: { x: 400, y: 200, width: 800, height: 400 } },
};

export const Smartphone: Story = {
    globals: { viewport: { value: 'phone', isRotated: false } },
    args: { src: portraitPhoto, aspectRatio: 1, shape: 'circle', maxZoom: 8 },
};
