import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STMessageBox from './STMessageBox.vue';

const meta = {
    title: 'Feedback/STMessageBox',
    component: STMessageBox,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Gebruik STMessageBox voor een melding in een view die moet opvallen: wat ontbreekt (`info`), wat aandacht vraagt (`warning`), wat misliep (`error`) of wat gelukt is (`success`). Gebruik voor gewone uitleg [STSecondaryText](/docs/typography-stsecondarytext--docs) en voor een status in een lijstrij [STTag](/docs/typography-sttag--docs).',
                    '',
                    '### Migratie van `info-box`',
                    '',
                    '```vue',
                    '<!-- Oud -->',
                    '<p class="info-box">...</p>',
                    '<p class="warning-box">...</p>',
                    '<p class="error-box">...</p>',
                    '<p class="success-box">...</p>',
                    '',
                    '<!-- Nieuw -->',
                    '<STMessageBox>...</STMessageBox>',
                    '<STMessageBox variant="warning">...</STMessageBox>',
                    '<STMessageBox variant="error">...</STMessageBox>',
                    '<STMessageBox variant="success">...</STMessageBox>',
                    '```',
                    '',
                    'STMessageBox rendert dezelfde `<p>` met dezelfde klasse, maar zonder marge: de parent bepaalt de afstand, zoals STSection. Een `error` krijgt `role="alert"`, zodat een schermlezer hem voorleest wanneer hij verschijnt. Fouten van de server in een formulier blijven via `STErrorsDefault` lopen. Voor `small`, `selectable`, een knop in de melding, `discount-box`, `secundary-box` en `loading-box` bestaat nog geen equivalent.',
                ].join('\n'),
            },
        },
    },
    render: args => ({
        components: { STMessageBox },
        setup: () => ({ args }),
        template: '<STMessageBox v-bind="args">Er is nog geen beveiligingssleutel. Zolang er geen is, kan er niets versleuteld bewaard worden.</STMessageBox>',
    }),
} satisfies Meta<typeof STMessageBox>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Info: Story = {};

export const Variants: Story = {
    render: () => ({
        components: { STMessageBox },
        template: `
            <div style="max-width: 580px; display: flex; flex-direction: column; gap: 15px;">
                <STMessageBox>Er is nog geen beveiligingssleutel. Zolang er geen is, kan er niets versleuteld bewaard worden.</STMessageBox>
                <STMessageBox variant="warning">Passkey van Sofie wacht op goedkeuring met een andere sleutel.</STMessageBox>
                <STMessageBox variant="error">Je kan deze sleutel niet verwijderen: het is de enige sleutel die alle versleutelde data kan openen. Voeg eerst een andere sleutel toe.</STMessageBox>
                <STMessageBox variant="success">De beveiligingssleutel is toegevoegd.</STMessageBox>
            </div>`,
    }),
};

export const ShortAndLong: Story = {
    name: 'Short and long text',
    render: () => ({
        components: { STMessageBox },
        template: `
            <div style="max-width: 320px; display: flex; flex-direction: column; gap: 15px;">
                <STMessageBox variant="error">Mislukt.</STMessageBox>
                <STMessageBox variant="error">Deze sleutel of browser kan niet versleutelen. Gebruik een recente versie van Chrome, Safari of Edge, of probeer een andere hardware key of passkey.</STMessageBox>
            </div>`,
    }),
};
