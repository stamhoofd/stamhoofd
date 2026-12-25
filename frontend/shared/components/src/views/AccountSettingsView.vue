<template>
    <div id="account-view" class="st-view">
        <STNavigationBar :title="$t('%E')" />

        <main>
            <h1>
                {{ $t("%E") }}
            </h1>
            <p>{{ $t('%jj') }}</p>

            <p v-if="impersonatedBy" class="warning-box icon eye" data-testid="impersonation-notice">
                {{ $t('%Zmu', {name: $user?.name || $user?.email || '', email: impersonatedBy.email}) }}
            </p>

            <p v-if="isUserModeOrganization && patched.organizationId === null" class="error-box icon privacy">
                {{ $t('%jk') }}
            </p>

            <STErrorsDefault :error-box="errors.errorBox" />

            <form novalidate @submit.prevent="save">
                <STInputBox v-if="firstName || lastName || usesPassword" error-fields="firstName,lastName" :error-box="errors.errorBox" :title="$t(`%jx`)">
                    <div class="input-group">
                        <div>
                            <input v-model="firstName" class="input" type="text" autocomplete="given-name" :disabled="!usesPassword || !canEditAccount" :placeholder="$t(`%1MT`)">
                        </div>
                        <div>
                            <input v-model="lastName" class="input" type="text" autocomplete="family-name" :disabled="!usesPassword || !canEditAccount" :placeholder="$t(`%1MU`)">
                        </div>
                    </div>
                </STInputBox>

                <ImageInput v-if="showProfilePicture" v-model="profilePicture" data-testid="profile-picture-input" :title="$t('Profielfoto')" :resolutions="getProfilePictureResolutions()" :required="false" :is-private="true" :validator="errors.validator" :crop-format="1" circle />
                <p v-if="showProfilePicture" class="style-description-small">
                    {{ patched.memberId ? $t('Beheerders zien deze foto ook bij jouw gegevens als lid.') : $t('Als je ook lid bent, zien beheerders deze foto bij jouw gegevens.') }}
                </p>

                <EmailInput v-model="email" :validator="errors.validator" autocomplete="email" :disabled="!usesPassword || !canEditAccount" :title="$t(`%1FK`)" :placeholder="$t(`%WT`)" />

                <div v-if="(usesPassword || showProfilePicture) && canEditAccount" class="style-button-bar">
                    <LoadingButton :loading="saving">
                        <button id="submit" class="button primary" type="submit" :disabled="!hasChanges">
                            <span>{{ $t('%1Op') }}</span>
                        </button>
                    </LoadingButton>
                </div>
            </form>

            <hr>

            <STList>
                <STListItem v-if="hasLanguages" :selectable="true" @click.prevent="switchLanguage">
                    <template #left>
                        <STThumbnail size="large" icon="translate" badge="reverse" />
                    </template>

                    <h3 class="style-title-list">
                        {{ $t('%14d') }}
                    </h3>
                    <p class="style-description-small">
                        {{ LanguageHelper.getNativeName(I18nController.shared.language) }}
                    </p>

                    <template #right>
                        <span class="icon arrow-down-small" />
                    </template>
                </STListItem>

                <STListItem v-if="passwordEnabled && canEditAccount" :selectable="true" @click.prevent="openChangePassword">
                    <template #left>
                        <STThumbnail size="large" icon="key" badge="retry" />
                    </template>

                    <h3 v-if="usesPassword" class="style-title-list">
                        {{ $t('%uu') }}
                    </h3>
                    <h3 v-else class="style-title-list">
                        {{ $t('%jl') }}
                    </h3>
                </STListItem>

                <STListItem v-if="canEditAccount" :selectable="true" data-testid="open-mfa-settings" @click.prevent="openMFASettings">
                    <template #left>
                        <STThumbnail size="large" icon="privacy" />
                    </template>

                    <h3 class="style-title-list">
                        {{ $t('%ZiA') }}
                    </h3>

                    <template #right>
                        <span class="icon arrow-right-small" />
                    </template>
                </STListItem>

                <STListItem v-if="!usesGoogle && googleEnabled && canEditAccount" :selectable="true" @click.prevent="connectProvider(LoginProviderType.Google)">
                    <template #left>
                        <img src="@stamhoofd/assets/images/partners/icons/google.svg" width="24" height="24">
                    </template>

                    <h3 class="style-title-list">
                        {{ $t('%jm') }}
                    </h3>
                    <p class="style-description-small">
                        {{ $t('%jn') }}
                    </p>
                </STListItem>

                <STListItem v-if="ssoEnabled && !usesSSO && canEditAccount" :selectable="true" @click.prevent="connectProvider(LoginProviderType.SSO)">
                    <template #left>
                        <STThumbnail size="large" icon="lock" />
                    </template>

                    <h3 class="style-title-list">
                        {{ $t('%jo', {sso: ssoConfig?.fullName || $t('%2b') }) }}
                    </h3>
                </STListItem>

                <STListItem :selectable="true" @click.prevent="logout">
                    <template #left>
                        <STThumbnail size="large" icon="logout" variant="error" />
                    </template>

                    <h3 class="style-title-list">
                        {{ $t('%12N') }}
                    </h3>
                </STListItem>

                <STListItem v-if="canEditAccount" :selectable="true" data-testid="delete-account" @click.prevent="deleteRequest">
                    <template #left>
                        <LoadingButton>
                            <STThumbnail size="large" icon="trash" variant="error" />
                        </LoadingButton>
                    </template>

                    <h3 class="style-title-list">
                        {{ $t('%jp') }}
                    </h3>
                </STListItem>
            </STList>

            <template v-if="policies.length">
                <p class="style-button-bar">
                    <a v-for="policy of policies" :key="policy.id" class="button text" type="button" :href="policy.url" target="_blank">
                        <span>{{ policy.name }}</span>
                    </a>
                </p>
            </template>

            <div v-if="googleConfig && googleEnabled && usesGoogle && (passwordEnabled || ssoEnabled) && canEditAccount" class="container">
                <hr>
                <h2>{{ googleConfig.fullName || $t('%15b') }}</h2>
                <p>{{ $t('%jq') }}</p>

                <STList>
                    <STListItem :selectable="true" @click.prevent="disconnectProvider(LoginProviderType.Google)">
                        <template #left>
                            <figure class="style-image-with-icon gray">
                                <figure>
                                    <img src="@stamhoofd/assets/images/partners/icons/google.svg">
                                </figure>
                                <aside>
                                    <span class="icon canceled small red stroke" />
                                </aside>
                            </figure>
                        </template>

                        <h3 class="style-title-list">
                            {{ $t('%jr') }}
                        </h3>
                    </STListItem>
                </STList>
            </div>

            <div v-if="ssoConfig && ssoEnabled && usesSSO && (passwordEnabled || googleEnabled) && canEditAccount" class="container">
                <hr>
                <h2>{{ ssoConfig.fullName || 'Single-Sign-On (SSO)' }}</h2>
                <p>{{ $t('%js', {sso: ssoConfig.shortName || 'SSO'}) }}</p>

                <STList>
                    <STListItem :selectable="true" @click.prevent="disconnectProvider(LoginProviderType.SSO)">
                        <template #left>
                            <figure class="style-image-with-icon">
                                <figure>
                                    <span class="icon lock" />
                                </figure>
                                <aside>
                                    <span class="icon canceled small red stroke" />
                                </aside>
                            </figure>
                        </template>

                        <h3 class="style-title-list">
                            {{ $t('%jt', {sso: ssoConfig.shortName || 'SSO'}) }}
                        </h3>
                    </STListItem>
                </STList>
            </div>

            <div v-if="passwordEnabled && usesPassword && (usesGoogle || usesSSO) && canEditAccount" class="container">
                <hr>
                <h2>{{ $t('%ju') }}</h2>
                <p>{{ $t('%jv') }}</p>

                <STList>
                    <STListItem :selectable="true" @click.prevent="deletePassword">
                        <template #left>
                            <figure class="style-image-with-icon error">
                                <figure>
                                    <span class="icon key" />
                                </figure>
                                <aside>
                                    <span class="icon canceled small red stroke" />
                                </aside>
                            </figure>
                        </template>

                        <h3 class="style-title-list">
                            {{ $t('%jw') }}
                        </h3>
                    </STListItem>
                </STList>
            </div>
        </main>
    </div>
