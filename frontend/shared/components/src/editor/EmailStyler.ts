/** Inline styles, because email clients ignore most style sheets. The same look as .info-table in email.mixin.scss. */
function styleInfoTable(table: Element) {
    const border = '1px solid #dcdcdc';
    const gray = 'color: #5e5e5e; font-size: 14px;';
    table.setAttribute('style', `margin: 14px 0; padding: 4px 16px; border: ${border}; border-radius: 9px; border-collapse: separate; box-sizing: border-box; line-height: 1.4;`);

    const rows = [...table.querySelectorAll('tr')];
    for (const row of rows) {
        const line = row === rows[rows.length - 1] ? '' : ` border-bottom: ${border};`;
        for (const cell of row.querySelectorAll('td')) {
            const isLabel = cell.classList.contains('info-label');
            cell.setAttribute('style', (isLabel ? `width: 76px; padding: 11px 14px 11px 0; ${gray}` : 'padding: 11px 0;') + ' vertical-align: top;' + line);
        }
    }
    for (const value of table.querySelectorAll('.info-value')) {
        value.setAttribute('style', 'white-space: pre-line;');
    }
    for (const description of table.querySelectorAll('.info-description')) {
        description.setAttribute('style', gray);
    }
}

export class EmailStyler {
    /** Formats TipTap-generated editor HTML, not arbitrary input HTML. */
    static async format(html: string, subject: string): Promise<{ text: string; html: string }> {
        const imported = ((await import(/* webpackChunkName: "email-css" */ './email.url.scss?inline')).default);

        // Force replacement value
        const primaryColor = '{{primaryColor}}';
        const primaryColorContrast = '{{primaryColorContrast}}';
        const scss = imported.replaceAll('#0053ff', primaryColor) as string;

        let styles = scss;
        const hrCSS = 'height: 2px;background: #e7e7e7; border-radius: 1px; padding: 0; margin: 20px 0; outline: none; border: 0;';
        styles += ' hr {' + hrCSS + '}';

        const buttonCSS = 'margin: 0; text-decoration: none; font-size: 16px; font-weight: bold; color: ' + primaryColorContrast + '; padding: 0 27px; line-height: 42px; background: ' + primaryColor + '; text-align: center; border-radius: 7px; touch-action: manipulation; display: inline-block; transition: 0.2s transform, 0.2s opacity;';
        styles += ' .button.primary { ' + buttonCSS + ' } .button.primary:active { transform: scale(0.95, 0.95); } ';

        const inlineLinkCSS = 'margin: 0; text-decoration: underline; font-size: inherit; font-weight: inherit; color: inherit; touch-action: manipulation;';
        styles += ' .inline-link, .inline-link:link, .inline-link:visited, .inline-link:active, .inline-link:hover { ' + inlineLinkCSS + ' } .inline-link:active { opacity: 0.5; } ';

        const descriptionCSS = 'color: #5e5e5e;';
        styles += ' .description { ' + descriptionCSS + ' } ';

        // Transform HTML into text + do replacements
        const element = document.createElement('div.email-style-apply-here');
        // eslint-disable-next-line no-unsanitized/property -- Both callers pass editor.getHTML(); custom replacement nodes use escaped application-generated markup.
        element.innerHTML = html;

        const elements = element.querySelectorAll('span[data-type="smartVariable"]');
        for (const el of elements) {
            el.parentElement!.replaceChild(document.createTextNode('{{' + el.getAttribute('data-id') + '}}'), el);
        }

        const blockSmartVariables = element.querySelectorAll('div[data-type="smartVariableBlock"]');
        for (const el of blockSmartVariables) {
            (el as HTMLElement).innerText = '{{' + el.getAttribute('data-id') + '}}';
        }

        const buttonElements = element.querySelectorAll('span.button');
        for (const el of buttonElements) {
            const button = document.createElement('a');
            button.innerText = (el as HTMLElement).innerText;
            button.className = el.className;
            button.setAttribute('href', el.getAttribute('href') ?? '');
            button.setAttribute('target', el.getAttribute('target') ?? '');
            el.parentElement!.replaceChild(button, el);
        }

        const inlineButtons = element.querySelectorAll('span[data-type="smartButtonInline"]');
        for (const el of inlineButtons) {
            const button = document.createElement('a');
            // eslint-disable-next-line no-unsanitized/property -- Copies children from the same schema-generated editor DOM.
            button.innerHTML = (el as HTMLElement).innerHTML;
            button.className = 'inline-link';
            button.setAttribute('href', el.getAttribute('href') ?? '');
            button.setAttribute('target', el.getAttribute('target') ?? '');
            el.parentElement!.replaceChild(button, el);
        }

        // add force add padding and margin inline
        const blocks = element.querySelectorAll('h1,h2,h3,h4');
        for (const el of blocks) {
            (el as any).setAttribute('style', 'margin: 0; padding: 0;');
        }

        const ps = element.querySelectorAll('p');
        for (const el of ps) {
            (el as any).setAttribute('style', 'margin: 0; padding: 0; line-height: 1.4;');
        }

        // Force HR
        const hrElements = element.querySelectorAll('hr');
        for (const el of hrElements) {
            (el as any).setAttribute('style', hrCSS); // style.cssText doesn't work reliably (skips some properties)
        }

        // Force HR
        const inlineLinkElements = element.querySelectorAll('.inline-link');
        for (const el of inlineLinkElements) {
            (el as any).setAttribute('style', inlineLinkCSS); // style.cssText doesn't work reliably (skips some properties)
        }

        // Replace all buttons with tables
        const buttons = element.querySelectorAll('.button.primary');
        for (const el of buttons) {
            const isFullWidth = el.classList.contains('full-width');
            (el as any).setAttribute('style', isFullWidth ? buttonCSS + ' display: block;' : buttonCSS); // style.cssText doesn't work reliably (skips some properties)

            // Old e-mail client fix for buttons
            // eslint-disable-next-line no-unsanitized/method -- Wraps existing schema-generated button markup in a fixed email-layout table.
            el.insertAdjacentHTML('beforebegin', `<table width="100%" cellspacing="0" cellpadding="0" style="margin: 5px 0;">
<tr>
    <td>
        <table${isFullWidth ? ' width="100%"' : ''} cellspacing="0" cellpadding="0">
            <tr>
                <td style="border-radius: 7px;" bgcolor="${primaryColor}">
                ${el.outerHTML}
                </td>
            </tr>
        </table>
    </td>
</tr>
</table>`);
            el.parentElement!.removeChild(el);
        }

        for (const el of element.querySelectorAll('.info-table')) {
            styleInfoTable(el);
        }

        // Force button
        const buttonDescriptionElements = element.querySelectorAll('.description');
        for (const el of buttonDescriptionElements) {
            (el as any).setAttribute('style', descriptionCSS); // style.cssText doesn't work reliably (skips some properties)
        }

        // add empty paragraph <br>'s
        const emptyP = element.querySelectorAll('p:empty');
        for (const el of emptyP) {
            el.appendChild(document.createElement('br'));
        }

        const escapeSubject = document.createElement('div');
        escapeSubject.innerText = subject;

        html = `<!DOCTYPE html>
<html>

<head>
<meta charset="utf-8" />
<meta http-equiv="X-UA-Compatible" content="IE=edge" />
<meta name="viewport" content="width=device-width,initial-scale=1.0" />
<title>${escapeSubject.innerHTML}</title>
<style type="text/css">${styles}</style>
</head>

<body>
${element.innerHTML}
</body>

</html>`;

        // include the href of anchor elements in the text
        for (const anchorElement of element.getElementsByTagName('a')) {
            const href = anchorElement.getAttribute('href');
            if (href) {
                anchorElement.innerText = `${anchorElement.innerText} (${href})`;
            }
        }

        for (const el of element.querySelectorAll('.info-table .info-label')) {
            el.insertAdjacentText('beforeend', ': ');
        }

        // Add newlines to block elements
        const blockElements = element.querySelectorAll('p, h1, h2, h3, h4, hr, table, .info-value, .info-description');
        for (const el of blockElements) {
            el.insertAdjacentText('afterend', '\n');
        }

        let text = element.innerText.trim();
        text = text.replace(/\n[^\S\n]+/g, '\n'); // Remove spaces after newlines
        text = text.replace(/\n{3,}/g, '\n\n'); // Remove more than 2 newlines and replace it with just 2

        return {
            html,
            text,
        };
    }
}
