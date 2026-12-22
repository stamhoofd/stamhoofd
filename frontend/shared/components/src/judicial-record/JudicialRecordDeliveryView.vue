<template>
    <div class="st-view judicial-record-delivery-view" v-on="dropHandlers">
        <STNavigationBar :title="$t('%aEG')" />

        <main>
            <p class="style-title-prefix">
                {{ $t('%1WP', { current: stepNumber.toString(), total: stepCount.toString() }) }}
            </p>

            <h1>
                {{ $t('%aEG') }}
            </h1>

            <p>
                {{ voice(
                    $t('%aE8'),
                    $t('%aEO', { member: memberName }),
                ) }}
            </p>

            <STMessageBox v-if="rejectionComment" variant="warning" data-testid="judicial-record-rejection-comment">
                {{ $t('Het vorige uittreksel kon niet goedgekeurd worden: {comment}', { comment: rejectionComment }) }}
            </STMessageBox>

            <STList>
                <STListItem class="left-center">
                    <template #left>
                        <span class="icon file-filled" />
                    </template>

                    <h3 class="style-title-list">
                        {{ $t('%aDk') }}
                    </h3>
                    <p class="style-description-small">
                        {{ $t('%aCA') }}
                    </p>
                </STListItem>

                <STListItem class="left-center">
                    <template #left>
                        <span class="icon clock-bold" />
                    </template>

                    <h3 class="style-title-list">
                        {{ $t('%aEE') }}
                    </h3>
                    <p class="style-description-small">
                        {{ $t('%aDK') }}
                    </p>
                </STListItem>

                <STListItem class="left-center">
                    <template #left>
                        <span class="icon government" />
                    </template>

                    <h3 class="style-title-list">
                        {{ $t('%aDh') }}
                    </h3>
                    <p class="style-description-small">
                        {{ voice(
                            $t('%aD5'),
                            $t('%aCT', { member: memberName }),
                        ) }}
                    </p>
                </STListItem>

                <STListItem class="left-center">
                    <template #left>
                        <span class="icon file-qr-filled" />
                    </template>

                    <h3 class="style-title-list">
                        {{ $t('%aBc') }}
                    </h3>
                    <p class="style-description-small">
                        {{ voice(
                            $t('%aBL'),
                            $t('%aDj', { member: memberName }),
                        ) }}
                    </p>
                    <p class="style-description-small">
                        {{ voice(
                            $t('%aDm'),
                            $t('%aCo'),
                        ) }}
                    </p>
                </STListItem>
            </STList>

            <hr>

            <p>
                <a class="button text selected" :href="AMBRASSADE_URL" target="_blank" rel="noopener">
                    <span class="icon external" />
                    <span>{{ voice(
                        $t('%aBy'),
                        $t('%aCW'),
                    ) }}</span>
                </a>
            </p>

            <!-- Where a file can be dropped is easier to find with a place for it. Nothing gets dragged on a phone. -->
            <FileDropZone
                v-if="!$isMobile"
                class="judicial-record-drop-zone"
                :title="$t('%aD3')"
                accept="application/pdf"
                :dragging="dragging"
                data-testid="judicial-record-pdf-drop-area"
                @select="(file: File) => continueWith(file)"
            />

            <p v-if="!$isMobile" class="style-button-bar right-align judicial-record-delivery-actions">
                <button class="button secundary" type="button" data-testid="judicial-record-scan-qr" @click="scanQrCode">
                    <span class="icon qr-code" />
                    <span>{{ $t('%aD7') }}</span>
                </button>

                <label class="button primary" data-testid="judicial-record-pdf-upload">
                    <span class="icon upload" />
                    <span>{{ $t('%ZuJ') }}</span>
                    <!-- Last, so the icon is the first child the button styles align -->
                    <input type="file" accept="application/pdf" class="file-upload" data-testid="judicial-record-pdf-input" @change="onChangeFile">
                </label>
            </p>
        </main>

        <STToolbar v-if="$isMobile" class="judicial-record-delivery-actions">
            <template #right>
                <button class="button secundary" type="button" data-testid="judicial-record-scan-qr" @click="scanQrCode">
                    <span class="icon qr-code" />
                    <span>{{ $t('%aD7') }}</span>
                </button>

                <label class="button primary" data-testid="judicial-record-pdf-upload">
                    <span class="icon upload" />
                    <span>{{ $t('%ZuJ') }}</span>
                    <!-- Last, so the icon is the first child the button styles align -->
                    <input type="file" accept="application/pdf" class="file-upload" data-testid="judicial-record-pdf-input" @change="onChangeFile">
                </label>
            </template>
        </STToolbar>
    </div>
