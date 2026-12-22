<template>
    <div class="toast-view-container" :class="[look.themes, { 'toast-view-selectable': selectable }]" @focusin="stopAutohide" @focusout="startAutohide">
        <STToast
            class="toast-view"
            :label="toast.message"
            :variant="look.variant"
            :icon="look.icon"
            :loading="look.loading"
            :progress="toast.progress ?? undefined"
            :selectable="selectable"
            :close-label="$t('%9b')"
            :data-testid="toast.testId ?? undefined"
            @click="clicked"
            @close="close"
            @mousedown.prevent
        >
            <template v-if="toast.button" #actions>
                <!-- increase-click-area: STButton has no prop yet for the larger click area of a text button (STA-1905) -->
                <STButton
                    ref="button"
                    class="increase-click-area"
                    variant="text"
                    :icon="toast.button.icon ?? undefined"
                    :href="toast.button.href ?? undefined"
                    v-bind="downloadAttributes"
                    @click.stop="clickedButton"
                >
                    {{ toast.button.text }}
                </STButton>
            </template>
            <template v-if="toast.action" #right>
                <STIcon name="arrow-right" />
            </template>
        </STToast>
    </div>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '#errors/reportCaughtException';
import { usePop } from '@stamhoofd/browser-navigation';
import type { Toast } from '@stamhoofd/frontend-notifications/Toast';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STToast from '@stamhoofd/ui/feedback/STToast.vue';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue';

/**
 * Shows a Toast of `@stamhoofd/frontend-notifications` as an STToast, and closes it on click, after its delay or when
 * the toast is hidden.
 */

const props = withDefaults(defineProps<{
    toast: Toast;
    onClose?: (() => void) | null;
}>(), {
    onClose: null,
});

const pop = usePop();

const isClosing = ref(false);
const button = useTemplateRef('button');

const variants = { green: 'success', red: 'error', yellow: 'warning' } as const;

/** Icon colors that have no variant: those toasts stay neutral, with their icon in the primary color. */
const neutralColors = ['primary', 'gray'];

/**
 * A Toast describes its look with the classes of a legacy icon, such as 'success green' or 'wand theme-secundary':
 * the icon, a color for the variant and a theme class.
 */
const look = computed(() => {
    const names = (props.toast.icon ?? '').split(' ').filter(name => name !== '');
    const color = names.find(name => name in variants) as keyof typeof variants | undefined;
    return {
        variant: color ? variants[color] : undefined,
        loading: names.includes('spinner'),
        themes: names.filter(name => name.startsWith('theme-')),
        icon: names.find(name => !(name in variants) && name !== 'spinner' && !name.startsWith('theme-') && !neutralColors.includes(name)),
    };
});

/** With forceButtonClick, a click anywhere on the toast uses its button. */
const selectable = computed(() => props.toast.forceButtonClick && props.toast.button !== null);

/** STButton has no prop for it: a toast is the only place where a link button can download. */
const downloadAttributes = computed((): Record<string, string> => props.toast.button?.download ? { download: props.toast.button.download } : {});

let autohideTimer: number | undefined;

/** Not while the keyboard focus is in the toast: its buttons would disappear while they are being used. */
function startAutohide() {
    stopAutohide();
    if (props.toast.autohideAfter && !isClosing.value) {
        autohideTimer = window.setTimeout(() => {
            close().catch(reportCaughtException('browser.components.toast_view'));
        }, props.toast.autohideAfter);
    }
}

function stopAutohide() {
    window.clearTimeout(autohideTimer);
}

onMounted(() => {
    startAutohide();
    props.toast.doHide = () => {
        close().catch(reportCaughtException('browser.components.toast_view'));
    };
});

onBeforeUnmount(stopAutohide);

async function clicked() {
    if (selectable.value) {
        // A real click on the button, so a link also opens or downloads
        (button.value?.$el as HTMLElement | undefined)?.click();
        return;
    }

    await close();

    if (props.toast.action) {
        props.toast.action();
    }
}

async function close() {
    if (props.onClose && !isClosing.value) {
        props.onClose();
    }
    isClosing.value = true;
    await pop();
}

async function clickedButton() {
    props.toast.button!.action();
    await close();
}
</script>

<style lang="scss">
.toast-view-container {
    padding: 5px 0;

    @media (max-width: 550px) {
        padding: 2.5px 0;
    }
}
</style>
