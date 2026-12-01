import { flush, reactive, read, root, signal, write } from '@esportsplus/reactivity';
import type { ReactiveArray } from '@esportsplus/reactivity';
import { ArraySlot, delegate, EffectSlot, render, setClass, setProperties, setProperty, setStyle, slot, template } from '@esportsplus/template';


// 'run' performs 'ops' units of work per call on what the case built; 'teardown' leaves the page as it was
type Case = {
    name: string;
    ops: number;
    run: VoidFunction;
    teardown: VoidFunction;
};

type Row = {
    id: number;
    kind: string;
    label: ReturnType<typeof signal<string>>;
    style: string;
};

type Ui = { dense: ReturnType<typeof signal<boolean>> };


const CELL = template('<div><span></span></div>', true);

const KINDS = ['info', 'muted', 'primary', 'success', 'warning'];

const N = 1000;

const ROW = template('<tr><td class=col-md-1></td><td><a></a></td><td class=col-md-1><button type=button><span class="glyphicon glyphicon-remove" aria-hidden=true></span></button></td><td>', true);

const TABLE = template('<table><tbody></tbody></table>', true);


let id = 1,
    // Unowned bindings left so far on elements never inserted (see strand())
    stranded = 0;


function make(n: number): Row[] {
    let items: Row[] = [];

    for (let i = 0; i < n; i++) {
        items.push({ id: id++, kind: KINDS[i % 5], label: signal('row ' + i), style: '--index: ' + i });
    }

    return items;
}

// Elements bound once each by 'bind', mounted under one root so every guard sees them connected
function mounted(bind: (element: HTMLElement, i: number) => void) {
    let host = document.createElement('div');

    document.body.appendChild(host);

    let dispose = render(host, () => {
            let nodes: Node[] = [];

            for (let i = 0; i < N; i++) {
                let element = CELL() as HTMLElement;

                bind(element, i);
                nodes.push(element);
            }

            return nodes;
        });

    return () => {
        dispose();
        host.remove();
    };
}

// Leaves 'total' reactive bindings made with no owner on elements never inserted: in production nothing sweeps them, so
// each stays pending for the claim of every later insertion
function strand(total: number) {
    for (; stranded < total; stranded++) {
        setProperty(document.createElement('div') as never, 'title', () => 'x');
    }
}

// The shape of a compiled row: static and reactive class, style and attribute bindings, two events, two text slots
function table(selected: ReturnType<typeof signal<number>>, ui: Ui) {
    let host = document.createElement('div'),
        root = TABLE() as HTMLElement,
        rows = reactive([] as Row[]) as unknown as ReactiveArray<Row>;

    function row(data: Row) {
        let tr = ROW() as HTMLElement,
            first = tr.firstElementChild as HTMLElement,
            label = first.nextElementSibling as HTMLElement,
            a = label.firstElementChild as HTMLElement,
            actions = label.nextElementSibling as HTMLElement,
            button = actions.firstElementChild as HTMLElement,
            last = actions.nextElementSibling as HTMLElement;

        slot(first as never, data.id, 1);
        new EffectSlot(a as never, () => read(data.label), 1);
        new EffectSlot(last as never, () => read(data.label), 1);
        setClass(last as never, ['', data.kind]);
        setStyle(last as never, ['', data.style]);
        setProperty(button as never, 'aria-label', data.kind);
        setProperty(button as never, 'disabled', () => read(ui.dense));
        delegate(button as never, 'click', () => rows.splice(rows.indexOf(data), 1));
        setProperty(a as never, 'href', data.kind);
        delegate(a as never, 'click', () => write(selected, data.id));
        setClass(label as never, ['col-md-4', () => read(ui.dense) && 'dense']);
        setProperty(tr as never, 'aria-selected', () => signal.selector(selected, data.id));
        setClass(tr as never, ['', () => signal.selector(selected, data.id) && 'danger', () => read(ui.dense) && 'row--dense']);

        return tr;
    }

    (root.firstElementChild as HTMLElement).appendChild(new ArraySlot(rows as never, row as never, true).fragment);
    host.appendChild(root);
    document.body.appendChild(host);

    return {
        rows,
        teardown: () => {
            rows.clear();
            flush();
            host.remove();
        }
    };
}


