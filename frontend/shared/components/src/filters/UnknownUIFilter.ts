import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import type { StamhoofdFilter } from '@stamhoofd/structures';

import type { UIFilterBuilder } from './UIFilter';
import { UIFilter } from './UIFilter';
import type { UnknownUIFilterData } from './UnknownUIFilterData';

export class UnknownUIFilter extends UIFilter<UnknownFilterBuilder> implements UnknownUIFilterData {
    value: UnknownUIFilterData['value'];

    constructor(data: Partial<UnknownUIFilter>, options: { isInverted?: boolean } = {}) {
        super(data, options);
        Object.assign(this, data);
    }

    doBuild(): StamhoofdFilter {
        return this.value;
    }

    flatten() {
        return super.flatten();
    }

    getComponent(): ComponentWithProperties {
        return AsyncComponent(() => import('./UnknownUIFilterView.vue'), {
            filter: this,
        });
    }

    get styledDescription() {
        return [
            {
                text: $t('%bu'),
                style: '',
            },
        ];
    }
}

export class UnknownFilterBuilder implements UIFilterBuilder<UnknownUIFilter> {
    readonly icon = 'warning';

    get name() {
        return $t('%bu');
    }

    fromFilter(filter: StamhoofdFilter): UIFilter | null {
        return new UnknownUIFilter({
            builder: this,
            value: filter,
        });
    }

    create(options: { isInverted?: boolean } = {}): UnknownUIFilter {
        return new UnknownUIFilter({
            builder: this,
            value: {},
        }, options);
    }
}
