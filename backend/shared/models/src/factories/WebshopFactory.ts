import { Factory } from '@stamhoofd/node-database';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import type { Product, WebshopPrivateMetaData } from '@stamhoofd/structures';
import { TranslatedString, WebshopMetaData } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { Webshop } from '../models/index.js';
import { OrganizationFactory } from './OrganizationFactory.js';

class Options {
    organizationId?: string;
    name?: string;
    meta?: WebshopMetaData | AutoEncoderPatchType<WebshopMetaData>;
    privateMeta?: WebshopPrivateMetaData | AutoEncoderPatchType<WebshopPrivateMetaData>;
    products?: Product[];
}

export class WebshopFactory extends Factory<Options, Webshop> {
    async create(): Promise<Webshop> {
        const organizationId =
            this.options.organizationId ?? (await new OrganizationFactory({}).create()).id;

        const webshop = new Webshop();
        webshop.organizationId = organizationId;
        webshop.meta = WebshopMetaData.create({
            name: TranslatedString.create(
                this.options?.name ??
                    'Webshop ' + (new Date().getTime() + Math.floor(Math.random() * 999999)),
            ),
        });
        webshop.uri = Formatter.slug(this.randomString(20));

        if (this.options.meta) {
            webshop.meta.patchOrPut(this.options.meta);
        }

        if (this.options.privateMeta) {
            webshop.privateMeta.patchOrPut(this.options.privateMeta);
        }

        if (this.options.products) {
            webshop.products = this.options.products;
        }

        await webshop.save();
        return webshop;
    }
}
