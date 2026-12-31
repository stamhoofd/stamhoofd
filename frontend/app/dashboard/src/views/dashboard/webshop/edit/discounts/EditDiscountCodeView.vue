<template>
    <SaveView :title="isNew ? $t(`%u2`) : $t(`%u3`)" :loading="saving" :deleting="deleting" :disabled="!hasChanges && !isNew" @save="save" v-on="!isNew ? { delete: deleteMe } : {}">
        <h1 v-if="isNew">
            {{ $t('%u2') }}
        </h1>
        <h1 v-else>
            {{ $t('%u3') }}
        </h1>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STInputBox error-fields="code" :error-box="errors.errorBox" :title="$t(`%11`)">
            <input v-model="code" class="input" type="text" autocomplete="off" :placeholder="$t(`%S7`)" @blur="cleanCode">
        </STInputBox>
        <p v-if="!code" class="style-description-small">
            {{ $t('%Rz') }} <button type="button" class="inline-link" @click="generateCode()">
                {{ $t('%S0') }}
            </button>
        </p>
        <p v-else class="style-description-small">
            {{ $t('%S1') }} <span v-copyable="'https://'+link" class="style-copyable style-inline-code">{{ link }}</span>
        </p>

        <EmailInput v-model="email" :required="false" :validator="errors.validator" :title="$t('%1FK')" :placeholder="$t('%14p')" />
        <p class="style-description-small">
            {{ requiresLogin ? $t('Enkel wie met dit e-mailadres inlogt, kan de kortingscode gebruiken. Ze wordt dan automatisch toegepast.') : $t('%Zue') }}
        </p>

        <STInputBox class="max" error-fields="description" :error-box="errors.errorBox" :title="$t(`%6o`)">
            <textarea v-model="description" class="input" autocomplete="off" :placeholder="$t(`%14p`)" />
        </STInputBox>
        <p class="style-description-small">
            {{ $t('%S2') }}
        </p>

        <STList>
            <STListItem :selectable="true" element-name="label">
                <template #left>
                    <Checkbox v-model="useMaximumUsage" />
                </template>

                <h3 class="style-title-list">
                    {{ $t('%S3', {count: patchedDiscountCode.usageCount.toString()}) }}
                </h3>

                <div v-if="useMaximumUsage" class="split-inputs option" @click.stop.prevent>
                    <NumberInputBox v-model="maximumUsage" title="" error-fields="maximumUsage" :error-box="errors.errorBox" :validator="errors.validator" :min="1" />
                </div>
            </STListItem>
        </STList>

        <hr>
        <h2>
            {{ $t('%Pm') }}
        </h2>
        <p>{{ $t('%S4') }}</p>

        <STList v-if="patchedDiscountCode.discounts.length">
            <STListItem v-for="discount of patchedDiscountCode.discounts" :key="discount.id" class="right-description right-stack" :selectable="true" @click="editDiscount(discount)">
                <h3 class="style-title-list">
                    {{ getDiscountTitle(discount).title }}
                </h3>
                <p v-if="getDiscountTitle(discount).description" class="style-description-small">
                    {{ getDiscountTitle(discount).description }}
                </p>
                <p v-if="getDiscountTitle(discount).footnote" class="style-description-small pre-wrap" v-text="getDiscountTitle(discount).footnote" />

                <template #right>
                    <span class="icon arrow-right-small gray" />
                </template>
            </STListItem>
        </STList>

        <p>
            <button class="button text" type="button" @click="addDiscount">
                <span class="icon add" />
                <span>{{ $t('%S5') }}</span>
            </button>
        </p>

        <template v-if="unlockableProducts.length > 0">
            <STSeparator />
            <STTitle :level="2">
                {{ unlockedProductsTitle }}
                <template #actions>
                    <STButton variant="icon" :icon="unlockedProducts.length > 0 ? 'edit' : 'add'" :label="isTickets ? $t('Verborgen tickets kiezen') : $t('Verborgen artikels kiezen')" data-testid="edit-unlocked-products-button" @click="editUnlockedProducts" />
                </template>
            </STTitle>
            <p>{{ isTickets ? $t('Verborgen tickets worden zichtbaar op de webshop voor wie deze kortingscode gebruikt.') : $t('Verborgen artikels worden zichtbaar op de webshop voor wie deze kortingscode gebruikt.') }}</p>

            <STList v-if="unlockedProducts.length > 0">
                <STListItem v-for="product of unlockedProducts" :key="product.id">
                    <STListItemTitle :title="product.name || $t('%CL')" />
                    <STSecondaryText v-if="product.dateRange" :label="Formatter.capitalizeFirstLetter(product.dateRange.toString())" />
                </STListItem>
            </STList>
        </template>

        <template v-if="unlockableSeatCategories.length > 0">
            <STSeparator />
            <STTitle :level="2">
                {{ $t('Voorbehouden zetels') }}
                <template #actions>
                    <STButton variant="icon" :icon="unlockedSeatCategories.length > 0 ? 'edit' : 'add'" :label="$t('Voorbehouden zetels kiezen')" data-testid="edit-unlocked-seats-button" @click="editUnlockedSeatCategories" />
                </template>
            </STTitle>
            <p>{{ $t('Zetelcategorieën die enkel voor beheerders zijn, worden bestelbaar voor wie deze kortingscode gebruikt.') }}</p>

            <STList v-if="unlockedSeatCategories.length > 0">
                <STListItem v-for="category of unlockedSeatCategories" :key="category.id">
                    <STListItemTitle :title="category.name" />
                    <STSecondaryText v-if="category.description" :label="category.description" />
                </STListItem>
            </STList>
        </template>
    </SaveView>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { ComponentWithProperties, usePop, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { useOrganization } from '@stamhoofd/components/hooks/useOrganization.ts';
import { usePatch } from '@stamhoofd/components/hooks/usePatch.ts';

import Checkbox from '@stamhoofd/components/inputs/Checkbox.vue';
import STInputBox from '@stamhoofd/components/inputs/STInputBox.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { PrivateWebshop } from '@stamhoofd/structures';
import { Discount, PrivateDiscountCode, SeatCategoryReference, WebshopAuthType, WebshopTicketType } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { Formatter } from '@stamhoofd/utility';

import NumberInputBox from '@stamhoofd/components/inputs/NumberInputBox.vue';
import { computed, ref } from 'vue';
import EmailInput from '@stamhoofd/components/inputs/EmailInput.vue';
import { generateDiscountCode } from './discountCodeGenerator';

const props = defineProps<{
    discountCode: PrivateDiscountCode;
    isNew: boolean;
    webshop: PrivateWebshop;
    // Saves the changes. Throw when saving fails, so the view stays open and shows the error.
    saveHandler: (patch: PatchableArrayAutoEncoder<PrivateDiscountCode>) => Promise<void>;
}>();

const errors = useErrors();
const organization = useOrganization();
const present = usePresent();
const pop = usePop();
const saving = ref(false);
const deleting = ref(false);

/// For now only used to update locations and times of other products that are shared
const { patch: patchDiscountCode, patched: patchedDiscountCode, addPatch, hasChanges } = usePatch(props.discountCode);

const link = computed(() => {
    const cleaned = Formatter.slug(code.value).toUpperCase();
    return props.webshop.getUrl(organization.value!) + '/code/' + cleaned;
});

const requiresLogin = computed(() => props.webshop.meta.authType === WebshopAuthType.Required);

const unlockedProducts = computed(() => props.webshop.products.filter(p => patchedDiscountCode.value.unlockedProductIds.includes(p.id)));
// A product that is not hidden anymore stays in the list, so it can be removed
const isTickets = computed(() => props.webshop.meta.ticketType === WebshopTicketType.Tickets);
const unlockedProductsTitle = computed(() => isTickets.value ? $t('Verborgen tickets') : $t('Verborgen artikels'));
const unlockableProducts = computed(() => props.webshop.products.filter(p => p.hidden || patchedDiscountCode.value.unlockedProductIds.includes(p.id)));

const unlockableSeatCategories = computed(() => props.webshop.meta.seatingPlans.flatMap(plan => plan.categories
    .map(category => ({
        id: plan.id + '/' + category.id,
        name: category.name || $t('%CL'),
        description: props.webshop.meta.seatingPlans.length > 1 ? plan.name : undefined,
        reference: SeatCategoryReference.create({ seatingPlanId: plan.id, categoryId: category.id }),
        unlocked: patchedDiscountCode.value.unlocksSeatCategory(plan.id, category.id),
        adminOnly: category.adminOnly,
    }))
    .filter(c => c.adminOnly || c.unlocked),
));
const unlockedSeatCategories = computed(() => unlockableSeatCategories.value.filter(c => c.unlocked));

function editUnlockedProducts() {
    present({
        components: [
            AsyncComponent(() => import('../products/ChooseItemsView.vue'), {
                title: unlockedProductsTitle.value,
                description: isTickets.value ? $t('Duid aan welke tickets zichtbaar worden met deze kortingscode.') : $t('Duid aan welke artikels zichtbaar worden met deze kortingscode.'),
                items: unlockableProducts.value.map(p => ({ id: p.id, name: p.name || $t('%CL'), description: p.dateRange ? Formatter.capitalizeFirstLetter(p.dateRange.toString()) : undefined })),
                initialIds: patchedDiscountCode.value.unlockedProductIds,
                saveHandler: (ids: string[]) => addPatch(PrivateDiscountCode.patch({ unlockedProductIds: ids as any })),
            }),
        ],
        modalDisplayStyle: 'popup',
    }).catch(reportCaughtException('browser.navigation.present'));
}

function editUnlockedSeatCategories() {
    present({
        components: [
            AsyncComponent(() => import('../products/ChooseItemsView.vue'), {
                title: $t('Voorbehouden zetels'),
                description: $t('Duid aan welke zetelcategorieën iemand met deze kortingscode ook kan bestellen.'),
                items: unlockableSeatCategories.value,
                initialIds: unlockedSeatCategories.value.map(c => c.id),
                saveHandler: (ids: string[]) => addPatch(PrivateDiscountCode.patch({
                    unlockedSeatCategories: unlockableSeatCategories.value.filter(c => ids.includes(c.id)).map(c => c.reference),
                })),
            }),
        ],
        modalDisplayStyle: 'popup',
    }).catch(reportCaughtException('browser.navigation.present'));
}

function getDiscountTitle(discount: Discount) {
    return discount.getTitle(props.webshop, true);
}

const code = computed({
    get: () => patchedDiscountCode.value.code,
    set: (code: string) => {
        addPatch(PrivateDiscountCode.patch({
            code,
        }));
    },
});

const description = computed({
    get: () => patchedDiscountCode.value.description,
    set: (description: string) => {
        addPatch(PrivateDiscountCode.patch({
            description,
        }));
    },
});

const email = computed({
    get: () => patchedDiscountCode.value.email,
    set: (email: string | null) => {
        addPatch(PrivateDiscountCode.patch({
            email,
        }));
    },
});

const maximumUsage = computed({
    get: () => patchedDiscountCode.value.maximumUsage,
    set: (maximumUsage: number | null) => {
        addPatch(PrivateDiscountCode.patch({
            maximumUsage,
        }));
    },
});

const useMaximumUsage = computed({
    get: () => maximumUsage.value !== null,
    set: (useMaximumUsage: boolean) => {
        if (useMaximumUsage) {
            maximumUsage.value = maximumUsage.value ?? props.discountCode.maximumUsage ?? 1;
        } else {
            maximumUsage.value = null;
        }
    },
});

function addDiscountsPatch(d: PatchableArrayAutoEncoder<Discount>) {
    const meta = PrivateDiscountCode.patch({
        discounts: d,
    });
    addPatch(meta);
}

function addDiscount() {
    const discount = Discount.create({});
    const arr: PatchableArrayAutoEncoder<Discount> = new PatchableArray();
    arr.addPut(discount);

    present({
        components: [
            AsyncComponent(() => import('./EditDiscountView.vue'), {
                isNew: true,
                discount,
                webshop: props.webshop,
                saveHandler: (patch: PatchableArrayAutoEncoder<Discount>) => {
                    arr.merge(patch);
                    addDiscountsPatch(arr);
                },
            }),
        ],
        modalDisplayStyle: 'popup',
    }).catch(reportCaughtException('browser.navigation.present'));
}

function editDiscount(discount: Discount) {
    present({
        components: [
            AsyncComponent(() => import('./EditDiscountView.vue'), {
                isNew: false,
                discount,
                webshop: props.webshop,
                saveHandler: (patch: PatchableArrayAutoEncoder<Discount>) => {
                    addDiscountsPatch(patch);
                },
            }),
        ],
        modalDisplayStyle: 'popup',
    }).catch(reportCaughtException('browser.navigation.present'));
}

function cleanCode() {
    code.value = Formatter.slug(code.value).toUpperCase();
}

function validate() {
    if (code.value.length === 0) {
        throw new SimpleError({
            code: 'required_field',
            field: 'code',
            message: $t('%a20'),
        });
    }

    if (patchedDiscountCode.value.discounts.length === 0 && patchedDiscountCode.value.unlockedProductIds.length === 0 && patchedDiscountCode.value.unlockedSeatCategories.length === 0) {
        throw new SimpleError({
            code: 'required_field',
            field: 'discounts',
            message: unlockableProducts.value.length > 0 || unlockableSeatCategories.value.length > 0
                ? $t('Voeg een korting toe, of kies wat iemand met deze kortingscode extra kan bestellen')
                : $t('%a2z'),
        });
    }
}

async function save() {
    if (saving.value) {
        return;
    }
    cleanCode();

    const isValid = await errors.validator.validate();
    if (!isValid) {
        return;
    }

    errors.errorBox = null;

    try {
        validate();
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
        return;
    }

    const p: PatchableArrayAutoEncoder<PrivateDiscountCode> = new PatchableArray();
    p.addPatch(patchDiscountCode.value);

    saving.value = true;
    try {
        await props.saveHandler(p);
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
        return;
    } finally {
        saving.value = false;
    }
    pop({ force: true })?.catch(reportCaughtException('browser.navigation.pop'));
}

async function deleteMe() {
    if (deleting.value) {
        return;
    }
    if (!await CenteredMessage.confirm({
        title: code.value ? $t('%Zn2', { name: code.value }) : $t('Deze kortingscode verwijderen?'),
        confirmText: $t('%CJ'),
        description: $t('%1Fc'),
        availabilityDelay: 2_000,
    })) {
        return;
    }

    const p: PatchableArrayAutoEncoder<PrivateDiscountCode> = new PatchableArray();
    p.addDelete(props.discountCode.id);

    deleting.value = true;
    try {
        await props.saveHandler(p);
    } catch (e) {
        Toast.fromError(e).show();
        return;
    } finally {
        deleting.value = false;
    }
    pop({ force: true })?.catch(reportCaughtException('browser.navigation.pop'));
}

function generateCode() {
    code.value = generateDiscountCode();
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

defineExpose({
    shouldNavigateAway,
});
</script>
