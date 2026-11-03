import { ObjectData } from '@stamhoofd/common-encoding';
import { describe, expect, it } from 'vitest';

import { RichText } from './RichText.js';
import { Version } from './Version.js';

describe('RichText.json', () => {
    it('is empty for content stored before the field existed', () => {
        expect(
            new ObjectData(
                { html: '<p>Hallo</p>', text: 'Hallo' },
                { version: NextVersion.version - 1 },
            ).decode(RichText).json,
        ).toEqual({});
    });

    it('keeps the editor document through an encode and decode', () => {
        const json = {
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hallo' }] }],
        };
        const richText = RichText.create({ html: '<p>Hallo</p>', text: 'Hallo', json });

        const decoded = new ObjectData(richText.encode({ version: Version }), {
            version: Version,
        }).decode(RichText);
        expect(decoded.json).toEqual(json);
    });
});

describe('RichText.patch', () => {
    const json = { type: 'doc', content: [{ type: 'paragraph' }] };
    const richText = RichText.create({ html: '<p>Hallo</p>', text: 'Hallo', json });

    it('drops the json when only the html changes, because the editor would show the old text', () => {
        const patched = richText.patch(RichText.patch({ html: '<p>Dag</p>' }));
        expect(patched.html).toBe('<p>Dag</p>');
        expect(patched.json).toEqual({});
    });

    it('keeps the json when the html does not change, or changes together with the json', () => {
        expect(richText.patch(RichText.patch({ text: 'Dag' })).json).toEqual(json);

        const newJson = { type: 'doc', content: [] };
        const patched = richText.patch(RichText.patch({ html: '<p>Dag</p>', json: newJson }));
        expect(patched.json).toEqual(newJson);
    });

    it('drops the json of an earlier patch when a later patch only changes the html', () => {
        const merged = RichText.patch({ html: '<p>Dag</p>', json }).patch(
            RichText.patch({ html: '<p>Tot ziens</p>' }),
        );
        const patched = richText.patch(merged);
        expect(patched.html).toBe('<p>Tot ziens</p>');
        expect(patched.json).toEqual({});
    });
});
