import type { Case } from './cases';


declare const CASE_FILTER: string;


const ROUNDS = 9;

// Each sample repeats a case until this much time has passed, so the browser's coarse clock stays under 1% of it
const WINDOW = 100;


function sample(c: Case) {
    (globalThis as { gc?: VoidFunction }).gc?.();

    let runs = 0,
        start = performance.now(),
        stop = start + WINDOW;

    while (performance.now() < stop) {
        c.run();
        runs++;
    }

    return (performance.now() - start) * 1e6 / (runs * c.ops);
}


let builds = (globalThis as unknown as { BUILDS: Record<string, (() => Case)[]> }).BUILDS,
    labels = Object.keys(builds),
    results: { name: string; samples: Record<string, number[]> }[] = [];

for (let i = 0, n = builds[labels[0]].length; i < n; i++) {
    let cases = labels.map((label) => builds[label][i]()),
        samples: Record<string, number[]> = {};

    if (cases[0].name.includes(CASE_FILTER)) {
        for (let j = 0, m = labels.length; j < m; j++) {
            samples[labels[j]] = [];

            for (let warm = performance.now() + WINDOW; performance.now() < warm;) {
                cases[j].run();
            }
        }

        // Builds alternate within a round, in an order rotated per round, so drift hits each alike
        for (let round = 0; round < ROUNDS; round++) {
            for (let j = 0, m = labels.length; j < m; j++) {
                let k = (j + round) % m;

                samples[labels[k]].push(sample(cases[k]));
            }
        }

        results.push({ name: cases[0].name, samples });
    }

    for (let j = 0, m = cases.length; j < m; j++) {
        cases[j].teardown();
    }
}

let pre = document.createElement('pre');

pre.id = 'results';
pre.textContent = JSON.stringify({ results });
document.body.appendChild(pre);
