// The template plugin's own time per module, for one or more builds: discovery plus code generation against a
// memoized checker, as the coordinator gives every plugin one, so repeat passes measure this package's JavaScript and
// not the checker's answers. Builds are timed in turn within one process, and every sample is compared with the base
// (first) build's sample of the same round.
//
// usage: node bench/compiler/pair.mjs [--rounds N] <label=package dir>...
//
// A package dir holds `package.json` and a built `build/` (see bench/compiled/snapshot.mjs). Two sets of modules are
// timed: the corpus, where every module holds templates, and this package's runtime sources, where none does.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { checker as checkers, languageService } from '@esportsplus/typescript/compiler';


const HERE = dirname(fileURLToPath(import.meta.url));

const ROOT = resolve(HERE, '../..');

// Passes per sample, so one sample is long enough to time
const PASSES = 20;

const WORKSPACE = join(ROOT, '.tmp/bench-pair').replace(/\\/g, '/');


// One instance of a build's compiler; a query makes a second instance of the same build
async function load(dir, query) {
    let build = join(dir, 'build/compiler');

    return {
        dir,
        findTemplateArtifacts: (await import(pathToFileURL(join(build, 'ts-parser.js')).href + query)).findTemplateArtifacts,
        generateCode: (await import(pathToFileURL(join(build, 'codegen.js')).href + query)).generateCode
    };
}

function median(values) {
    let sorted = [...values].sort((a, b) => a - b);

    return sorted.length % 2 ? sorted[sorted.length >> 1] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
}

function quantile(sorted, p) {
    return sorted[Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1) + 0.5))];
}

// The modules copied into a project of their own, each with the program's memoized checker
async function open(set, directory, names) {
    let config = `${WORKSPACE}/${set}/tsconfig.json`,
        paths = [];

    mkdirSync(`${WORKSPACE}/${set}`, { recursive: true });

    for (let i = 0, n = names.length; i < n; i++) {
        let path = `${WORKSPACE}/${set}/${names[i].replace(/[\\/]/g, '-')}`;

        writeFileSync(path, readFileSync(join(directory, names[i]), 'utf8'));
        paths.push(path);
    }

    writeFileSync(config, JSON.stringify({
        compilerOptions: {
            lib: ['dom', 'dom.iterable', 'es2024'],
            module: 'esnext',
            moduleResolution: 'bundler',
            skipLibCheck: true,
            strict: true,
            target: 'es2024',
            types: []
        },
        files: paths
    }));

    let { checker, program } = await languageService.updateMany(config, new Map()),
        files = [],
        memoized = checkers.cached(checker, program);

    for (let i = 0, n = paths.length; i < n; i++) {
        files.push({ checker: memoized, program, sourceFile: await program.getSourceFile(paths[i]) });
    }

    return files;
}

function signed(value) {
    return (value >= 0 ? '+' : '') + value.toFixed(1);
}


let { positionals, values } = parseArgs({
        allowPositionals: true,
        options: {
            rounds: { default: '15', type: 'string' }
        }
    }),
    builds = [];

for (let i = 0, n = positionals.length; i < n; i++) {
    let [label, dir] = positionals[i].split('=');

    if (!label || !dir) {
        throw new Error(`Pair: '${positionals[i]}' is not label=dir!`);
    }

    builds.push({ ...await load(resolve(dir), ''), label });
}

if (builds.length < 1) {
    throw new Error('Pair: no builds given!');
}

rmSync(WORKSPACE, { force: true, recursive: true });

let cold = await load(builds[0].dir, '?cold'),
    runtime = readdirSync(join(ROOT, 'src'), { recursive: true })
        .filter((name) => name.endsWith('.ts') && !name.startsWith('compiler'))
        .sort((a, b) => a.localeCompare(b)),
    sets = [
        { files: await open('corpus', join(HERE, 'corpus'), readdirSync(join(HERE, 'corpus')).filter((name) => name.endsWith('.ts')).sort()), name: 'corpus: 30 modules with templates' },
        { files: await open('runtime', join(ROOT, 'src'), runtime), name: `runtime sources: ${runtime.length} modules without templates` }
    ],
    rounds = Number(values.rounds);

console.log(`\n${rounds} rounds of ${PASSES} passes; ${builds[0].label}: median ms per pass over the set; others: paired delta vs ${builds[0].label}, median [p25, p75]\n`);

for (let { files, name } of sets) {
    let samples = builds.map(() => []);

    async function pass({ findTemplateArtifacts, generateCode }) {
        for (let i = 0, n = files.length; i < n; i++) {
            let { checker, program, sourceFile } = files[i];

            await generateCode(await findTemplateArtifacts(sourceFile, checker, program), sourceFile, checker, program);
        }
    }

    // The checker's answers are first asked for by an instance that is not timed: the build that asked would
    // otherwise be optimized for a cold checker, and measure slower than one that only ever saw it warm
    for (let j = 0; j < PASSES; j++) {
        await pass(cold);
    }

    for (let i = 0, n = builds.length; i < n; i++) {
        for (let j = 0; j < PASSES; j++) {
            await pass(builds[i]);
        }
    }

    for (let round = 0; round < rounds; round++) {
        for (let i = 0, n = builds.length; i < n; i++) {
            let k = (i + round) % n,
                start = performance.now();

            for (let j = 0; j < PASSES; j++) {
                await pass(builds[k]);
            }

            samples[k].push((performance.now() - start) / PASSES);
        }
    }

    let line = name.padEnd(52) + median(samples[0]).toFixed(3).padStart(9) + 'ms';

    for (let i = 1, n = builds.length; i < n; i++) {
        let deltas = samples[i].map((ms, round) => (ms / samples[0][round] - 1) * 100).sort((a, b) => a - b);

        line += `   ${builds[i].label} ${signed(median(deltas))}% [${signed(quantile(deltas, 0.25))}, ${signed(quantile(deltas, 0.75))}]`;
    }

    console.log(line);
}

console.log('');
rmSync(WORKSPACE, { force: true, recursive: true });
process.exit(0);
