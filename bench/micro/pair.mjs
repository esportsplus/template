// Script cost of the runtime's hot paths in headless Chrome, as ns per operation, for one or more builds. One page
// holds every build, each with its own copy of the runtime, and samples them in turn, so drift on the machine
// hits each alike; every sample is compared with the base (first) build's sample of the same round.
//
// usage: node bench/micro/pair.mjs [--launches N] [--filter TEXT] <label=package dir>...
//
// A package dir holds `package.json` and a built `build/` (see bench/compiled/snapshot.mjs).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';


const CHROME_PATHS = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
];

const HERE = dirname(fileURLToPath(import.meta.url));

const ROOT = resolve(HERE, '../..');

const STORAGE = join(homedir(), '.claude/storage/template-bench');


// 'entry' bundled for the page; with a package dir, against that build's runtime and its production env
async function bundle(entry, define, pkg) {
    let built = await esbuild().build({
            bundle: true,
            define,
            entryPoints: [join(HERE, entry)],
            format: 'iife',
            platform: 'browser',
            plugins: pkg === undefined ? [] : [{
                name: 'package-under-test',
                setup(build) {
                    build.onResolve({ filter: /^@esportsplus\/template(\/env)?$/ }, (args) => ({
                        path: join(pkg, 'build', args.path.endsWith('/env') ? 'env.js' : 'index.js')
                    }));
                }
            }],
            target: 'es2024',
            write: false
        });

    return built.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
}

function esbuild() {
    // Resolved through vitest -> vite so the repo needs no direct esbuild dependency
    let root = createRequire(join(ROOT, 'package.json')),
        vitest = createRequire(realpathSync(root.resolve('vitest'))),
        vite = createRequire(realpathSync(vitest.resolve('vite')));

    return vite('esbuild');
}

function median(values) {
    let sorted = [...values].sort((a, b) => a - b);

    return sorted.length % 2 ? sorted[sorted.length >> 1] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
}

function quantile(sorted, p) {
    return sorted[Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1) + 0.5))];
}

function signed(value) {
    return (value >= 0 ? '+' : '') + value.toFixed(1);
}


let chrome = process.env.CHROME || CHROME_PATHS.find(existsSync),
    { positionals, values } = parseArgs({
        allowPositionals: true,
        options: {
            filter: { default: '', type: 'string' },
            launches: { default: '3', type: 'string' }
        }
    }),
    builds = {};

if (!chrome) {
    throw new Error('Micro: no Chrome/Edge binary found, set CHROME env var!');
}

for (let i = 0, n = positionals.length; i < n; i++) {
    let [label, dir] = positionals[i].split('=');

    if (!label || !dir || /[^\w]/.test(label)) {
        throw new Error(`Micro: '${positionals[i]}' is not label=dir with a word-character label!`);
    }

    builds[label] = resolve(dir);
}

let labels = Object.keys(builds),
    scripts = [];

if (labels.length < 1) {
    throw new Error('Micro: no builds given!');
}

for (let label of labels) {
    scripts.push(await bundle('browser.ts', { BUILD_LABEL: JSON.stringify(label) }, builds[label]));
}

scripts.push(await bundle('driver.ts', { CASE_FILTER: JSON.stringify(values.filter) }));

mkdirSync(STORAGE, { recursive: true });

let page = join(STORAGE, 'micro.html'),
    samples = {};

writeFileSync(page, `<!doctype html><html><head><meta charset="utf-8"><title>micro</title></head><body>${scripts.map((js) => `<script>${js}</script>`).join('')}</body></html>`);

for (let launch = 0, n = Number(values.launches); launch < n; launch++) {
    let dom = execFileSync(chrome, [
            '--headless=new',
            '--disable-gpu',
            '--no-first-run',
            '--js-flags=--expose-gc',
            `--user-data-dir=${join(STORAGE, 'chrome-profile')}`,
            '--dump-dom',
            pathToFileURL(page).href
        ], {
            encoding: 'utf8',
            maxBuffer: 64 * 1024 * 1024,
            stdio: ['ignore', 'pipe', 'ignore'],
            timeout: 900000
        }),
        match = dom.match(/<pre id="results">([\s\S]*?)<\/pre>/);

    if (!match) {
        throw new Error(`Micro: no results found in dumped DOM (${dom.length} bytes)!`);
    }

    let { results } = JSON.parse(match[1].replace(/&amp;/g, '&').replace(/&gt;/g, '>').replace(/&lt;/g, '<'));

    for (let i = 0, m = results.length; i < m; i++) {
        let into = samples[results[i].name] ??= {};

        for (let label of labels) {
            (into[label] ??= []).push(...results[i].samples[label]);
        }
    }
}

let base = labels[0],
    names = Object.keys(samples),
    pad = Math.max(...names.map((name) => name.length));

console.log(`\n${values.launches} launches, ${samples[names[0]][base].length} samples per build; ${base}: median ns/op; others: paired delta vs ${base}, median [p25, p75]\n`);
console.log('case'.padEnd(pad) + base.padStart(12) + labels.slice(1).map((label) => label.padStart(24)).join(''));

for (let name of names) {
    let line = name.padEnd(pad) + median(samples[name][base]).toFixed(1).padStart(12);

    for (let label of labels.slice(1)) {
        let deltas = samples[name][label]
                .map((ns, i) => (ns / samples[name][base][i] - 1) * 100)
                .sort((a, b) => a - b);

        line += `${signed(median(deltas))}% [${signed(quantile(deltas, 0.25))}, ${signed(quantile(deltas, 0.75))}]`.padStart(24);
    }

    console.log(line);
}

console.log('');
process.exit(0);
