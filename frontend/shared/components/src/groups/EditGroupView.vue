<template>
    <LoadingViewTransition :error-box="loadingExternalOrganizerErrorBox">
        <CategorizedView v-if="!loadingOrganizer && patchedPeriod" :title :loading="saving" :disabled="!hasChanges && !isNew" class="group-edit-view" :deleting="deleting" @save="save" v-on="!isNew ? {delete: deleteMe} : {}">
            <template #buttons>
                <button v-if="!isNew && type !== GroupType.EventRegistration" class="button icon history" type="button" @click="viewAudit" />
            </template>
            <template #title>
                <h1>
                    {{ title }}

                    <span v-if="patchedGroup.settings.period && patchedGroup.settings.period.id !== patchedPeriod.period.id" class="title-suffix">
                        {{ patchedGroup.settings.period.nameShort }}
                    </span>
                </h1>
            </template>

            <STErrorsDefault :error-box="errors.errorBox" />

            <CategorizedBox icon="flag" :title="$t('%Lb')">
                <template #summary>
                    <p class="style-description-small">
                        {{ name.toString() }}
                    </p>
                </template>
                <template v-if="type === GroupType.Membership">
                    <p v-if="isNew" class="info-box">
                        {{ $t('%cI') }}
                    </p>

                    <div class="split-inputs">
                        <TInput v-model="name" :placeholder="$t(`%d8`)" error-fields="settings.name" :error-box="errors.errorBox" :title="$t(`%1Os`)" :autofocus="isNew ? true : undefined" />

                        <div v-if="defaultAgeGroupsFiltered.length">
                            <STInputBox :title="defaultAgeGroupsTitle" error-fields="settings.defaultAgeGroupId" :error-box="errors.errorBox">
                                <template #right>
                                    <span v-tooltip="defaultAgeGroupsDescription" class="style-tooltip"><span class="icon small gray help" /></span>
                                </template>
                                <div class="input-icon-container right icon arrow-down-small gray">
                                    <div class="input selectable" @click="openDefaultAgeGroupSheet">
                                        {{ defaultAgeGroup ? defaultAgeGroup.name : $t('Geen aansluiting of verzekering') }}
                                    </div>
                                </div>
                            </STInputBox>
                            <p v-if="selectedAgeGroupDescriptionLines.length" class="style-description-small pre-wrap">
                                {{ selectedAgeGroupDescriptionLines.join('\n') }}
                            </p>
                        </div>
                    </div>
                </template>

                <template v-if="type === GroupType.WaitingList">
                    <TInput v-model="name" :placeholder="$t(`%d9`)" error-fields="settings.name" :error-box="errors.errorBox" :title="$t(`%1Os`)" />
                    <p v-if="usedByGroupsDescription && !isNew" class="style-description-small">
                        {{ usedByGroupsDescription }}
                    </p>
                </template>

                <TTextarea v-model="description" :placeholder="$t(`%dA`)" error-fields="settings.description" :error-box="errors.errorBox" class="max" :title="$t(`%6o`)" />
                <p v-if="patchedGroup.type === GroupType.EventRegistration" class="style-description-small">
                    {{ $t('%cK') }}
                </p>

                <STList v-if="(STAMHOOFD.userMode === 'organization' && type === GroupType.Membership) || hasCustomDates">
                    <STListItem :selectable="true" element-name="label">
                        <template #left>
                            <Checkbox v-model="hasCustomDates" />
                        </template>

                        <h3 class="style-title-list">
                            {{ $t('%Zxj') }}
                        </h3>

                        <template v-if="hasCustomDates">
                            <div class="split-inputs option" @click.stop.prevent>
                                <STInputBox :title="$t('%1Of')" error-fields="settings.startDate" :error-box="errors.errorBox">
                                    <DateSelection v-model="startDate" :placeholder-date="patchedGroup.settings.startDate" />
                                </STInputBox>
                                <TimeInput v-model="startDate" :validator="errors.validator" :title="$t('%1GD')" />
                            </div>

                            <div class="split-inputs option" @click.stop.prevent>
                                <STInputBox :title="$t('%1P8')" error-fields="settings.endDate" :error-box="errors.errorBox">
                                    <DateSelection v-model="endDate" :placeholder-date="patchedGroup.settings.endDate" :min="startDate" />
                                </STInputBox>
                                <TimeInput v-model="endDate" :validator="errors.validator" :title="$t('%1GD')" />
                            </div>
                        </template>
                    </STListItem>
                </STList>
            </CategorizedBox>

            <CategorizedBox
                v-if="patchedGroup.type === GroupType.EventRegistration && isMultiOrganization"
                icon="company"
                :title="$t('%cL')"
            >
                <p>{{ $t('%cM') }}</p>
                <p class="style-description-block">
                    {{ $t('%cN') }}
                </p>

                <STList>
                    <STListItem v-if="externalOrganization" :selectable="isNew" @click="isNew ? chooseOrganizer($t('%a7t')) : undefined">
                        <template #left>
                            <OrganizationAvatar :organization="externalOrganization" />
                        </template>

                        <h3 class="style-title-list">
                            {{ externalOrganization.name }}
                        </h3>
                        <p class="style-description">
                            {{ externalOrganization.address.anonymousString(Country.Belgium) }}
                        </p>

                        <template v-if="isNew" #right>
                            <span class="icon arrow-right-small gray" />
                        </template>
                    </STListItem>
                </STList>
            </CategorizedBox>

            <CategorizedBox v-if="type === GroupType.Membership || type === GroupType.WaitingList" icon="camera" :title="$t('%1bf')">
                <ImageInput v-model="squarePhoto" :title="$t('%Ls')" :resolutions="hsSquare" :required="false" />
                <p class="style-description-small">
                    {{ $t('%Lt') }}
                </p>

                <ImageInput v-model="coverPhoto" :title="$t('%7M')" :resolutions="hs" :required="false" class="max" :max-height="null" />
                <p class="style-description-small">
                    {{ $t('%Lr') }}
                </p>
            </CategorizedBox>

            <CategorizedBox
                icon="earth"
                :title="$t(`%1XF`)"
            >
                <template #summary>
                    <p class="style-description-small">
                        {{ getGroupStatusName(virtualOpenStatus, registrationStartDate) }}
                    </p>
                </template>

                <p>{{ $t('%cQ') }}</p>

                <p v-if="blockCreatingNewMembers" class="warning-box">
                    {{ $t('%ZdX') }}
                </p>

                <STList>
                    <STListItem :selectable="true" element-name="label">
                        <template #left>
                            <Radio v-model="virtualOpenStatus" :value="GroupStatus.Closed" />
                        </template>

                        <h3 class="style-title-list">
                            {{ $t('%1PH') }}
                        </h3>
                        <p class="style-description-small">
                            {{ $t('%cS') }}
                        </p>
                    </STListItem>

                    <STListItem :selectable="true" element-name="label">
                        <template #left>
                            <Radio v-model="virtualOpenStatus" value="RegistrationStartDate" />
                        </template>

                        <h3 class="style-title-list">
                            {{ $t('%cT') }}
                        </h3>
                        <p class="style-description-small">
                            {{ $t('%cU') }}
                        </p>

                        <div v-if="virtualOpenStatus === 'RegistrationStartDate'" class="split-inputs option" @click.stop.prevent>
                            <STInputBox :title="$t('%4P')" error-fields="settings.registrationStartDate" :error-box="errors.errorBox">
                                <DateSelection v-model="registrationStartDate" />
                            </STInputBox>
                            <TimeInput v-if="registrationStartDate" v-model="registrationStartDate" :title="$t('%5M')" :validator="errors.validator" />
                        </div>
                    </STListItem>

                    <STListItem :selectable="true" element-name="label">
                        <template #left>
                            <Radio v-model="virtualOpenStatus" :value="GroupStatus.Open" />
                        </template>

                        <h3 class="style-title-list">
                            {{ $t('%28') }}
                        </h3>
                        <p class="style-description-small">
                            {{ $t('%cV') }}
                        </p>
                    </STListItem>

                    <STListItem v-if="virtualOpenStatus !== GroupStatus.Closed" :selectable="true" element-name="label">
                        <template #left>
                            <Checkbox v-model="useRegistrationEndDate" />
                        </template>

                        <h3 class="style-title-list">
                            {{ $t('%5K') }}
                        </h3>

                        <div v-if="useRegistrationEndDate" class="split-inputs option" @click.stop.prevent>
                            <STInputBox :title="$t('%4O')" error-fields="settings.registrationEndDate" :error-box="errors.errorBox">
                                <DateSelection v-model="registrationEndDate" />
                            </STInputBox>
                            <TimeInput v-if="registrationEndDate" v-model="registrationEndDate" :title="$t('%5L')" :validator="errors.validator" />
                        </div>
                    </STListItem>
                </STList>
            </CategorizedBox>

            <CategorizedBox
                v-if="type !== GroupType.WaitingList || patchedGroup.settings.prices.length !== 1 || patchedGroup.settings.prices[0]?.price.price"
                icon="receive"
                :title="$t('%61')"
            >
                <template #summary>
                    <p v-if="patchedGroup.settings.prices.length > 1" class="style-description-small">
                        {{ patchedGroup.settings.prices.map(p => p.name + ' ('+Formatter.price(p.price.price)+')').join(', ') }}
                    </p>
                    <p v-else-if="patchedGroup.settings.prices.length" class="style-description-small">
                        {{ patchedGroup.settings.prices.map(p => Formatter.price(p.price.price)).join(', ') }}
                    </p>
                </template>

                <template #buttons>
                    <button class="button text only-icon-smartphone" type="button" @click="addGroupPrice">
                        <span class="icon add" />
                        <span>{{ $t('%62') }}</span>
                    </button>
                </template>
                <p>{{ $t("%6e") }}</p>

                <STList v-if="patchedGroup.settings.prices.length !== 1" v-model="draggablePrices" :draggable="true">
                    <template #item="{item: price}">
                        <STListItem :selectable="true" class="right-stack" @click="editGroupPrice(price)">
                            <h3 class="style-title-list">
                                {{ price.name }}
                            </h3>

                            <p class="style-description-small">
                                {{ $t('%1IP') }}: {{ formatPrice(price.price.price) }}
                            </p>

                            <p v-if="price.price.reducedPrice !== null" class="style-description-small">
                                {{ reducedPriceName }}: <span>{{ formatPrice(price.price.reducedPrice) }}</span>
                            </p>

                            <p v-if="price.startDate" class="style-description-small">
                                {{ $t('%1CL', {date: formatStartDate(price.startDate)}) }}
                            </p>
                            <p v-if="price.endDate" class="style-description-small">
                                {{ $t('%1CM', {date: formatEndDate(price.endDate)}) }}
                            </p>

                            <p v-for="[id, discount] of price.bundleDiscounts" :key="id" class="style-description-small">
                                <span class="icon small label" /><span>{{ discount.name.toString() }}</span>
                            </p>

                            <p v-if="price.isSoldOut(patchedGroup)" class="style-description-small">
                                {{ $t('%12p') }}
                            </p>
                            <p v-else-if="price.stock" class="style-description-small">
                                {{ $t('%U3', {stock: pluralText(price.getRemainingStock(patchedGroup) ?? 0, 'stuk', 'stuks')}) }}
                            </p>

                            <template #right>
                                <span v-if="price.hidden" v-tooltip="$t('%UC')" class="icon tiny gray eye-off" />
                                <span class="button icon drag gray" @click.stop @contextmenu.stop />
                                <span class="icon arrow-right-small gray" />
                            </template>
                        </STListItem>
                    </template>
                </STList>
                <GroupPriceBox v-else :period="patchedPeriod" :price="patchedGroup.settings.prices[0]" :group="patchedGroup" :errors="errors" :default-membership-type-id="defaultMembershipTypeId" :validator="errors.validator" :external-organization="externalOrganization" @patch:period="addPatch" @patch:price="addPricePatch" />
            </CategorizedBox>

            <CategorizedBox
                icon="success"
                :title="$t(`%1bl`)"
            >
                <template #buttons>
                    <button class="button text only-icon-smartphone" type="button" @click="addGroupOptionMenu">
                        <span class="icon add" />
                        <span>{{ $t('%Tb') }}</span>
                    </button>
                </template>

                <template #summary>
                    <p v-for="optionMenu of patchedGroup.settings.optionMenus" :key="optionMenu.id" class="style-description-small">
                        {{ optionMenu.name }}
                    </p>
                </template>

                <p v-if="patchedGroup.settings.optionMenus.length === 0" v-text="$t(`%ZfZ`)" />

                <div v-for="optionMenu of patchedGroup.settings.optionMenus" :key="optionMenu.id" class="container">
                    <hr>

                    <GroupOptionMenuBox :option-menu="optionMenu" :group="patchedGroup" :errors="errors" :level="2" @patch:group="addGroupPatch" @patch:option-menu="addOptionMenuPatch" @delete="addOptionMenuDelete(optionMenu.id)" @edit="editGroupOptionMenu" />
                </div>
            </CategorizedBox>

            <CategorizedBox
                v-if="patchedGroup.type === GroupType.Membership"
                icon="filter"
                :title="$t('%cW')"
            >
                <template #summary>
                    <p v-if="patchedGroup.settings.whoShort" class="style-description-small">
                        {{ patchedGroup.settings.whoShort }}
                    </p>

                    <p v-if="patchedGroup.settings.requireGroupIds.length" class="style-description-small">
                        {{ $t('%1Zx') }}
                    </p>

                    <p v-if="patchedGroup.settings.preventGroupIds.length" class="style-description-small">
                        {{ $t('%1Xi') }}
                    </p>
                </template>
                <template v-if="isPropertyEnabled('birthDay')">
                    <div class="split-inputs">
                        <STInputBox error-fields="settings.minAge" :error-box="errors.errorBox" :title="$t(`%Hm`)">
                            <AgeInput v-model="minAge" :year="patchedGroup.settings.startDate.getFullYear()" :nullable="true" :placeholder="$t(`%4a`)" />
                        </STInputBox>

                        <STInputBox error-fields="settings.maxAge" :error-box="errors.errorBox" :title="$t(`%Hn`)">
                            <AgeInput v-model="maxAge" :year="patchedGroup.settings.startDate.getFullYear()" :nullable="true" :placeholder="$t(`%4a`)" />
                        </STInputBox>
                    </div>
                    <p class="style-description-small">
                        *{{ $t('%cX') }}{{ patchedGroup.settings.startDate.getFullYear() }}.<template v-if="externalOrganization?.address.country === Country.Belgium">
                            {{ $t('%cY') }}
                        </template>
                    </p>
                </template>

                <STInputBox v-if="isPropertyEnabled('gender')" error-fields="genderType" :error-box="errors.errorBox" class="max" :title="$t(`%dB`)">
                    <STList>
                        <STListItem v-for="_genderType in genderTypes" :key="_genderType.value" element-name="label" :selectable="true">
                            <template #left>
                                <Radio v-model="genderType" :value="_genderType.value" />
                            </template>

                            <h3 class="style-title-list">
                                {{ _genderType.name }}
                            </h3>
                        </STListItem>
                    </STList>
                </STInputBox>

                <STInputBox v-if="$isPlatform && (requirePlatformMembershipOnRegistrationDate || (!defaultAgeGroupId))" error-fields="requirePlatformMembershipOnRegistrationDate" :error-box="errors.errorBox" class="max" :title="$t(`%1Ny`)">
                    <STList>
                        <STListItem :selectable="true" element-name="label">
                            <template #left>
                                <Checkbox v-model="requirePlatformMembershipOnRegistrationDate" />
                            </template>

                            <h3 class="style-title-list">
                                {{ $t('%cZ') }}
                            </h3>
                            <p class="style-description-small">
                                {{ $t('%ca') }}
                            </p>
                        </STListItem>
                    </STList>
                </STInputBox>

                <template v-if="patchedGroup.type === GroupType.Membership">
                    <hr>
                    <STList>
                        <STListItem :selectable="true" element-name="label">
                            <template #left>
                                <Checkbox v-model="showRequireGroupIds" />
                            </template>

                            <h3 class="style-title-list">
                                <span>{{ $t('%1Zx') }}</span>
                            </h3>
                            <p class="style-description-small">
                                {{ $t('%1Uf', {name: patchedGroup.settings.name.toString()}) }}
                            </p>

                            <div v-if="showRequireGroupIds" class="option">
                                <GroupIdsInput v-model="requireGroupIds" :default-period-id="patchedGroup.periodId" :add-button-text="$t('%1Wk')" :title="$t(`%dD`)" />
                            </div>
                        </STListItem>

                        <STListItem :selectable="true" element-name="label">
                            <template #left>
                                <Checkbox v-model="showPreventGroupIds" />
                            </template>

                            <h3 class="style-title-list">
                                <span>{{ $t('%1bC') }}</span>
                            </h3>
                            <p class="style-description-small">
                                {{ $t('%1b4', {name: patchedGroup.settings.name.toString()}) }}
                            </p>

                            <div v-if="showPreventGroupIds" class="option">
                                <GroupIdsInput v-model="preventGroupIds" :default-period-id="patchedGroup.periodId" :add-button-text="$t('%1Z5')" :title="$t(`%dD`)" />
                            </div>
                        </STListItem>
                    </STList>
                </template>
            </CategorizedBox>

            <CategorizedBox
                v-if="showAllowRegistrationsByOrganization || showEnableMaxMembers"
                icon="box"
                :title="$t('%1CP')"
            >
                <template #summary>
                    <p v-if="maxMembers !== null" class="style-description-small">
                        {{ $t('%1aJ', {count: maxMembers}) }}
                    </p>
                </template>

                <STList>
                    <template v-if="isMultiOrganization">
                        <STListItem :selectable="true" element-name="label">
                            <template #left>
                                <Checkbox v-model="allowRegistrationsByOrganization" />
                            </template>
                            <h3 class="style-title-list">
                                {{ $t('%cc') }}
                            </h3>
                            <p class="style-description-small">
                                {{ $t('%cd') }}
                            </p>
                        </STListItem>

                        <STListItem :selectable="true" element-name="label">
                            <template #left>
                                <Checkbox v-model="allowViewRegistrations" :disabled="allowRegistrationsByOrganization" />
                            </template>
                            <h3 class="style-title-list">
                                {{ $t(`%1HL`) }}
                            </h3>
                            <p class="style-description-small">
                                {{ $t('%1HJ') }}
                            </p>
                        </STListItem>

                        <STListItem v-if="allowRegistrationsByOrganization" :selectable="true" element-name="label">
                            <template #left>
                                <Checkbox v-model="sendConfirmationEmailForManualRegistrations" />
                            </template>
                            <h3 class="style-title-list">
                                {{ $t('%1At') }}
                            </h3>
                            <p class="style-description-small">
                                {{ $t('%1Au') }}
                            </p>
                        </STListItem>
                    </template>
                    <template v-else-if="showAllowRegistrationsByOrganization">
                        <STListItem :selectable="true" element-name="label">
                            <template #left>
                                <Checkbox v-model="allowViewRegistrations" :disabled="allowRegistrationsByOrganization" />
                            </template>
                            <h3 class="style-title-list">
                                {{ $t(`%1HM`) }}
                            </h3>
                            <p class="style-description-small">
                                {{ $t('%1HJ') }}
                            </p>
                        </STListItem>

                        <STListItem :selectable="true" element-name="label">
                            <template #left>
                                <Checkbox v-model="allowRegistrationsByOrganization" />
                            </template>
                            <h3 class="style-title-list">
                                {{ $t(`%1HN`) }}
                            </h3>
                            <p class="style-description-small">
                                {{ $t('%1HK') }}
                            </p>
                        </STListItem>
                    </template>

                    <STListItem v-if="showEnableMaxMembers" :selectable="true" element-name="label">
                        <template #left>
                            <Checkbox v-model="enableMaxMembers" />
                        </template>
                        <h3 class="style-title-list">
                            {{ $t('%ce', {stock: usedStock.toString()}) }}
                        </h3>
                        <div v-if="enableMaxMembers" class="option" @click.stop.prevent>
                            <NumberInputBox v-model="maxMembers" title="" error-fields="maxMembers" :error-box="errors.errorBox" :min="0" suffix="leden" suffix-singular="lid" :validator="errors.validator" />
                            <p class="style-description-small">
                                {{ $t('%cf') }}
                            </p>
                        </div>
                    </STListItem>
                </STList>
            </CategorizedBox>

            <CategorizedBox
                v-if="type === GroupType.Membership || type === GroupType.EventRegistration || waitingList"
                icon="clock"
                :title="$t('%1IQ')"
                class="container"
            >
                <template #summary>
                    <p v-if="waitingList !== null" class="style-description-small">
                        {{ waitingList.settings.name }}
                    </p>
                </template>

                <p v-if="type === GroupType.Membership">
                    {{ $t('%Zfe', {'group-name': patchedGroup.settings.name}) }}
                </p>

                <p v-if="waitingList && patchedGroup.isMoreRestrictiveOpenThan(waitingList)" class="warning-box">
                    {{ $t('%Zfm', {'group-name': patchedGroup.settings.name}) }}
                </p>

                <STList v-if="availableWaitingLists.length">
                    <STListItem :selectable="true" element-name="label">
                        <template #left>
                            <Radio v-model="waitingList" :value="null" />
                        </template>

                        <h3 class="style-title-list">
                            {{ $t('%ci') }}
                        </h3>
                    </STListItem>

                    <STListItem v-for="{list, description: waitingListDescription} of availableWaitingLists" :key="list.id" :selectable="true" element-name="label">
                        <template #left>
                            <Radio v-model="waitingList" :value="list" />
                        </template>

                        <h3 class="style-title-list">
                            {{ list.settings.name }}
                        </h3>
                        <p class="style-description-small pre-wrap" v-text="waitingListDescription" />

                        <p class="tags-without-background">
                            <GroupTag :group="list" />
                        </p>

                        <template #right>
                            <button class="button icon edit gray" type="button" @click="editWaitingList(list)" />
                        </template>
                    </STListItem>
                </STList>
                <p v-else-if="type === GroupType.Membership" class="info-box">
                    {{ $t('%cj') }}
                </p>
                <p v-else>
                    {{ $t('%ZfD') }}
                </p>

                <p class="style-button-bar">
                    <button type="button" class="button text" @click="addWaitingList">
                        <span class="icon add" />
                        <span>{{ $t('%ck') }}</span>
                    </button>
                </p>
            </CategorizedBox>

            <CategorizedBox
                v-if="waitingListType !== WaitingListType.None || (enableMaxMembers && type === GroupType.Membership) || waitingList"
                :title="$t('%1an')"
                icon="priority"
            >
                <template #summary>
                    <p v-if="waitingListType === WaitingListType.ExistingMembersFirst" class="style-description-small">
                        {{ $t('%1WT') }}
                    </p>

                    <p v-if="waitingListType === WaitingListType.All" class="style-description-small">
                        {{ $t('%cs') }}
                    </p>

                    <p v-if="patchedGroup.settings.activePreRegistrationDate" class="style-description-small">
                        {{ $t('%1Za', {dateTime: formatStartDate(patchedGroup.settings.activePreRegistrationDate) }) }}
                    </p>
                </template>

                <p>{{ $t('%cm') }}</p>

                <p v-if="waitingListType === WaitingListType.PreRegistrations || waitingListType === WaitingListType.ExistingMembersFirst" class="info-box">
                    {{ $t('%Zxm') }}
                </p>

                <STList>
                    <STListItem :selectable="true" element-name="label">
                        <template #left>
                            <Radio v-model="waitingListType" :value="WaitingListType.None" />
                        </template>

                        <h3 class="style-title-list">
                            {{ $t('%Zfi') }}
                        </h3>

                        <h3 class="style-description-small">
                            {{ $t('%cn') }}
                        </h3>
                    </STListItem>

                    <STListItem :selectable="true" element-name="label">
                        <template #left>
                            <Radio v-model="waitingListType" :value="WaitingListType.ExistingMembersFirst" />
                        </template>

                        <h3 class="style-title-list">
                            {{ $t('%Zfq') }}
                        </h3>

                        <p v-if="!waitingList || waitingList.closed" class="style-description-small">
                            {{ $t('%Zfv') }}
                        </p>

                        <div v-if="waitingListType === WaitingListType.ExistingMembersFirst" class="option">
                            <Checkbox v-model="priorityForFamily">
                                {{ $t('%Zfw') }}
                            </Checkbox>
                        </div>
                    </STListItem>

                    <STListItem :selectable="true" element-name="label" :disabled="!waitingList">
                        <template #left>
                            <Radio v-model="waitingListType" :value="WaitingListType.All" :disabled="!waitingList" />
                        </template>

                        <h3 class="style-title-list">
                            {{ $t('%cs') }}
                        </h3>

                        <p class="style-description-small">
                            {{ $t('%ct') }}
                        </p>

                        <p v-if="!waitingList" class="style-description-small">
                            {{ $t('%cq') }}
                        </p>
                    </STListItem>

                    <STListItem :selectable="true" element-name="label" :for="WaitingListType.PreRegistrations" :disabled="(!registrationStartDate)">
                        <template #left>
                            <Radio :id="WaitingListType.PreRegistrations" v-model="waitingListType" :value="WaitingListType.PreRegistrations" :disabled="(!registrationStartDate)" />
                        </template>

                        <h3 class="style-title-list">
                            {{ $t('%cu') }}
                        </h3>

                        <p class="style-description-small">
                            {{ $t('%cv') }}
                        </p>

                        <p v-if="!registrationStartDate" class="style-description-small">
                            {{ $t('%cw') }}
                        </p>

                        <div v-if="waitingListType === WaitingListType.PreRegistrations" class="option">
                            <div class="split-inputs">
                                <STInputBox error-fields="settings.preRegistrationsDate" :error-box="errors.errorBox" :title="$t(`%dC`)">
                                    <DateSelection v-model="preRegistrationsDate" />
                                </STInputBox>

                                <TimeInput v-model="preRegistrationsDate" :validator="errors.validator" :title="$t(`%5M`)" />
                            </div>

                            <Checkbox v-model="priorityForFamily">
                                {{ $t('%Zfw') }}
                            </Checkbox>
                        </div>
                    </STListItem>
                </STList>
            </CategorizedBox>

            <CategorizedBox
                v-if="(!$isPlatform || $feature('member-trials')) && (patchedGroup.type === GroupType.Membership && (!defaultMembershipConfig || defaultMembershipConfig.trialDays))"
                :title="$t('%1IH')"
                icon="trial"
            >
                <template #summary>
                    <p v-if="trialDays" class="style-description-small">
                        {{ Formatter.days(trialDays) }}
                    </p>
                </template>

                <p v-if="$isPlatform">
                    {{ $t('%7s') }}
                </p>
                <p v-else>
                    <I18nComponent :t="$t('%1Xq')">
                        <template #button="{content}">
                            <a class="inline-link" :href="LocalizedDomains.getDocs('proefperiodes')" target="_blank">
                                {{ content }}
                            </a>
                        </template>
                    </I18nComponent>
                </p>

                <NumberInputBox v-model="trialDays" :title="$t('%CG')" error-fields="settings.trialDays" :error-box="errors.errorBox" :suffix="$t('%1N6')" :suffix-singular="$t('%1N7')" :min="0" :max="defaultMembershipConfig?.trialDays ?? null" :validator="errors.validator" />
                <p v-if="defaultMembershipConfig && defaultMembershipConfig.trialDays" class="style-description-small">
                    {{ $t('%7t', {days: Formatter.days(defaultMembershipConfig.trialDays)}) }}
                </p>

                <template v-if="!hasCustomDates">
                    <STInputBox :title="$t('%1XC')" error-fields="settings.startDate" :error-box="errors.errorBox">
                        <DateSelection v-model="startDate" :placeholder-date="patchedGroup.settings.startDate" :min="patchedPeriod.period.startDate" :max="patchedPeriod.period.endDate" />
                    </STInputBox>

                    <p class="style-description-small">
                        {{ $t('%7v') }}
                    </p>
                </template>
                <p v-else-if="trialDays && patchedGroup.settings.startDate.getTime() !== patchedPeriod.period.startDate.getTime()" class="info-box">
                    {{ $t('%1GE', {start: Formatter.date(patchedGroup.settings.startDate)}) }}
                </p>
            </CategorizedBox>

            <CategorizedBox
                :title="$t('%1aW')"
                icon="user"
            >
                <p>{{ $t('%cz', {name: patchedGroup.settings.name}) }}</p>

                <template v-if="auth.hasFullAccess() && RegistrationRecordSettingsRoute" #buttons>
                    <button class="button text only-icon-smartphone" type="button" @click="$navigate(RegistrationRecordSettingsRoute)">
                        <span class="icon settings" />
                        <span>{{ $t('%10T') }}</span>
                    </button>
                </template>
                <InheritedRecordsConfigurationBox :group-level="true" :override-organization="externalOrganization" :inherited-records-configuration="inheritedRecordsConfiguration" :records-configuration="recordsConfiguration" @patch:records-configuration="patchRecordsConfiguration" />
            </CategorizedBox>

            <CategorizedBox
                :title="$t('%d1')"
                icon="help"
            >
                <p>{{ $t('%d2') }} <strong class="style-strong">{{ $t('%d3') }}</strong> {{ $t('%d4') }}</p>

                <p class="warning-box">
                    <span>
                        {{ $t('%d5') }} <strong class="style-strong style-underline">{{ $t('%d6') }}</strong> {{ $t('%d7') }}
                    </span>
                </p>

                <EditRecordCategoriesBox :categories="patchedGroup.settings.recordCategories" :settings="recordEditorSettings" @patch:categories="addRecordCategoriesPatch" />
            </CategorizedBox>
        </CategorizedView>
    </LoadingViewTransition>
