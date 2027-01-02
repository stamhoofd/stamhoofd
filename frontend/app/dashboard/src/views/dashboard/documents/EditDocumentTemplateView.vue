<template>
    <SaveView :title="title" :loading="saving" :disabled="!isComplete" @save="save">
        <h1>
            {{ title }}
        </h1>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STInputBox v-if="isNew" error-fields="type" :error-box="errors.errorBox" :title="$t(`%Kz`)">
            <LoadingButton :loading="loadingHtml || loadingXml">
                <Dropdown v-model="editingType">
                    <option :value="null" disabled>
                        {{ $t('%1Fq') }}
                    </option>
                    <option v-for="_type in availableTypes" :key="_type.value ?? _type.definition.name" :value="_type.value">
                        {{ _type.definition.name }}
                    </option>
                </Dropdown>
            </LoadingButton>
        </STInputBox>

        <NumberInputBox v-model="year" :title="$t('%1Ic')" error-fields="year" :error-box="errors.errorBox" :validator="errors.validator" :min="0" :stepper="!hasGroups" :disabled="hasGroups" />
        <p v-if="hasGroups" class="style-description-small">
            {{ $t('%1Id') }}
        </p>
        <p v-else class="style-description-small">
            {{ $t('%1Ie') }}
        </p>

        <template v-if="(editingType || !isNew)">
            <STInputBox error-fields="name" :error-box="errors.errorBox" :title="$t(`%1Os`)">
                <input v-model="name" class="input" type="text" :placeholder="$t(`%L0`)">
            </STInputBox>

            <div v-for="category of fieldCategories.filter(c => c.filterRecords(patchedDocument).filter(record => isDocumentFieldEditable(record)).length > 0)" :key="category.id" class="container">
                <hr>
                <h2>{{ category.name }}</h2>
                <p v-if="category.description" class="style-description pre-wrap" v-text="category.description" />

                <template v-for="row of getRecordRows(category)" :key="row[0].id">
                    <div v-if="row.length > 1" class="split-inputs">
                        <RecordAnswerInput v-for="record of row" :key="record.id" :record="getEditorRecord(record)" :answers="recordAnswers" :validator="errors.validator" :mark-reviewed="true" @patch="patchAnswers" />
                    </div>
                    <FiscalOrganiserInput v-else-if="isFiscal && row[0].id === FiscalOrganiserField.CompanyName" :records="fiscalOrganiserRecords" :answers="recordAnswers" :validator="errors.validator" :company-number-locked="isCompanyNumberLocked" @patch="patchAnswers" />
                    <RecordAnswerInput v-else-if="!isFiscalOrganiserField(row[0])" :record="getEditorRecord(row[0])" :answers="recordAnswers" :validator="errors.validator" :mark-reviewed="true" @patch="patchAnswers" />
                </template>
            </div>

            <div v-for="category of documentFieldCategories" :key="category.id" class="container">
                <hr>
                <h2>{{ $t('%Kr') }} {{ category.name }}</h2>
                <p v-if="category.description" class="style-description pre-wrap" v-text="category.description" />

                <p class="info-box">
                    {{ $t('%4B') }}
                </p>

                <MultiSelectInput v-for="field of category.getAllRecords().filter(r => isDocumentFieldEditable(r))" :key="field.id" class="max" :title="field.name.toString()" :error-fields="field.id" :error-box="errors.errorBox" :model-value="getLinkedFields(field)" :choices="getLinkedFieldsChoices(field)" :placeholder="$t(`%L1`)" @update:model-value="setLinkedFields(field, $event)" />
            </div>

            <hr>
            <h2>{{ $t('%1EI') }}</h2>
            <p>{{ $t('%Ks') }}</p>

            <STList v-if="patchedDocument.privateSettings.groups.length">
                <STListItem v-for="group of patchedDocument.privateSettings.groups" :key="group.group.id" :selectable="false">
                    <h2 class="style-list-title">
                        {{ group.group.name }}
                    </h2>
                    <p class="style-description-small pre-wrap" v-text="group.group.description" />

                    <template #right>
                        <button class="button icon text trash" type="button" @click="removeGroup(group)" />
                    </template>
                </STListItem>
            </STList>
            <p>
                <button type="button" class="button text" @click="addGroup">
                    <span class="icon add" />
                    <span>{{ $t('%Kt') }}</span>
                </button>
            </p>

            <template v-if="patchedDocument.privateSettings.templateDefinition.allowChangingMaxAge">
                <hr>
                <h2>{{ $t('%Ku') }}</h2>

                <NumberInputBox v-model="maxAge" error-fields="maxAge" :error-box="errors.errorBox" :title="$t(`%L2`)" :required="false" suffix="jaar" :placeholder="$t(`%1FW`)" :validator="errors.validator" />
            </template>

            <template v-if="patchedDocument.privateSettings.templateDefinition.allowChangingMinPrice">
                <hr>
                <h2>{{ $t('%1JL') }}</h2>
                <Checkbox v-model="nonZeroPriceOnly">
                    {{ $t('%Kv') }}
                </Checkbox>
            </template>

            <template v-if="patchedDocument.privateSettings.templateDefinition.allowChangingMinPricePaid">
                <hr>
                <h2>{{ $t('%1OD') }}</h2>
                <Checkbox v-model="paidOnly">
                    {{ $t('%Kx') }}
                </Checkbox>
            </template>

            <template v-if="auth.hasPlatformFullAccess()">
                <hr>
                <h2>{{ $t('%HQ') }}</h2>

                <STList>
                    <CheckboxListItem v-model="useCustomHtml" :label="$t(`%L3`)" :description="$t(`%L4`)">
                        <div v-if="useCustomHtml" class="style-button-bar">
                            <button class="button text" type="button" @click="downloadHtml">
                                <span class="icon download" />
                                <span>
                                    {{ $t('%Ky') }}
                                </span>
                            </button>

                            <label class="button text">
                                <span class="icon sync" />
                                <span>
                                    {{ $t('%He') }}
                                </span>

                                <input type="file" multiple="true" style="display: none;" accept=".html, text/html" @change="(event) => changedFile(event as any)"></label>
                        </div>
                    </CheckboxListItem>
                </STList>
            </template>
        </template>
    </SaveView>
