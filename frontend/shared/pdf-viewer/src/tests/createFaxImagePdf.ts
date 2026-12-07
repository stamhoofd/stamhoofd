/**
 * Builds a pdf of one page that is covered by a black image in CCITT fax encoding: the encoding of
 * the qr code on a judicial record extract, which pdf.js decodes with a wasm file it fetches while
 * rendering.
 */
export function createFaxImagePdf(): Uint8Array {
    const content = 'q 200 0 0 200 0 0 cm /Im1 Do Q';

    // 8 by 8 black pixels in group 4: one row of a black run of 8, seven rows equal to the row above
    // them, and the end of the block
    const image = '26A2FFFE002002>';

    const objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /XObject << /Im1 5 0 R >> >> /Contents 4 0 R >>',
        `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
        `<< /Type /XObject /Subtype /Image /Width 8 /Height 8 /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter [/ASCIIHexDecode /CCITTFaxDecode] /DecodeParms [null << /K -1 /Columns 8 /Rows 8 >>] /Length ${image.length} >>\nstream\n${image}\nendstream`,
    ];

    let pdf = '%PDF-1.4\n';
    const offsets: number[] = [];

    for (const [index, object] of objects.entries()) {
        offsets.push(pdf.length);
        pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    }

    const startxref = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    pdf += offsets.map(offset => `${offset.toString().padStart(10, '0')} 00000 n \n`).join('');
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${startxref}\n%%EOF\n`;

    return Uint8Array.from(pdf, character => character.charCodeAt(0));
}
