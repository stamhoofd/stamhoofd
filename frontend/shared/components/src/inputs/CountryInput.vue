<template>
    <STDropdown v-model="model" width="full" name="country" autocomplete="country" searchable :label="$t('%Cp')" :options="options" data-testid="country-select" />
</template>

<script lang="ts" setup>
import { getCountryFlag } from '#icons/getCountryFlag.ts';
import { CountryHelper } from '@stamhoofd/structures';
import type { Country } from '@stamhoofd/types/Country';
import STDropdown from '@stamhoofd/ui/inputs/STDropdown.vue';

const model = defineModel<Country>({ required: true });

const options = CountryHelper.getList().map(({ value, text }) => ({ value, label: text, flag: getCountryFlag(value), icon: 'earth' }));
</script>
