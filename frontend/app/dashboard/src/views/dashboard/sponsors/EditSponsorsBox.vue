<template>
    <div class="container">
        <h2 class="style-with-button">
            <div>{{ $t('%u') }}</div>
            <div>
                <button type="button" class="button icon add" @click="addSponsor" />
            </div>
        </h2>

        <p>{{ $t('%PR') }}</p>

        <STList v-model="draggableSponsors" :draggable="true">
            <template #item="{item: sponsor}">
                <STListItem :selectable="true" @click="editSponsor(sponsor)">
                    <h3 class="style-title-list">
                        {{ sponsor.name || 'Naamloos' }}
                    </h3>
                    <p v-if="sponsor.onTickets" class="style-description-small">
                        {{ $t('%PS') }}
                    </p>

                    <template #right>
                        <span class="button icon drag gray" @click.stop @contextmenu.stop />
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>
            </template>
        </STList>
    </div>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { ComponentWithProperties, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import { Sponsor, SponsorConfig } from '@stamhoofd/structures';

import { computed } from 'vue';

const props = defineProps<{
    config: SponsorConfig | null;
}>();

const emits = defineEmits<{
    (e: 'patch', patch: AutoEncoderPatchType<SponsorConfig> | null): void;
}>();

const present = usePresent();
const sponsors = computed(() => props.config?.sponsors ?? []);

function patchConfig(patch: AutoEncoderPatchType<SponsorConfig> | null) {
    if (patch && !props.config) {
        const newPatch = SponsorConfig.create({}).patch(patch) as unknown as AutoEncoderPatchType<SponsorConfig>;
        emits('patch', newPatch);
        return;
    }
    emits('patch', patch);
}

function addSponsor() {
    const sponsor = Sponsor.create({});
    const patch = SponsorConfig.patch({});
    patch.sponsors.addPut(sponsor);

    present({
        components: [
            AsyncComponent(() => import('./EditSponsorView.vue'), {
                sponsor,
                isNew: true,
                saveHandler: (p: AutoEncoderPatchType<Sponsor>) => {
                    p.id = sponsor.id;
                    patch.sponsors.addPatch(p);
                    patchConfig(patch);
                },
            }),
        ],
        modalDisplayStyle: 'sheet',
    }).catch(reportCaughtException('browser.navigation.present'));
}

function editSponsor(sponsor: Sponsor) {
    present({
        components: [
            AsyncComponent(() => import('./EditSponsorView.vue'), {
                sponsor,
                isNew: false,
                saveHandler: (p: AutoEncoderPatchType<Sponsor>) => {
                    const patch = SponsorConfig.patch({});
                    p.id = sponsor.id;
                    patch.sponsors.addPatch(p);
                    patchConfig(patch);
                },
                deleteHandler: () => {
                    const patch = SponsorConfig.patch({});
                    patch.sponsors.addDelete(sponsor.id);
                    patchConfig(patch);
                },
            }),
        ],
        modalDisplayStyle: 'sheet',
    }).catch(reportCaughtException('browser.navigation.present'));
}

const draggableSponsors = computed({
    get: () => sponsors.value,
    set: (value: Sponsor[]) => {
        if (value.length !== sponsors.value.length) {
            return;
        }

        const patch = SponsorConfig.patch({
            sponsors: value as any,
        });
        patchConfig(patch);
    } });
</script>