</template>

<script lang="ts" setup>
import { reportBrowserException, reportCaughtException } from '#errors/reportCaughtException';
import { ErrorBox } from '#errors/ErrorBox.ts';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import { useErrors } from '#errors/useErrors.ts';
import { useValidation } from '#errors/useValidation.ts';
import { useContext } from '#hooks/useContext.ts';
import { useFreshAction } from '#auth/useFreshAction.ts';
import { useFeatureFlagComputed } from '#hooks/useFeatureFlag.ts';
import { useLoginMethod, useLoginMethodEnabled } from '#hooks/useLoginMethods.ts';
import { usePatch } from '#hooks/usePatch.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { useUser } from '#hooks/useUser.ts';
import EmailInput from '#inputs/EmailInput.vue';
import ImageInput from '#inputs/ImageInput.vue';
import STInputBox from '#inputs/STInputBox.vue';
import LoadingButton from '#navigation/LoadingButton.vue';
import STNavigationBar from '#navigation/STNavigationBar.vue';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { NavigationActions } from '#types/NavigationActions.ts';

import { SimpleErrors } from '@stamhoofd/common-errors';
import { ComponentWithProperties, useDismiss, usePop, usePresent, useShow } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { I18nController } from '@stamhoofd/frontend-i18n/I18nController';
import { LoginHelper } from '@stamhoofd/frontend-application/LoginHelper';
import { LanguageHelper, LoginMethod, LoginProviderType, NewUser, UserMeta } from '@stamhoofd/structures';
import { getProfilePictureResolutions, hasProfilePictureFeature, profilePictureFeatureFlag } from '@stamhoofd/structures/helpers/profilePictureFeature.js';
import { computed, onMounted, ref } from 'vue';

