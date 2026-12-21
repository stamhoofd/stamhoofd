import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import type { StamhoofdFilter, WrapperFilter } from '@stamhoofd/structures';

import { Formatter } from '@stamhoofd/utility';
import { NumberFilterFormat } from './NumberFilterFormat';

import type { UIFilterBuilder, UIFilterSheetHandlers } from './UIFilter';
import { UIFilter, unwrapFilterForBuilder } from './UIFilter';

export class SimpleNumberUIFilter extends UIFilter<SimpleNumberFilterBuilder> {
    value = 0;

    constructor(data: Partial<SimpleNumberUIFilter>, options: { isInverted?: boolean } = {}) {
        super(data, options);
        Object.assign(this, data);
    }

    doBuild(): StamhoofdFilter {
        return this.value;
    }

    getSheetComponent(handlers: UIFilterSheetHandlers): ComponentWithProperties {
        return AsyncComponent(() => import('./NumberUIFilterSheetView.vue'), {
            filter: this,
            ...handlers,
        });
    }

    get styledDescription() {
        return [
            {
                text: this.builder.name,
                style: '',
            },
            {
                text: ' ' + $t('%1G1') + ' ',
                style: 'gray',
            }, {
                text: this.valueToText,
                style: '',
            },
        ];
    }

    private get valueToText() {
        switch (this.builder.type) {
            case NumberFilterFormat.Number: return this.value.toFixed(this.builder.floatingPoint ? 2 : 0);
            case NumberFilterFormat.Currency: return Formatter.price(this.value);
            case NumberFilterFormat.TimeMinutes: {
                const dateZero = new Date(0);
                dateZero.setMinutes(this.value);
                return Formatter.time(dateZero, 'utc');
            };
        }
    }
}

/**
 * A filter on one value, such as the activities that are open for an age. The wrapper decides what the value means, so
 * the filter has no operators to choose from and its pill reads “Leeftijd is 12”.
 */
export class SimpleNumberFilterBuilder implements UIFilterBuilder<SimpleNumberUIFilter> {
    name = '';
    wrapper: WrapperFilter;
    icon?: string;
    description?: string;

    floatingPoint = false;
    type = NumberFilterFormat.Number;
    defaultValue = 0;

    constructor(data: { name: string; description?: string; icon?: string; type?: NumberFilterFormat; wrapper: WrapperFilter; defaultValue?: number }) {
        if (data.defaultValue !== undefined) {
            this.defaultValue = data.defaultValue;
        }
        this.name = data.name;
        this.description = data.description;
        this.wrapper = data.wrapper;
        this.icon = data.icon;
        if (data.type !== undefined) {
            this.type = data.type;
        }
    }

    fromFilter(filter: StamhoofdFilter): UIFilter | null {
        const { markerValue: unwrapped, isInverted } = unwrapFilterForBuilder(this, filter);
        if (unwrapped === null || unwrapped === undefined) {
            return null;
        }

        if (typeof unwrapped === 'number' && !isInverted) {
            return new SimpleNumberUIFilter({
                builder: this,
                value: unwrapped,
            }, { isInverted });
        }

        return null;
    }

    create(options: { isInverted?: boolean } = {}): SimpleNumberUIFilter {
        return new SimpleNumberUIFilter({
            builder: this,
            value: this.defaultValue,
        }, options);
    }
}
