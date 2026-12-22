import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STPrice from './STPrice.vue';

const meta = {
    title: 'Typography/STPrice',
    component: STPrice,
    tags: ['autodocs'],
    argTypes: {
        variant: { control: 'radio', options: [undefined, 'primary', 'negative'] },
        size: { control: 'radio', options: ['small', 'medium', 'large'] },
    },
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Een bedrag of aantal met cijfers van gelijke breedte, zodat bedragen onder elkaar uitlijnen. De aanroeper formatteert het bedrag en geeft de tekst door in `label`.',
                    '',
                    '### Migratie',
                    '',
                    '| Oud | Nieuw |',
                    '| --- | --- |',
                    '| `style-price-base` | `<STPrice :label="price" />` |',
                    '| `style-price-base negative` | `variant="negative"` |',
                    '| `style-price-base small`, `large` | `size="small"`, `size="large"` |',
                    '| `style-price-base disabled` | `dimmed` |',
                    '| `style-price` | `variant="primary"` |',
                    '| `style-discount-old-price` + `style-discount-price` | `:old-label="oldPrice"` |',
                    '',
                    '```vue',
                    '<!-- Oud -->',
                    '<span class="style-price-base" :class="{negative: price < 0}">{{ formatPrice(price) }}</span>',
                    '<span class="style-discount-old-price">{{ formatPrice(oldPrice) }}</span>',
                    '<span class="style-discount-price">{{ formatPrice(price) }}</span>',
                    '',
                    '<!-- Nieuw -->',
                    '<STPrice :label="formatPrice(price)" :variant="price < 0 ? \'negative\' : undefined" />',
                    '<STPrice :label="formatPrice(price)" :old-label="formatPrice(oldPrice)" />',
                    '```',
                    '',
                    'STPrice is een `span`: de ouder bepaalt of bedragen naast of onder elkaar staan. De prijs voor en na korting zijn een `del` en een `ins`, zodat de doorstreping ook een betekenis heeft. `style-price-big` (de waarde van een statistiek, ook als knop) en `style-statistic` blijven voorlopig bestaan.',
                ].join('\n'),
            },
        },
    },
    args: { label: '€ 12,50' },
} satisfies Meta<typeof STPrice>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Standaard: Story = {};

export const Primair: Story = { args: { variant: 'primary' } };

export const Negatief: Story = { args: { label: '- € 12,50', variant: 'negative' } };

export const Vervaagd: Story = { args: { label: '(€ 12,50)', dimmed: true } };

export const MetKorting: Story = { args: { label: '€ 8,00', oldLabel: '€ 10,00' } };

export const Overzicht: Story = {
    render: () => ({
        components: { STPrice },
        template: `
            <div style="display: grid; grid-template-columns: repeat(4, max-content); gap: 12px 30px; align-items: baseline">
                <STPrice label="€ 1,00" size="small" />
                <STPrice label="€ 1,00" />
                <STPrice label="€ 1,00" size="large" />
                <span />

                <STPrice label="€ 1.250,00" size="small" variant="primary" />
                <STPrice label="€ 1.250,00" variant="primary" />
                <STPrice label="€ 1.250,00" size="large" variant="primary" />
                <span />

                <STPrice label="- € 20,00" size="small" variant="negative" />
                <STPrice label="- € 20,00" variant="negative" />
                <STPrice label="- € 20,00" size="large" variant="negative" />
                <STPrice label="- € 20,00 in verwerking" size="small" variant="negative" dimmed />

                <STPrice label="€ 8,00" old-label="€ 10,00" size="small" />
                <STPrice label="€ 8,00" old-label="€ 10,00" />
                <STPrice label="€ 8,00" old-label="€ 10,00" size="large" />
                <STPrice label="(€ 45,00)" dimmed />
            </div>`,
    }),
};
