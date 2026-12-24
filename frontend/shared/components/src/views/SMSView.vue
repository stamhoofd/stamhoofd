<template>
    <div v-if="visible" class="st-view sms-view">
        <STNavigationBar :title="$t(`%PI`)" />

        <main>
            <h1>
                {{ $t("%PI") }}
            </h1>

            <div v-if="!isSupported" class="error-box">
                {{ $t('%PD') }}
            </div>
            <STInputBox v-if="customers.length === 0 && parentsEnabled" :title="$t(`%PJ`)">
                <Dropdown id="sms-who" v-model="smsFilter">
                    <option value="parents">
                        {{ $t('%PE') }}
                    </option>
                    <option value="members">
                        {{ $t('%PF') }}
                    </option>
                    <option value="all">
                        {{ $t('%PG') }}
                    </option>
                </Dropdown>
            </STInputBox>

            <STInputBox v-if="canUseBody" id="message-title" :title="$t(`%PK`)" />
            <textarea v-if="canUseBody" id="sms-text" v-model="message" class="input" :placeholder="$t(`%PL`)" />
        </main>

        <STToolbar>
            <template #left>
                {{
                    phones.length
                        ? phones.length > 1
                            ? phones.length + " ontvangers"
                            : "Eén ontvanger"
                        : "Geen ontvangers"
                }}
            </template>
            <template #right>
                <button class="button primary" :disabled="!isSupported || phones.length === 0" type="button" @click="send">
                    {{ $t('%PH') }}
                </button>
            </template>
        </STToolbar>
    </div>
</template>

<script lang="ts" setup>
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import Dropdown from '#inputs/Dropdown.vue';
import STInputBox from '#inputs/STInputBox.vue';
import STNavigationBar from '#navigation/STNavigationBar.vue';
import STToolbar from '#navigation/STToolbar.vue';
import type { Customer, Member } from '@stamhoofd/structures';
import { computed, onMounted, ref, type Ref } from 'vue';

const props = withDefaults(defineProps<{
    members?: Member[];
    customers?: Customer[];
    useCustomerAccess?: () => { visible: Ref<boolean>; checkAccess: () => Promise<boolean> };
}>(), {
    members: () => [],
    customers: () => [],
});

const access = props.useCustomerAccess?.();
const visible = access?.visible ?? ref(true);
const smsFilter = ref('all');
const message = ref('');

const os = getOS();
const isSupported = ['unknown', 'windows'].every(item => item !== os);
const canUseBody = ['unknown', 'windows', 'macOS-old'].every(item => item !== os);

const parentsEnabled = computed(() => {
    return props.members.some(member => member.details.parents.length > 0);
});

onMounted(() => {
    if (parentsEnabled.value) {
        const hasMinor = props.members.some(member => member.details.parents.length > 0 && (member.details.age ?? 99) < 18);
        const hasGrownUp = props.members.some(member => (member.details.age ?? 99) >= 18);

        if (hasMinor && !hasGrownUp) {
            smsFilter.value = 'parents';
        }
    }
});

function getOS(): 'android' | 'macOS-old' | 'iOS' | 'macOS' | 'windows' | 'unknown' {
    const userAgent = navigator.userAgent || navigator.vendor;

    if (/android/i.test(userAgent)) {
        return 'android';
    }

    if (/Mac OS X 10_14|Mac OS X 10_13|Mac OS X 10_12|Mac OS X 10_11|Mac OS X 10_10|Mac OS X 10_9/.test(userAgent)) {
        // Different sms protocol
        return 'macOS-old';
    }

    // iOS detection from: http://stackoverflow.com/a/9039885/177710
    if (/iPad|iPhone|iPod/.test(userAgent) && !(window as any).MSStream) {
        return 'iOS';
    }

    // iPad on iOS 13 detection
    if (navigator.userAgent.includes('Mac') && 'ontouchend' in document) {
        return 'iOS';
    }

    if (navigator.platform.toUpperCase().indexOf('MAC') >= 0) {
        return 'macOS';
    }

    if (navigator.platform.toUpperCase().indexOf('WIN') >= 0) {
        return 'windows';
    }

    if (navigator.platform.toUpperCase().indexOf('IPHONE') >= 0) {
        return 'iOS';
    }

    if (navigator.platform.toUpperCase().indexOf('ANDROID') >= 0) {
        return 'android';
    }

    return 'unknown';
}

const phones = computed(() => {
    const recipients: Set<string> = new Set();

    for (const customer of props.customers) {
        if (customer.phone.length > 0) {
            recipients.add(customer.phone);
        }
    }

    for (const member of props.members) {
        if (!member.details) {
            continue;
        }

        if (smsFilter.value === 'parents' || smsFilter.value === 'all') {
            for (const parent of member.details.parents) {
                if (parent.phone) {
                    recipients.add(parent.phone);
                }
            }
        }

        if (member.details.phone && (smsFilter.value === 'members' || smsFilter.value === 'all')) {
            recipients.add(member.details.phone);
        }
    }

    return Array.from(recipients.values());
});

async function send() {
    if (phones.value.length === 0 || (access && !await access.checkAccess())) {
        return;
    }
    let url = '';
    switch (os) {
        case 'macOS-old':
            url = 'imessage:';
            break;
        case 'android':
            url = 'sms:';
            break;
            /* case "whatsapp":
                url = "https://wa.me/";
                break; */
        case 'macOS':
        case 'iOS':
            url = 'sms:/open?addresses=';
            break;
    }

    url += phones.value.map(phone => phone.replace(/\s+/g, '')).join(',');

    switch (os) {
        case 'macOS-old':
            // werkt niet
            break;
        case 'android':
            url += '?body=' + encodeURIComponent(message.value);
            break;
        case 'macOS':
        case 'iOS':
            url += '&body=' + encodeURIComponent(message.value);
            break;
    }

    window.location.href = url;
}

async function shouldNavigateAway() {
    if (message.value.length === 0) {
        return true;
    }
    return await CenteredMessage.confirm({
        title: $t('%a6p'),
        confirmText: $t('%9b'),
    });
}

defineExpose({
    shouldNavigateAway,
});
</script>

<style lang="scss">

.sms-view {
    > main {
        display: flex;
        flex-grow: 1;
        flex-direction: column;

        #message-title {
            padding-bottom: 0;
        }

        & > textarea {
            flex-grow: 1;
            min-height: 200px;
        }
    }
}
</style>
