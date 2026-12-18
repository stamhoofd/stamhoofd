import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STButton from '#actions/STButton.vue';
import STMessageBox from '#feedback/STMessageBox.vue';
import STInput from '#inputs/STInput.vue';
import STInputBox from '#inputs/STInputBox.vue';
import STDialog from '#overlays/STDialog.vue';
import STIconContainer from '#typography/STIconContainer.vue';
import STSecondaryText from '#typography/STSecondaryText.vue';
import STText from '#typography/STText.vue';
import STList from './STList.vue';
import STListItem from './STListItem.vue';
import STTableRowTitle from './STTableRowTitle.vue';
import STView from './STView.vue';

type Key = {
    id: string;
    name: string;
    icon: string;
    pending: boolean;
    details: string;
};

const hardwareKey: Key = {
    id: 'hardware',
    name: 'Hardware key secretariaat',
    icon: 'security-key',
    pending: false,
    details: 'Toegevoegd op 2 december 2026 om 14:05\nLaatst gebruikt op 8 december 2026 om 09:12',
};

const passkey: Key = {
    id: 'passkey',
    name: 'Passkey van Sofie',
    icon: 'key',
    pending: false,
    details: 'Toegevoegd op 9 december 2026 om 10:30\nNog niet gebruikt',
};

const pendingPasskey: Key = {
    ...passkey,
    pending: true,
    details: 'Toegevoegd door Sofie Peeters op 9 december 2026\nWacht op goedkeuring met een andere sleutel',
};

const components = { STView, STText, STMessageBox, STList, STListItem, STTableRowTitle, STSecondaryText, STIconContainer, STButton, STDialog, STInputBox, STInput };

const meta = {
    title: 'Layout/Beveiligingssleutels',
    parameters: {
        layout: 'fullscreen',
        docs: {
            description: {
                component: 'Voorbeeld van een view die volledig uit ST-componenten bestaat: uitleg, een melding, een lijst met status en acties per rij, een formulier en een bevestiging. De gegevens zijn fictief en de knoppen doen niets.',
            },
        },
    },
    args: { keys: [hardwareKey, passkey], error: '' },
    argTypes: { keys: { control: false } },
    decorators: [
        () => ({ template: '<div style="height: 100vh; display: grid;"><story /></div>' }),
    ],
    render: args => ({
        components,
        setup: () => ({ args, removing: ref<Key | null>(null), approving: ref<Key | null>(null) }),
        template: `
            <STView title="Beveiligingssleutels">
                <STText>Met een beveiligingssleutel wordt gevoelige data versleuteld bewaard. Alleen wie een sleutel heeft, kan die data openen. Dit kan een hardware key of een passkey zijn.</STText>
                <STMessageBox v-if="args.error" variant="error">{{ args.error }}</STMessageBox>
                <STMessageBox v-else-if="args.keys.length === 0">Er is nog geen beveiligingssleutel. Zolang er geen is, kan er niets versleuteld bewaard worden.</STMessageBox>
                <STList>
                    <STListItem v-for="key of args.keys" :key="key.id" class="left-center right-stack">
                        <template #left>
                            <STIconContainer :icon="key.icon" :variant="key.pending ? 'warning' : 'success'" :badge="key.pending ? 'clock' : 'success'" />
                        </template>
                        <STTableRowTitle :title="key.name" />
                        <STSecondaryText :label="key.details" />
                        <template #right>
                            <STButton v-if="key.pending" variant="text" @click="approving = key">Goedkeuren</STButton>
                            <STButton variant="icon" icon="trash" :label="key.name + ' verwijderen'" @click="removing = key" />
                        </template>
                    </STListItem>
                    <STListItem selectable class="left-center">
                        <template #left>
                            <STIconContainer icon="key" badge="add" />
                        </template>
                        <STTableRowTitle title="Beveiligingssleutel toevoegen" />
                    </STListItem>
                </STList>

                <STDialog :open="!!removing" :title="(removing?.name ?? '') + ' verwijderen?'" @update:open="removing = null">
                    <STText size="small">Deze sleutel kan daarna geen versleutelde data meer openen. Bevestig met een beveiligingssleutel.</STText>
                    <template #actions>
                        <STButton variant="destructive" icon="key" :delay="2000" @click="removing = null">Bevestigen met sleutel</STButton>
                        <STButton @click="removing = null">Annuleren</STButton>
                    </template>
                </STDialog>
                <STDialog :open="!!approving" :title="(approving?.name ?? '') + ' goedkeuren?'" @update:open="approving = null">
                    <STText size="small">Toegevoegd door Sofie Peeters op 9 december 2026 om 10:30. Keur alleen een sleutel goed die je kent: daarna kan hij alle versleutelde data openen. Bevestig met je eigen beveiligingssleutel.</STText>
                    <template #actions>
                        <STButton variant="primary" icon="key" @click="approving = null">Goedkeuren met mijn sleutel</STButton>
                        <STButton @click="approving = null">Annuleren</STButton>
                    </template>
                </STDialog>
            </STView>`,
    }),
} satisfies Meta<{ keys: Key[]; error: string }>;

export default meta;
type Story = StoryObj<typeof meta>;

export const MetSleutels: Story = {
    name: 'Met sleutels',
};

export const Leeg: Story = {
    name: 'Nog geen sleutel',
    args: { keys: [] },
};

export const InAfwachting: Story = {
    name: 'Sleutel in afwachting',
    args: { keys: [hardwareKey, pendingPasskey] },
};

export const LaatsteSleutel: Story = {
    name: 'Laatste sleutel kan niet weg',
    args: {
        keys: [hardwareKey],
        error: 'Je kan deze sleutel niet verwijderen: het is de enige sleutel die alle versleutelde data kan openen. Voeg eerst een andere sleutel toe.',
    },
};

export const Toevoegen: Story = {
    name: 'Sleutel toevoegen',
    args: { error: '' },
    render: args => ({
        components,
        setup: () => ({ args, name: ref('Hardware key secretariaat') }),
        template: `
            <STView title="Beveiligingssleutel toevoegen">
                <STText>Geef de sleutel een naam waaraan je hem herkent. Daarna vraagt je browser om de sleutel aan te raken of te bevestigen.</STText>
                <STMessageBox v-if="args.error" variant="error">{{ args.error }}</STMessageBox>
                <STInputBox v-slot="{ id }" label="Naam" width="full">
                    <STInput :id="id" v-model="name" placeholder="Bv. Hardware key secretariaat" />
                </STInputBox>
                <STButton variant="primary" width="full" icon="key">Sleutel toevoegen</STButton>
            </STView>`,
    }),
};

export const Ongeschikt: Story = {
    ...Toevoegen,
    name: 'Sleutel of browser kan niet versleutelen',
    args: { error: 'Deze sleutel of browser kan niet versleutelen. Gebruik een recente versie van Chrome, Safari of Edge, of probeer een andere hardware key of passkey.' },
};