import { useSwitchLanguage } from './hooks/useSwitchLanguage';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';

const $context = useContext();
const runFresh = useFreshAction();
const $platform = usePlatform();
const $user = useUser();
const errors = useErrors();
const present = usePresent();
const dismiss = useDismiss();
const pop = usePop();

const { patched, addPatch, hasChanges, patch } = usePatch($user.value!);

const email = computed({
    get: () => patched.value.email,
    set: (email) => {
        addPatch({ email });
    },
});

const passwordEnabled = useLoginMethodEnabled(email, LoginMethod.Password);
const ssoEnabled = useLoginMethodEnabled(email, LoginMethod.SSO);
const googleEnabled = useLoginMethodEnabled(email, LoginMethod.Google);
const { hasLanguages, switchLanguage } = useSwitchLanguage();

const ssoConfig = useLoginMethod(LoginMethod.SSO);
const googleConfig = useLoginMethod(LoginMethod.Google);

const usesGoogle = computed(() => {
    return googleEnabled.value && ($user.value?.meta?.loginProviderIds.has(LoginProviderType.Google) ?? false);
});
const usesPassword = computed(() => {
    return passwordEnabled.value && ($user.value?.hasPassword ?? false);
});
const usesSSO = computed(() => {
    return ssoEnabled.value && ($user.value?.meta?.loginProviderIds.has(LoginProviderType.SSO) ?? false);
});

const isUserModeOrganization = STAMHOOFD.userMode === 'organization';

/**
 * The administrator behind an impersonated session. They are the one this session really
 * acts as, so nothing that touches the credentials of this account is offered here.
 */
const impersonatedBy = computed(() => $user.value?.impersonatedBy ?? null);
const canEditAccount = computed(() => !impersonatedBy.value);

const hasProfilePictures = useFeatureFlagComputed(profilePictureFeatureFlag);
const showProfilePicture = computed(() => {
    if (!hasProfilePictures.value || !canEditAccount.value) {
        // Personal: an administrator changes the picture of the member instead
        return false;
    }
    // An account that is not limited to one organization is saved without an organization (identityServer), so the
    // flag of the current organization doesn't count
    return hasProfilePictureFeature({ platform: $platform.value }) || (isUserModeOrganization && !!$user.value?.organizationId);
});

const saving = ref(false);
const policies = computed(() => $platform.value.config.privacy.policies);

onMounted(() => {
    $context.value.fetchUser(false).catch(reportCaughtException('browser.components.account_settings_view'));
});

const firstName = computed({
    get: () => patched.value.firstName,
    set: (firstName) => {
        addPatch({ firstName });
    },
});

const profilePicture = computed({
    get: () => patched.value.profilePicture,
    set: (profilePicture) => {
        addPatch({ profilePicture });
    },
});

const lastName = computed({
    get: () => patched.value.lastName,
    set: (lastName) => {
        addPatch({ lastName });
    },
});

useValidation(errors.validator, () => {
    const se = new SimpleErrors();

    if (se.errors.length > 0) {
        errors.errorBox = new ErrorBox(se);
        return false;
    }

    errors.errorBox = null;
    return true;
});

