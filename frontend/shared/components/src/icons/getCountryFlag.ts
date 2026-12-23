import afghanistan from '@stamhoofd/assets/images/flags/af.svg';
import austria from '@stamhoofd/assets/images/flags/at.svg';
import belgium from '@stamhoofd/assets/images/flags/be.svg';
import switzerland from '@stamhoofd/assets/images/flags/ch.svg';
import czechRepublic from '@stamhoofd/assets/images/flags/cz.svg';
import germany from '@stamhoofd/assets/images/flags/de.svg';
import france from '@stamhoofd/assets/images/flags/fr.svg';
import unitedKingdom from '@stamhoofd/assets/images/flags/gb.svg';
import luxembourg from '@stamhoofd/assets/images/flags/lu.svg';
import netherlands from '@stamhoofd/assets/images/flags/nl.svg';
import portugal from '@stamhoofd/assets/images/flags/pt.svg';
import sweden from '@stamhoofd/assets/images/flags/se.svg';
import unitedStates from '@stamhoofd/assets/images/flags/us.svg';
import type { CountryCode } from '@stamhoofd/types/Country';
import { Country } from '@stamhoofd/types/Country';

const flags: Record<CountryCode, string> = {
    [Country.Belgium]: belgium,
    [Country.Netherlands]: netherlands,
    [Country.Luxembourg]: luxembourg,
    [Country.France]: france,
    [Country.Germany]: germany,
    [Country.Sweden]: sweden,
    [Country.UnitedKingdom]: unitedKingdom,
    [Country.Switzerland]: switzerland,
    [Country.Afghanistan]: afghanistan,
    [Country.CzechRepublic]: czechRepublic,
    [Country.UnitedStates]: unitedStates,
    [Country.Austria]: austria,
    [Country.Portugal]: portugal,
};

/** URL of the flag. Undefined for `Country.Other`. */
export function getCountryFlag(country: Country): string | undefined {
    return country === Country.Other ? undefined : flags[country];
}
