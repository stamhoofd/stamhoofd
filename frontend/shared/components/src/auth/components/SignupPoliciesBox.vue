<template>
    <STErrorsDefault :error-box="errors.errorBox" />

    <Checkbox v-for="policy of requiredPolicies" :key="policy.id" :model-value="isAccepted(policy)" class="long-text" @update:model-value="setAccepted(policy, $event)">
        <div v-if="policy.richText.html" class="style-wysiwyg" v-rich-text-html="policy.richText.html" /><span v-else>{{ policy.name }}</span>
    </Checkbox>

    <footer v-if="$slots.default" class="signup-policies-footer">
        <slot />
    </footer>

    <div v-if="policies.filter(p => !p.checkbox).length > 0" class="signup-policies-footer-suffix">
        <p v-for="policy of policies.filter(p => !p.checkbox)" :key="policy.id" class="style-description-block">
            <span v-if="policy.richText.html" class="style-wysiwyg gray" v-rich-text-html="policy.richText.html" />
            <span v-else>{{ policy.name }}</span>
        </p>
    </div>
</template>

<script setup lang="ts">
import { RichTextHtmlDirective as vRichTextHtml } from '#directives/RichTextHtmlDirective.ts';
import { SimpleError } from '@stamhoofd/common-errors';
import { PlatformPolicy, RichText } from '@stamhoofd/structures';
import { TranslatedRichText } from '@stamhoofd/structures/TranslatedRichText.js';
import { Formatter } from '@stamhoofd/utility';
import { computed, ref } from 'vue';
import { ErrorBox } from '../../errors/ErrorBox';
import type { Validator } from '../../errors/Validator';
import { useErrors } from '../../errors/useErrors';
import { useValidation } from '../../errors/useValidation';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';

const props = defineProps<{
    validator: Validator;
}>();

const acceptPrivacy = ref(new Set<string>());
const organization = useOrganization();
const platform = usePlatform();
const errors = useErrors();

const policies = computed(() => {
    if (STAMHOOFD.userMode === 'organization') {
        if (!organization.value) {
            return [];
        }

        const url = organization.value.meta.privacyPolicyUrl || organization.value.meta.privacyPolicyFile?.getPublicPath() || '';

        return [
            PlatformPolicy.create({
                name: $t('%v3'),
                url,
                checkbox: true,
                richText: TranslatedRichText.create(RichText.create({
                    html: $t('%v4') + ' <a href="' + Formatter.escapeHtml(url) + '" target="_blank">' + $t('%Jh') + '</a>.',
                })),
            }),
        ];
    }
    return platform.value.config.privacy.policies.filter(p => p.enableAtSignup);
});

const requiredPolicies = computed(() => policies.value.filter(p => p.checkbox));

function isAccepted(policy: PlatformPolicy) {
    return acceptPrivacy.value.has(policy.id);
}

function setAccepted(policy: PlatformPolicy, value: boolean) {
    if (value) {
        acceptPrivacy.value.add(policy.id);
    } else {
        acceptPrivacy.value.delete(policy.id);
    }
}

useValidation(props.validator, () => {
    for (const policy of requiredPolicies.value) {
        if (!isAccepted(policy)) {
            errors.errorBox = new ErrorBox(new SimpleError({
                code: 'read_privacy',
                message: $t('%v5'),
            }));
            return false;
        }
    }
    errors.errorBox = null;
    return true;
});

</script>

<style lang="scss">
.signup-policies-footer-suffix {
    padding-top: 15px;
}

.signup-policies-footer {
    padding-top: 15px;
}
</style>
