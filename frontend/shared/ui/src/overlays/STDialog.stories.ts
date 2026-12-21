import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STButton from '#actions/STButton.vue';
import STSecondaryText from '#typography/STSecondaryText.vue';
import STDialog from './STDialog.vue';

const meta = {
    title: 'Overlays/STDialog',
    component: STDialog,
    tags: ['autodocs'],
    argTypes: { open: { control: false } },
    args: { title: 'Passkey van Sofie verwijderen?', open: false },
    parameters: {
        layout: 'padded',
        docs: {
            // An open dialog blocks the page around it, so every story gets its own frame
            story: { inline: false, height: '420px' },
            description: {
                component: [
                    'Gebruik STDialog om een keuze te bevestigen die gevolgen heeft, zoals verwijderen of goedkeuren. De titel is de vraag, de tekst zegt wat er daarna gebeurt en de knop herhaalt de actie (‘Verwijderen’, niet ‘Ja’). Gebruik voor instellingen bij een knop [STSheet](/docs/overlays-stsheet--docs) en voor een keuze uit een lijst [STContextMenu](/docs/overlays-stcontextmenu--docs).',
                    '',
                    'Zet de hoofdactie eerst in `actions`: ze staat op een breed scherm rechts en op een smal scherm bovenaan. De eerste knop die niet uitgeschakeld is, krijgt de focus. Escape en een klik naast de dialoog sluiten hem, tenzij `disableDismiss` aan staat. Zet dat aan terwijl de actie loopt.',
                    '',
                    'Geef de knop van een actie die niet ongedaan kan worden een `availableAt`: hij is uitgeschakeld tot dat tijdstip terwijl een rand rond de knop volloopt, zodat niemand uit gewoonte bevestigt. De focus staat intussen op Annuleren. Zet het tijdstip wanneer je de dialoog opent; de bestaande dialogen wachten 2000 ms. De knop blokkeert enkel zijn eigen klik: controleer hetzelfde tijdstip in de actie als die ook via een sneltoets kan starten.',
                    '',
                    '```vue',
                    '<STDialog v-model:open="open" title="Passkey van Sofie verwijderen?" :disable-dismiss="deleting">',
                    '    <STSecondaryText label="Deze sleutel kan daarna geen versleutelde data meer openen." />',
                    '    <template #actions>',
                    '        <STButton variant="destructive" :available-at="availableAt" :loading="deleting" @click="remove">Verwijderen</STButton>',
                    '        <STButton @click="open = false">Annuleren</STButton>',
                    '    </template>',
                    '</STDialog>',
                    '```',
                    '',
                    '### Verschil met `CenteredMessage`',
                    '',
                    'STDialog heeft het uiterlijk van `CenteredMessage.confirm()`, maar staat in de template van de view en de view beheert `open`. Zo kan de dialoog open blijven met een ladende knop of een foutmelding. `availabilityDelay` wordt `availableAt` op de knop. `CenteredMessage` blijft bestaan voor meldingen vanuit code zonder view, en voor het vinkje dat de knop vrijgeeft.',
                ].join('\n'),
            },
        },
    },
    render: args => ({
        components: { STDialog, STButton, STSecondaryText },
        setup: () => ({ args, open: ref(args.open) }),
        template: `
            <STButton variant="destructive" icon="trash" @click="open = true">Verwijderen</STButton>
            <STDialog v-bind="args" v-model:open="open">
                <STSecondaryText label="Deze sleutel kan daarna geen versleutelde data meer openen. Bevestig met een beveiligingssleutel." />
                <template #actions>
                    <STButton variant="destructive" icon="key" @click="open = false">Bevestigen met sleutel</STButton>
                    <STButton @click="open = false">Annuleren</STButton>
                </template>
            </STDialog>`,
    }),
} satisfies Meta<typeof STDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Destructive: Story = {};

export const Open: Story = {
    name: 'Open',
    args: { open: true },
};

export const Confirm: Story = {
    name: 'Confirm with a primary action',
    args: { title: 'Passkey van Sofie goedkeuren?', open: true },
    render: args => ({
        components: { STDialog, STButton, STSecondaryText },
        setup: () => ({ args, open: ref(args.open) }),
        template: `
            <STButton variant="text" @click="open = true">Goedkeuren</STButton>
            <STDialog v-bind="args" v-model:open="open">
                <STSecondaryText label="Toegevoegd door Sofie Peeters op 9 december 2026 om 10:30. Keur alleen een sleutel goed die je kent: daarna kan hij alle versleutelde data openen. Bevestig met je eigen beveiligingssleutel." />
                <template #actions>
                    <STButton variant="primary" icon="key" @click="open = false">Goedkeuren met mijn sleutel</STButton>
                    <STButton @click="open = false">Annuleren</STButton>
                </template>
            </STDialog>`,
    }),
};

export const WithDelay: Story = {
    name: 'Destructive action that is available after a wait',
    args: { open: true },
    render: args => ({
        components: { STDialog, STButton, STSecondaryText },
        setup: () => {
            const open = ref(args.open);
            const availableAt = ref(Date.now() + 2000);
            const show = () => {
                availableAt.value = Date.now() + 2000;
                open.value = true;
            };
            return { args, open, availableAt, show };
        },
        template: `
            <STButton variant="destructive" icon="trash" @click="show">Verwijderen</STButton>
            <STDialog v-bind="args" v-model:open="open">
                <STSecondaryText label="Deze sleutel kan daarna geen versleutelde data meer openen. Je kan dit niet ongedaan maken." />
                <template #actions>
                    <STButton variant="destructive" :available-at="availableAt" @click="open = false">Verwijderen</STButton>
                    <STButton @click="open = false">Annuleren</STButton>
                </template>
            </STDialog>`,
    }),
};

export const Loading: Story = {
    name: 'While the action is loading',
    args: { open: true, disableDismiss: true },
    render: args => ({
        components: { STDialog, STButton, STSecondaryText },
        setup: () => ({ args, open: ref(args.open) }),
        template: `
            <STDialog v-bind="args" v-model:open="open">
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
    args: { title: 'De sleutel is verwijderd', open: true },
    render: args => ({
        components: { STDialog, STButton },
        setup: () => ({ args, open: ref(args.open) }),
        template: `
            <STButton @click="open = true">Open</STButton>
            <STDialog v-bind="args" v-model:open="open">
                <template #actions>
                    <STButton @click="open = false">Sluiten</STButton>
                </template>
            </STDialog>`,
    }),
};
