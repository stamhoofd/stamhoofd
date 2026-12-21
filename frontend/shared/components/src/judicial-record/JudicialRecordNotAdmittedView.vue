<template>
    <STView :title="$t('{member} niet toelaten?', { member: memberName })">
        <p v-if="STAMHOOFD.userMode === 'organization' && organization" class="style-description">
            {{ $t('Dit betekent dat {member} binnen {organization} geen functie mag uitoefenen waarvoor een uittreksel vereist is.', { member: memberName, organization: organization.name }) }}
        </p>
        <p v-else class="style-description">
            {{ $t('Dit betekent dat {member} binnen #koepel geen functie mag uitoefenen waarvoor een uittreksel vereist is.', { member: memberName }) }}
        </p>

        <STColumns>
            <div class="container">
                <STTitle :level="2">
                    {{ $t('We raden de volgende stappen aan vóór je het uittreksel verwijdert.') }}
                </STTitle>

                <STList>
                    <STListItem v-for="(step, index) of steps" :key="index" class="left-center">
                        <template #left>
                            <STThumbnail size="large" variant="gray" :initials="(index + 1).toString()" />
                        </template>

                        <h3 class="style-title-list">
                            {{ step.title }}
                        </h3>
                        <p class="style-description-small">
                            {{ step.description }}
                        </p>
                    </STListItem>
                </STList>
            </div>

            <div class="container">
                <STTitle :level="2">
                    {{ $t('Wat gebeurt er na de verwijdering?') }}
                </STTitle>

                <p class="style-description">
                    {{ $t('Om de privacy van {member} te beschermen, verwijdert #platform het uittreksel volledig en bewaart het geen informatie over de beslissing.', { member: memberName }) }}
                </p>
                <p class="style-description">
                    {{ $t('Neemt {member} later opnieuw een functie op waarvoor een uittreksel vereist is? Dan moet {member} een nieuw uittreksel uploaden en start de beoordeling opnieuw. #platform beschouwt het uittreksel in dat geval als ‘Ontbrekend’ tot er een nieuw exemplaar wordt geüpload (er komt nooit ‘Goedgekeurd’).', { member: memberName }) }}
                </p>
            </div>
        </STColumns>

        <template #toolbar-right>
            <STButton variant="secondary" data-testid="judicial-record-finish-later" @click="finishLater">
                {{ $t('Later afwerken') }}
            </STButton>
            <!-- The toolbar stretches the button of a loading button when the buttons are stacked, like in SaveView -->
            <LoadingButton>
                <ProgressOutline :progress="delayProgress" :radius="13" class="judicial-record-remove-progress">
                    <STButton variant="destructive" icon="trash" :disabled="delayProgress < 100" :loading="removing" data-testid="judicial-record-remove" @click="remove">
                        {{ $t('Uittreksel verwijderen') }}
                    </STButton>
                </ProgressOutline>
            </LoadingButton>
        </template>
    </STView>
</template>

<script setup lang="ts">
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { PlatformMember } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STColumns from '@stamhoofd/ui/layout/STColumns.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STView from '@stamhoofd/ui/layout/STView.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useOrganization } from '../hooks/useOrganization';
import LoadingButton from '../navigation/LoadingButton.vue';
import ProgressOutline from '../ProgressOutline.vue';
import { useNavigationActions } from '../types/NavigationActions';

/** How long the reviewer has to look at the screen before the extract can be removed. */
const REMOVE_DELAY_MS = 2_000;

const props = defineProps<{
    member: PlatformMember;

    /** Removes the extract. Throws when the backend refuses, which is shown here so the reviewer can only finish later. */
    removeHandler: () => Promise<void>;

    /** Called once the extract is removed and this view is closed. */
    removedHandler: () => Promise<void>;
}>();

const navigate = useNavigationActions();
const organization = useOrganization();
const memberName = props.member.patchedMember.firstName;
const removing = ref(false);

const steps = [
    {
        title: $t('Laat het uittreksel voorlopig staan.'),
        description: $t('Het behoudt de status ‘In beoordeling’.'),
    },
    {
        title: $t('Bespreek de beslissing met {member} en de betrokkenen.', { member: memberName }),
        description: $t('Maak de nodige interne afspraken en noteer die.'),
    },
    {
        title: $t('Pas de functies van {member} aan of schrijf {member} uit.', { member: memberName }),
        description: $t('Zo is een uittreksel niet langer vereist.'),
    },
];

const delayProgress = ref(0);
let animationFrame: number | null = null;

onMounted(() => {
    const start = performance.now();

    const tick = () => {
        delayProgress.value = Math.min(100, (performance.now() - start) / REMOVE_DELAY_MS * 100);
        animationFrame = delayProgress.value < 100 ? requestAnimationFrame(tick) : null;
    };
    tick();
});

onBeforeUnmount(() => {
    if (animationFrame !== null) {
        cancelAnimationFrame(animationFrame);
    }
});

async function finishLater() {
    await navigate.dismiss({ force: true });
}

async function remove() {
    if (removing.value || delayProgress.value < 100) {
        return;
    }

    removing.value = true;

    try {
        await props.removeHandler();
    } catch (error) {
        Toast.fromError(error).show();
        return;
    } finally {
        removing.value = false;
    }

    await navigate.dismiss({ force: true });
    await props.removedHandler();
}
</script>

<style lang="scss">
@use '@stamhoofd/scss/base/variables.scss' as *;

.judicial-record-remove-progress {
    color: $color-error;

    .progress-outline-svg > rect.bar {
        opacity: 0.4;
    }
}
</style>
