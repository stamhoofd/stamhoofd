import { Factory } from '@stamhoofd/node-database';
import { MemberResponsibility } from '@stamhoofd/structures';

import { Platform } from '../models/Platform.js';

class Options {
    name?: string;
    organizationBased?: boolean;
    judicialRecordMinimumAge?: number | null;
}

export class PlatformResponsibilityFactory extends Factory<Options, MemberResponsibility> {
    async create(): Promise<MemberResponsibility> {
        const responsibility = MemberResponsibility.create({
            name:
                this.options.name ??
                'Responsibility ' + (new Date().getTime() + Math.floor(Math.random() * 999999)),
            organizationBased: this.options.organizationBased ?? true,
            judicialRecordMinimumAge: this.options.judicialRecordMinimumAge ?? null,
        });

        // Add to platform
        const platform = await Platform.getForEditing();
        platform.config.responsibilities.push(responsibility);
        await platform.save();

        return responsibility;
    }
}
