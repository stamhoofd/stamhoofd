import type { Column } from '#tables/classes/Column';
import type { IconVariant } from '@stamhoofd/ui/typography/IconVariant';
import { Formatter } from '@stamhoofd/utility';

export interface ListRowFact {
    /** Only for a value that says too little on its own. */
    label?: string;
    value: string;
    /** For a value that needs attention. */
    icon?: string;
    iconVariant?: IconVariant;
}

export interface ListRowPill {
    label: string;
    icon: string;
    /** What the icon adds to the label, such as delivery to a date. Also in the tooltip. */
    iconLabel?: string;
    /** Omit for neutral information. */
    variant?: IconVariant;
    /** A background in the color of the variant, for a status people look for. */
    filled?: boolean;
}

/** Props of a large STThumbnail. */
export interface ListRowThumbnail {
    src?: string;
    fit?: 'contain';
    initials?: string;
    color?: string | null;
    /** When there is no image or initials. */
    icon: string;
    iconSize?: 'large';
    variant?: 'gray' | 'white' | 'error';
    /** For a person. */
    radius?: 'circle';
    /** Number in the corner, such as the quantity of an item. */
    count?: number;
    /** What the picture says if no text of the row says it, such as the payment method of a logo. */
    label?: string;
}

/** What a table shows at the fixed places of a list row, next to the title and the thumbnail. Empty values are left out. */
export interface ListRowContent {
    /** Directly after the title: a number or an amount. */
    suffix?: string;
    /** Small icons directly after the title. */
    titleIcons?: { icon: string; label: string }[];
    /** The most important ones on one line, in this order. */
    facts?: (string | ListRowFact)[];
    /** Sentences or lists that each start on their own line, such as the articles of an order. */
    details?: { label: string; icon?: string }[];
    /** At the end of the title line. */
    value?: string;
    /** Quiet text at the end of the title line, such as a date. */
    note?: string;
    /** Only what deviates or needs action, not the normal status. */
    pills?: (ListRowPill | undefined)[];
}

/** Which value of a table goes where in its list view. TableListRow does the layout. */
export interface ListRow<Row> {
    /** Who or what the row is about. Also the accessible name of the row. */
    getTitle: (row: Row) => string;
    /** Fields that can be the title themselves. A row leaves them out if they repeat it. */
    titleFields?: string[];
    /** For a title that is a code. */
    monospace?: boolean;
    thumbnail?: {
        /** The field that turns the thumbnail on or off. Without it, the thumbnail always shows. */
        field?: string;
        /** The shape while a row loads, if most rows have it. */
        radius?: 'circle';
        get: (row: Row) => ListRowThumbnail;
    };
    /** Most rows have several lines below the title, so the ones that are not loaded yet get more room. */
    hasSeveralLines?: boolean;
    /** The fields that show until the user changes them. */
    isDefaultField: (column: Column<Row, any>) => boolean;
    getContent: (row: Row, fields: ListRowFields<Row>) => ListRowContent;
}

/** The fields the user chose. The ones that a table gives no place of their own end up together on one line. */
export class ListRowFields<Row> {
    private readonly placed = new Set<string>();

    constructor(private readonly row: Row, private readonly columns: readonly Column<Row, any>[]) {}

    /** Whether the user chose this field. The table then shows it itself. */
    has(id: string): boolean {
        this.placed.add(id);
        return this.columns.some(column => column.id === id);
    }

    /** The formatted value, or an empty string if the field is off or has no value. */
    text(id: string): string {
        this.placed.add(id);
        const column = this.columns.find(column => column.id === id);
        return column ? this.read(column) : '';
    }

    /** The value itself, for a table that shows it in another way than its column. */
    value<Value>(id: string): Value | undefined {
        this.placed.add(id);
        return this.columns.find(column => column.id === id)?.getListField(this.row)?.value as Value | undefined;
    }

    /** The fields of a table with a varying number of them, such as one per option menu. */
    startingWith(prefix: string): ListRowFact[] {
        return this.columns.filter(column => column.id.startsWith(prefix)).map((column) => {
            this.placed.add(column.id);
            return { label: column.name, value: this.read(column) };
        });
    }

    /** Leaves out the fields that only repeat the title. */
    skip(ids: string[], title: string) {
        for (const column of this.columns) {
            if (ids.includes(column.id) && this.read(column) === title) {
                this.placed.add(column.id);
            }
        }
    }

    /** The fields that did not get a place with one of the methods above. */
    rest(): ListRowFact[] {
        return this.columns.filter(column => !this.placed.has(column.id)).map(column => ({ label: column.name, value: this.read(column) }));
    }

    private read(column: Column<Row, any>): string {
        const field = column.getListField(this.row);
        return field?.value instanceof Date ? Formatter.dateShort(field.value) : field?.label ?? '';
    }
}
