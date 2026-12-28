#!/usr/bin/env node
// Shows why the Android or iOS tests failed, so nobody needs to start a phone to see it: the screen at that moment with the
// positions of the keyboard, the field and the button, a video, and the screenshots that changed. Writes in $RUNNER_TEMP:
//   - phone-tests-report.html: everything in one page
//   - phone-tests-comment.md: the same for a pull request, with the images in the private Spaces bucket of the traces
//   - phone-tests-summary.md: only the texts, because GitHub removes the access key from every link in a summary
// The links for Slack go to traces/<run>/<attempt>/phone-links.txt in the bucket.
//
//   report-phone-tests.mjs <folder with a folder for every artifact of the jobs>
//
// Env: AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, SPACES_CI_BUCKET, SPACES_CI_REGION, RUN_URL
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const artifacts = path.resolve(process.argv[2]);
const repository = path.resolve(import.meta.dirname, '../..');
const screenshots = 'tests/playwright/src/tests/screenshots';
const temp = process.env.RUNNER_TEMP;
const output = path.join(temp, 'phone-tests');
const prefix = `traces/${process.env.GITHUB_RUN_ID}/${process.env.GITHUB_RUN_ATTEMPT}`;
const endpoint = `https://${process.env.SPACES_CI_REGION}.digitaloceanspaces.com`;
const contentTypes = { '.png': 'image/png', '.mp4': 'video/mp4', '.html': 'text/html; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };
const colors = { keyboard: '#e02020', field: '#0a8a3a', button: '#c800c8' };

function aws(args) {
    return execFileSync('aws', ['s3', ...args, '--endpoint-url', endpoint], { encoding: 'utf8' }).trim();
}

/** Returns a link that works for 7 days, or null for a pull request from a fork: that has no access to the bucket. */
function upload(file, name) {
    if (!process.env.AWS_ACCESS_KEY_ID) {
        return null;
    }
    try {
        const url = `s3://${process.env.SPACES_CI_BUCKET}/${prefix}/${name}`;
        aws(['cp', file, url, '--content-type', contentTypes[path.extname(file)], '--only-show-errors']);
        return aws(['presign', url, '--expires-in', '604800']);
    } catch (error) {
        console.error(error);
        return null;
    }
}

async function find(folder, name) {
    const files = await readdir(folder, { recursive: true });
    return files.filter(file => path.basename(file) === name).map(file => path.join(folder, file)).sort();
}

const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

async function drawPositions(file, { pixelRatio, keyboardTop, elements }) {
    const image = sharp(file);
    const { width, height } = await image.metadata();
    const line = Math.round(width / 150);
    const fontSize = Math.round(width / 28);
    const getLabelWidth = name => fontSize * (name.length * 0.62 + 0.6);
    // The name lies on a background, above the line or box
    const draw = (name, color, { left, top, right, bottom }, labelLeft = right - getLabelWidth(name)) => {
        const labelWidth = getLabelWidth(name);
        return `
            <path d="M${left} ${top}H${right}V${bottom}H${left}Z" fill="none" stroke="${color}" stroke-width="${line}"/>
            <rect x="${labelLeft}" y="${top - fontSize * 1.3}" width="${labelWidth}" height="${fontSize * 1.3}" fill="${color}"/>
            <text x="${labelLeft + fontSize * 0.3}" y="${top - fontSize * 0.35}" font-family="sans-serif" font-size="${fontSize}" fill="white">${escape(name)}</text>`;
    };
    const boxes = elements.map(({ name, left, top, right, bottom }) =>
        draw(name, colors[name] ?? '#0050ff', { left: left * pixelRatio, top: top * pixelRatio, right: right * pixelRatio, bottom: bottom * pixelRatio }));
    if (keyboardTop !== null) {
        boxes.unshift(draw('keyboard starts here', colors.keyboard, { left: 0, top: keyboardTop * pixelRatio, right: width, bottom: keyboardTop * pixelRatio }, 0));
    }
    return await image.composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${boxes.join('')}</svg>`) }]).png().toBuffer();
}

/** What went wrong on a phone: a text, files to show, and a command to run. */
async function readFailure(artifact) {
    // The last attempt: Playwright adds -retry1 to the folder
    const files = await find(path.join(artifacts, artifact), 'failure.json');
    const file = files.find(file => path.dirname(file).endsWith('-retry1')) ?? files[0];
    if (!file) {
        return { text: 'The phone did not start or the tests did not run, see the log of the job.', files: [] };
    }
    const folder = path.dirname(file);
    const failure = JSON.parse(await readFile(file, 'utf8'));
    const picture = path.join(output, `${artifact}.png`);
    await writeFile(picture, await drawPositions(path.join(folder, 'failure.png'), failure));
    const videos = (await readdir(folder)).filter(name => name.endsWith('.mp4')).sort();
    return {
        text: failure.message.slice(0, 1500),
        files: [{ label: 'Screen', file: picture }, ...videos.map((name, index) => ({ label: videos.length === 1 ? 'Video' : `Video ${index + 1}`, file: path.join(folder, name) }))],
    };
}

/** The screenshots that are different from the ones in the repository. */
async function readScreenshots(artifact) {
    const folder = path.join(artifacts, artifact);
    const repositoryFolder = `${screenshots}/${artifact.replace('screenshots-', '')}`;
    const files = [];
    for (const name of (await readdir(folder)).filter(file => file.endsWith('.png')).sort()) {
        const old = path.join(repository, repositoryFolder, name);
        const current = path.join(folder, name);
        if (!existsSync(old)) {
            files.push({ label: `New: ${name}`, file: current });
        } else if (!(await readFile(old)).equals(await readFile(current))) {
            files.push({ label: `Before: ${name}`, file: old }, { label: `Now: ${name}`, file: current });
        }
    }
    return {
        text: 'A screenshot is different from the one in the repository. Is the new one right? Commit it with this command.',
        files,
        command: `rm -r ${repositoryFolder} && gh run download ${process.env.GITHUB_RUN_ID} -n ${artifact} -D ${repositoryFolder}`,
    };
}

async function toHtml(reports) {
    const sections = await Promise.all(reports.map(async ({ title, text, files, command }) => {
        const figures = await Promise.all(files.map(async ({ label, file }) => {
            const type = contentTypes[path.extname(file)];
            const source = `data:${type};base64,${(await readFile(file)).toString('base64')}`;
            const content = type === 'video/mp4' ? `<video controls muted src="${source}"></video>` : `<img alt="" src="${source}">`;
            return `<figure><figcaption>${escape(label)}</figcaption>${content}</figure>`;
        }));
        return `<h2>${escape(title)}</h2><pre>${escape(text)}</pre>${command ? `<pre>${escape(command)}</pre>` : ''}<div>${figures.join('')}</div>`;
    }));
    return `<!DOCTYPE html><meta charset="utf-8"><title>Android and iOS tests</title>
<style>body { font: 15px system-ui; margin: 30px; } pre { white-space: pre-wrap; background: #f2f2f2; padding: 12px; } div { display: flex; flex-wrap: wrap; gap: 20px; } figure { margin: 0; } figcaption { margin-bottom: 6px; } img, video { width: 340px; border: 1px solid #ccc; }</style>
<h1>Android and iOS tests</h1><p><a href="${process.env.RUN_URL}">Run</a></p>${sections.join('\n')}`;
}

function toMarkdown({ title, text, files, command }, { images }) {
    const code = (language, content) => [`\`\`\`${language}`, content.replaceAll('```', "'''"), '```', ''];
    return [
        `#### ${title}`,
        '',
        ...code('', text),
        ...(command ? code('bash', command) : []),
        ...(images ? files.filter(({ link }) => link).map(({ label, link }) => label.startsWith('Video') ? `🎬 [${label}](${link})` : `<a href="${link}"><img src="${link}" width="260" alt="${label}" title="${label}"></a>`) : []),
        '',
    ].join('\n');
}

await mkdir(output, { recursive: true });
const reports = [];
for (const artifact of (existsSync(artifacts) ? await readdir(artifacts) : []).sort()) {
    try {
        reports.push({ title: artifact, ...await (artifact.startsWith('screenshots-') ? readScreenshots(artifact) : readFailure(artifact)) });
    } catch (error) {
        console.error(error);
        reports.push({ title: artifact, text: 'Could not read the results, see the artifacts of the run.', files: [] });
    }
}
if (reports.length === 0) {
    reports.push({ title: 'No results', text: 'The phones did not start or the tests did not run, see the log of the run.', files: [] });
}
for (const { title, files } of reports) {
    for (const entry of files) {
        entry.link = upload(entry.file, `${title}/${path.parse(entry.label).name.replaceAll(/\W+/g, '-')}${path.extname(entry.file)}`);
    }
}

const page = path.join(temp, 'phone-tests-report.html');
await writeFile(page, await toHtml(reports));
const pageLink = upload(page, 'phone-tests-report.html');

const title = '### ❌ Android or iOS tests failed\n\n';
await writeFile(path.join(temp, 'phone-tests-summary.md'), title + reports.map(report => toMarkdown(report, { images: false })).join('\n'));
await writeFile(path.join(temp, 'phone-tests-comment.md'), [
    '<!-- phone-tests -->',
    title,
    ...reports.map(report => toMarkdown(report, { images: true })),
    `${pageLink ? `[Everything in one page](${pageLink}) · ` : ''}[Run](${process.env.RUN_URL}) · The images and videos stay for 7 days.`,
].join('\n'));

const links = path.join(output, 'phone-links.txt');
await writeFile(links, `📱 <${pageLink ?? process.env.RUN_URL}|Screens and videos: ${reports.map(({ title }) => title).join(', ')}>`);
upload(links, 'phone-links.txt');
