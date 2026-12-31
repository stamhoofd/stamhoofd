<template>
    <SaveView :title="$t('%ZvS')" :loading="saving" :disabled="!sheet" :action="{ type: 'action', text: $t('%ZwT') }" @save="save">
        <h1>{{ $t('%ZvS') }}</h1>
        <p>{{ $t('%Zup') }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STList class="illustration-list">
            <STListItem :selectable="true" class="left-center" element-name="label">
                <input type="file" style="display: none;" accept=".xlsx, .xls, .csv, application/vnd.ms-excel, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" @change="changedFile">
                <template #left>
                    <img src="@stamhoofd/assets/images/illustrations/box-upload.svg">
                </template>

                <h2 class="style-title-list">
                    {{ fileName || $t('%ZuJ') }}
                </h2>
                <p class="style-description">
                    {{ sheet ? $t('%Zwb', { count: rowCount }) : $t('Excel- of CSV-bestand') }}
                </p>

                <template #right>
                    <span class="icon upload gray" />
                </template>
            </STListItem>
        </STList>

        <template v-if="sheet">
            <hr>
            <h2>{{ $t('%Zv9') }}</h2>
            <p>{{ $t('%ZuC') }}</p>

            <STList>
                <STListItem v-for="field of fields" :key="field.id">
                    <h3 class="style-title-list">
                        {{ field.name }}
                    </h3>
                    <p class="style-description-small">
                        {{ field.description }}
                    </p>

                    <template #right>
                        <STDropdown v-model="mapping[field.id]" size="small" :label="field.name">
                            <option value="">
                                {{ $t('%Zwk') }}
                            </option>
                            <option v-for="column of columns" :key="column.key" :value="column.key">
                                {{ column.name }}
                            </option>
                        </STDropdown>
                    </template>
                </STListItem>
            </STList>

            <template v-if="importErrors.length">
                <hr>
                <h2>{{ $t('%Zu0') }}</h2>
                <p v-if="importErrors.length > maxVisibleErrors">
                    {{ $t('Je ziet de eerste {visible} van {total} fouten.', { visible: Formatter.integer(maxVisibleErrors), total: Formatter.integer(importErrors.length) }) }}
                </p>
                <table class="data-table">
                    <thead>
                        <tr>
                            <th>{{ $t('%18i') }}</th>
                            <th>{{ $t('%18j') }}</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr v-for="(error, index) of importErrors.slice(0, maxVisibleErrors)" :key="index">
                            <td>{{ error.message }}</td>
                            <td class="nowrap">
                                {{ error.cellPath }}
                            </td>
                        </tr>
                    </tbody>
                </table>
            </template>
        </template>
    </SaveView>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { SimpleError } from '@stamhoofd/common-errors';
import { usePop } from '@stamhoofd/browser-navigation';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { useDiscountCodesObjectFetcher } from '@stamhoofd/components/fetchers/useDiscountCodesObjectFetcher.ts';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import STDropdown from '@stamhoofd/ui/inputs/STDropdown.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { fetchAll } from '@stamhoofd/components/tables/classes/ObjectFetcher.ts';
import { useNavigationActions } from '@stamhoofd/components/types/NavigationActions.ts';
import type { PrivateDiscountCode, PrivateWebshop } from '@stamhoofd/structures';
import { CountFilteredRequest, DiscountCode, LimitedFilteredRequest, SeatCategoryReference, SortItemDirection, WebshopTicketType } from '@stamhoofd/structures';
import { DataValidator, Formatter } from '@stamhoofd/utility';
import { computed, ref } from 'vue';
import XLSX from 'xlsx';
import { ImportError } from '../../../../../classes/import/ImportError';
import type { ParsedDiscountCodeRow } from './createImportPatch';
import { createImportPatch, ImportProgress } from './createImportPatch';
import { saveDiscountCodes } from './saveDiscountCodes';

type MappingField = 'code' | 'email' | 'description' | 'maximumUsage' | 'unlockedProducts' | 'unlockedSeats';

type ImportColumn = {
    key: string;
    index: number;
    name: string;
};

const props = defineProps<{
    webshop: PrivateWebshop;
    afterImport: (discountCodes: PrivateDiscountCode[]) => void;
}>();

const isTickets = props.webshop.meta.ticketType === WebshopTicketType.Tickets;

const seatCategories = props.webshop.meta.seatingPlans.flatMap(plan => plan.categories.filter(category => category.adminOnly).map(category => ({
    name: category.name,
    reference: SeatCategoryReference.create({ seatingPlanId: plan.id, categoryId: category.id }),
})));

const fields: { id: MappingField; name: string; description: string }[] = [
    {
        id: 'email',
        name: $t('%1FK'),
        description: $t('%ZwW'),
    },
    {
        id: 'code',
        name: $t('%1MX'),
        description: $t('%ZwF'),
    },
    {
        id: 'description',
        name: $t('%6o'),
        description: $t('%ZxZ'),
    },
    {
        id: 'maximumUsage',
        name: $t('%Zwq'),
        description: $t('%Zvd'),
    },
    ...(props.webshop.products.some(p => p.hidden)
        ? [{
                id: 'unlockedProducts' as const,
                name: isTickets ? $t('Verborgen tickets') : $t('Verborgen artikels'),
                description: isTickets ? $t('De namen van de tickets die zichtbaar worden met de code, gescheiden door een puntkomma.') : $t('De namen van de artikels die zichtbaar worden met de code, gescheiden door een puntkomma.'),
            }]
        : []),
    ...(seatCategories.length > 0
        ? [{
                id: 'unlockedSeats' as const,
                name: $t('Voorbehouden zetels'),
                description: $t('De namen van de zetelcategorieën die bestelbaar worden met de code, gescheiden door een puntkomma.'),
            }]
        : []),
];

const errors = useErrors();
const context = useContext();
const navigationActions = useNavigationActions();
const objectFetcher = useDiscountCodesObjectFetcher(props.webshop.id);
const pop = usePop();
const saving = ref(false);
const fileName = ref<string | null>(null);
const sheet = ref<XLSX.WorkSheet | null>(null);
const columns = ref<ImportColumn[]>([]);
const importErrors = ref<ImportError[]>([]);
// Thousands of rows would freeze the page
const maxVisibleErrors = 100;
const progress = new ImportProgress();
let fileKey = '';
const mapping = ref<Record<MappingField, string>>({
    code: '',
    email: '',
    description: '',
    maximumUsage: '',
    unlockedProducts: '',
    unlockedSeats: '',
});

const rowCount = computed(() => {
    const range = sheet.value ? getRange(sheet.value) : null;
    return range ? Math.max(0, range.e.r - range.s.r) : 0;
});

function changedFile(event: Event) {
    const input = event.target as HTMLInputElement;
    const newFile = input.files?.[0];
    input.value = '';

    // While saving, the progress still belongs to the current file
    if (!newFile || saving.value) {
        return;
    }

    const unreadableError = new SimpleError({
        code: 'invalid_file',
        message: 'Could not read the file',
        human: $t('%ZwG'),
    });

    const reader = new FileReader();
    reader.onerror = () => {
        errors.errorBox = new ErrorBox(unreadableError);
    };
    reader.onload = (e) => {
        try {
            const result = e.target?.result;
            if (!result) {
                throw new Error('Missing file contents');
            }

            const workbook = XLSX.read(new Uint8Array(result as ArrayBuffer), { type: 'array', raw: true });
            const firstSheetName = workbook.SheetNames[0];
            if (!firstSheetName) {
                throw new Error('No sheets found');
            }

            const nextSheet = workbook.Sheets[firstSheetName];
            if (!nextSheet || !nextSheet['!ref']) {
                throw new Error('Empty sheet');
            }

            const newFileKey = [newFile.name, newFile.size, newFile.lastModified].join('/');
            if (newFileKey !== fileKey) {
                // Choosing the same file again is another way to try again
                progress.clear();
                fileKey = newFileKey;
            }

            sheet.value = nextSheet;
            fileName.value = newFile.name;
            columns.value = readColumns(nextSheet);
            mapping.value = inferMapping(columns.value);
            importErrors.value = [];
            errors.errorBox = null;
        } catch (e) {
            console.error(e);
            sheet.value = null;
            columns.value = [];
            fileName.value = null;
            errors.errorBox = new ErrorBox(unreadableError);
        }
    };

    reader.readAsArrayBuffer(newFile);
}

function getRange(currentSheet: XLSX.WorkSheet): XLSX.Range | null {
    if (!currentSheet['!ref']) {
        return null;
    }
    return XLSX.utils.decode_range(currentSheet['!ref']);
}

function getCellString(currentSheet: XLSX.WorkSheet, row: number, column: number | null): string {
    if (column === null) {
        return '';
    }

    const cell = currentSheet[XLSX.utils.encode_cell({ r: row, c: column })] as XLSX.CellObject | undefined;
    if (!cell) {
        return '';
    }

    return (cell.w ?? cell.v ?? '').toString().trim();
}

function getMappedColumn(field: MappingField): number | null {
    const key = mapping.value[field];
    if (!key) {
        return null;
    }

    const column = columns.value.find(c => c.key === key);
    return column?.index ?? null;
}

function readColumns(currentSheet: XLSX.WorkSheet): ImportColumn[] {
    const range = getRange(currentSheet);
    if (!range) {
        return [];
    }

    const result: ImportColumn[] = [];
    for (let colNum = range.s.c; colNum <= range.e.c; colNum++) {
        const name = getCellString(currentSheet, range.s.r, colNum) || XLSX.utils.encode_col(colNum);
        result.push({
            key: String(colNum),
            index: colNum,
            name,
        });
    }

    return result;
}

function normalizeColumnName(name: string) {
    return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function findColumn(columns: ImportColumn[], aliases: string[]) {
    const normalizedAliases = aliases.map(normalizeColumnName);
    return columns.find((column) => {
        const normalized = normalizeColumnName(column.name);
        return normalizedAliases.some(alias => normalized === alias || normalized.includes(alias));
    })?.key ?? '';
}

function inferMapping(columns: ImportColumn[]): Record<MappingField, string> {
    const next: Record<MappingField, string> = {
        email: findColumn(columns, ['email', 'e-mail', 'mail', 'e-mailadres']),
        code: findColumn(columns, ['code', 'kortingscode', 'discount code', 'coupon']),
        description: findColumn(columns, ['omschrijving', 'beschrijving', 'description']),
        maximumUsage: findColumn(columns, ['maximum', 'maximum gebruik', 'max gebruik', 'maximaal aantal']),
        unlockedProducts: fields.some(f => f.id === 'unlockedProducts') ? findColumn(columns, ['verborgen artikels', 'verborgen tickets']) : '',
        unlockedSeats: fields.some(f => f.id === 'unlockedSeats') ? findColumn(columns, ['voorbehouden zetels', 'verborgen zetels', 'zetelcategorieën', 'zetelcategorie']) : '',
    };

    // A column can only feed one field
    const used = new Set<string>();
    for (const field of fields) {
        const key = next[field.id];
        if (!key) {
            continue;
        }
        if (used.has(key)) {
            next[field.id] = '';
        } else {
            used.add(key);
        }
    }

    return next;
}

function cleanCode(code: string): string {
    return Formatter.slug(code).toUpperCase();
}

function parseMaximumUsage(value: string, row: number, column: number, rowErrors: ImportError[]): number | null {
    if (!value) {
        return null;
    }

    const parsed = Number(value.replace(',', '.'));
    if (!Number.isInteger(parsed) || parsed < 1) {
        rowErrors.push(new ImportError(row, column, $t('%Zw3')));
        return null;
    }

    return parsed;
}

/**
 * Splits names that are separated by semicolons, because a name can contain a comma. Several items can have the same name.
 */
function parseNames<T extends { name: string }>(value: string, items: T[], getNotFoundMessage: (name: string) => string, row: number, column: number, rowErrors: ImportError[]): T[] {
    const found = new Set<T>();
    for (const name of value.split(/[;\n]/).map(n => n.trim()).filter(n => n.length > 0)) {
        const matches = items.filter(item => item.name.trim().toLowerCase() === name.toLowerCase());
        if (matches.length === 0) {
            rowErrors.push(new ImportError(row, column, getNotFoundMessage(name)));
        }
        for (const match of matches) {
            found.add(match);
        }
    }
    return [...found];
}

function parseRows(): { rows: ParsedDiscountCodeRow[]; importErrors: ImportError[] } {
    const currentSheet = sheet.value;
    const range = currentSheet ? getRange(currentSheet) : null;
    if (!currentSheet || !range) {
        return { rows: [], importErrors: [] };
    }

    const mappedColumns = {
        code: getMappedColumn('code'),
        email: getMappedColumn('email'),
        description: getMappedColumn('description'),
        maximumUsage: getMappedColumn('maximumUsage'),
        unlockedProducts: getMappedColumn('unlockedProducts'),
        unlockedSeats: getMappedColumn('unlockedSeats'),
    };
    const selectedColumns = Object.values(mappedColumns).filter(column => column !== null);
    const nextErrors: ImportError[] = [];
    const rows: ParsedDiscountCodeRow[] = [];
    const seenEmails = new Set<string>();
    const seenCodes = new Set<string>();

    if (selectedColumns.length === 0) {
        throw new SimpleError({
            code: 'required_field',
            message: 'No columns selected',
            human: $t('%Zvv'),
        });
    }

    for (let row = range.s.r + 1; row <= range.e.r; row++) {
        const rawValues = selectedColumns.map(column => getCellString(currentSheet, row, column));
        if (rawValues.every(value => value.length === 0)) {
            continue;
        }

        const rawCode = getCellString(currentSheet, row, mappedColumns.code);
        const rawEmail = getCellString(currentSheet, row, mappedColumns.email).toLowerCase();
        const description = mappedColumns.description === null ? undefined : getCellString(currentSheet, row, mappedColumns.description);
        const maximumUsage = mappedColumns.maximumUsage === null
            ? undefined
            : parseMaximumUsage(
                    getCellString(currentSheet, row, mappedColumns.maximumUsage),
                    row,
                    mappedColumns.maximumUsage,
                    nextErrors,
                );

        const unlockedProductIds = mappedColumns.unlockedProducts === null
            ? undefined
            : parseNames(
                    getCellString(currentSheet, row, mappedColumns.unlockedProducts),
                    props.webshop.products,
                    name => isTickets ? $t('Er bestaat geen ticket met de naam {name}', { name }) : $t('Er bestaat geen artikel met de naam {name}', { name }),
                    row,
                    mappedColumns.unlockedProducts,
                    nextErrors,
                ).map(product => product.id);

        const unlockedSeatCategories = mappedColumns.unlockedSeats === null
            ? undefined
            : parseNames(
                    getCellString(currentSheet, row, mappedColumns.unlockedSeats),
                    seatCategories,
                    name => $t('Er bestaat geen voorbehouden zetelcategorie met de naam {name}', { name }),
                    row,
                    mappedColumns.unlockedSeats,
                    nextErrors,
                ).map(category => category.reference);

        const email = rawEmail.length > 0 ? rawEmail : null;
        if (email && !DataValidator.isEmailValid(email)) {
            nextErrors.push(new ImportError(row, mappedColumns.email ?? range.s.c, $t('%Zxe')));
        }

        if (email && seenEmails.has(email)) {
            nextErrors.push(new ImportError(row, mappedColumns.email ?? range.s.c, $t('%ZuX')));
        }
        if (email) {
            seenEmails.add(email);
        }

        // Nothing is left of a code with only symbols, e.g. '-' for no code
        const code = cleanCode(rawCode) || null;
        if (code && seenCodes.has(code)) {
            nextErrors.push(new ImportError(row, mappedColumns.code ?? range.s.c, $t('%Zx0')));
        }
        if (code) {
            seenCodes.add(code);
        }

        rows.push({
            row,
            code,
            email,
            description,
            maximumUsage,
            unlockedProductIds,
            unlockedSeatCategories,
        });
    }

    if (rows.length === 0) {
        throw new SimpleError({
            code: 'empty_import',
            message: 'No rows to import',
            human: $t('%ZuT'),
        });
    }

    return {
        rows,
        importErrors: nextErrors,
    };
}

async function fetchExistingCodes(field: 'code' | 'email', values: string[]) {
    const result = new Map<string, PrivateDiscountCode>();
    const chunkSize = 100;
    const parallelRequests = 4;

    const fetchChunk = async (start: number) => await fetchAll(new LimitedFilteredRequest({
        filter: {
            [field]: {
                $in: values.slice(start, start + chunkSize),
            },
        },
        limit: chunkSize,
        sort: [{ key: 'id', order: SortItemDirection.ASC }],
    }), objectFetcher);

    for (let start = 0; start < values.length; start += chunkSize * parallelRequests) {
        const starts = Array.from({ length: parallelRequests }, (_, i) => start + i * chunkSize).filter(s => s < values.length);
        for (const discountCode of (await Promise.all(starts.map(fetchChunk))).flat()) {
            // The database matches case-insensitively, the file values are normalized
            const value = discountCode[field]?.toLowerCase();
            if (value && !result.has(value)) {
                result.set(value, discountCode);
            }
        }
    }

    return result;
}

async function save() {
    if (saving.value) {
        return;
    }

    saving.value = true;
    importErrors.value = [];
    errors.errorBox = null;

    try {
        const parsed = parseRows();
        if (parsed.importErrors.length > 0) {
            importErrors.value = parsed.importErrors;
            return;
        }

        const rows = parsed.rows;
        const emails = rows.flatMap(row => row.email ? [row.email] : []);
        // Trying again after a part was saved finds those codes again
        const codes = [...rows.flatMap(row => row.code ? [row.code] : []), ...progress.codes];
        // Searching thousands of codes takes a while: not needed for the first import
        const count = await objectFetcher.fetchCount(new CountFilteredRequest({}));
        const hasCodes = count > 0;
        const existingByEmail = await fetchExistingCodes('email', hasCodes ? emails : []);
        const existingByCode = await fetchExistingCodes('code', hasCodes ? codes : []);
        const { patch, createdRows } = createImportPatch({ rows, existingByCode, existingByEmail, progress });

        // The codes are saved in parts: don't start when they don't all fit
        if (count + patch.getPuts().length > DiscountCode.maxPerWebshop) {
            throw new SimpleError({
                code: 'too_many_discount_codes',
                message: 'Too many discount codes',
                human: $t('%1e4', { max: Formatter.integer(DiscountCode.maxPerWebshop) }),
            });
        }

        await saveDiscountCodes({
            context: context.value,
            webshopId: props.webshop.id,
            patch,
            owner: navigationActions,
            afterSave: (discountCodes) => {
                for (const { code } of discountCodes) {
                    const row = createdRows.get(code);
                    if (row !== undefined) {
                        progress.createdCodes.set(row, code);
                    }
                }
                props.afterImport(discountCodes);
            },
        });
        new Toast(emails.length > 0 ? $t('%Zwt') : $t('%ZuK'), 'success green').show();
        pop({ force: true })?.catch(reportCaughtException('browser.navigation.pop'));
    } catch (e) {
        console.error(e);
        errors.errorBox = new ErrorBox(e);
    } finally {
        saving.value = false;
    }
}
</script>
