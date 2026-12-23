type Cache = {
    // The offsets from 'base' to 'computed' are valid; a list within one block always has them from its first row
    base: number;
    // The leading blocks whose 'counts' and 'sums' are valid
    blocks: number;
    computed: number;
    // How many rows of each block are measured
    counts: Int32Array;
    estimate: number;
    length: number;
    measured: number;
    offsets: Float64Array;
    sizes: Float32Array;
    // What the measured rows of each block add up to
    sums: Float64Array;
    total: number;
};


const BLOCK = 1024;

const BLOCK_SHIFT = 10;

const CALIBRATION = 32;

const DRIFT = 0.2;


function blocks(length: number): number {
    return (length >> BLOCK_SHIFT) + 1;
}

// Makes the offsets valid up to 'i', from the nearest valid one or, past a block away, from the start of its block
function fill(cache: Cache, i: number): void {
    if (i < cache.base || i - cache.computed > BLOCK) {
        seek(cache, i >> BLOCK_SHIFT);
    }

    let computed = cache.computed;

    if (i <= computed) {
        return;
    }

    let offsets = cache.offsets,
        start = computed < 0 ? 1 : computed + 1;

    if (computed < 0) {
        offsets[0] = 0;
    }

    for (let j = start; j <= i; j++) {
        offsets[j] = offsets[j - 1] + size(cache, j - 1);
    }

    cache.computed = i;
}

function grow(cache: Cache, capacity: number): void {
    let sizes = cache.sizes,
        current = sizes.length;

    if (capacity <= current) {
        return;
    }

    let next = current > 0 ? current : 1;

    while (next < capacity) {
        next *= 2;
    }

    let grown = new Float32Array(next);

    grown.set(sizes);

    let offsets = new Float64Array(next + 1);

    offsets.set(cache.offsets);

    let counts = new Int32Array(blocks(next)),
        sums = new Float64Array(counts.length);

    counts.set(cache.counts);
    sums.set(cache.sums);

    cache.counts = counts;
    cache.offsets = offsets;
    cache.sizes = grown;
    cache.sums = sums;
}

// The rows from 'at' on moved or changed size: offsets past it no longer hold
function invalidate(cache: Cache, at: number): void {
    if (at <= cache.base) {
        cache.base = 0;
        cache.computed = -1;
    }
    else {
        cache.computed = Math.min(cache.computed, at - 1);
    }
}

// Starts the valid offsets over at the first row of 'block', whose offset is what the blocks before it add up to. What
// it costs is the blocks before it, not the rows.
function seek(cache: Cache, block: number): void {
    let { counts, estimate, sizes, sums } = cache,
        count = 0,
        sum = 0;

    for (let i = cache.blocks; i < block; i++) {
        let measured = 0,
            total = 0;

        for (let j = i << BLOCK_SHIFT, n = j + BLOCK; j < n; j++) {
            let value = sizes[j];

            if (value !== 0) {
                measured++;
                total += value;
            }
        }

        counts[i] = measured;
        sums[i] = total;
    }

    if (block > cache.blocks) {
        cache.blocks = block;
    }

    for (let i = 0; i < block; i++) {
        count += counts[i];
        sum += sums[i];
    }

    let at = block << BLOCK_SHIFT;

    cache.base = at;
    cache.computed = at;
    cache.offsets[at] = sum + (at - count) * estimate;
}


const create = (length: number, estimate: number): Cache => ({
    base: 0,
    blocks: 0,
    computed: -1,
    counts: new Int32Array(blocks(length)),
    estimate,
    length,
    measured: 0,
    offsets: new Float64Array(length + 1),
    sizes: new Float32Array(length),
    sums: new Float64Array(blocks(length)),
    total: 0
});

// The size of the whole list. Past one block it comes from the totals kept, not from an offset for every row.
const extent = (cache: Cache): number => cache.length > BLOCK
    ? cache.total + (cache.length - cache.measured) * cache.estimate
    : offset(cache, cache.length);

