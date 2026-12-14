import { promises as fs } from 'fs';
import { createLocaleResolver } from './resolve.js';

const validLocales = {
    ['BE']: ['nl', 'fr', 'en'],
    ['NL']: ['nl'],
};
const namespaces = ['stamhoofd', 'digit', 'keeo', 'jamboree'];
const resolveLocale = createLocaleResolver();

for (const namespace of namespaces) {
    await fs.mkdir('./dist/locales/' + namespace, { recursive: true });
}

for (const country of Object.keys(validLocales)) {
    for (const language of validLocales[country]) {
        const locale = language + '-' + country;
        for (const namespace of namespaces) {
            const data = JSON.stringify(await resolveLocale(country, language, namespace));
            const file = './dist/locales/' + namespace + '/' + locale + '.json';
            try {
                const existingData = await fs.readFile(file, { encoding: 'utf8' });
                if (existingData === data) continue;
                console.log(namespace + '/' + locale + ' has changed');
            } catch (e) {
                if (e.code !== 'ENOENT') throw e;
            }
            await fs.writeFile(file, data);
        }
    }
}
