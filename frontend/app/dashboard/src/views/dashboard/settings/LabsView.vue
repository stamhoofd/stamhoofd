<template>
    <SaveView :loading="saving" :disabled="!hasChanges" :title="$t(`%HD`)" @save="save">
        <h1>
            {{ $t('%HD') }}
        </h1>

        <p>{{ $t('%HE') }}</p>

        <STErrorsDefault :error-box="errorBox" />

        <template v-if="twoFactorEnabled || requireTwoFactor">
            <hr>
            <h2>{{ $t('%Zhg') }}</h2>

            <STList>
                <STListItem :selectable="true" element-name="label">
                    <template #left>
                        <Checkbox v-model="requireTwoFactor" data-testid="require-two-factor" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%Zgu') }}
                    </h3>
                    <p class="style-description-small">
                        <I18nComponent :t="$t('%ZiX')">
                            <template #button="{content}">
                                <a class="inline-link" :href="LocalizedDomains.getDocs('tweestapsverificatie')" target="_blank">
                                    {{ content }}
                                </a>
                            </template>
                        </I18nComponent>
                    </p>
                </STListItem>

                <STListItem :selectable="true" data-testid="sign-out-admins" @click.prevent="signOutAdmins">
                    <template #left>
                        <IconContainer icon="logout" aside-icon="power" class="error" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%Zi4') }}
                    </h3>
                </STListItem>
            </STList>
        </template>

        <template v-if="auth.hasFullAccess()">
            <hr>
            <h2>{{ $t('Versleuteling') }}</h2>

            <STList class="illustration-list">
                <STListItem :selectable="true" class="left-center" data-testid="open-security-keys" @click="openSecurityKeys()">
                    <template #left>
                        <img src="@stamhoofd/assets/images/illustrations/lock-with-key.svg">
                    </template>
                    <h2 class="style-title-list">
                        {{ $t('Beveiligingssleutels') }}
                    </h2>
                    <p class="style-description">
                        {{ $t('Beheer de sleutels waarmee gevoelige gegevens worden versleuteld.') }}
                    </p>
                    <template #right>
                        <span class="icon arrow-right-small gray" />
                    </template>
                </STListItem>
            </STList>
        </template>

        <hr>
        <h2>{{ $t('%NN') }}</h2>

        <STList class="illustration-list">
            <STListItem :selectable="true" class="left-center" data-testid="open-api-users" @click="openApiUsers(true)">
                <template #left>
                    <img src="@stamhoofd/assets/images/illustrations/laptop.svg">
                </template>
                <h2 class="style-title-list">
                    {{ $t('%K0') }}
                </h2>
                <p class="style-description">
                    {{ $t('%5P') }}
                </p>
                <template #right>
                    <span class="icon arrow-right-small gray" />
                </template>
            </STListItem>

            <STListItem v-if="isStamhoofd" :selectable="true" class="left-center" @click="downloadSettings()">
                <template #left>
                    <img src="@stamhoofd/assets/images/illustrations/box-download.svg">
                </template>
                <h2 class="style-title-list">
                    {{ $t('%NO') }}
                </h2>
                <p class="style-description">
                    {{ $t('%NP') }}
                </p>
                <template #right>
                    <LoadingButton :loading="downloadingSettings">
                        <span class="icon download gray" />
                    </LoadingButton>
                </template>
            </STListItem>

            <STListItem v-if="isStamhoofd" :selectable="true" class="left-center" @click="uploadSettings()">
                <template #left>
                    <img src="@stamhoofd/assets/images/illustrations/box-upload.svg">
                </template>
                <h2 class="style-title-list">
                    {{ $t('%18k') }}
                </h2>
                <p class="style-description">
                    {{ $t('%NQ') }}
                </p>
                <template #right>
                    <LoadingButton :loading="uploadingSettings">
                        <span class="icon upload gray" />
                    </LoadingButton>
                </template>
            </STListItem>
        </STList>

        <hr>
        <h2>{{ $t('%NR') }}</h2>

        <STList>
            <STListItem v-if="!!STAMHOOFD.domains.webshop" :selectable="true" element-name="label">
                <template #left>
                    <Checkbox :model-value="getFeatureFlag('webshop-advanced-settings')" @update:model-value="setFeatureFlag('webshop-advanced-settings', !!$event)" />
                </template>
                <h3 class="style-title-list">
                    {{ $t('%15o') }}
                </h3>
            </STListItem>

            <STListItem v-if="!!STAMHOOFD.domains.webshop" :selectable="true" element-name="label">
                <template #left>
                    <Checkbox :model-value="getFeatureFlag('uitpas')" @update:model-value="setFeatureFlag('uitpas', !!$event)" />
                </template>
                <h3 class="style-title-list">
                    {{ $t('%Zbg') }}
                </h3>
            </STListItem>

            <STListItem v-if="!!STAMHOOFD.domains.webshop" :selectable="true" element-name="label" data-testid="webshop-orders-excel-export-ui-checkbox">
                <template #left>
                    <Checkbox :model-value="getFeatureFlag('webshop-orders-excel-export-ui')" @update:model-value="setFeatureFlag('webshop-orders-excel-export-ui', !!$event)" />
                </template>
                <h3 class="style-title-list">
                    {{ $t('%Zed') }}
                </h3>
                <p class="style-description-small">
                    {{ $t('%ZfM') }}
                </p>
            </STListItem>

            <STListItem :selectable="true" element-name="label" data-testid="mailchimp-feature-checkbox">
                <template #left>
                    <Checkbox :model-value="getFeatureFlag('mailchimp')" @update:model-value="setFeatureFlag('mailchimp', !!$event)" />
                </template>
                <h3 class="style-title-list">
                    {{ $t('%Zui') }}
                </h3>
                <p class="style-description-small">
                    {{ $t('%ZxR') }}
                </p>
            </STListItem>

            <STListItem v-if="!$isPlatform" :selectable="true" element-name="label">
                <template #left>
                    <Checkbox v-model="disableCalendar" />
                </template>
                <h3 class="style-title-list">
                    {{ $t('%ZZi') }}
                </h3>

                <p class="style-description-small">
                    {{ $t('%ZZt') }}
                </p>
            </STListItem>

            <STListItem :selectable="true" element-name="label">
                <template #left>
                    <Checkbox :model-value="getFeatureFlag('email-translations')" @update:model-value="setFeatureFlag('email-translations', !!$event)" />
                </template>
                <h3 class="style-title-list">
                    {{ $t('%Zdy') }}
                </h3>

                <p class="style-description-small">
                    {{ $t('%Zdw') }}
                </p>
            </STListItem>
        </STList>

        <STList>
            <STListItem v-if="STAMHOOFD.userMode === 'organization'" :selectable="true" element-name="label">
                <template #left>
                    <Checkbox v-model="blockCreatingNewMembers" />
                </template>
                <h3 class="style-title-list">
                    {{ $t('%Zdg') }}
                </h3>
                <p class="style-description-small">
                    {{ $t('%Zdl') }}
                </p>
            </STListItem>

            <STListItem v-if="STAMHOOFD.userMode === 'organization' && !organization.isSGVSyncOrganization" :selectable="true" element-name="label">
                <template #left>
                    <Checkbox :model-value="getFeatureFlag('edit-member-number')" @update:model-value="setFeatureFlag('edit-member-number', !!$event)" />
                </template>
                <h3 class="style-title-list">
                    {{ $t('%a8U') }}
                </h3>
                <p class="style-description-small">
                    {{ $t('%a8P') }}
                </p>
            </STListItem>
        </STList>

        <div v-if="isStamhoofd" key="stamhoofd-settings" class="container">
            <hr>
            <h2>
                {{ $t('%NU') }}
            </h2>

            <STList>
                <STListItem :selectable="true" element-name="label">
                    <template #left>
                        <Checkbox v-model="invoicesEnabled" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%1S8') }}
                    </h3>

                    <p class="style-description-small">
                        {{ $t('%1Re') }}
                    </p>
                </STListItem>

                <STListItem :selectable="true" element-name="label">
                    <template #left>
                        <Checkbox v-model="useTestPayments" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%NV') }}
                    </h3>

                    <p class="style-description-small">
                        {{ $t('%1Hr') }}
                    </p>
                </STListItem>

                <STListItem :selectable="true" element-name="label">
                    <template #left>
                        <Checkbox :model-value="getFeatureFlag('sso')" @update:model-value="setFeatureFlag('sso', !!$event)" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%1O') }}
                    </h3>
                    <p class="style-description-small">
                        {{ $t('%1Xn') }}
                    </p>
                </STListItem>

                <STListItem :selectable="true" element-name="label">
                    <template #left>
                        <Checkbox :model-value="getFeatureFlag('webshop-auth')" @update:model-value="setFeatureFlag('webshop-auth', !!$event)" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%10') }}
                    </h3>

                    <p class="style-description-small">
                        {{ $t('%1bm') }}
                    </p>
                </STListItem>

                <STListItem :selectable="true" element-name="label">
                    <template #left>
                        <Checkbox :model-value="getFeatureFlag('organization-receivable-balances')" @update:model-value="setFeatureFlag('organization-receivable-balances', !!$event)" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%NW') }}
                    </h3>
                </STListItem>

                <STListItem :selectable="true" element-name="label" data-testid="bulk-refund-payments-checkbox">
                    <template #left>
                        <Checkbox :model-value="getFeatureFlag('bulk-refund-payments')" @update:model-value="setFeatureFlag('bulk-refund-payments', !!$event)" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%ZlD') }}
                    </h3>
                    <p class="style-description-small">
                        {{ $t('%Zl0') }}
                    </p>
                </STListItem>

                <template v-if="STAMHOOFD.environment === 'development' || STAMHOOFD.environment === 'staging'">
                    <STListItem :selectable="true" element-name="label" data-testid="fiscal-document-no-timelimit">
                        <template #left>
                            <Checkbox :model-value="getFeatureFlag('fiscal-document-always')" @update:model-value="setFeatureFlag('fiscal-document-always', !!$event)" />
                        </template>
                        <h3 class="style-title-list">
                            {{ $t('%Zpt') }}
                        </h3>
                        <p class="style-description-small">
                            {{ $t('%Zq0') }}
                        </p>
                    </STListItem>
                </template>
            </STList>

            <hr>
            <button class="button text" type="button" @click="applyDiscountCode">
                <span class="icon gift" /><span>{{ $t('%NX') }}</span>
            </button>
        </div>

        <div v-if="hasPlatformFullAccess" key="platform-settings" class="container">
            <hr>
            <h2>
                {{ $t('%Zk7') }}
            </h2>

            <STList>
                <STListItem :selectable="true" element-name="label" data-testid="settlements-checkbox">
                    <template #left>
                        <Checkbox :model-value="getFeatureFlag('settlements')" @update:model-value="setFeatureFlag('settlements', !!$event)" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%ZkE') }}
                    </h3>
                    <p class="style-description-small">
                        {{ $t('%Zk4') }}
                    </p>
                </STListItem>

                <STListItem :selectable="true" element-name="label" data-testid="notifications-checkbox">
                    <template #left>
                        <Checkbox :model-value="getFeatureFlag('notifications')" @update:model-value="setFeatureFlag('notifications', !!$event)" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%1FR') }}
                    </h3>
                    <p class="style-description-small">
                        {{ $t('%ZtR') }}
                    </p>
                </STListItem>

                <STListItem v-if="!platform.config.featureFlags.includes('impersonation')" :selectable="true" element-name="label" data-testid="impersonation-checkbox">
                    <template #left>
                        <Checkbox :model-value="getFeatureFlag('impersonation')" @update:model-value="setFeatureFlag('impersonation', !!$event)" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%Zm1') }}
                    </h3>
                    <p class="style-description-small">
                        {{ $t('%ZnV') }}
                    </p>
                </STListItem>

                <STListItem v-if="!platform.config.featureFlags.includes('modern-webshop')" :selectable="true" element-name="label" data-testid="modern-webshop-checkbox">
                    <template #left>
                        <Checkbox :model-value="getFeatureFlag('modern-webshop')" @update:model-value="setFeatureFlag('modern-webshop', !!$event)" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('%ZzT') }}
                    </h3>
                </STListItem>

                <STListItem v-if="!platform.config.featureFlags.includes(judicialRecordFeatureFlag)" :selectable="true" element-name="label" data-testid="judicial-record-checkbox">
                    <template #left>
                        <Checkbox :model-value="getFeatureFlag(judicialRecordFeatureFlag)" @update:model-value="setFeatureFlag(judicialRecordFeatureFlag, !!$event)" />
                    </template>
                    <h3 class="style-title-list">
                        {{ $t('Uittreksel uit het strafregister') }}
                    </h3>
                </STListItem>
            </STList>
        </div>
    </SaveView>