</template>

<script lang="ts" setup>
import { reportBrowserException, reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { AutoEncoderPatchType, Decoder, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder, PatchableArray, PatchMap } from '@stamhoofd/common-encoding';
import { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { ComponentWithProperties, NavigationController, useDismiss, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { useDocumentTemplatesObjectFetcher } from '@stamhoofd/components/fetchers/useDocumentTemplatesObjectFetcher.ts';
import { useAuth } from '@stamhoofd/components/hooks/useAuth.ts';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { useRequiredOrganization } from '@stamhoofd/components/hooks/useOrganization.ts';
import { usePatch } from '@stamhoofd/components/hooks/usePatch.ts';
import Checkbox from '@stamhoofd/components/inputs/Checkbox.vue';
import CheckboxListItem from '@stamhoofd/components/inputs/CheckboxListItem.vue';
import Dropdown from '@stamhoofd/components/inputs/Dropdown.vue';
import MultiSelectInput from '@stamhoofd/components/inputs/MultiSelectInput.vue';
import RecordAnswerInput from '@stamhoofd/components/inputs/RecordAnswerInput.vue';
import STInputBox from '@stamhoofd/components/inputs/STInputBox.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import LoadingButton from '@stamhoofd/components/navigation/LoadingButton.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';

import type { NavigationActions } from '@stamhoofd/components/types/NavigationActions.ts';
import { AppManager } from '@stamhoofd/frontend-platform/AppManager';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import type { DocumentTemplateGroup, PatchAnswers, RecordAnswer } from '@stamhoofd/structures';
import { CountFilteredRequest, DocumentPrivateSettings, DocumentSettings, DocumentStatus, DocumentTemplateDefinition, DocumentTemplatePrivate, FiscalOrganiser, FiscalOrganiserField, RecordAddressAnswer, RecordAnswerDecoder, RecordCategory, RecordCheckboxAnswer, RecordChoice, RecordChooseOneAnswer, RecordSettings, RecordTextAnswer, RecordType, TranslatedString, Version } from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { FiscalDocumentYearHelper, Formatter, StringCompare } from '@stamhoofd/utility';
import { computed, onMounted, ref, watch } from 'vue';

import NumberInputBox from '@stamhoofd/components/inputs/NumberInputBox.vue';

import { fiscal, fiscalRequiredContactFields, getFiscalDefinition } from './definitions/fiscal';
import { participation } from './definitions/participation';
import { useFeatureFlag } from '@stamhoofd/components/hooks/useFeatureFlag.ts';
import { getFiscalCompanyNumberRecord, getFiscalOrganiserFromCompany } from '@stamhoofd/components/companies/fiscalOrganiser.ts';
import FiscalOrganiserInput from './FiscalOrganiserInput.vue';

const props = withDefaults(defineProps<{
    isNew: boolean;
    document: DocumentTemplatePrivate;
    initialPatch?: AutoEncoderPatchType<DocumentTemplatePrivate> | null;
    callback?: ((template: DocumentTemplatePrivate) => void) | null;
}>(), {
    callback: null,
    initialPatch: null,
});

const errors = useErrors();
const { patch: patchDocument, patched: patchedDocument, addPatch, hasChanges } = usePatch(props.document);
if (props.initialPatch) {
    addPatch(props.initialPatch);
}
const saving = ref(false);
const loadingHtml = ref(false);
const loadingXml = ref(false);
const fieldCategories = computed(() => RecordCategory.flattenCategories(patchedDocument.value.privateSettings.templateDefinition.fieldCategories, patchedDocument.value));
const documentFieldCategories = computed(() => patchedDocument.value.privateSettings.templateDefinition.documentFieldCategories.filter(c => c.getAllRecords().filter(r => isDocumentFieldEditable(r)).length > 0));
const auth = useAuth();
const fiscalDocumentYearHelper = new FiscalDocumentYearHelper();
const recordAnswers = computed(() => {
    return patchedDocument.value.getRecordAnswers();
});
const getFeatureFlag = useFeatureFlag();

function calculateHasBeenExported() {
    const allowedIds = new Set<string>();
    for (const field of patchedDocument.value.privateSettings.templateDefinition.fieldCategories.flatMap(c => c.getAllRecords())) {
        allowedIds.add(field.id);
    }

    for (const field of patchedDocument.value.privateSettings.templateDefinition.exportFieldCategories.flatMap(c => c.getAllRecords())) {
        if (allowedIds.has(field.id)) {
            continue;
        }
        allowedIds.add(field.id);
        if (recordAnswers.value.has(field.id)) {
            console.log('Has been exported because of field', field);
            return true;
        }
    }
    return false;
}

const hasBeenExported = calculateHasBeenExported();

const isFiscal = computed(() => patchedDocument.value.privateSettings.templateDefinition.type === fiscal.type);

function isDocumentFieldEditable(field: RecordSettings) {
    if (isFiscal.value && field.id.startsWith('organization.')) {
        // The template is the only source of the organiser of its certificates
        return true;
    }

    if (hasBeenExported) {
        // When the document has been exported, prevent changing duplicate export fields and organization details
        for (const f of patchedDocument.value.privateSettings.templateDefinition.exportFieldCategories.flatMap(c => c.getAllRecords())) {
            if (f.id === field.id) {
                return true;
            }
        }
        if (field.id.startsWith('organization.')) {
            // Allow to override invoice settings
            return true;
        }
    }

    const supportedFields = getDefaultSupportedIds();
    return !supportedFields.includes(field.id);
}

const fiscalOrganiserFields: string[] = [FiscalOrganiserField.CompanyName, FiscalOrganiserField.DeFactoAssociation, FiscalOrganiserField.CompanyNumber, FiscalOrganiserField.CompanyAddress];

function isFiscalOrganiserField(field: RecordSettings) {
    return isFiscal.value && fiscalOrganiserFields.includes(field.id);
}

/**
 * Short fields that are shown next to each other when the screen is wide enough
 */
const fieldPairs: [string, string][] = [
    [FiscalOrganiserField.ContactFirstName, FiscalOrganiserField.ContactLastName],
    [FiscalOrganiserField.Email, FiscalOrganiserField.Phone],
];

function getRecordRows(category: RecordCategory): RecordSettings[][] {
    const rows: RecordSettings[][] = [];
    for (const record of category.filterRecords(patchedDocument.value).filter(r => isDocumentFieldEditable(r))) {
        const previous = rows.at(-1);
        if (previous?.length === 1 && !isFiscalOrganiserField(record) && fieldPairs.some(([first, second]) => previous[0].id === first && record.id === second)) {
            previous.push(record);
            continue;
        }
        rows.push([record]);
    }
    return rows;
}

const fiscalOrganiserRecords = computed(() => fieldCategories.value.flatMap(c => c.getAllRecords()).filter(r => isFiscalOrganiserField(r)).map(r => getEditorRecord(r)));

/**
 * The certificates that were issued already carry the company number, so the backend refuses to change it. It stays
 * editable, but it is not prefilled or validated here any longer.
 */
const isCompanyNumberLocked = computed(() => isFiscal.value && props.document.status === DocumentStatus.Published);

/**
 * The contact person and the company number (see FiscalOrganiser.isCompanyNumberRequired) do not make the
 * certificates incomplete, but the editor asks them as required
 */
function createEditorRecord(record: RecordSettings) {
    if (!isFiscal.value || record.required) {
        return record;
    }
    if (record.id === FiscalOrganiserField.CompanyNumber) {
        return getFiscalCompanyNumberRecord(record, year.value, FiscalOrganiser.isDeFactoAssociation(recordAnswers.value));
    }
    if (fiscalRequiredContactFields.includes(record.id)) {
        return record.patch({ required: true });
    }
    return record;
}

/**
 * RecordAnswerInput stores the record it gets on its answer, which renders the inputs again: a new record on every
 * render would be stored again, without end
 */
const editorRecords = new Map<string, RecordSettings>();

function getEditorRecord(record: RecordSettings) {
    const editorRecord = createEditorRecord(record);
    if (editorRecord === record) {
        return record;
    }
    const key = JSON.stringify(editorRecord.encode({ version: Version }));
    const existing = editorRecords.get(key);
    if (existing) {
        return existing;
    }
    editorRecords.set(key, editorRecord);
    return editorRecord;
}

const requestOwner = useRequestOwner();
const organization = useRequiredOrganization();
const present = usePresent();
const dismiss = useDismiss();
const context = useContext();
const useCustomHtml = computed({
    get: () => !!patchedDocument.value.privateSettings.customHtml,
    set: (customHtml) => {
        addPatch({
            privateSettings: DocumentPrivateSettings.patch({
                customHtml,
            }),
        });

        if (!customHtml) {
            // Force update of html etc
            editingType.value = patchedDocument.value?.privateSettings?.templateDefinition?.type ?? null;
        }
    },
});

onMounted(() => {
    // temporary!
    if (!props.isNew && !AppManager.shared.isNative && !useCustomHtml.value) {
        // Force update of html etc
        editingType.value = patchedDocument.value?.privateSettings?.templateDefinition?.type ?? null;
    } else if (!props.isNew) {
        // The layout stays as it is, but the editor can only store the answers that this definition asks for
        updateFiscalDefinition();
    }
});

function patchAnswers(patch: PatchAnswers | Map<string, RecordAnswer>) {
    const fieldAnswers = patch instanceof PatchMap ? patch : new PatchMap([...patch]);

    addPatch({
        settings: DocumentSettings.patch({
            fieldAnswers,
        }),
    });
}

const isComplete = computed(() => !!patchedDocument.value.html && (!!patchedDocument.value.privateSettings.templateDefinition.xmlExport || !patchedDocument.value.privateSettings.templateDefinition.xmlExportDescription));

const editingType = computed({
    get: () => patchedDocument.value?.privateSettings?.templateDefinition?.type ?? null,
    set: (value: string | null) => {
        if (value) {
            const definition = availableTypes.value.find(t => t.value === value)?.definition;
            if (definition) {
                addPatch({
                    privateSettings: DocumentPrivateSettings.patch({
                        templateDefinition: definition,
                    }),
                    settings: DocumentSettings.patch({
                        name: patchedDocument.value.settings.name || definition.name,
                        maxAge: patchedDocument.value.settings.maxAge !== null && definition.allowChangingMaxAge ? patchedDocument.value.settings.maxAge : definition.defaultMaxAge,
                        maxAgeSevereDisability: definition.defaultMaxAgeSevereDisability ?? null,
                        minPrice: patchedDocument.value.settings.minPrice !== null && definition.allowChangingMinPrice ? patchedDocument.value.settings.minPrice : definition.defaultMinPrice,
                        minPricePaid: patchedDocument.value.settings.minPricePaid !== null && definition.allowChangingMinPricePaid ? patchedDocument.value.settings.minPricePaid : definition.defaultMinPricePaid,
                    }),
                });
                autoLink();
                loadHtml(value).catch((e) => {
                    console.error(e);

                    new Toast($t('%a7J'), 'error red').setHide(null).show();
                });

                if (definition.xmlExportDescription) {
                    loadXML(value).catch((e) => {
                        console.error(e);

                        new Toast($t('%a7J'), 'error red').setHide(null).show();
                    });
                }
            }
        }
    },
});

const hasGroups = computed(() => (patchedDocument.value?.privateSettings?.groups?.length ?? 0) > 0);

const year = computed({
    get: () => patchedDocument.value?.year,
    set: (value: number) => {
        addPatch({
            year: value,
        });
    },
});

const fetcher = useDocumentTemplatesObjectFetcher();
const yearsWithFiscalDocumentsCache = ref(new Set<number>());

async function doesYearAlreadyHaveFiscalDocument(year: number) {
    if (yearsWithFiscalDocumentsCache.value.has(year)) {
        return true;
    }

    const count = await fetcher.fetchCount(
        new CountFilteredRequest({
            filter: {
                $and: [
                    { year },
                    { type: fiscal.type },
                    { id: {
                        $not: patchedDocument.value.id,
                    },
                    },
                ],
            },
        }),
    );

    if (count > 0) {
        yearsWithFiscalDocumentsCache.value.add(year);
        return true;
    }

    return false;
}

function validateYearSync(value: number = year.value): SimpleError | null {
    const isFiscal = editingType.value === fiscal.type;

    if (isFiscal) {
        if (getFeatureFlag('fiscal-document-always')) return null;

        if (value === fiscalDocumentYearHelper.year && !fiscalDocumentYearHelper.canCreateFiscalDocumentForCurrentYear) {
            return new SimpleError({
                code: 'invalid_year',
                field: 'year',
                message: $t('%1If'),
            });
        }

        if (value > fiscalDocumentYearHelper.year) {
            return new SimpleError({
                code: 'invalid_year',
                field: 'year',
                message: $t('%1Ig'),
            });
        }

        /**
         * Throw an error if the fiscal year (= year after calendar year) is over for the calendar year.
         * Example 1:
         * current year = 2025
         * value = 2024
         * fiscal year = 2025 -> no error (because fiscal year is not over)
         *
         * Example 2:
         * current year = 2025
         * value = 2023
         * fiscal year = 2024 -> error (because fiscal year is over)
         */
        const fiscalYear = value + 1;
        if (fiscalYear < fiscalDocumentYearHelper.year) {
            return new SimpleError({
                code: 'invalid_year',
                field: 'year',
                message: $t('%1Ih'),
            });
        }
    }

    return null;
}

async function validateYearAsync(value: number = year.value): Promise<SimpleError | null> {
    // first check synchronous error
    const error = validateYearSync(value);
    if (error) {
        return error;
    }

    const isFiscal = editingType.value === fiscal.type;

    if (isFiscal) {
        if (await doesYearAlreadyHaveFiscalDocument(value)) {
            return new SimpleError({
                code: 'double_fiscal_document',
                field: 'year',
                message: $t('%1Ii'),
            });
        }
    }

    return null;
}

watch(() => [year.value, editingType.value] as [number, string | null], async ([value]) => {
    const yearError = await validateYearAsync(value);
    if (yearError) {
        errors.errorBox = new ErrorBox(yearError);
    } else {
        errors.errorBox = null;
    }
});

// The questions of a fiscal template depend on its year, see getFiscalDefinition
watch(() => fiscalDocumentYearHelper.isXmlExportSupported(year.value), updateFiscalDefinition);

function updateFiscalDefinition() {
    if (!isFiscal.value) {
        return;
    }
    const definition = getFiscalDefinition(year.value).clone();
    definition.xmlExport = patchedDocument.value.privateSettings.templateDefinition.xmlExport;
    addPatch({
        privateSettings: DocumentPrivateSettings.patch({
            templateDefinition: definition,
        }),
    });
    autoLink();
}

const maxAge = computed({
    get: () => patchedDocument.value.settings.maxAge,
    set: (age: number | null) => {
        addPatch({
            settings: DocumentSettings.patch({
                maxAge: age,
            }),
        });
    },
});

const minPrice = computed({
    get: () => patchedDocument.value.settings.minPrice,
    set: (minPrice: number | null) => {
        addPatch({
            settings: DocumentSettings.patch({
                minPrice,
            }),
        });
    },
});

const minPricePaid = computed({
    get: () => patchedDocument.value.settings.minPricePaid,
    set: (minPricePaid: number | null) => {
        addPatch({
            settings: DocumentSettings.patch({
                minPricePaid,
            }),
        });
    },
});

const nonZeroPriceOnly = computed({
    get: () => minPrice.value === 1_00,
    set: (paidOnly: boolean) => {
        minPrice.value = paidOnly ? 1_00 : 0;
    },
});

const paidOnly = computed({
    get: () => minPricePaid.value === 1_00,
    set: (paidOnly: boolean) => {
        minPricePaid.value = paidOnly ? 1_00 : 0;
    },
});

function setLinkedFields(linkedField: RecordSettings, recordIds: string[]) {
    const linkedFields = new PatchMap<string, string[]>(patchedDocument.value.settings.linkedFields);
    if (recordIds) {
        linkedFields.set(linkedField.id, recordIds);
    } else {
        linkedFields.delete(linkedField.id);
    }

    addPatch({
        settings: DocumentSettings.patch({
            linkedFields,
        }),
    });
}

function getLinkedFieldsChoices(field: RecordSettings) {
    const categories = recordCategoriesFor(field);
    const choices: { value: string; label: string; categories?: string[] }[] = [];

    // Default values

    // Registration
    if (field.type === RecordType.Price) {
        choices.push({
            value: 'registration.price',
            label: $t('%a69'),
            categories: [$t('%lc')],
        });
        choices.push({
            value: 'registration.pricePaid',
            label: $t('%Ml'),
            categories: [$t('%lc')],
        });
    }

    // todo: filter by type
    if (field.type === RecordType.Text) {
        choices.push({
            value: 'member.firstName',
            label: $t('%1MT'),
            categories: [$t('%1PM')],
        });
        choices.push({
            value: 'member.lastName',
            label: $t('%1MU'),
            categories: [$t('%1PM')],
        });
        choices.push({
            value: 'member.nationalRegisterNumber',
            label: $t('%wK'),
            categories: [$t('%1PM')],
        });
    }
    if (field.type === RecordType.Address) {
        choices.push({
            value: 'member.address',
            label: $t('%Cn'),
            categories: [$t('%1PM')],
        });
    }
    if (field.type === RecordType.Date) {
        choices.push({
            value: 'member.birthDay',
            label: $t('%17w'),
            categories: [$t('%1PM')],
        });
    }

    if (field.type === RecordType.Email) {
        choices.push({
            value: 'member.email',
            label: $t('%1FK'),
            categories: [$t('%1PM')],
        });
    }

    // Parents
    if (field.type === RecordType.Text) {
        choices.push({
            value: 'parents[0].firstName',
            label: $t('%1MT'),
            categories: [$t('%qf')],
        });
        choices.push({
            value: 'parents[0].lastName',
            label: $t('%1MU'),
            categories: [$t('%qf')],
        });
        choices.push({
            value: 'parents[0].nationalRegisterNumber',
            label: $t('%wK'),
            categories: [$t('%qf')],
        });
    }
    if (field.type === RecordType.Address) {
        choices.push({
            value: 'parents[0].address',
            label: $t('%Cn'),
            categories: [$t('%qf')],
        });
    }
    if (field.type === RecordType.Email) {
        choices.push({
            value: 'parents[0].email',
            label: $t('%1FK'),
            categories: [$t('%qf')],
        });
    }

    if (field.type === RecordType.Text) {
        choices.push({
            value: 'parents[1].firstName',
            label: $t('%1MT'),
            categories: [$t('%qg')],
        });
        choices.push({
            value: 'parents[1].lastName',
            label: $t('%1MU'),
            categories: [$t('%qg')],
        });
        choices.push({
            value: 'parents[1].nationalRegisterNumber',
            label: $t('%wK'),
            categories: [$t('%qg')],
        });
    }

    if (field.type === RecordType.Address) {
        choices.push({
            value: 'parents[1].address',
            label: $t('%Cn'),
            categories: [$t('%qg')],
        });
    }

    if (field.type === RecordType.Email) {
        choices.push({
            value: 'parents[1].email',
            label: $t('%1FK'),
            categories: [$t('%qg')],
        });
    }

    for (const category of categories) {
        for (const record of category.records) {
            if (record.type === field.type) {
                choices.push({
                    value: record.id,
                    label: record.name.toString(),
                    categories: [category.name.toString()],
                });
            }
        }

        for (const childCat of category.childCategories) {
            for (const record of childCat.records) {
                if (record.type === field.type) {
                    choices.push({
                        value: record.id,
                        label: record.name.toString(),
                        categories: [category.name.toString(), childCat.name.toString()],
                    });
                }
            }
        }
    }
    return choices;
}

function getDefaultSupportedIds() {
    return [
        'organization.name',
        'organization.companyAddress',
        'organization.companyName',
        'organization.companyNumber',
        'organization.address',
        'registration.price',
        'registration.pricePaid',
        'member.firstName',
        'member.lastName',
        'member.address',
        'member.email',
        'member.birthDay',
        'member.nationalRegisterNumber',
        'debtor.firstName',
        'debtor.lastName',
        'debtor.address',
        'debtor.email',
        'debtor.nationalRegisterNumber',
        'parents[0].firstName',
        'parents[0].lastName',
        'parents[0].address',
        'parents[0].email',
        'parents[0].nationalRegisterNumber',
        'parents[1].firstName',
        'parents[1].lastName',
        'parents[1].address',
        'parents[1].email',
        'parents[1].nationalRegisterNumber',
    ];
}

/** Returns configured link targets for a field ID, falling back to that same ID. */
function getAutoLinkingSuggestions(id: string) {
    // Force a mapping of certain fields to multiple or other fields
    const map = new Map<string, string[]>();
    return map.get(id) ?? [id];
}

/**
 * Fields the organization can edit are only prefilled while they are empty, so the editor never overwrites an answer.
 * The organiser is a copy of one company, so it is only prefilled as a whole.
 */
function shouldPrefill(field: RecordSettings, linkedInside: Set<string>, prefillOrganiser: boolean) {
    if (isFiscalOrganiserField(field)) {
        return prefillOrganiser;
    }
    if (!isDocumentFieldEditable(field)) {
        return true;
    }
    if (linkedInside.has(field.id)) {
        return true;
    }
    const existing = recordAnswers.value.get(field.id);
    if (!existing) {
        return true;
    }
    // An empty organiser field is prefilled again, an answer that is filled in is never overwritten
    return isFiscal.value && field.id.startsWith('organization.') && existing.isEmpty;
}

function getLinkedFields(linkedField: RecordSettings) {
    return patchedDocument.value.settings.linkedFields.get(linkedField.id) ?? [];
}

function autoLink() {
    const linkedInside: Set<string> = new Set();
    const globalData = getDefaultGlobalData();
    const allowedIds = new Set<string>();
    const organiser = FiscalOrganiser.getOrganiser(recordAnswers.value);
    // Other types of documents share the company number field, so it can already be filled in for a new template
    const prefillOrganiser = !isCompanyNumberLocked.value && !organiser.name && !organiser.address;

    for (const field of patchedDocument.value.privateSettings.templateDefinition.fieldCategories.flatMap(c => c.getAllRecords())) {
        allowedIds.add(field.id);
        if (!shouldPrefill(field, linkedInside, prefillOrganiser)) {
            continue;
        }
        const d = globalData.get(field.id);
        if (d && d instanceof RecordAnswerDecoder.getClassForType(field.type)) {
            // add answer
            d.settings = field;
            linkedInside.add(field.id);

            patchAnswers(new PatchMap([[field.id, d]]));
        }
    }

    for (const field of patchedDocument.value.privateSettings.templateDefinition.exportFieldCategories.flatMap(c => c.getAllRecords())) {
        allowedIds.add(field.id);
        if (!shouldPrefill(field, linkedInside, prefillOrganiser)) {
            continue;
        }
        const d = globalData.get(field.id);
        if (d && d instanceof RecordAnswerDecoder.getClassForType(field.type)) {
            // add answer
            d.settings = field;
            linkedInside.add(field.id);

            patchAnswers(new PatchMap([[field.id, d]]));
        }
    }

    const supportedFields = getDefaultSupportedIds();

    for (const category of patchedDocument.value.privateSettings.templateDefinition.documentFieldCategories) {
        for (const field of category.getAllRecords()) {
            // Check supported
            if (supportedFields.includes(field.id)) {
                continue;
            }

            const existing = getLinkedFields(field);
            if (existing.length && !linkedInside.has(field.id)) {
                // Already linked
                continue;
            }
            const choices = getLinkedFieldsChoices(field);

            for (const choice of choices) {
                // Return the first record which category name and record name all contain each word of the field label
                const haystack = (choice.categories ?? []).join(' ') + ' ' + choice.label;
                const split = (category.name.trim() + ' ' + field.name.trim()).split(' ');
                if (split.length === 0) {
                    continue;
                }
                let found = true;
                for (const part of split) {
                    if (!StringCompare.contains(haystack, part)) {
                        found = false;
                        break;
                    }
                }
                if (found) {
                    setLinkedFields(field, [...getLinkedFields(field), choice.value]);
                    linkedInside.add(field.id);
                }
            }
            const suggestions = getAutoLinkingSuggestions(field.id);

            for (const id of suggestions) {
                for (const choice of choices) {
                    if (choice.value === id) {
                        setLinkedFields(field, [...getLinkedFields(field), choice.value]);
                        linkedInside.add(field.id);
                        break;
                    }
                }
            }
        }
    }

    // Delete all answers that are not supported any longer
    for (const [key, answer] of recordAnswers.value.entries()) {
        if (!allowedIds.has(key) || !allowedIds.has(answer.settings.id)) {
            const newAnswers = new PatchMap() as PatchAnswers;
            newAnswers.set(key, null);
            patchAnswers(newAnswers);
            console.warn('Removed unsupported answer for key', key, answer.settings.id);
        }
    }
}

const title = props.isNew ? $t('%a1M') : $t('%a4H');

const name = computed({
    get: () => patchedDocument.value.settings.name,
    set: (name: string) => {
        addPatch({
            settings: DocumentSettings.patch({
                name,
            }),
        });
    },
});

/** Default global answers keyed by linked-field ID; callers replace their placeholder settings. */
function getDefaultGlobalData(): Map<string, RecordAnswer> {
    const company = organization.value.meta.companies[0];
    const organiser = company ? getFiscalOrganiserFromCompany(company) : null;
    const b = new Map<string, RecordAnswer>([
        ['organization.name', RecordTextAnswer.create({
            settings: RecordSettings.create({}), // settings will be overwritten
            value: organization.value.name,
        })],
        ['organization.companyName', RecordTextAnswer.create({
            settings: RecordSettings.create({}),
            value: organiser?.name || organization.value.name,
        })],
        [FiscalOrganiserField.DeFactoAssociation, RecordCheckboxAnswer.create({
            settings: RecordSettings.create({}), // settings will be overwritten
            selected: organiser?.isDeFactoAssociation ?? false,
        })],
        ['organization.companyNumber', RecordTextAnswer.create({
            settings: RecordSettings.create({}), // settings will be overwritten
            value: organiser?.companyNumber ?? '',
        })],
        ['organization.address', RecordAddressAnswer.create({
            settings: RecordSettings.create({}), // settings will be overwritten
            address: organization.value.address,
        })],
        ['organization.companyAddress', RecordAddressAnswer.create({
            settings: RecordSettings.create({}), // settings will be overwritten
            address: organiser ? organiser.address : organization.value.address,
        })],
    ]);

    if (STAMHOOFD.translationNamespace === 'keeo') {
        b.set('certification.type', RecordChooseOneAnswer.create({
            settings: RecordSettings.create({}), // settings will be overwritten
            selectedChoice: RecordChoice.create({
                id: 'authorities',
                name: TranslatedString.create($t('%xg')),
                description: TranslatedString.create($t('%xh')),
            }),
        }));
    }

    return b;
}

async function loadHtml(type: string) {
    loadingHtml.value = true;

    console.log('loadHtml', type);
    // eslint-disable-next-line no-unsanitized/method -- Vite resolves only the bundled document templates in this directory.
    const imported = ((await import(`./templates/${type}.html?raw`)).default);
    if (typeof imported !== 'string') {
        throw new Error('Imported attest html is not a string');
    }
    addPatch({
        html: imported,
    });
    loadingHtml.value = false;
}

async function loadXML(type: string) {
    loadingXml.value = true;
    // eslint-disable-next-line no-unsanitized/method -- Vite resolves only the bundled document templates in this directory.
    const imported = ((await import(`./templates/${type}.xml?raw`)).default);
    if (typeof imported !== 'string') {
        throw new Error('Imported attest xml is not a string');
    }

    addPatch({
        privateSettings: DocumentPrivateSettings.patch({
            templateDefinition: DocumentTemplateDefinition.patch({
                xmlExport: imported,
            }),
        }),
    });

    loadingXml.value = false;
}

const isBelgium = computed(() => organization.value.address.country === Country.Belgium);

const availableTypes = computed(() => {
    if (isBelgium.value) {
        return [
            {
                value: fiscal.type,
                definition: getFiscalDefinition(year.value),
            },
            {
                value: participation.type,
                definition: participation,
            },
        ];
    }
    return [
        {
            value: participation.type,
            definition: participation,
        },
    ];
});

function recordCategoriesFor(field: RecordSettings) {
    const type = field.type;
    return RecordCategory.filterRecordsWith(organization.value.meta.recordsConfiguration.recordCategories, record => record.type === type);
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

async function addGroup() {
    const patchableArray = new PatchableArray() as PatchableArrayAutoEncoder<DocumentTemplateGroup>;

    await present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(() => import('./ChooseDocumentTemplateGroup.vue'), {
                    year: year.value,
                    documentType: editingType.value,
                    addGroup: async (group: DocumentTemplateGroup, actions: NavigationActions) => {
                        patchableArray.addPut(group);

                        addPatch({
                            privateSettings: DocumentPrivateSettings.patch({
                                groups: patchableArray,
                            }),
                        });

                        await actions.dismiss({ force: true }).catch(reportCaughtException('browser.dashboard.edit_document_template_view'));
                    },
                }),
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

function removeGroup(group: DocumentTemplateGroup) {
    const patchableArray = new PatchableArray() as PatchableArrayAutoEncoder<DocumentTemplateGroup>;
    patchableArray.addDelete(group.id);

    addPatch({
        privateSettings: DocumentPrivateSettings.patch({
            groups: patchableArray,
        }),
    });
}

async function validate() {
    const errors = new SimpleErrors();

    const yearError = await validateYearAsync();
    if (yearError) {
        errors.addError(yearError);
    }

    if (isFiscal.value) {
        try {
            FiscalOrganiser.validateAddress(patchedDocument.value.settings.fieldAnswers);
        } catch (e) {
            errors.addError(e as SimpleError);
        }
        if (!isCompanyNumberLocked.value) {
            try {
                FiscalOrganiser.validateCompanyNumber(patchedDocument.value.settings.fieldAnswers, year.value);
            } catch (e) {
                errors.addError(e as SimpleError);
            }
        }
    }

    if (patchedDocument.value.settings.name.length === 0) {
        errors.addError(new SimpleError({
            code: 'invalid_field',
            field: 'name',
            message: $t('%a2A'),
        }));
    }

    errors.throwIfNotEmpty();
}

async function save() {
    if (saving.value) {
        return;
    }

    saving.value = true;
    errors.errorBox = null;

    try {
        await validate();

        if (!await errors.validator.validate()) {
            saving.value = false;
            return;
        }

        const patch: PatchableArrayAutoEncoder<DocumentTemplatePrivate> = new PatchableArray() as PatchableArrayAutoEncoder<DocumentTemplatePrivate>;

        if (props.isNew) {
            patch.addPut(patchedDocument.value);
        } else {
            patchDocument.value.id = patchedDocument.value.id;
            patch.addPatch(patchDocument.value);
        }

        const response = await context.value.authenticatedServer.request({
            method: 'PATCH',
            path: '/organization/document-templates',
            body: patch,
            decoder: new ArrayDecoder(DocumentTemplatePrivate as Decoder<DocumentTemplatePrivate>),
            shouldRetry: false,
            timeout: 5 * 60 * 1000,
            owner: requestOwner,
        });
        const updatedDocument = response.data[0];
        if (updatedDocument) {
            patchDocument.value = DocumentTemplatePrivate.patch({});
            props.document.set(updatedDocument);
        }

        // TODO: open document
        dismiss({ force: true }).catch(reportCaughtException('browser.navigation.dismiss'));
        if (props.callback) {
            props.callback(props.document);
        }
    } catch (e) {
        reportBrowserException('browser.dashboard.edit_document_template_view', e);
        console.error(e);
        errors.errorBox = new ErrorBox(e);
    }

    saving.value = false;
}

defineExpose({
    shouldNavigateAway,
});

async function downloadHtml() {
    const blob = new Blob([patchedDocument.value.html], { type: 'text/html' });
    await AppManager.shared.downloadFile(blob, Formatter.fileSlug(editingType.value ?? 'unknown') + '.html');
}

async function changedFile(event: InputEvent & { target: HTMLInputElement & { files: FileList } }) {
    if (!event.target.files || event.target.files.length === 0) {
        return;
    }

    if (event.target.files.length > 1) {
        const error = $t('%a0y');
        Toast.error(error).setHide(20 * 1000).show();
        return;
    }

    for (const file of event.target.files as FileList) {
        if (file.size > 1 * 1024 * 1024) {
            const error = $t('%a5F');
            Toast.error(error).setHide(20 * 1000).show();
            continue;
        }

        const htmlContents = await file.text();
        addPatch({
            html: htmlContents,
        });

        Toast.success($t('%a6Q')).setHide(10 * 1000).show();
    }

    // Clear selection
    (event.target as any).value = null;
}
</script>
