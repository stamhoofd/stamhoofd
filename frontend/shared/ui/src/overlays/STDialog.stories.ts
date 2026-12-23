import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STButton from '#actions/STButton.vue';
import STSecondaryText from '#typography/STSecondaryText.vue';
import STDialog from './STDialog.vue';

const meta = {
    title: 'Overlays/STDialog',
    component: STDialog,
    tags: ['autodocs'],
    args: { title: 'Passkey van Sofie verwijderen?' },
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Het vlak van een dialoog die een keuze laat bevestigen met gevolgen, zoals verwijderen of goedkeuren. De titel is de vraag, de tekst zegt wat er daarna gebeurt en de knop herhaalt de actie (‘Verwijderen’, niet ‘Ja’). Gebruik voor instellingen bij een knop [STSheet](/docs/overlays-stsheet--docs) en voor een keuze uit een lijst [STContextMenu](/docs/overlays-stcontextmenu--docs).',
                    '',
                    'STDialog toont of verbergt zelf niets en heeft geen achtergrond. In de apps gebruik je `Dialog` van `@stamhoofd/components` als root van de view van je dialoog, en toon je die view met `present` en `modalDisplayStyle: \'overlay\'`, zoals een `CenteredMessage`. Zo blijven toasts, tooltips en menu’s erboven staan. `Dialog` voegt de achtergrond en de animatie toe, en sluit met Escape of een klik naast de dialoog, tenzij `disableDismiss` aan staat.',
                    '',
                    'Zet de hoofdactie eerst in `actions`: ze staat op een breed scherm rechts en op een smal scherm bovenaan. De eerste knop die niet uitgeschakeld is, krijgt de focus.',
                    '',
                    'Geef de knop van een actie die niet ongedaan kan worden een `availableAt`: hij is uitgeschakeld tot dat tijdstip terwijl een rand rond de knop volloopt, zodat niemand uit gewoonte bevestigt. De focus staat intussen op Annuleren. Zet het tijdstip wanneer je de dialoog toont; de bestaande dialogen wachten 2000 ms. De knop blokkeert enkel zijn eigen klik: controleer hetzelfde tijdstip in de actie als die ook via een sneltoets kan starten.',
                    '',
                    '```vue',
                    '<Dialog title="Passkey van Sofie verwijderen?" role="alertdialog" :disable-dismiss="deleting">',
                    '    <STSecondaryText label="Deze sleutel kan daarna geen versleutelde data meer openen." />',
                    '    <template #actions>',
                    '        <STButton variant="destructive" :available-at="availableAt" :loading="deleting" @click="remove">Verwijderen</STButton>',
                    '        <STButton @click="pop()">Annuleren</STButton>',
                    '    </template>',
                    '</Dialog>',
                    '```',
                    '',
                    '### Verschil met `CenteredMessage`',
                    '',
                    'Een dialoog met STDialog is een eigen view: hij kan open blijven met een ladende knop of een foutmelding, en bepaalt zelf wanneer hij sluit. `availabilityDelay` wordt `availableAt` op de knop. `CenteredMessage` blijft bestaan voor meldingen vanuit code zonder view, en voor het vinkje dat de knop vrijgeeft.',
                ].join('\n'),
            },
        },
    },
    render: args => ({
        components: { STDialog, STButton, STSecondaryText },
        setup: () => ({ args }),
        template: `
            <STDialog v-bind="args">
                <STSecondaryText label="Deze sleutel kan daarna geen versleutelde data meer openen. Bevestig met een beveiligingssleutel." />
                <template #actions>
                    <STButton variant="destructive" icon="key">Bevestigen met sleutel</STButton>
                    <STButton>Annuleren</STButton>
                </template>
            </STDialog>`,
    }),
} satisfies Meta<typeof STDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Destructive: Story = {
    args: { role: 'alertdialog' },
};

export const Confirm: Story = {
    name: 'Confirm with a primary action',
    args: { title: 'Passkey van Sofie goedkeuren?', role: 'alertdialog' },
    render: args => ({
        components: { STDialog, STButton, STSecondaryText },
        setup: () => ({ args }),
        template: `
            <STDialog v-bind="args">
                <STSecondaryText label="Toegevoegd door Sofie Peeters op 9 december 2026 om 10:30. Keur alleen een sleutel goed die je kent: daarna kan hij alle versleutelde data openen. Bevestig met je eigen beveiligingssleutel." />
                <template #actions>
                    <STButton variant="primary" icon="key">Goedkeuren met mijn sleutel</STButton>
                    <STButton>Annuleren</STButton>
                </template>
            </STDialog>`,
    }),
};

export const WithDelay: Story = {
    name: 'Destructive action that is available after a wait',
    args: { role: 'alertdialog' },
    render: args => ({
        components: { STDialog, STButton, STSecondaryText },
        setup: () => {
            const availableAt = ref(Date.now() + 2000);
            const restart = () => {
                availableAt.value = Date.now() + 2000;
            };
            return { args, availableAt, restart };
        },
        template: `
            <STDialog v-bind="args">
                <STSecondaryText label="Deze sleutel kan daarna geen versleutelde data meer openen. Je kan dit niet ongedaan maken." />
                <template #actions>
                    <STButton variant="destructive" :available-at="availableAt" @click="restart">Verwijderen</STButton>
                    <STButton @click="restart">Annuleren</STButton>
                </template>
            </STDialog>`,
    }),
};

export const Loading: Story = {
    name: 'While the action is loading',
    args: { role: 'alertdialog' },
    render: args => ({
        components: { STDialog, STButton, STSecondaryText },
        setup: () => ({ args }),
        template: `
            <STDialog v-bind="args">
                <STSecondaryText label="Deze sleutel kan daarna geen versleutelde data meer openen." />
                <template #actions>
                    <STButton variant="destructive" loading>Verwijderen</STButton>
                    <STButton disabled>Annuleren</STButton>
                </template>
            </STDialog>`,
    }),
};

export const TitleOnly: Story = {
    name: 'Only a title and one button',
    args: { title: 'De sleutel is verwijderd' },
    render: args => ({
        components: { STDialog, STButton },
        setup: () => ({ args }),
        template: `
            <STDialog v-bind="args">
                <template #actions>
                    <STButton>Sluiten</STButton>
                </template>
            </STDialog>`,
    }),
};