</template>

<script setup lang="ts">

import { reportCaughtException } from '#errors/reportCaughtException';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { useGroupViewLoaders } from './groupViewLoaders';
import LoadingViewTransition from '#containers/LoadingViewTransition.vue';
import OrganizationAvatar from '#context/OrganizationAvatar.vue';
import { ErrorBox } from '#errors/ErrorBox.ts';
import { useValidation } from '#errors/useValidation.ts';
import { useRegisterItemFilterBuilders } from '#filters/filterBuilders.ts';
import { useAuth } from '#hooks/useAuth.ts';
import { useDraggableArray } from '#hooks/useDraggableArray.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePatch } from '#hooks/usePatch.ts';
import { usePatchableArray } from '#hooks/usePatchableArray.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import AgeInput from '#inputs/AgeInput.vue';
import DateSelection from '#inputs/DateSelection.vue';
import GroupIdsInput from '#inputs/GroupIdsInput.vue';
import TimeInput from '#inputs/TimeInput.vue';
import { usePositionableSheet } from '#tables/usePositionableSheet.ts';
import EditRecordCategoriesBox from '#records/components/EditRecordCategoriesBox.vue';
import InheritedRecordsConfigurationBox from '#records/components/InheritedRecordsConfigurationBox.vue';
import { RecordEditorSettings, RecordEditorType } from '#records/RecordEditorSettings.ts';
import type { AutoEncoderPatchType, PartialWithoutMethods, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { ComponentWithProperties, NavigationController, useNavigate, usePop, usePresent } from '@stamhoofd/browser-navigation';
import type { DefaultAgeGroup, Image, MemberProperty, RecordCategory } from '@stamhoofd/structures';
import { BooleanStatus, getGroupStatusName, Group, GroupGenderType, GroupOption, GroupOptionMenu, GroupPrice, GroupPrivateSettings, GroupSettings, GroupStatus, GroupType, LimitedFilteredRequest, MemberDetails, MemberWithRegistrationsBlob, Organization, OrganizationRecordsConfiguration, OrganizationRegistrationPeriod, PlatformFamily, PlatformMember, RegisterItem, ResolutionFit, ResolutionRequest, TranslatedString, WaitingListType } from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { Formatter, StringCompare } from '@stamhoofd/utility';
import { computed, onMounted, ref } from 'vue';
import { useErrors } from '../errors/useErrors';
import NumberInputBox from '../inputs/NumberInputBox.vue';
import TInput from '../inputs/TInput.vue';
import TTextarea from '../inputs/TTextarea.vue';
import { CenteredMessage } from '../overlays/CenteredMessage';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import GroupOptionMenuBox from './components/GroupOptionMenuBox.vue';

import GroupPriceBox from './components/GroupPriceBox.vue';

import GroupTag from '#auth/components/GroupTag.vue';
import { useGroupsObjectFetcher } from '#fetchers/useGroupsObjectsFetcher.ts';
import { useExternalOrganization } from '#groups/hooks/useExternalOrganization.ts';
import { useFinancialSupportSettings } from '#groups/hooks/useFinancialSupportSettings.ts';
import ImageInput from '#inputs/ImageInput.vue';
import CategorizedBox from '#layout/categorized-view/CategorizedBox.vue';
import CategorizedView from '#layout/categorized-view/CategorizedView.vue';
import { useOrganizationRegistrationRecordSettingsRoute } from '#records/useOrganizationRegistrationRecordSettingsRoute.ts';
import { Request } from '@stamhoofd/common-networking';
import { LocalizedDomains } from '@stamhoofd/frontend-i18n/LocalizedDomains';

const props = withDefaults(
    defineProps<{
        isNew: boolean;
        period: OrganizationRegistrationPeriod;
        groupId: string;
        isMultiOrganization?: boolean;
        saveHandler: (period: AutoEncoderPatchType<OrganizationRegistrationPeriod>) => Promise<void>;
        showToasts?: boolean;
        organizationHint?: Organization | null;
        initialPatch?: AutoEncoderPatchType<OrganizationRegistrationPeriod> | null;
    }>(),
    {
        showToasts: true,
        isMultiOrganization: false,
        organizationHint: null,
        initialPatch: null,
    },
);

const platform = usePlatform();
const organization = useOrganization();
const blockCreatingNewMembers = computed(() => organization.value?.meta.blockCreatingNewMembers ?? false);

const { patched: patchedPeriod, hasChanges, addPatch, addDependingPatch, patch } = usePatch(computed(() => props.period));
if (props.initialPatch) {
    addPatch(props.initialPatch);
}
// Create a snapshot moment with the initial patch
const initialPeriod = patchedPeriod.value;
const nonPatchedGroup = initialPeriod.groups.find(group => group.id === props.groupId)!;
const patchedGroup = computed(() => patchedPeriod.value.groups.find(group => group.id === props.groupId)!);
const groupBeforePatch = computed(() => initialPeriod.groups.find(group => group.id === props.groupId)!);
if (!groupBeforePatch.value) {
    console.error(`Group with id ${props.groupId} not found in OrganizationRegistrationPeriod`);
}
const $navigate = useNavigate();
const RegistrationRecordSettingsRoute = organization.value ? useOrganizationRegistrationRecordSettingsRoute('persoonsgegevens') : null;
const groupFetcher = useGroupsObjectFetcher();

function addGroupPatch(newPatch: PartialWithoutMethods<AutoEncoderPatchType<Group>>) {
    const groups: PatchableArrayAutoEncoder<Group> = new PatchableArray();
    groups.addPatch(Group.patch({ ...newPatch, id: props.groupId }));
    addPatch({ groups });
}

async function loadWaitingLists() {
    if (patchedGroup.value.type !== GroupType.EventRegistration || !patchedGroup.value.eventId) {
        // Only event waiting lists need to be loaded async
        return;
    }

    try {
        const lists = await groupFetcher.fetch(new LimitedFilteredRequest({
            filter: {
                eventId: patchedGroup.value.eventId,
                type: GroupType.WaitingList,
                deletedAt: null,
            },
            limit: 25,
        }));

        props.period.groups.push(...lists.results);
    } catch (e) {
        if (Request.isAbortError(e)) {
            return;
        }
        Toast.fromError(e).show();
    }
}

onMounted(() => {
    loadWaitingLists().catch(reportCaughtException('browser.components.edit_group_view'));
});

const forceShowRequireGroupIds = ref(false);
const forceShowPreventGroupIds = ref(false);
const usedStock = computed(() => patchedGroup.value.settings.getUsedStock(patchedGroup.value) || 0);
const auth = useAuth();

const showRequireGroupIds = computed({
    get: () => forceShowRequireGroupIds.value || !!patchedGroup.value.settings.requireGroupIds.length,
    set(val: boolean) {
        forceShowRequireGroupIds.value = val;
        if (val === false) {
            addGroupPatch({
                settings: GroupSettings.patch({
                    requireGroupIds: [] as any,
                }),
            });
        }
    },
});

const showPreventGroupIds = computed({
    get: () => forceShowPreventGroupIds.value || !!patchedGroup.value.settings.preventGroupIds.length,
    set(val: boolean) {
        forceShowPreventGroupIds.value = val;
        if (val === false) {
            addGroupPatch({
                settings: GroupSettings.patch({
                    preventGroupIds: [] as any,
                }),
            });
        }
    },
});

async function viewAudit() {
    await present({
        components: [
            AsyncComponent(() => import('#audit-logs/AuditLogsView.vue'), {
                objectIds: [props.groupId],
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

const { externalOrganization, choose: chooseOrganizer, loading: loadingOrganizer, errorBox: loadingExternalOrganizerErrorBox } = useExternalOrganization(
    computed({
        get: () => patchedGroup.value.organizationId,
        set: (organizationId: string) => addGroupPatch({
            organizationId,
        }),
    }),
    props.organizationHint,
);

const patchPricesArray = (prices: PatchableArrayAutoEncoder<GroupPrice>) => {
    addGroupPatch({
        settings: GroupSettings.patch({
            prices,
        }),
    });
};

function addRecordCategoriesPatch(categories: PatchableArrayAutoEncoder<RecordCategory>) {
    addGroupPatch({
        settings: GroupSettings.patch({
            recordCategories: categories,
        }),
    });
}

const { addPatch: addPricePatch, addDelete: addPriceDelete } = usePatchableArray(patchPricesArray);
const draggablePrices = useDraggableArray(() => patchedGroup.value.settings.prices, patchPricesArray);

const { addPatch: addOptionMenuPatch, addPut: addOptionMenuPut, addDelete: addOptionMenuDelete } = usePatchableArray((optionMenus: PatchableArrayAutoEncoder<GroupOptionMenu>) => {
    addGroupPatch({
        settings: GroupSettings.patch({
            optionMenus,
        }),
    });
});

const recordsConfiguration = computed(() => patchedGroup.value.settings.recordsConfiguration);
const patchRecordsConfiguration = (recordsConfiguration: AutoEncoderPatchType<OrganizationRecordsConfiguration>) => {
    addGroupPatch({
        settings: GroupSettings.patch({
            recordsConfiguration,
        }),
    });
};
const inheritedRecordsConfiguration = computed(() => {
    return OrganizationRecordsConfiguration.build({
        platform: platform.value,
        organization: externalOrganization.value,
        group: patchedGroup.value,
        includeGroup: false,
    });
});

const errors = useErrors();
const saving = ref(false);
const deleting = ref(false);

useValidation(errors.validator, () => {
    for (const group of patchedPeriod.value.groups) {
        if (group.id === props.groupId) {
            try {
                group.settings.validateName();
                group.settings.throwIfInvalidPrices();
            } catch (e) {
                errors.errorBox = new ErrorBox(e);
                return false;
            }
        }
    }

    return true;
});

const pop = usePop();
const { priceName: reducedPriceName } = useFinancialSupportSettings({
    group: patchedGroup,
});
const present = usePresent();
const groupViewLoaders = useGroupViewLoaders();
const didSetAutomaticGroup = ref(false);

const availableWaitingLists = computed(() => {
    let base = patchedGroup.value.type === GroupType.EventRegistration ? patchedPeriod.value.waitingLists.filter(w => w.eventId === patchedGroup.value.eventId) : patchedPeriod.value.waitingLists;

    // Add patched waiting list and the end, to maintain ordering
    if (patchedGroup.value.waitingList) {
        base.push(patchedGroup.value.waitingList);
    }
    base = base.filter((v, i, a) => a.findIndex(t => t.id === v.id) === i);

    return base.map((list) => {
        let d = '';
        if (list.periodId !== patchedPeriod.value.period.id && list.settings.period) {
            d = list.settings.period.nameShort;
        }
        return {
            list,
            description: d,
        };
    });
});

const usedByGroupsDescription = computed(() => {
    const usedBy = patchedGroup.value.type === GroupType.WaitingList ? patchedPeriod.value.groups.filter(g => g.waitingList?.id === props.groupId) : [];

    return usedBy.length > 0
        ? $t('%Zfo', {
                'group-names': Formatter.joinLast(usedBy.map(g => g.settings.name.toString()), ', ', ' ' + $t('%M1') + ' '),
            })
        : $t('%Zfn');
});

const defaultAgeGroups = computed(() => {
    return platform.value.config.defaultAgeGroups;
});

const defaultAgeGroupsFiltered = computed(() => {
    const tags = organization.value?.meta.tags ?? [];
    return defaultAgeGroups.value.filter(defaultAgeGroup => defaultAgeGroup.isEnabledForTags(tags));
});

const defaultAgeGroup = computed(() => {
    return defaultAgeGroups.value.find(g => g.id === patchedGroup.value.defaultAgeGroupId);
});

const name = computed({
    get: () => patchedGroup.value.settings.name,
    set: (name) => {
        addGroupPatch({
            settings: GroupSettings.patch({
                name,
            }),
        });

        if ((!defaultAgeGroupId.value || didSetAutomaticGroup.value)) {
            const match = defaultAgeGroups.value.find(g => g.names.find(nn => StringCompare.typoCount(nn, name.toString()) === 0));
            if (match) {
                defaultAgeGroupId.value = match.id;
                didSetAutomaticGroup.value = true;
            } else {
                defaultAgeGroupId.value = null;
                didSetAutomaticGroup.value = true;
            }
        }
    },
});

const virtualOpenStatus = computed({
    get: () => {
        if (patchedGroup.value.status !== GroupStatus.Open) {
            return GroupStatus.Closed;
        }

        if (useRegistrationStartDate.value) {
            if (registrationStartDate.value !== groupBeforePatch.value.settings.registrationStartDate || (registrationStartDate.value && registrationStartDate.value > new Date())) {
                return 'RegistrationStartDate' as const;
            }
        }

        if (patchedGroup.value.status !== groupBeforePatch.value.status) {
            return patchedGroup.value.status;
        }

        if (patchedGroup.value.closed && groupBeforePatch.value.closed) {
            return GroupStatus.Closed;
        }

        return GroupStatus.Open;
    },
    set: (val) => {
        if (val === 'RegistrationStartDate') {
            addGroupPatch({
                status: GroupStatus.Open,
            });
            useRegistrationStartDate.value = true;

            if (patchedGroup.value.settings.registrationEndDate && patchedGroup.value.settings.registrationEndDate.getTime() <= Date.now()) {
                addGroupPatch({
                    settings: GroupSettings.patch({
                        registrationEndDate: null,
                    }),
                });
            }
            return;
        }

        if (val === GroupStatus.Open) {
            addGroupPatch({
                status: GroupStatus.Open,
            });
            useRegistrationStartDate.value = false;

            if (patchedGroup.value.settings.registrationEndDate && patchedGroup.value.settings.registrationEndDate.getTime() <= Date.now()) {
                addGroupPatch({
                    settings: GroupSettings.patch({
                        registrationEndDate: null,
                    }),
                });
            }
            return;
        }

        if (val === GroupStatus.Closed) {
            addGroupPatch({
                status: GroupStatus.Closed,
            });
        }
    },
});

const description = computed({
    get: () => patchedGroup.value.settings.description,
    set: description => addGroupPatch({
        settings: GroupSettings.patch({
            description,
        }),
    }),
});

const minAge = computed({
    get: () => patchedGroup.value.settings.minAge,
    set: minAge => addGroupPatch({
        settings: GroupSettings.patch({
            minAge,
        }),
    }),
});

const maxAge = computed({
    get: () => patchedGroup.value.settings.maxAge,
    set: maxAge => addGroupPatch({
        settings: GroupSettings.patch({
            maxAge,
        }),
    }),
});

const genderType = computed({
    get: () => patchedGroup.value.settings.genderType,
    set: genderType => addGroupPatch({
        settings: GroupSettings.patch({
            genderType,
        }),
    }),
});

const hasCustomDates = computed({
    get: () => patchedGroup.value.settings.hasCustomDates,
    set: hasCustomDates => addGroupPatch({
        settings: GroupSettings.patch({
            hasCustomDates,
        }),
    }),
});

const startDate = computed({
    get: () => patchedGroup.value.settings.startDate,
    set: startDate => addGroupPatch({
        settings: GroupSettings.patch({
            startDate,
        }),
    }),
});

const endDate = computed({
    get: () => patchedGroup.value.settings.endDate,
    set: endDate => addGroupPatch({
        settings: GroupSettings.patch({
            endDate,
        }),
    }),
});

const requireGroupIds = computed({
    get: () => patchedGroup.value.settings.requireGroupIds,
    set: requireGroupIds => addGroupPatch({
        settings: GroupSettings.patch({
            requireGroupIds: requireGroupIds as any,
        }),
    }),
});

const preventGroupIds = computed({
    get: () => patchedGroup.value.settings.preventGroupIds,
    set: preventGroupIds => addGroupPatch({
        settings: GroupSettings.patch({
            preventGroupIds: preventGroupIds as any,
        }),
    }),
});

const showAllowRegistrationsByOrganization = computed(() => props.isMultiOrganization || patchedGroup.value.type === GroupType.EventRegistration || allowRegistrationsByOrganization.value || allowViewRegistrations.value);

const allowRegistrationsByOrganization = computed({
    get: () => patchedGroup.value.settings.allowRegistrationsByOrganization,
    set: allowRegistrationsByOrganization => addGroupPatch({
        settings: GroupSettings.patch({
            allowRegistrationsByOrganization,
        }),
    }),
});

const allowViewRegistrations = computed({
    get: () => patchedGroup.value.settings.implicitlyAllowViewRegistrations,
    set: allowViewRegistrations => addGroupPatch({
        settings: GroupSettings.patch({
            allowViewRegistrations,
        }),
    }),
});

const sendConfirmationEmailForManualRegistrations = computed({
    get: () => patchedGroup.value.privateSettings?.sendConfirmationEmailForManualRegistrations ?? false,
    set: sendConfirmationEmailForManualRegistrations => addGroupPatch({
        privateSettings: GroupPrivateSettings.patch({
            sendConfirmationEmailForManualRegistrations,
        }),
    }),
});

const type = computed(() => patchedGroup.value.type);

const defaultAgeGroupId = computed({
    get: () => patchedGroup.value.defaultAgeGroupId,
    set: (defaultAgeGroupId) => {
        addGroupPatch({
            defaultAgeGroupId,
        });
        didSetAutomaticGroup.value = false;
    },
});

const waitingListType = computed({
    get: () => patchedGroup.value.settings.waitingListType,
    set: (waitingListType) => {
        addGroupPatch({
            settings: GroupSettings.patch({
                waitingListType,
            }),
        });

        if (waitingListType === WaitingListType.PreRegistrations) {
            if (!preRegistrationsDate.value && registrationStartDate.value) {
                const d = new Date(registrationStartDate.value);
                d.setMonth(d.getMonth() - 1);
                preRegistrationsDate.value = d;
            }
        } else {
            preRegistrationsDate.value = null;
        }
    },
});

const maxMembers = computed({
    get: () => patchedGroup.value.settings.maxMembers,
    set: maxMembers => addGroupPatch({
        settings: GroupSettings.patch({
            maxMembers,
        }),
    }),
});

const coverPhoto = computed({
    get: () => patchedGroup.value.settings.coverPhoto,
    set: (coverPhoto: Image | null) => {
        addGroupPatch({
            settings: GroupSettings.patch({ coverPhoto }),
        });
    },
});

const hs = [
    ResolutionRequest.create({ width: 1600 }),
    ResolutionRequest.create({ width: 800 }),
    ResolutionRequest.create({ height: 250, width: 250, fit: ResolutionFit.Cover }),
];

const squarePhoto = computed({
    get: () => patchedGroup.value.settings.squarePhoto,
    set: (squarePhoto: Image | null) => {
        addGroupPatch({
            settings: GroupSettings.patch({ squarePhoto }),
        });
    },
});

const hsSquare = [
    ResolutionRequest.create({ width: 250, height: 250, fit: ResolutionFit.Inside }),
];

const showEnableMaxMembers = computed(() => enableMaxMembers.value || type.value !== GroupType.WaitingList);

const enableMaxMembers = computed({
    get: () => patchedGroup.value.settings.maxMembers !== null,
    set: (enableMaxMembers) => {
        if (!enableMaxMembers) {
            addGroupPatch({
                settings: GroupSettings.patch({
                    maxMembers: null,
                }),
            });
        } else {
            addGroupPatch({
                settings: GroupSettings.patch({
                    maxMembers: patchedGroup.value.settings.maxMembers ?? 200,
                }),
            });
        }
    },
});

const requirePlatformMembershipOnRegistrationDate = computed({
    get: () => patchedGroup.value.settings.requirePlatformMembershipOnRegistrationDate === true,
    set: (value: boolean) => {
        addGroupPatch({
            settings: GroupSettings.patch({
                requirePlatformMembershipOnRegistrationDate: value,
            }),
        });
    },
});

const registrationStartDate = computed({
    get: () => patchedGroup.value.settings.registrationStartDate,
    set: registrationStartDate => addGroupPatch({
        settings: GroupSettings.patch({
            registrationStartDate,
        }),
    }),
});

const registrationEndDate = computed({
    get: () => patchedGroup.value.settings.registrationEndDate,
    set: registrationEndDate => addGroupPatch({
        settings: GroupSettings.patch({
            registrationEndDate,
        }),
    }),
});

const preRegistrationsDate = computed({
    get: () => patchedGroup.value.settings.preRegistrationsDate,
    set: preRegistrationsDate => addGroupPatch({
        settings: GroupSettings.patch({
            preRegistrationsDate,
        }),
    }),
});

const priorityForFamily = computed({
    get: () => patchedGroup.value.settings.priorityForFamily,
    set: priorityForFamily => addGroupPatch({
        settings: GroupSettings.patch({
            priorityForFamily,
        }),
    }),
});

const waitingList = computed({
    get: () => {
        if (patchedGroup.value.waitingList === null) {
            return null;
        }
        return availableWaitingLists.value.map(l => l.list).find(w => w.id === patchedGroup.value.waitingList!.id) ?? patchedGroup.value.waitingList;
    },
    set: waitingList => addGroupPatch({
        waitingList,
    }),
});

const trialDays = computed({
    get: () => patchedGroup.value.settings.trialDays,
    set: trialDays => addGroupPatch({
        settings: GroupSettings.patch({
            trialDays,
        }),
    }),
});

function getDefaultStartDate() {
    return Formatter.luxon()
        .plus({ month: 1 })
        .startOf('month')
        .set({
            hour: 12,
            minute: 0,
        })
        .toJSDate();
}

function getDefaultEndDate() {
    return Formatter.luxon(patchedGroup.value.settings.registrationStartDate ?? getDefaultStartDate())
        .plus({ days: 7 })
        .endOf('month')
        .toJSDate();
}

const useRegistrationStartDate = computed({
    get: () => !!patchedGroup.value.settings.registrationStartDate,
    set: (useRegistrationStartDate) => {
        if (!useRegistrationStartDate) {
            addGroupPatch({
                settings: GroupSettings.patch({
                    registrationStartDate: null,
                }),
            });
        } else {
            addGroupPatch({
                settings: GroupSettings.patch({
                    registrationStartDate: patchedGroup.value.settings.registrationStartDate && patchedGroup.value.settings.registrationStartDate > new Date() ? patchedGroup.value.settings.registrationStartDate : getDefaultStartDate(),
                }),
            });
        }
    },
});

const useRegistrationEndDate = computed({
    get: () => !!patchedGroup.value.settings.registrationEndDate,
    set: (useRegistrationEndDate) => {
        if (!useRegistrationEndDate) {
            addGroupPatch({
                settings: GroupSettings.patch({
                    registrationEndDate: null,
                }),
            });
        } else {
            addGroupPatch({
                settings: GroupSettings.patch({
                    registrationEndDate: patchedGroup.value.settings.registrationEndDate ?? getDefaultEndDate(),
                }),
            });
        }
    },
});

const title = computed(() => {
    if (patchedGroup.value.type === GroupType.WaitingList) {
        return props.isNew ? $t('%63') : $t('%64');
    }

    if (patchedGroup.value.type === GroupType.EventRegistration) {
        return props.isNew ? $t('%4M') : $t('%4K');
    }
    return props.isNew ? $t('%4N') : $t('%4L');
});

const defaultMembershipTypeId = computed(() => defaultAgeGroup.value?.defaultMembershipTypeId ?? null);

const defaultMembership = computed(() => {
    return platform.value.config.membershipTypes.find(t => t.id === defaultMembershipTypeId.value);
});
const defaultMembershipConfig = computed(() => {
    return defaultMembership.value?.periods.get(patchedGroup.value.periodId);
});

async function save() {
    if (deleting.value || saving.value) {
        return;
    }

    saving.value = true;
    try {
        errors.errorBox = null;
        if (!await errors.validator.validate()) {
            saving.value = false;
            return;
        }
        await props.saveHandler(patch.value);
        if (props.showToasts) {
            Toast.success($t('%54')).show();
        }
        await pop({ force: true });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        saving.value = false;
    }
}

async function deleteMe() {
    if (!await CenteredMessage.confirm({
        title: patchedGroup.value.type === GroupType.EventRegistration
            ? $t('%ZmD', { name: patchedGroup.value.settings.name.toString() })
            : $t('%Zn4', { name: patchedGroup.value.settings.name.toString() }),
        confirmText: $t('%55'),
        availabilityDelay: 2_000,
    })) {
        return;
    }
    if (deleting.value || saving.value || props.isNew) {
        return;
    }

    deleting.value = true;
    try {
        const groups: PatchableArrayAutoEncoder<Group> = new PatchableArray();
        groups.addDelete(props.groupId);
        // Only patch the delete, discard all other changes
        await props.saveHandler(
            OrganizationRegistrationPeriod.patch({
                id: props.period.id,
                groups,
            }),
        );
        if (props.showToasts) {
            Toast.success($t('%1FX')).show();
        }
        await pop({ force: true });
    } catch (e) {
        Toast.fromError(e).show();
    } finally {
        deleting.value = false;
    }
}

async function addGroupPrice() {
    const isValid = await errors.validator.validateByKey('price');

    if (isValid) {
        const price = GroupPrice.create({
            name: TranslatedString.create($t('%CL')),
            price: patchedGroup.value.settings.prices[0]?.price?.clone(),
        });

        const basePatch = OrganizationRegistrationPeriod.patch({});
        const settingsPatch = GroupSettings.patch({});
        settingsPatch.prices.addPut(price);

        const groupPatch = Group.patch({
            id: patchedGroup.value.id,
            settings: settingsPatch,
        });
        basePatch.groups.addPatch(groupPatch);

        await present({
            components: [
                AsyncComponent(() => import('./components/GroupPriceView.vue'), {
                    period: patchedPeriod.value.patch(basePatch),
                    price,
                    group: patchedGroup,
                    isNew: true,
                    defaultMembershipTypeId,
                    showNameAlways: true,
                    saveHandler: async (patch: AutoEncoderPatchType<OrganizationRegistrationPeriod>) => {
                        addPatch(basePatch.patch(patch));
                    },
                }),
            ],
            modalDisplayStyle: 'popup',
        });
    }
}

async function editGroupPrice(price: GroupPrice) {
    await present({
        components: [
            AsyncComponent(() => import('./components/GroupPriceView.vue'), {
                period: patchedPeriod.value,
                price,
                group: patchedGroup,
                isNew: false,
                defaultMembershipTypeId,
                saveHandler: async (patch: AutoEncoderPatchType<OrganizationRegistrationPeriod>) => {
                    addPatch(patch);
                },
                deleteHandler: async () => {
                    addPriceDelete(price.id);
                },
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

async function addGroupOptionMenu() {
    const optionMenu = GroupOptionMenu.create({
        name: $t('%CL'),
        options: [
            GroupOption.create({
                name: $t('%65'),
            }),
        ],
    });

    await present({
        components: [
            AsyncComponent(() => import('./components/GroupOptionMenuView.vue'), {
                optionMenu,
                group: patchedGroup,
                isNew: true,
                saveHandler: async (patch: AutoEncoderPatchType<GroupOptionMenu>) => {
                    addOptionMenuPut(optionMenu.patch(patch));
                },
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

async function editGroupOptionMenu(optionMenu: GroupOptionMenu) {
    await present({
        components: [
            AsyncComponent(() => import('./components/GroupOptionMenuView.vue'), {
                optionMenu,
                group: patchedGroup.value,
                isNew: false,
                saveHandler: async (patch: AutoEncoderPatchType<GroupOptionMenu>) => {
                    addOptionMenuPatch(patch);
                },
                deleteHandler: async () => {
                    addOptionMenuDelete(optionMenu.id);
                },
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

async function addWaitingList() {
    if (!externalOrganization.value) {
        return;
    }

    const waitingList = Group.create({
        organizationId: patchedGroup.value.organizationId,
        periodId: patchedGroup.value.periodId,
        eventId: patchedGroup.value.eventId,
        type: GroupType.WaitingList,
        settings: GroupSettings.create({
            name: TranslatedString.create($t('%yh') + ' ' + patchedGroup.value.settings.name.toString()),
            registrationStartDate: patchedGroup.value.settings.registrationStartDate ? new Date(patchedGroup.value.settings.registrationStartDate) : null,
            registrationEndDate: patchedGroup.value.settings.registrationEndDate ? new Date(patchedGroup.value.settings.registrationEndDate) : null,
        }),
        status: patchedGroup.value.status,
    });

    const groups: PatchableArrayAutoEncoder<Group> = new PatchableArray();
    groups.addPut(waitingList);
    const basePatch = OrganizationRegistrationPeriod.patch({ groups });

    // Edit the group
    await present({
        components: [
            AsyncComponent(groupViewLoaders.editGroup, {
                initialPatch: basePatch,
                period: patchedPeriod.value,
                groupId: waitingList.id,
                isNew: true,
                showToasts: false,
                organizationHint: externalOrganization.value,
                saveHandler: (patch: AutoEncoderPatchType<OrganizationRegistrationPeriod>) => {
                    addDependingPatch(patch);
                    addGroupPatch({
                        waitingList: waitingList,
                    });
                },
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

function isPropertyEnabled(name: Exclude<MemberProperty, 'parents.nationalRegisterNumber' | 'email' | 'parents.isMemberTaxDependent'>) {
    return !!OrganizationRecordsConfiguration.build({
        platform: platform.value,
        organization: externalOrganization.value,
        group: patchedGroup.value,
        includeGroup: true,
    })[name];
}

async function editWaitingList(waitingList: Group) {
    const found = !!patchedPeriod.value.groups.find(w => w.id === waitingList.id);
    if (!found) {
        props.period.groups.push(waitingList);
        const f2 = !!patchedPeriod.value.groups.find(w => w.id === waitingList.id);
        if (!f2) {
            console.log('not found');
            return;
        }
    }

    await present({
        components: [
            AsyncComponent(groupViewLoaders.editGroup, {
                period: patchedPeriod.value,
                groupId: waitingList.id,
                isNew: false,
                showToasts: false,
                organizationHint: externalOrganization.value,
                saveHandler: (patch: AutoEncoderPatchType<OrganizationRegistrationPeriod>) => {
                    if (patch.groups.getDeletes().includes(waitingList.id)) {
                        addGroupPatch({
                            waitingList: null,
                        });
                    }
                    addPatch(patch);
                },
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

const genderTypes = [
    {
        value: GroupGenderType.Mixed,
        name: $t('%yi'),
    },
    {
        value: GroupGenderType.OnlyFemale,
        name: $t('%yj'),
    },
    {
        value: GroupGenderType.OnlyMale,
        name: $t('%yk'),
    },
];

const shouldNavigateAway = async () => {
    if (!hasChanges.value) {
        return true;
    }
    return await CenteredMessage.confirm({
        title: $t('%A0'),
        confirmText: $t('%4X'),
    });
};

function getAgeGroupAgeString(ageGroup: DefaultAgeGroup): string {
    const { minAge, maxAge } = ageGroup;
    if (minAge === null && maxAge === null) {
        return '';
    }

    if (minAge && maxAge) {
        return `${minAge} - ${maxAge} jaar`;
    }

    if (minAge) {
        return `+${minAge}`;
    }

    if (maxAge) {
        return `-${maxAge}`;
    }

    return '';
}

function getAgeGroupDescriptionLines(ageGroup: DefaultAgeGroup): string[] {
    const firstLine: string[] = [];
    const ageString = getAgeGroupAgeString(ageGroup);
    if (ageString) {
        firstLine.push(ageString);
    }

    const membershipNote = ageGroup.defaultMembershipTypeId ? null : $t('Geen automatische aansluiting');
    if (membershipNote) {
        firstLine.push(membershipNote);
    }

    // The description shares the first line unless the membership note is already on it
    const lines: string[] = [];
    if (ageGroup.description && !membershipNote) {
        firstLine.push(ageGroup.description);
    }
    if (firstLine.length) {
        lines.push(firstLine.join(' · '));
    }
    if (ageGroup.description && membershipNote) {
        lines.push(ageGroup.description);
    }
    return lines;
}

const { presentPositionableSheet } = usePositionableSheet();

const noDefaultAgeGroupDescription = $t('Deze groep wordt niet aangesloten bij #koepel');
const selectedAgeGroupDescriptionLines = computed(() => defaultAgeGroup.value ? getAgeGroupDescriptionLines(defaultAgeGroup.value) : [noDefaultAgeGroupDescription]);

const defaultAgeGroupsTitle = $t('Aansluiting/verzekering #koepel');
const defaultAgeGroupsDescription = $t('Kies een standaard leeftijdsgroep, zodat de benaming van jouw #groep gekoppeld kan worden aan de benaming die #koepel hanteert.');

async function openDefaultAgeGroupSheet(event: MouseEvent) {
    await presentPositionableSheet(event, {
        components: [
            new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(() => import('#inputs/ChooseOneSheet.vue'), {
                    title: defaultAgeGroupsTitle,
                    description: defaultAgeGroupsDescription,
                    items: [
                        ...defaultAgeGroupsFiltered.value.map(ageGroup => ({
                            value: ageGroup.id,
                            name: ageGroup.name,
                            description: getAgeGroupDescriptionLines(ageGroup),
                        })),
                        {
                            value: null,
                            name: $t('Geen aansluiting of verzekering'),
                            description: [noDefaultAgeGroupDescription],
                        },
                    ],
                    modelValue: defaultAgeGroupId.value,
                    onSelect: (value: string | null) => {
                        defaultAgeGroupId.value = value;
                    },
                }),
            }),
        ],
    }, { width: 450 });
}

const getRegisterItemFilterBuilders = useRegisterItemFilterBuilders();

const family = new PlatformFamily({
    platform: platform.value,
    contextOrganization: organization.value,
});

const recordEditorSettings = computed(() => {
    const exampleMember = new PlatformMember({
        member: MemberWithRegistrationsBlob.create({
            details: MemberDetails.create({
                firstName: $t('%ID'),
                lastName: $t('%1PM'),
                dataPermissions: BooleanStatus.create({ value: true }),
                birthDay: new Date('2020-01-01'),
            }),
            users: [],
            registrations: [],
        }),
        isNew: true,
        family,
    });

    return new RecordEditorSettings({
        type: RecordEditorType.Registration,
        dataPermission: false,
        toggleDefaultEnabled: false,
        filterBuilder: (recordCategories: RecordCategory[]) => {
            return getRegisterItemFilterBuilders(patchedGroup.value.patch({
                settings: GroupSettings.patch({
                    recordCategories: recordCategories as any,
                }),
            }))[0];
        },
        exampleValue: RegisterItem.defaultFor(exampleMember, patchedGroup.value, externalOrganization.value ?? Organization.create({
            id: patchedGroup.value.organizationId,
        })),
    });
});

defineExpose({
    shouldNavigateAway,
});

</script>
