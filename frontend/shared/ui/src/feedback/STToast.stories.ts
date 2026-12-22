import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { onBeforeUnmount, ref } from 'vue';
import STButton from '../actions/STButton.vue';
import STIcon from '../typography/STIcon.vue';
import STToast from './STToast.vue';

const stack = 'display: grid; gap: 10px; justify-items: start; grid-template-columns: minmax(0, 1fr)';

const meta = {
    title: 'Feedback/STToast',
    component: STToast,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Een kort bericht dat boven de view zweeft en vanzelf verdwijnt: “De wijzigingen zijn opgeslagen”. Gebruik `variant` voor de betekenis en benoem die ook in de tekst. Een toast sluit bij een klik; de sluitknop van `closeLabel` verschijnt alleen bij toetsenbordfocus.',
                    '',
                    'In de apps toon je een toast met de `Toast`-klasse van `@stamhoofd/frontend-notifications` (`Toast.success(…).show()`). `ToastView` in `@stamhoofd/components` toont die met deze component, en `ToastBox` stapelt de toasts onderaan rechts. STToast zelf heeft geen wachtrij, timer of positie.',
                    '',
                    '| `Toast` | `STToast` |',
                    '| --- | --- |',
                    '| `Toast.success` / `\'success green\'` | `variant="success" icon="success"` |',
                    '| `Toast.error` / `\'error red\'` | `variant="error" icon="error"` |',
                    '| `Toast.warning` / `\'warning yellow\'` | `variant="warning" icon="warning"` |',
                    '| `Toast.info` / `\'info\'` | `icon="info"` |',
                    '| `\'spinner\'` | `loading` |',
                    '| `setProgress(0.4)` | `:progress="0.4"` |',
                    '| `setButton(…)` | een `STButton variant="text"` in `#actions` |',
                    '| `setForceButtonClick()` | `selectable` |',
                ].join('\n'),
            },
        },
    },
    args: { label: 'De wijzigingen zijn opgeslagen', variant: 'success', icon: 'success' },
    argTypes: {
        variant: { control: 'select', options: [undefined, 'success', 'error', 'warning'] },
    },
} satisfies Meta<typeof STToast>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Zonder `variant` is de toast neutraal, met of zonder icoon. */
export const Variants: Story = {
    render: () => ({
        components: { STToast },
        setup: () => ({ stack }),
        template: `
            <div :style="stack">
                <STToast variant="success" icon="success" label="De wijzigingen zijn opgeslagen" />
                <STToast variant="error" icon="error" label="Er ging iets mis bij het opslaan" />
                <STToast variant="warning" icon="warning" label="Deze activiteit is bijna volzet" />
                <STToast icon="info" label="Er is een nieuwe versie beschikbaar" />
                <STToast icon="copy" label="Gekopieerd naar klembord" />
                <STToast label="Geen bestellingen geselecteerd" />
            </div>`,
    }),
};

/** De knop staat onder de tekst. Een klik op de knop sluit de toast niet vanzelf: stop de klik en sluit hem zelf. */
export const WithButton: Story = {
    render: () => ({
        components: { STToast, STButton },
        setup: () => ({ stack }),
        template: `
            <div :style="stack">
                <STToast variant="success" icon="success" label="Sjaaltje toegevoegd aan je winkelmandje">
                    <template #actions>
                        <STButton variant="text" @click.stop>Winkelmandje openen</STButton>
                    </template>
                </STToast>
                <STToast variant="error" icon="error" label="Koppel eerst je betaalaccount voor je deze betaalmethode activeert">
                    <template #actions>
                        <STButton variant="text" icon="settings" @click.stop>Open instellingen</STButton>
                    </template>
                </STToast>
            </div>`,
    }),
};

/** Met `selectable` voert een klik op de hele toast de actie uit. De knop blijft bereikbaar met het toetsenbord. */
export const Selectable: Story = {
    render: () => ({
        components: { STToast, STButton },
        template: `
            <STToast icon="download" label="Je bestand is klaar" selectable>
                <template #actions>
                    <STButton variant="text">Downloaden</STButton>
                </template>
            </STToast>`,
    }),
};

/** `loading` toont een spinner in plaats van het icoon. `progress` toont een lijn bovenaan die bij 1 uitvloeit. */
export const Loading: Story = {
    render: () => ({
        components: { STToast },
        setup: () => {
            const progress = ref(0);
            const timer = setInterval(() => {
                progress.value = progress.value >= 1 ? 0 : Math.min(progress.value + 0.1, 1);
            }, 800);
            onBeforeUnmount(() => clearInterval(timer));
            return { stack, progress };
        },
        template: `
            <div :style="stack">
                <STToast loading label="Bezig met exporteren…" />
                <STToast loading :progress="0.4" label="Bezig met exporteren…" />
                <STToast loading :progress="progress" label="Bezig met uploaden van 12 bestanden" />
                <STToast variant="error" icon="error" :progress="0.75" label="3 van de 12 bestanden zijn mislukt" />
            </div>`,
    }),
};

export const LongText: Story = {
    args: {
        variant: 'error',
        icon: 'error',
        label: 'De betaling van Lotte Peeters kon niet worden verwerkt omdat de bank de overschrijving heeft geweigerd. Controleer het rekeningnummer en probeer het daarna opnieuw.',
    },
};

/** Tab naar de toast: de sluitknop verschijnt bij toetsenbordfocus. */
export const CloseButton: Story = {
    args: { closeLabel: 'Sluiten' },
};

/** Een icoon na de tekst, wanneer een klik op de toast iets opent. */
export const WithArrow: Story = {
    render: () => ({
        components: { STToast, STIcon },
        template: `
            <STToast variant="success" icon="success" label="Bekijk de bestelling">
                <template #right>
                    <STIcon name="arrow-right" />
                </template>
            </STToast>`,
    }),
};