async function save() {
    if (saving.value) {
        return;
    }

    const isValid = await errors.validator.validate();

    if (!isValid) {
        return;
    }

    saving.value = true;

    try {
        // Changing the email address requires recent authentication: complete it and
        // retry the patch once. Cancellation or failure reaches the error box.
        const result = await runFresh(() => LoginHelper.patchUser($context.value, patch.value));

        if (result.verificationEmailSent) {
            new CenteredMessage(
                $t('%ZtQ'),
                $t('%ZtC', { email: email.value }),
            ).addCloseButton().show();
        } else {
            const toast = new Toast($t('%HA'), 'success green');
            toast.show();
        }
        await dismiss({ force: true });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        saving.value = false;
    }
}

async function deleteRequest() {
    const user = $user.value;
    if (!user) {
        return;
    }

    const confirmationCode = user.email;

    await present({
        components: [
            AsyncComponent(() => import('./DeleteView.vue'), {
                title: $t('%12B'),
                description: $t('%15a'),
                confirmationTitle: $t('%12C'),
                confirmationPlaceholder: $t('%12D'),
                confirmationCode,
                checkboxText: $t('%6P'),
                onDelete: async (navigation: NavigationActions) => {
                    // Reauthenticate on top of the confirmation sheet and retry once if
                    // the session is not fresh enough.
                    await runFresh(() => $context.value.deleteAccount(), {
                        context: $context.value,
                        navigation,
                    });

                    Toast.success($t('%12E')).show();
                    await pop({ force: true });
                    return true;
                },
            }),
        ],
        modalDisplayStyle: 'sheet',
    });
}

async function openChangePassword() {
    await present(AsyncComponent(() => import('#views/ChangePasswordView.vue'), {}).setDisplayStyle('sheet'));
}

const show = useShow();
async function openMFASettings() {
    await show(AsyncComponent(() => import('#auth/MFASettingsView.vue'), {}));
}

let disconnecting = false;

async function disconnectProvider(provider: LoginProviderType) {
    if (disconnecting) {
        return;
    }
    disconnecting = true;

    if (await CenteredMessage.confirm({
        title: $t('%12F'),
        confirmText: $t('%12G'),
    })) {
        const metaPatch = UserMeta.patch({});
        metaPatch.loginProviderIds.set(provider, null);

        const patch = NewUser.patch({
            id: $user.value!.id,
            meta: metaPatch,
        });

        errors.errorBox = null;

        try {
            // If the API requires recent authentication, complete it and retry the
            // provider removal once. Cancellation or failure reaches the error box.
            await runFresh(() => LoginHelper.patchUser($context.value, patch));
            Toast.success($t('%12H')).show();
        } catch (e) {
            errors.errorBox = new ErrorBox(e);
        }
    }
    disconnecting = false;
}

async function deletePassword() {
    if (await CenteredMessage.confirm({
        title: $t('%ZnH'),
        confirmText: $t('%55'),
        destructive: true,
        availabilityDelay: 2_000,
    })) {
        const patch = NewUser.patch({
            id: $user.value!.id,
            hasPassword: false,
        });

        errors.errorBox = null;

        try {
            // Keep the password until the API accepts the removal, reauthenticating
            // and retrying once if the session is not fresh enough.
            await runFresh(() => LoginHelper.patchUser($context.value, patch));
            Toast.success($t('%12J')).show();
        } catch (e) {
            errors.errorBox = new ErrorBox(e);
        }
    }
}

const connecting = ref(false);

async function connectProvider(provider: LoginProviderType) {
    if (connecting.value) {
        return;
    }
    connecting.value = true;

    if (await CenteredMessage.confirm({
        title: $t('%12K'),
        confirmText: $t('%12L'),
    })) {
        // This will redirect, so the loading will stay forever
        await $context.value.startSSO({
            providerType: provider,
        });
    }
    connecting.value = false;
}

async function logout() {
    if (await CenteredMessage.confirm({
        title: $t('%12M'),
        confirmText: $t('%12N'),
    })) {
        // Prevent auto sign in via sso
        try {
            sessionStorage.setItem('triedLogin', 'true');
        } catch (e) {
            // Ignore error
            reportBrowserException('browser.components.account_settings_view', e);
            console.error(e);
        }
        await $context.value.logout();
    }
}

async function switchAccount() {
    await $context.value.logout(false);

    // Redirect to login
    $context.value.startSSO({
        prompt: 'select_account',
        providerType: LoginProviderType.SSO,
    }).catch(reportCaughtException('browser.components.account_settings_view'));
}

const shouldNavigateAway = async () => {
    if (!hasChanges.value) {
        return true;
    }
    return await CenteredMessage.confirm({
        title: $t('%A0'),
        confirmText: $t('%4X'),
    });
};

defineExpose({
    shouldNavigateAway,
});
</script>