</template>

<script setup lang="ts">
import { useFileDrop } from '#hooks/useFileDrop.ts';
import { reportCaughtException } from '#errors/reportCaughtException';
import { ComponentWithProperties, NavigationController, usePopup } from '@stamhoofd/browser-navigation';
import { JudicialRecordStatus } from '@stamhoofd/structures';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import { computed, onActivated, unref } from 'vue';
import { AsyncComponent } from '../containers/AsyncComponent';
import FileDropZone from '../inputs/FileDropZone.vue';
import STList from '../layout/STList.vue';
import STListItem from '../layout/STListItem.vue';
import STNavigationBar from '../navigation/STNavigationBar.vue';
import STToolbar from '../navigation/STToolbar.vue';
import { useNavigationActions } from '../types/NavigationActions';
import type { JudicialRecordStepProps } from './JudicialRecordStepProps';

const props = defineProps<JudicialRecordStepProps>();

const AMBRASSADE_URL = 'https://www.ambrassade.be/themas/uittreksel-strafregister/usr-info-voor-vrijwilligers';

const navigate = useNavigationActions();
const popup = usePopup();

const memberName = computed(() => props.member.patchedMember.firstName);
const rejectionComment = computed(() => props.member.judicialRecord.status === JudicialRecordStatus.TemporarilyRejected
    ? props.member.patchedMember.judicialRecord?.comment
    : null);

/** Picks between the member's own voice and that of an administrator delivering for them. */
function voice(own: string, administrator: string) {
    return props.onBehalfOfMember ? administrator : own;
}

/**
 * Both ways of answering end here, and every file moves on: what is wrong with one is said by the
 * control step, next to the file itself, rather than here where the file is no longer in view.
 */
async function continueWith(file: File, url: string | null = null) {
    props.delivery.file = file;
    props.delivery.url = url;
    props.delivery.report = null;
    props.delivery.status = null;

    await props.saveHandler(navigate);
}

const { dragging, dropHandlers } = useFileDrop(([file]) => {
    continueWith(file).catch(reportCaughtException('browser.components.judicial_record_delivery_view'));
});

/**
 * Coming back here means delivering another extract, so the control step only ever runs on a file
 * that was picked after the member returned.
 */
onActivated(() => {
    props.delivery.file = null;
    props.delivery.url = null;
    props.delivery.report = null;
    props.delivery.status = null;
});

function onChangeFile(event: Event) {
    if (!(event.target instanceof HTMLInputElement)) {
        return;
    }
    const target = event.target;
    const file = target.files?.[0];
    if (file) {
        continueWith(file).catch(reportCaughtException('browser.components.judicial_record_delivery_view'));
    }
    // Clear the selection, so picking the same file again still fires a change event
    target.value = '';
}

/**
 * Presented on top of this step rather than being a step of its own: it is one of two ways to answer
 * the same question, and it closes itself once it has the document. It covers the screen like the
 * ticket scanner, which the native camera of the app needs to draw underneath it.
 *
 * A cover is drawn below every popup, so when this step is in a popup itself, the scanner would open
 * behind it. There it is a popup on top instead.
 */
async function scanQrCode() {
    await navigate.present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(() => import('./JudicialRecordQrScannerView.vue'), {
                    member: props.member,
                    selectHandler: (file: File, url: string) => continueWith(file, url),
                }),
            }),
        ],
        modalDisplayStyle: unref(popup) ? 'popup' : 'cover',
    });
}
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;

.judicial-record-delivery-view {
    .file-upload {
        display: none;
    }

    .judicial-record-drop-zone {
        margin-top: 15px;
    }
}
</style>