</template>

<script lang="ts" setup>
import type { AutoEncoder, AutoEncoderPatchType, Decoder } from '@stamhoofd/common-encoding';
import { ObjectData, patchContainsChanges, VersionBox, VersionBoxDecoder } from '@stamhoofd/common-encoding';
import { isSimpleError, SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { Request } from '@stamhoofd/common-networking';
import { useDismiss, usePresent, useShow } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { Validator } from '@stamhoofd/components/errors/Validator.ts';
import { useAuth } from '@stamhoofd/components/hooks/useAuth.ts';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { useRequiredOrganization } from '@stamhoofd/components/hooks/useOrganization.ts';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform.ts';
import IconContainer from '@stamhoofd/components/icons/IconContainer.vue';
import Checkbox from '@stamhoofd/components/inputs/Checkbox.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import LoadingButton from '@stamhoofd/components/navigation/LoadingButton.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { useTwoFactorEnabled } from '@stamhoofd/components/hooks/useTwoFactorEnabled.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { usePatchOrganization } from '@stamhoofd/components/organizations/usePatchOrganization';
import { judicialRecordFeatureFlag, Organization, OrganizationMetaData, OrganizationPrivateMetaData, PrivatePaymentConfiguration, Version } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue';
import { LocalizedDomains } from '@stamhoofd/frontend-i18n/LocalizedDomains';
import useIsStamhoofd from '../../../composables/useIsStamhoofd.ts';

const context = useContext();
const baseOrganization = useRequiredOrganization();
const platform = usePlatform();
const patchOrganization = usePatchOrganization();
const show = useShow();
const present = usePresent();
const dismiss = useDismiss();
const requestOwner = {};
const twoFactorEnabled = useTwoFactorEnabled();

const errorBox = ref<ErrorBox | null>(null);
const validator = new Validator();
const saving = ref(false);
const downloadingSettings = ref(false);
const uploadingSettings = ref(false);
const organizationPatch = shallowRef<AutoEncoderPatchType<Organization> & AutoEncoder>(
    Organization.patch({ id: baseOrganization.value.id }),
);

const organization = computed(() => baseOrganization.value.patch(organizationPatch.value));
const isStamhoofd = useIsStamhoofd();
const auth = useAuth();
const hasPlatformFullAccess = computed(() => auth.hasPlatformFullAccess());
const blockCreatingNewMembers = computed({
    get: () => organization.value.meta.blockCreatingNewMembers,
    set: (value: boolean) => {
        organizationPatch.value = organizationPatch.value.patch({
            meta: OrganizationMetaData.patch({
                blockCreatingNewMembers: value,
            }),
        });
    },
});
const invoicesEnabled = computed({
    get: () => organization.value.meta.invoicesEnabled ?? false,
    set: (value: boolean) => {
        organizationPatch.value = organizationPatch.value.patch({
            meta: OrganizationMetaData.patch({
                invoicesEnabled: value,
            }),
        });
    },
});
const useTestPayments = computed({
    get: () => organization.value.privateMeta?.useTestPayments ?? STAMHOOFD.environment !== 'production',
    set: (value: boolean) => {
        organizationPatch.value = organizationPatch.value.patch({
            privateMeta: OrganizationPrivateMetaData.patch({
                useTestPayments: STAMHOOFD.environment !== 'production' === value ? null : value,
            }),
        });
    },
});
const hasChanges = computed(() => patchContainsChanges(organizationPatch.value, baseOrganization.value, { version: Version }));

onBeforeUnmount(() => Request.cancelAll(requestOwner));

async function openApiUsers(animated = true) {
    await show({
        components: [
            AsyncComponent(() => import('../admins/ApiUsersView.vue'), {}),
        ],
        animated,
    });
}

async function openSecurityKeys() {
    await show({
        components: [
            AsyncComponent(() => import('@stamhoofd/components/security-keys/SecurityKeysView.vue'), {}),
        ],
    });
}

function getFeatureFlag(flag: string) {
    return organization.value.privateMeta?.featureFlags.includes(flag) ?? false;
}

function setFeatureFlag(flag: string, value: boolean) {
    const featureFlags = organization.value.privateMeta?.featureFlags.filter(f => f !== flag) ?? [];
    if (value) {
        featureFlags.push(flag);
    }
    organizationPatch.value = organizationPatch.value.patch({
        privateMeta: OrganizationPrivateMetaData.patch({
            featureFlags: featureFlags as any,
        }),
    });
}

const disableCalendar = computed({
    get: () => organization.value.meta.enableCalendar === false,
    set: (disabled: boolean) => {
        organizationPatch.value = organizationPatch.value.patch({
            meta: OrganizationMetaData.patch({
                enableCalendar: disabled ? false : null,
            }),
        });
    },
});

const requireTwoFactor = computed({
    get: () => organization.value.privateMeta?.requireTwoFactor ?? false,
    set: (requireTwoFactor) => {
        organizationPatch.value = organizationPatch.value.patch({
            privateMeta: OrganizationPrivateMetaData.patch({ requireTwoFactor }),
        });
    },
});

/**
 * Requiring two-factor authentication is only enforced when a session is created, so admins
 * that are already signed in keep their session and are never asked to enroll. Ending those
 * sessions forces them through the login flow, and with that through the enrollment.
 */
async function signOutAdmins() {
    if (!await CenteredMessage.confirm({
        title: $t('%Zhv'),
        confirmText: $t('%ZgX'),
        description: hasChanges.value
            ? $t('%ZgK')
            : $t('%Zgi'),
    })) {
        return;
    }

    await doSignOutAdmins();
}

/**
 * Ask to sign out the other admins right after two-factor authentication became required:
 * without it the requirement only applies to admins that sign in again on their own.
 */
async function askToSignOutAdmins() {
    if (!await CenteredMessage.confirm({
        title: $t('%Zhv'),
        confirmText: $t('%ZgX'),
        description: $t('%ZiJ'),
        cancelText: $t('%Zge'),
        destructive: false,
    })) {
        return;
    }

    await doSignOutAdmins();
}

async function doSignOutAdmins() {
    try {
        await context.value.authenticatedServer.request({
            method: 'POST',
            path: '/organization/admins/sign-out',
            owner: requestOwner,
        });
        new Toast($t('%Zi7'), 'success green').show();
    } catch (e) {
        Toast.fromError(e).show();
    }
}

async function save() {
    if (saving.value) {
        return;
    }

    const errors = new SimpleErrors();
    let valid = false;

    if (errors.errors.length > 0) {
        errorBox.value = new ErrorBox(errors);
    } else {
        errorBox.value = null;
        valid = true;
    }
    valid = valid && await validator.validate();

    if (!valid) {
        return;
    }

    // Read before saving, because saving updates the organization we compare against
    const startedRequiringTwoFactor = !baseOrganization.value.privateMeta?.requireTwoFactor && requireTwoFactor.value;

    saving.value = true;
    try {
        await patchOrganization(organizationPatch.value, { cancelOnUnmount: false });
        organizationPatch.value = Organization.patch({ id: baseOrganization.value.id });
        new Toast('De wijzigingen zijn opgeslagen', 'success green').show();

        if (startedRequiringTwoFactor) {
            // After the patch, so the admins that sign in again already meet the new requirement
            await askToSignOutAdmins();
        }

        await dismiss({ force: true });
    } catch (e) {
        errorBox.value = new ErrorBox(e);
    }
    saving.value = false;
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

function downloadSettings() {
    if (downloadingSettings.value) {
        return;
    }

    const exportedOrganization = Organization.create({
        ...baseOrganization.value,
        webshops: [],
    });
    exportedOrganization.privateMeta!.payconiqAccounts = [];
    exportedOrganization.privateMeta!.buckarooSettings = null;
    exportedOrganization.privateMeta!.mollieProfile = null;
    exportedOrganization.privateMeta!.registrationPaymentConfiguration = PrivatePaymentConfiguration.create({});

    const string = JSON.stringify(new VersionBox(exportedOrganization).encode({ version: Version }), null, 2);
    const url = URL.createObjectURL(new Blob([string], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = Formatter.fileSlug(organization.value.name) + '.json';
    link.click();
    URL.revokeObjectURL(url);
}

function uploadSettings() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = () => {
        const file = input.files?.[0];
        if (!file) {
            return;
        }

        const reader = new FileReader();
        reader.onload = async () => {
            if (typeof reader.result !== 'string') {
                return;
            }

            try {
                uploadingSettings.value = true;
                const parsed: unknown = JSON.parse(reader.result);
                try {
                    await doUploadSettings(parsed);
                    new Toast('De instellingen zijn geïmporteerd', 'success green').show();
                } catch (e) {
                    Toast.fromError(e).show();
                }
            } catch {
                Toast.fromError(new SimpleError({
                    code: 'invalid_json',
                    message: 'Het bestand is geen geldig JSON-bestand',
                })).show();
            }
            uploadingSettings.value = false;
        };
        reader.readAsText(file);
    };
    input.click();
}

async function doUploadSettings(blob: unknown) {
    let importedOrganization: Organization;
    try {
        importedOrganization = new VersionBoxDecoder(Organization as Decoder<Organization>)
            .decode(new ObjectData(blob, { version: 0 })).data;
    } catch (e) {
        throw new SimpleError({
            code: 'invalid_json',
            message: 'Het bestand is geen geldige export: ' + (isSimpleError(e) ? e.getHuman() : e),
        });
    }

    const existing = baseOrganization.value;
    const privatePatch = OrganizationPrivateMetaData.patch({});

    for (const email of importedOrganization.privateMeta?.emails ?? []) {
        if (!existing.privateMeta?.emails.find(e => e.email === email.email)) {
            privatePatch.emails.addPut(email);
        }
    }
    for (const role of importedOrganization.privateMeta?.roles ?? []) {
        if (!existing.privateMeta?.roles.find(r => r.id === role.id)) {
            privatePatch.roles.addPut(role);
        }
    }
    for (const featureFlag of importedOrganization.privateMeta?.featureFlags ?? []) {
        if (!existing.privateMeta?.featureFlags.includes(featureFlag)) {
            privatePatch.featureFlags.addPut(featureFlag);
        }
    }

    const meta = { ...importedOrganization.meta } as any;
    delete meta.registrationPaymentConfiguration;

    const patch = Organization.patch({
        id: existing.id,
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        meta: OrganizationMetaData.patch(meta),
        privateMeta: privatePatch,
        name: importedOrganization.name,
        address: importedOrganization.address,
        website: importedOrganization.website,
        uri: importedOrganization.uri,
    });
    for (const group of importedOrganization.groups) {
        if (!existing.groups.find(g => g.id === group.id)) {
            patch.groups.addPut(group);
        }
    }
    await patchOrganization(patch, { cancelOnUnmount: false });
}

async function applyDiscountCode() {
    await present({
        components: [
            AsyncComponent(() => import('@stamhoofd/components/overlays/InputSheet.vue'), {
                title: 'Kortingscode toepassen',
                description: 'De kortingscode zal meteen worden toegepast op deze vereniging. De andere vereniging ontvangt een e-mail dat de kortingscode is gebruikt, en zal meteen tegoed ontvangen als de vereniging al een betalende klant is (in het andere geval pas later).',
                placeholder: 'Vul hier de code in',
                saveHandler: async (code: string) => {
                    await context.value.authenticatedServer.request({
                        method: 'POST',
                        path: '/billing/register-code',
                        body: {
                            registerCode: code,
                        },
                        owner: requestOwner,
                    });
                    new Toast('De kortingscode is toegepast', 'success green').show();
                },
            }),
        ],
        modalDisplayStyle: 'sheet',
    });
}

defineExpose({
    shouldNavigateAway,
});
</script>