const cases: (() => Case)[] = [
    () => {
        let on = signal(false),
            teardown = mounted((element) => setClass(element as never, ['cell', () => read(on) && 'on']));

        return {
            name: 'class: rerun a part (static + 1 part)',
            ops: N,
            run: () => {
                write(on, !on.value);
                flush();
            },
            teardown
        };
    },
    () => {
        let dense = signal(false),
            selected = signal(-1),
            teardown = mounted((element, i) => setClass(element as never, ['', () => signal.selector(selected, i) && 'danger', () => read(dense) && 'dense', () => 'tone-' + (i & 3)]));

        return {
            name: 'class: rerun one of three parts',
            ops: N,
            run: () => {
                write(dense, !dense.value);
                flush();
            },
            teardown
        };
    },
    () => {
        let step = signal(0),
            teardown = mounted((element) => setClass(element as never, ['cell', () => ['a', read(step) & 1 ? 'odd' : 'even', 'b']]));

        return {
            name: 'class: rerun a part returning an array of 3',
            ops: N,
            run: () => {
                write(step, step.value + 1);
                flush();
            },
            teardown
        };
    },
    () => {
        let bold = signal(false),
            teardown = mounted((element) => setStyle(element as never, ['', () => read(bold) ? 'font-weight: bold' : '']));

        return {
            name: 'style: rerun a part (toggle a declaration)',
            ops: N,
            run: () => {
                write(bold, !bold.value);
                flush();
            },
            teardown
        };
    },
    () => {
        let step = signal(0),
            teardown = mounted((element) => setStyle(element as never, ['color: red', () => `--x: ${read(step)}px`]));

        return {
            name: 'style: rerun a part (same property, new value)',
            ops: N,
            run: () => {
                write(step, step.value + 1);
                flush();
            },
            teardown
        };
    },
    () => {
        let on = signal(false),
            teardown = mounted((element) => setProperty(element as never, 'aria-selected', () => read(on)));

        return {
            name: 'attribute: rerun a reactive attribute',
            ops: N,
            run: () => {
                write(on, !on.value);
                flush();
            },
            teardown
        };
    },
    () => {
        let step = signal(0),
            teardown = mounted((element) => {
                new EffectSlot(element.firstElementChild as never, () => read(step), 1);
            });

        return {
            name: 'text: rerun an effect slot',
            ops: N,
            run: () => {
                write(step, step.value + 1);
                flush();
            },
            teardown
        };
    },
    () => ({
        name: 'bind: static class + style + 3 attributes',
        ops: N,
        run: () => {
            for (let i = 0; i < N; i++) {
                let element = CELL() as HTMLElement;

                setClass(element as never, ['cell', KINDS[i % 5]]);
                setStyle(element as never, ['', '--index: 1']);
                setProperty(element as never, 'aria-label', 'label');
                setProperty(element as never, 'title', 'title');
                setProperty(element as never, 'id', 'id');
            }
        },
        teardown: () => {}
    }),
    () => {
        let attributes = { 'aria-label': 'label', class: 'a b', 'data-id': 1, onclick: () => {}, style: 'color: red', title: 'title' };

        return {
            name: 'bind: setProperties spread of 6 static keys',
            ops: N,
            // Bound under a root released each run: an unowned binding would wait on its element for good
            run: () => {
                root((dispose) => {
                    for (let i = 0; i < N; i++) {
                        setProperties(CELL() as never, attributes as never);
                    }

                    dispose();
                });
            },
            teardown: () => {}
        };
    },
    () => {
        let { rows, teardown } = table(signal(0), { dense: signal(false) });

        return {
            name: 'rows: create 1,000 then clear',
            ops: N,
            run: () => {
                rows.push(...make(N));
                flush();
                rows.clear();
                flush();
            },
            teardown
        };
    },
    () => {
        let { rows, teardown } = table(signal(0), { dense: signal(false) }),
            i = 0;

        rows.push(...make(N));
        flush();

        return {
            name: 'rows: replace one row of 1,000 (set)',
            ops: 20,
            run: () => {
                for (let j = 0; j < 20; j++) {
                    rows.$set((i += 37) % N, make(1)[0]);
                }

                flush();
            },
            teardown
        };
    },
    () => {
        let { rows, teardown } = table(signal(0), { dense: signal(false) }),
            i = 0;

        rows.push(...make(10 * N));
        flush();

        return {
            name: 'rows: replace one row of 10,000 (set)',
            ops: 20,
            run: () => {
                for (let j = 0; j < 20; j++) {
                    rows.$set((i += 37) % (10 * N), make(1)[0]);
                }

                flush();
            },
            teardown
        };
    },
    () => {
        let { rows, teardown } = table(signal(0), { dense: signal(false) });

        rows.push(...make(N));
        flush();

        return {
            name: 'rows: unshift one, shift one (1,000)',
            ops: 20,
            run: () => {
                for (let j = 0; j < 10; j++) {
                    rows.unshift(make(1)[0]);
                    flush();
                    rows.shift();
                    flush();
                }
            },
            teardown
        };
    },
    () => {
        let { rows, teardown } = table(signal(0), { dense: signal(false) });

        rows.push(...make(N));
        flush();

        return {
            name: 'rows: replace all 1,000 rows',
            ops: N,
            run: () => {
                rows.splice(0, N, ...make(N));
                flush();
            },
            teardown
        };
    },
    () => {
        let { rows, teardown } = table(signal(0), { dense: signal(false) });

        rows.push(...make(10 * N));
        flush();

        return {
            name: 'rows: unshift one, shift one (10,000)',
            ops: 20,
            run: () => {
                for (let j = 0; j < 10; j++) {
                    rows.unshift(make(1)[0]);
                    flush();
                    rows.shift();
                    flush();
                }
            },
            teardown
        };
    },
    () => {
        let { rows, teardown } = table(signal(0), { dense: signal(false) });

        rows.push(...make(10 * N));
        flush();

        return {
            name: 'rows: insert 10 mid-list, remove 10 (10,000)',
            ops: 20,
            run: () => {
                rows.splice(5 * N, 0, ...make(10));
                flush();
                rows.splice(5 * N, 10);
                flush();
            },
            teardown
        };
    },
    () => {
        let { rows, teardown } = table(signal(0), { dense: signal(false) });

        rows.push(...make(N));
        flush();

        return {
            name: 'rows: swap two rows of 1,000 (sort)',
            ops: 1,
            run: () => {
                let order: Row[] = rows.slice(),
                    rank = new Map<Row, number>();

                order[1] = rows[998];
                order[998] = rows[1];

                for (let i = 0; i < N; i++) {
                    rank.set(order[i], i);
                }

                rows.sort((x, y) => rank.get(x)! - rank.get(y)!);
                flush();
            },
            teardown
        };
    },
    () => {
        let { rows, teardown } = table(signal(0), { dense: signal(false) });

        rows.push(...make(N));
        flush();

        return {
            name: 'rows: sort 1,000 rows already in order',
            ops: 1,
            run: () => {
                rows.sort((x, y) => x.id - y.id);
                flush();
            },
            teardown
        };
    },
    () => {
        let selected = signal(0),
            { rows, teardown } = table(selected, { dense: signal(false) }),
            i = 0;

        rows.push(...make(N));
        flush();

        let first = rows[0].id;

        return {
            name: 'rows: select (selector class + attribute)',
            ops: 1,
            run: () => {
                write(selected, first + ((i += 7) % N));
                flush();
            },
            teardown
        };
    },
    () => {
        let host = document.createElement('div'),
            leaf: HTMLElement = host;

        document.body.appendChild(host);

        for (let i = 0; i < 6; i++) {
            leaf = leaf.appendChild(document.createElement('div'));
        }

        let count = 0,
            dispose = render(host, () => {
                delegate(host.firstElementChild as never, 'click', () => {
                    count++;
                });

                return null;
            });

        return {
            name: 'event: delegated click 5 levels below its handler',
            ops: 100,
            run: () => {
                let before = count;

                for (let i = 0; i < 100; i++) {
                    leaf.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                }

                if (count !== before + 100) {
                    throw new Error('Micro: the delegated handler did not run!');
                }
            },
            teardown: () => {
                dispose();
                host.remove();
            }
        };
    },
    // Last, so what they strand reaches no other case; each tops the count up to its own
    ...[0, 100, 1000, 10000].flatMap((pending): (() => Case)[] => [
        () => {
            strand(pending);

            let { rows, teardown } = table(signal(0), { dense: signal(false) });

            return {
                name: `orphans ${pending}: push one row, pop it`,
                ops: 1,
                run: () => {
                    rows.push(make(1)[0]);
                    flush();
                    rows.pop();
                    flush();
                },
                teardown
            };
        },
        () => {
            strand(pending);

            let { rows, teardown } = table(signal(0), { dense: signal(false) });

            return {
                name: `orphans ${pending}: create 1,000 then clear`,
                ops: N,
                run: () => {
                    rows.push(...make(N));
                    flush();
                    rows.clear();
                    flush();
                },
                teardown
            };
        }
    ])
];


export default cases;
export type { Case };
