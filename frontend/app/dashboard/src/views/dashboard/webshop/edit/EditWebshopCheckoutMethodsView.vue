<template>
    <SaveView :title="viewTitle" :loading="saving" :disabled="!hasChanges" @save="save">
        <h1>{{ viewTitle }}</h1>
        <p>{{ $t('%QF') }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STList>
            <STListItem v-for="method in webshop.meta.checkoutMethods" :key="method.id" :selectable="true" class="right-stack" @click="editCheckoutMethod(method)">
                {{ method.typeName }}: {{ method.name }}

                <template #right>
                    <button class="button icon arrow-up gray" type="button" @click.stop="moveCheckoutUp(method)" />
                    <button class="button icon arrow-down gray" type="button" @click.stop="moveCheckoutDown(method)" />
                    <span class="icon arrow-right-small gray" />
                </template>
            </STListItem>
        </STList>

        <p>
            <button class="button text" type="button" @click="addOnSiteMethod">
                <span class="icon add" />
                <span>{{ $t('%QG') }}</span>
            </button>
        </p>

        <p>
            <button class="button text" type="button" @click="addTakeoutMethod">
                <span class="icon add" />
                <span>{{ $t('%QH') }}</span>
            </button>
        </p>

        <p>
            <button class="button text" type="button" @click="addDeliveryMethod">
                <span class="icon add" />
                <span>{{ $t('%QI') }}</span>
            </button>
        </p>
    </SaveView>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { ComponentWithProperties, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import { useOrganization } from '@stamhoofd/components/hooks/useOrganization.ts';
import type { CheckoutMethod } from '@stamhoofd/structures';
import { PrivateWebshop, WebshopDeliveryMethod, WebshopMetaData, WebshopOnSiteMethod, WebshopTakeoutMethod } from '@stamhoofd/structures';

import type { UseEditWebshopProps } from './useEditWebshop';
import { useEditWebshop } from './useEditWebshop';

const props = defineProps<UseEditWebshopProps>();

const { webshop, addPatch, errors, saving, save, hasChanges, shouldNavigateAway } = useEditWebshop({
    getProps: () => props,
});
const present = usePresent();
const organization = useOrganization();

const viewTitle = $t('%Zpn');

function addOnSiteMethod() {
    const onSiteMethod = WebshopOnSiteMethod.create({
        address: organization.value!.address,
    });

    const p = PrivateWebshop.patch({});
    const meta = WebshopMetaData.patch({});
    meta.checkoutMethods.addPut(onSiteMethod);
    p.meta = meta;

    present(AsyncComponent(() => import('./locations/EditTakeoutMethodView.vue'), {
        isNew: true,
        takeoutMethod: onSiteMethod,
        webshop: webshop.value.patch(p),
        saveHandler: (patch: AutoEncoderPatchType<PrivateWebshop>) => {
            // Merge both patches
            addPatch(p.patch(patch));
        },
    })
        .setDisplayStyle('popup'))
        .catch(reportCaughtException('browser.navigation.present'));
}

function addTakeoutMethod() {
    const takeoutMethod = WebshopTakeoutMethod.create({
        address: organization.value!.address,
    });

    const p = PrivateWebshop.patch({});
    const meta = WebshopMetaData.patch({});
    meta.checkoutMethods.addPut(takeoutMethod);
    p.meta = meta;

    present(AsyncComponent(() => import('./locations/EditTakeoutMethodView.vue'), {
        isNew: true,
        takeoutMethod,
        webshop: webshop.value.patch(p),
        saveHandler: (patch: AutoEncoderPatchType<PrivateWebshop>) => {
            // Merge both patches
            addPatch(p.patch(patch));
        },
    })
        .setDisplayStyle('popup'))
        .catch(reportCaughtException('browser.navigation.present'));
}

function addDeliveryMethod() {
    const deliveryMethod = WebshopDeliveryMethod.create({});

    const p = PrivateWebshop.patch({});
    const meta = WebshopMetaData.patch({});
    meta.checkoutMethods.addPut(deliveryMethod);
    p.meta = meta;

    present(AsyncComponent(() => import('./locations/EditDeliveryMethodView.vue'), {
        isNew: true,
        deliveryMethod,
        webshop: webshop.value.patch(p),
        saveHandler: (patch: AutoEncoderPatchType<PrivateWebshop>) => {
            // Merge both patches
            addPatch(p.patch(patch));
        },
    }).setDisplayStyle('popup'),
    ).catch(reportCaughtException('browser.navigation.present'));
}

function editCheckoutMethod(checkoutMethod: CheckoutMethod) {
    if (checkoutMethod instanceof WebshopTakeoutMethod || checkoutMethod instanceof WebshopOnSiteMethod) {
        present(
            AsyncComponent(() => import('./locations/EditTakeoutMethodView.vue'), {
                isNew: false,
                takeoutMethod: checkoutMethod,
                webshop: webshop.value,
                saveHandler: (patch: AutoEncoderPatchType<PrivateWebshop>) => {
                    // Merge both patches
                    addPatch(patch);
                },
            }).setDisplayStyle('popup'),
        ).catch(reportCaughtException('browser.navigation.present')); ;
    } else {
        present(
            AsyncComponent(() => import('./locations/EditDeliveryMethodView.vue'), {
                isNew: false,
                deliveryMethod: checkoutMethod,
                webshop: webshop.value,
                saveHandler: (patch: AutoEncoderPatchType<PrivateWebshop>) => {
                    // Merge both patches
                    addPatch(patch);
                },
            }).setDisplayStyle('popup'),
        ).catch(reportCaughtException('browser.navigation.present'));
    }
}

function moveCheckoutUp(location: CheckoutMethod) {
    const index = webshop.value.meta.checkoutMethods.findIndex(c => location.id === c.id);
    if (index === -1 || index === 0) {
        return;
    }

    const moveTo = index - 2;
    const p = PrivateWebshop.patch({});
    const meta = WebshopMetaData.patch({});
    meta.checkoutMethods.addMove(location.id, webshop.value.meta.checkoutMethods[moveTo]?.id ?? null);
    p.meta = meta;
    addPatch(p);
}

function moveCheckoutDown(location: CheckoutMethod) {
    const index = webshop.value.meta.checkoutMethods.findIndex(c => location.id === c.id);
    if (index === -1 || index >= webshop.value.meta.checkoutMethods.length - 1) {
        return;
    }

    const moveTo = index + 1;
    const p = PrivateWebshop.patch({});
    const meta = WebshopMetaData.patch({});
    meta.checkoutMethods.addMove(location.id, webshop.value.meta.checkoutMethods[moveTo].id);
    p.meta = meta;
    addPatch(p);
}

defineExpose({
    shouldNavigateAway,
});
</script>