// The hint is the previous answer; one offset read decides which side of it the target now
// lies on, so a cache change that moved offsets (estimate drift, reorder) cannot strand the search.
// It widens from the hint, doubling, before it halves: the answer is mostly a few rows away.
const index = (cache: Cache, target: number, hint: number): number => {
    let length = cache.length;

    if (length === 0) {
        return -1;
    }

    if (hint < 0) {
        hint = 0;
    }

    if (hint > length - 1) {
        hint = length - 1;
    }

    let lo = 0,
        hi = hint,
        result: number;

    if (offset(cache, hint) <= target) {
        let step = 1;

        lo = hint;
        hi = length - 1;

        while (lo + step < hi && offset(cache, lo + step) <= target) {
            lo += step;
            step *= 2;
        }

        if (lo + step < hi) {
            hi = lo + step;
        }
    }
    else {
        let step = 1;

        while (hi - step > lo && offset(cache, hi - step) > target) {
            hi -= step;
            step *= 2;
        }

        if (hi - step > lo) {
            lo = hi - step;
        }
    }

    result = lo - 1;

    while (lo <= hi) {
        let mid = (lo + hi) >> 1;

        if (offset(cache, mid) <= target) {
            lo = mid + 1;
            result = mid;
        }
        else {
            hi = mid - 1;
        }
    }

    if (result < 0) {
        result = 0;
    }

    if (result > length - 1) {
        result = length - 1;
    }

    return result;
};

const insert = (cache: Cache, at: number, count: number): void => {
    if (count <= 0) {
        return;
    }

    let length = cache.length;

    if (at < 0) {
        at = 0;
    }

    if (at > length) {
        at = length;
    }

    let next = length + count;

    grow(cache, next);

    let sizes = cache.sizes;

    sizes.copyWithin(at + count, at, length);
    sizes.fill(0, at, at + count);

    cache.blocks = Math.min(cache.blocks, at >> BLOCK_SHIFT);
    cache.length = next;
    invalidate(cache, at);
};

const offset = (cache: Cache, i: number): number => {
    if (i < 0) {
        return 0;
    }

    if (i > cache.computed || i < cache.base) {
        fill(cache, i);
    }

    return cache.offsets[i];
};

const remove = (cache: Cache, at: number, count: number): void => {
    let length = cache.length;

    if (count <= 0 || length === 0) {
        return;
    }

    if (at < 0) {
        at = 0;
    }

    if (at >= length) {
        return;
    }

    let end = at + count;

    if (end > length) {
        end = length;
    }

    let sizes = cache.sizes;

    for (let i = at; i < end; i++) {
        let value = sizes[i];

        if (value !== 0) {
            cache.measured -= 1;
            cache.total -= value;
        }
    }

    sizes.copyWithin(at, end, length);
    sizes.fill(0, length - (end - at), length);

    cache.blocks = Math.min(cache.blocks, at >> BLOCK_SHIFT);
    cache.length = length - (end - at);
    invalidate(cache, at);
};

const reorder = (cache: Cache, values: ArrayLike<number>): void => {
    let length = cache.length,
        sizes = cache.sizes;

    cache.measured = 0;
    cache.total = 0;

    for (let i = 0; i < length; i++) {
        let value = i < values.length ? values[i] : 0;

        sizes[i] = value;

        if (value !== 0) {
            cache.measured += 1;
            cache.total += value;
        }
    }

    cache.base = 0;
    cache.blocks = 0;
    cache.computed = -1;
};

const set = (cache: Cache, i: number, value: number): number => {
    if (i < 0 || i >= cache.length) {
        return 0;
    }

    let block = i >> BLOCK_SHIFT,
        sizes = cache.sizes,
        old = sizes[i],
        previous = old || cache.estimate;

    if (old !== 0) {
        cache.measured -= 1;
        cache.total -= old;
    }

    if (value !== 0) {
        cache.measured += 1;
        cache.total += value;
    }

    sizes[i] = value;

    if (block < cache.blocks) {
        cache.counts[block] += (value !== 0 ? 1 : 0) - (old !== 0 ? 1 : 0);
        cache.sums[block] += sizes[i] - old;
    }

    invalidate(cache, i);

    if (cache.measured > 0) {
        let mean = cache.total / cache.measured;

        if (cache.measured < CALIBRATION || Math.abs(mean - cache.estimate) > cache.estimate * DRIFT) {
            cache.base = 0;
            cache.computed = -1;
            cache.estimate = mean;
        }
    }

    return value - previous;
};

const size = (cache: Cache, i: number): number => cache.sizes[i] || cache.estimate;


export { create, extent, index, insert, offset, remove, reorder, set, size };
export type { Cache };
