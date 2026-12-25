<template>
    <SaveView :title="isNew ? $t(`%tz`) : $t(`%PM`)" :disabled="!hasChanges && !isNew" class="edit-sponsor-view" @save="save">
        <h1 v-if="isNew">
            {{ $t('%tz') }}
        </h1>
        <h1 v-else>
            {{ $t('%PM') }}
        </h1>

        <STErrorsDefault :error-box="errors.errorBox" />
        <STInputBox error-fields="name" :error-box="errors.errorBox" :title="$t(`%1Os`)">
            <input ref="firstInput" v-model="name" class="input" type="text" autocomplete="off" :placeholder="$t(`%PQ`)">
        </STInputBox>

        <UrlInput v-model="url" :title="$t('%5I')" :validator="errors.validator" :required="false" />

        <p class="style-description-small">
            {{ $t('%PN') }}
        </p>

        <STList>
            <STListItem element-name="label" :selectable="true">
                <template #left>
                    <Checkbox v-model="onTickets" />
                </template>

                <h3 class="style-title-list">
                    {{ $t('%PO') }}
                </h3>
            </STListItem>
        </STList>

        <hr>
        <h2 class="style-with-button">
            <div>{{ $t('%2D') }}</div>
            <div>
                <button v-if="logo" type="button" class="button text only-icon-smartphone" @click="logo = null">
                    <span class="icon trash" />
                    <span>{{ $t('%CJ') }}</span>
                </button>
                <CropImageButton v-model="logo" :resolutions="logoResolutions" />
                <UploadButton v-model="logo" :validator="errors.validator" :text="logo ? $t(`%He`) : $t(`%Hf`)" :resolutions="logoResolutions" />
            </div>
        </h2>
        <p>{{ $t('%4D') }}</p>

        <ImageComponent v-if="logo" :image="logo" :max-height="150" :auto-height="true" />

        <hr>
        <h2 class="style-with-button">
            <div>{{ $t('%22') }}</div>
            <div>
                <button v-if="banner" type="button" class="button text only-icon-smartphone" @click="banner = null">
                    <span class="icon trash" />
                    <span>{{ $t('%CJ') }}</span>
                </button>
                <CropImageButton v-model="banner" :formats="sponsorBannerFormats" :resolutions="resolutions" />
                <UploadButton v-model="banner" :formats="sponsorBannerFormats" :validator="errors.validator" :text="banner ? $t(`%He`) : $t(`%Hf`)" :resolutions="resolutions" />
            </div>
        </h2>
        <p>{{ $t('%4E') }}</p>

        <ImageComponent v-if="banner" :image="banner" :max-height="150" :auto-height="true" />

        <div v-if="!isNew" class="container">
            <hr>
            <h2>
                {{ $t('%PP') }}
            </h2>

            <button class="button secundary danger" type="button" @click="deleteMe">
                <span class="icon trash" />
                <span>{{ $t('%CJ') }}</span>
            </button>
        </div>
    </SaveView>
</template>

<script lang="ts" setup>
import { sponsorBannerFormats } from '@stamhoofd/components/images/imageFormats.ts';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { usePop } from '@stamhoofd/browser-navigation';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import Checkbox from '@stamhoofd/components/inputs/Checkbox.vue';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import ImageComponent from '@stamhoofd/components/views/ImageComponent.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import STInputBox from '@stamhoofd/components/inputs/STInputBox.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import { providePickedPhotos } from '@stamhoofd/components/images/useImageEditor.ts';
import CropImageButton from '@stamhoofd/components/inputs/CropImageButton.vue';
import UploadButton from '@stamhoofd/components/inputs/UploadButton.vue';
import UrlInput from '@stamhoofd/components/inputs/UrlInput.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { usePatch } from '@stamhoofd/components/hooks/usePatch.ts';
import type { Image } from '@stamhoofd/structures';
import { ResolutionRequest, Sponsor } from '@stamhoofd/structures';
import { computed } from 'vue';

const props = defineProps<{
    sponsor: Sponsor;
    isNew: boolean;
    // If we can immediately save this product, then you can create a save handler and pass along the changes.
    saveHandler: ((patch: AutoEncoderPatchType<Sponsor>) => void);
    deleteHandler?: (() => void);
}>();

const errors = useErrors();
providePickedPhotos();
const pop = usePop();

const { patch: patchSponsor, patched: patchedSponsor, addPatch, hasChanges } = usePatch(props.sponsor);

const name = computed({
    get: () => patchedSponsor.value.name,
    set: (name: string) => {
        addPatch(Sponsor.patch({ name }));
    },
});

const url = computed({
    get: () => patchedSponsor.value.url,
    set: (url: string | null) => {
        addPatch(Sponsor.patch({ url: url ? url : null }));
    },
});

const onTickets = computed({
    get: () => patchedSponsor.value.onTickets,
    set: (onTickets: boolean) => {
        addPatch(Sponsor.patch({ onTickets }));
    },
});

async function save() {
    if (!await errors.validator.validate()) {
        return;
    }

    try {
        props.saveHandler(patchSponsor.value);
        pop({ force: true })?.catch(reportCaughtException('browser.navigation.pop'));
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
}

async function deleteMe() {
    if (!await CenteredMessage.confirm({
        title: name.value ? $t('%Zn2', { name: name.value }) : 'Deze sponsor verwijderen?',
        confirmText: 'Verwijderen',
        description: $t('%Zme'),
        availabilityDelay: 2_000,
    })) {
        return;
    }
    if (props.deleteHandler) {
        props.deleteHandler();
    }
    pop({ force: true })?.catch(reportCaughtException('browser.navigation.pop'));
}

async function shouldNavigateAway() {
    if (!hasChanges.value) {
        return true;
    }
    return await CenteredMessage.confirm({
        title: $t('%A0'),
        confirmText: $t('%4X'),
    });
}

const logo = computed({
    get: () => patchedSponsor.value.logo,
    set: (logo: Image | null) => {
        const p = Sponsor.patch({
            logo,
        });
        addPatch(p);
    },
});

const banner = computed({
    get: () => patchedSponsor.value.banner,
    set: (banner: Image | null) => {
        const p = Sponsor.patch({
            banner,
        });
        addPatch(p);
    },
});

const logoResolutions = [
    ResolutionRequest.create({
        height: 80,
    }),
    ResolutionRequest.create({
        height: 80 * 2,
    }),
    ResolutionRequest.create({
        height: 80 * 3,
    }),
];

const resolutions = [
    ResolutionRequest.create({
        height: 150,
    }),
    ResolutionRequest.create({
        height: 300,
    }),
    ResolutionRequest.create({
        height: 450,
    }),
];

defineExpose({
    shouldNavigateAway,
});
</script>
