/**
 * Pine Script matrices — the `matrix.*` namespace. v5, May 2022.
 *
 * ── Representation ──────────────────────────────────────────────────────────
 *
 * An array of row arrays, unwrapped, exactly as arrays and maps are (see
 * ./arrays.ts for why there is no wrapper class). A matrix is therefore also a
 * valid Pine ARRAY as far as `array.size` is concerned, which is a genuine
 * looseness: Pine's type checker keeps them apart at compile time and this
 * engine does not model element types at all. The alternative — a tagged
 * wrapper — would have to be unwrapped at every boundary in the runtime for a
 * check no script can trigger without already being rejected by TradingView.
 *
 * Rectangularity is an INVARIANT, not an assumption: every mutator that could
 * break it (add_row, add_col, set) validates first, because a ragged matrix
 * produces plausible numbers from `mult` and `det` rather than an error.
 *
 * ── What is deliberately absent ─────────────────────────────────────────────
 *
 * `matrix.eigenvalues` and `matrix.eigenvectors`. Both need an iterative
 * eigendecomposition, and for a general (non-symmetric) matrix the eigenvalues
 * can be complex — which Pine's `array<float>` return type cannot represent, so
 * TradingView must be doing something the docs do not state. Guessing at it
 * would produce numbers that look right and are not.
 *
 * An absent name is refused by the transpiler with "not available"; a present
 * one that is subtly wrong is not refused at all. `pinv` IS here, because its
 * restriction is statable — see the note on it.
 *
 * v5-only, which this file does not enforce: the registry split in ./index.ts
 * keeps the namespace out of the v1–v4 views.
 */

import { val } from "../../../utils/v2/common";
import type { Context } from "../context";
import { byField, sortKey, compareKeys } from "./sort_field";
import { freshArray } from "../arrayMutations";

type Matrix = any[][];

/**
 * The property that marks an array as a MATRIX.
 *
 * A matrix is an array of arrays, which is also a perfectly good Pine array, so
 * a value cannot answer "am I a matrix?" from its shape alone. v5's method-call
 * syntax makes that answerable-or-not the difference between `m.get(r, c)`
 * reaching `matrix.get` and reaching `array.get` — see `Context.builtinMethod`.
 *
 * NON-ENUMERABLE, and a Symbol rather than a string key, so a tagged matrix is
 * indistinguishable from a plain array to everything else: `JSON.stringify`,
 * spread, `Object.keys`, and the array functions in ./arrays.ts all behave
 * exactly as they did before.
 */
export const MATRIX_TAG: unique symbol = Symbol.for("opsv2.matrix");

/** Marks `m` as a matrix and returns it. Every constructor's exit point. */
function tag(m: Matrix): Matrix {
    Object.defineProperty(m, MATRIX_TAG, { value: true, enumerable: false });
    return m;
}

/** Unwraps a Series and asserts the result really is a matrix. */
function mx(id: any, fn: string): Matrix {
    const v = val(id);
    if (!Array.isArray(v) || (v.length > 0 && !Array.isArray(v[0]))) {
        throw new Error(`matrix.${fn}: expected a matrix, got ${v === undefined ? "na" : typeof v}`);
    }
    return v as Matrix;
}

const num = (x: any): number => Number(val(x));
const rowsOf = (m: Matrix): number => m.length;
/**
 * The column count of a matrix with no rows. `matrix.new<float>(0, 12)` is a 0x12 matrix on
 * TradingView, and `add_row` then adds a row of 12 na (e9dd5fae: a monthly P&L table built that
 * way; with the width lost, `set(r, 0, x)` threw "column 0 is out of bounds (size 0)" on bar 744
 * and the strategy stopped before any trade; TradingView traded 3).
 */
const EMPTY_COLS: unique symbol = Symbol.for("opsv2.matrix.cols");
const colsOf = (m: Matrix): number => (m.length === 0 ? ((m as any)[EMPTY_COLS] ?? 0) : m[0].length);
function keepCols(m: Matrix, c: number): void {
    Object.defineProperty(m, EMPTY_COLS, { value: c, enumerable: false, writable: true, configurable: true });
}

/**
 * "Matrix is too large. Maximum size of the matrix is 100,000 elements."
 *
 * "The total number of elements in a matrix (matrix.elements_count()) cannot
 *  exceed 100,000, regardless of its shape."
 *
 * TradingView's `v5-language-matrices-39` is the demo for it — 1000 rows of 101
 * elements — and it ran to completion here, which is a limit not being modelled
 * rather than a limit being generous.
 */
const MAX_ELEMENTS = 100_000;

function checkSize(rows: number, cols: number, fn: string): void {
    if (rows * cols > MAX_ELEMENTS) {
        throw new Error(
            `matrix.${fn}: matrix is too large — ${rows}x${cols} is ${rows * cols} ` +
            `elements and the maximum is ${MAX_ELEMENTS}`,
        );
    }
}

/**
 * The `from_*` / `to_*` rule, for `submatrix` and `fill`.
 *
 * "When using matrix.*() functions with from_row/column and to_row/column
 *  indices, the from_* values must be less than the corresponding to_* values,
 *  with the minimum possible value being 0. Otherwise, the script will raise a
 *  runtime error."
 *
 * And the `to_*` bound is the size, not the last index — TradingView's own
 * error demo annotates `m.submatrix(from_column = 1, to_column = 4)` on a 2x3
 * matrix with "The `to_column` index is invalid on this line. The max value
 * is 3."
 *
 * Checked rather than clamped. `m.submatrix(from_row = 2, to_row = 2)` silently
 * produced an EMPTY matrix, and the script then died two lines later on
 * `mSub.get(0, 0)` — the right script rejected for the wrong reason, and at the
 * wrong line.
 */
function range(from: number, to: number, limit: number, fn: string, what: string): void {
    if (!(from >= 0 && from < to && to <= limit)) {
        throw new Error(
            `matrix.${fn}: ${what} range ${from}..${to} is invalid ` +
            `(needs 0 <= from < to <= ${limit})`,
        );
    }
}

function index(n: number, limit: number, fn: string, what: string): number {
    if (!Number.isInteger(n) || n < 0 || n >= limit) {
        throw new Error(`matrix.${fn}: ${what} ${n} is out of bounds (size ${limit})`);
    }
    return n;
}

/** Deep enough to be independent: rows are copied, elements are shared. */
const clone = (m: Matrix): Matrix => m.map(r => r.slice());

function sameShape(a: Matrix, b: Matrix, fn: string): void {
    if (rowsOf(a) !== rowsOf(b) || colsOf(a) !== colsOf(b)) {
        throw new Error(
            `matrix.${fn}: shapes differ (${rowsOf(a)}x${colsOf(a)} and ${rowsOf(b)}x${colsOf(b)})`,
        );
    }
}

/** Every finite element, row-major — the basis of the aggregates. */
const finite = (m: Matrix): number[] =>
    m.flat().map(x => Number(val(x))).filter(x => Number.isFinite(x));

export const matrix = {
    /**
     * `matrix.new<type>(rows, columns, initial_value)`.
     *
     * The type argument is parsed by the grammar and discarded by the emitter;
     * only the fill value distinguishes one element type from another here.
     */
    new: (rows: any = 0, columns: any = 0, initial_value: any = NaN): Matrix => {
        const r = Math.max(0, Math.trunc(num(rows) || 0));
        const c = Math.max(0, Math.trunc(num(columns) || 0));
        checkSize(r, c, "new");
        const fill = val(initial_value);
        const m = tag(Array.from({ length: r }, () => new Array(c).fill(fill)));
        if (r === 0 && c > 0) keepCols(m, c);
        return m;
    },

    // --- Shape -------------------------------------------------------------

    rows: (id: any): number => rowsOf(mx(id, "rows")),
    columns: (id: any): number => colsOf(mx(id, "columns")),
    elements_count: (id: any): number => {
        const m = mx(id, "elements_count");
        return rowsOf(m) * colsOf(m);
    },
    is_square: (id: any): boolean => {
        const m = mx(id, "is_square");
        return rowsOf(m) === colsOf(m);
    },
    is_zero: (id: any): boolean => finite(mx(id, "is_zero")).every(x => x === 0),

    /**
     * The rest of the `matrix.is_*()` family.
     *
     * SOURCING. Each description below is the line TradingView's own
     * `inspect()` example on the Matrices page prints when the predicate is
     * true, which is as close to a definition as the manual gives:
     *
     *   is_binary        "Contains only 1s and 0s."
     *   is_triangular    "Contains only 0s above and/or below its main diagonal."
     *   is_diagonal      "Only has nonzero values in its main diagonal."
     *   is_antidiagonal  "Only has nonzero values in its main antidiagonal."
     *   is_symmetric     "Equals its transpose."
     *   is_antisymmetric "Equals the negative of its transpose."
     *   is_identity      "Is the identity matrix."
     *
     * Squareness is required wherever the property is only defined for a square
     * matrix — a transpose of a 2x3 has a different shape and cannot equal it,
     * and "its main diagonal" names nothing otherwise.
     *
     * `matrix.is_stochastic()` is deliberately NOT here. It is a real Pine
     * built-in and appears in the same list on that page, but the manual never
     * says which convention it means — row-stochastic, column-stochastic or
     * doubly stochastic are three different answers for the same matrix — and a
     * predicate that is confidently wrong is worse than one that is missing.
     */
    is_binary: (id: any): boolean =>
        mx(id, "is_binary").flat().every(x => num(x) === 0 || num(x) === 1),

    is_identity: (id: any): boolean => {
        const m = mx(id, "is_identity");
        if (rowsOf(m) !== colsOf(m)) return false;
        return m.every((row, i) => row.every((x, j) => num(x) === (i === j ? 1 : 0)));
    },

    is_diagonal: (id: any): boolean => {
        const m = mx(id, "is_diagonal");
        if (rowsOf(m) !== colsOf(m)) return false;
        return m.every((row, i) => row.every((x, j) => i === j || num(x) === 0));
    },

    is_antidiagonal: (id: any): boolean => {
        const m = mx(id, "is_antidiagonal");
        const n = rowsOf(m);
        if (n !== colsOf(m)) return false;
        return m.every((row, i) => row.every((x, j) => i + j === n - 1 || num(x) === 0));
    },

    is_triangular: (id: any): boolean => {
        const m = mx(id, "is_triangular");
        if (rowsOf(m) !== colsOf(m)) return false;
        const upper = m.every((row, i) => row.every((x, j) => j >= i || num(x) === 0));
        const lower = m.every((row, i) => row.every((x, j) => j <= i || num(x) === 0));
        return upper || lower;
    },

    is_symmetric: (id: any): boolean => {
        const m = mx(id, "is_symmetric");
        if (rowsOf(m) !== colsOf(m)) return false;
        return m.every((row, i) => row.every((x, j) => num(x) === num(m[j][i])));
    },

    is_antisymmetric: (id: any): boolean => {
        const m = mx(id, "is_antisymmetric");
        if (rowsOf(m) !== colsOf(m)) return false;
        // `-0 === 0` in JavaScript, so a zero diagonal satisfies this the way
        // the definition requires rather than by accident.
        return m.every((row, i) => row.every((x, j) => num(x) === -num(m[j][i])));
    },

    // --- Access ------------------------------------------------------------

    get: (id: any, row: any, column: any) => {
        const m = mx(id, "get");
        const r = index(Math.trunc(num(row)), rowsOf(m), "get", "row");
        const c = index(Math.trunc(num(column)), colsOf(m), "get", "column");
        return m[r][c];
    },

    set: (id: any, row: any, column: any, value: any) => {
        const m = mx(id, "set");
        const r = index(Math.trunc(num(row)), rowsOf(m), "set", "row");
        const c = index(Math.trunc(num(column)), colsOf(m), "set", "column");
        m[r][c] = val(value);
    },

    /** A COPY of the row, as a Pine array. Mutating it must not reach back. */
    row: (id: any, row: any): any[] => {
        const m = mx(id, "row");
        return m[index(Math.trunc(num(row)), rowsOf(m), "row", "row")].slice();
    },

    col: (id: any, column: any): any[] => {
        const m = mx(id, "col");
        const c = index(Math.trunc(num(column)), colsOf(m), "col", "column");
        return m.map(r => r[c]);
    },

    // --- Structural mutation -----------------------------------------------

    add_row: (id: any, row?: any, array_id?: any) => {
        const m = mx(id, "add_row");
        const at = row === undefined || row === null ? rowsOf(m) : Math.trunc(num(row));
        const width = colsOf(m);
        // An na array is no array: a row of na, as when it is omitted (TradingView probe fx1-2026-12/e6
        // e6-addrow-v5/v6: add_row(m, rows, na) and add_col(m, cols, na) twice from 0x3 leave 2x5, all na).
        const given = array_id === undefined || array_id === null ? undefined : freshArray(val(array_id));
        const values = !Array.isArray(given)
            ? new Array(width).fill(NaN)
            : given.slice();
        if (rowsOf(m) > 0 && values.length !== width) {
            throw new Error(
                `matrix.add_row: row has ${values.length} elements, matrix has ${width} columns`,
            );
        }
        if (at < 0 || at > rowsOf(m)) {
            throw new Error(`matrix.add_row: row ${at} is out of bounds (size ${rowsOf(m)})`);
        }
        checkSize(rowsOf(m) + 1, Math.max(width, values.length), "add_row");
        m.splice(at, 0, values);
    },

    add_col: (id: any, column?: any, array_id?: any) => {
        const m = mx(id, "add_col");
        const at = column === undefined || column === null ? colsOf(m) : Math.trunc(num(column));
        const height = rowsOf(m);
        // An na array is no array: a col of na, as when it is omitted (TradingView probe fx1-2026-12/e6
        // e6-addrow-v5/v6: add_row(m, rows, na) and add_col(m, cols, na) twice from 0x3 leave 2x5, all na).
        const given = array_id === undefined || array_id === null ? undefined : freshArray(val(array_id));
        const values = !Array.isArray(given)
            ? new Array(height).fill(NaN)
            : given.slice();
        // An EMPTY matrix takes its ROW COUNT from the first column added, the
        // way `add_row` just above takes its column count from the first row.
        // `matrix.new<float>()` followed by `add_col` is how four of
        // TradingView's own examples build a matrix — the manual's Matrices page
        // introduces `add_col` with exactly that shape — and requiring the rows
        // to exist first rejected every one of them.
        if (height === 0) {
            if (at !== 0) {
                throw new Error(`matrix.add_col: column ${at} is out of bounds (size 0)`);
            }
            for (const v of values) m.push([v]);
            return;
        }
        if (values.length !== height) {
            throw new Error(
                `matrix.add_col: column has ${values.length} elements, matrix has ${height} rows`,
            );
        }
        if (at < 0 || at > colsOf(m)) {
            throw new Error(`matrix.add_col: column ${at} is out of bounds (size ${colsOf(m)})`);
        }
        checkSize(height, colsOf(m) + 1, "add_col");
        m.forEach((r, i) => r.splice(at, 0, values[i]));
    },

    remove_row: (id: any, row?: any): any[] => {
        const m = mx(id, "remove_row");
        const at = row === undefined || row === null ? rowsOf(m) - 1 : Math.trunc(num(row));
        const width = colsOf(m);
        const out = m.splice(index(at, rowsOf(m), "remove_row", "row"), 1)[0];
        if (m.length === 0) keepCols(m, width);
        return out;
    },

    remove_col: (id: any, column?: any): any[] => {
        const m = mx(id, "remove_col");
        const at = column === undefined || column === null ? colsOf(m) - 1 : Math.trunc(num(column));
        const c = index(at, colsOf(m), "remove_col", "column");
        return m.map(r => r.splice(c, 1)[0]);
    },

    swap_rows: (id: any, row1: any, row2: any) => {
        const m = mx(id, "swap_rows");
        const a = index(Math.trunc(num(row1)), rowsOf(m), "swap_rows", "row");
        const b = index(Math.trunc(num(row2)), rowsOf(m), "swap_rows", "row");
        [m[a], m[b]] = [m[b], m[a]];
    },

    swap_columns: (id: any, column1: any, column2: any) => {
        const m = mx(id, "swap_columns");
        const a = index(Math.trunc(num(column1)), colsOf(m), "swap_columns", "column");
        const b = index(Math.trunc(num(column2)), colsOf(m), "swap_columns", "column");
        for (const r of m) [r[a], r[b]] = [r[b], r[a]];
    },

    fill: (id: any, value: any, from_row: any = 0, to_row?: any, from_column: any = 0, to_column?: any) => {
        const m = mx(id, "fill");
        const r0 = Math.trunc(num(from_row) || 0);
        const r1 = to_row === undefined || to_row === null ? rowsOf(m) : Math.trunc(num(to_row));
        const c0 = Math.trunc(num(from_column) || 0);
        const c1 = to_column === undefined || to_column === null ? colsOf(m) : Math.trunc(num(to_column));
        range(r0, r1, rowsOf(m), "fill", "row");
        range(c0, c1, colsOf(m), "fill", "column");
        const v = val(value);
        for (let r = r0; r < r1; r++) {
            for (let c = c0; c < c1; c++) m[r][c] = v;
        }
    },

    // --- Derived matrices --------------------------------------------------

    /**
     * `matrix.reverse(id)` — reverse the order of every element, in place.
     *
     * "This function moves the references of an m-by-n matrix id at the i-th row
     *  and j-th column to the m - 1 - i row and n - 1 - j column."
     *
     * Which is the rows reversed and each row reversed. In place, like the other
     * structural mutators, and returning nothing.
     */
    reverse: (id: any): void => {
        const m = mx(id, "reverse");
        m.reverse();
        for (const row of m) row.reverse();
    },

    copy: (id: any): Matrix => tag(clone(mx(id, "copy"))),

    transpose: (id: any): Matrix => {
        const m = mx(id, "transpose");
        return tag(Array.from({ length: colsOf(m) }, (_, c) => m.map(r => r[c])));
    },

    submatrix: (id: any, from_row: any = 0, to_row?: any, from_column: any = 0, to_column?: any): Matrix => {
        const m = mx(id, "submatrix");
        const r0 = Math.trunc(num(from_row) || 0);
        const r1 = to_row === undefined || to_row === null ? rowsOf(m) : Math.trunc(num(to_row));
        const c0 = Math.trunc(num(from_column) || 0);
        const c1 = to_column === undefined || to_column === null ? colsOf(m) : Math.trunc(num(to_column));
        range(r0, r1, rowsOf(m), "submatrix", "row");
        range(c0, c1, colsOf(m), "submatrix", "column");
        return tag(m.slice(r0, r1).map(r => r.slice(c0, c1)));
    },

    /** Row-major reshape. The element count must be preserved exactly. */
    reshape: (id: any, rows: any, columns: any): Matrix => {
        const m = mx(id, "reshape");
        const flat = m.flat();
        const r = Math.trunc(num(rows)), c = Math.trunc(num(columns));
        if (r * c !== flat.length) {
            // TradingView's RE10054 (_probes/r4e8-2026-12 b3 rsbad_v5, rsbad_v6).
            throw new Error("New matrix must be of same area as original matrix");
        }
        // In place, as TradingView does (matrix.reshape returns void): the matrix the script holds is the one
        // reshaped. A copy left the script's matrix as it was, so a 1x216 add_row'ed flat buffer reshaped to
        // 2x108 stayed 1x216 (ed694af3: a library's "matmul shape mismatch" stopped the script on bar 15528).
        m.length = 0;
        for (let i = 0; i < r; i++) m.push(flat.slice(i * c, i * c + c));
        if (r === 0) keepCols(m, c);
        return m;
    },

    concat: (id1: any, id2: any): Matrix => {
        const a = mx(id1, "concat"), b = mx(id2, "concat");
        if (rowsOf(a) > 0 && rowsOf(b) > 0 && colsOf(a) !== colsOf(b)) {
            throw new Error(
                `matrix.concat: column counts differ (${colsOf(a)} and ${colsOf(b)})`,
            );
        }
        // Pine mutates id1 and returns it, exactly as array.concat does.
        for (const r of b) a.push(r.slice());
        return a;
    },

    // --- Arithmetic --------------------------------------------------------

    sum: (id1: any, id2: any): Matrix => {
        const a = mx(id1, "sum");
        const other = val(id2);
        if (typeof other === "number") return tag(a.map(r => r.map(x => num(x) + other)));
        const b = mx(id2, "sum");
        sameShape(a, b, "sum");
        return tag(a.map((r, i) => r.map((x, j) => num(x) + num(b[i][j]))));
    },

    diff: (id1: any, id2: any): Matrix => {
        const a = mx(id1, "diff");
        const other = val(id2);
        if (typeof other === "number") return tag(a.map(r => r.map(x => num(x) - other)));
        const b = mx(id2, "diff");
        sameShape(a, b, "diff");
        return tag(a.map((r, i) => r.map((x, j) => num(x) - num(b[i][j]))));
    },

    /**
     * Matrix product, or a scalar/vector multiply.
     *
     * Pine overloads this three ways: matrix×matrix, matrix×array (treated as a
     * column vector) and matrix×scalar. The overloads are distinguished by what
     * the second argument IS, which is the only information available at run
     * time here — the emitter does not track types.
     */
    mult: (id1: any, id2: any): any => {
        const a = mx(id1, "mult");
        const other = freshArray(val(id2));

        if (typeof other === "number") return tag(a.map(r => r.map(x => num(x) * other)));

        // A plain (non-nested) array is a column vector; the result is one too.
        if (Array.isArray(other) && (other.length === 0 || !Array.isArray(other[0]))) {
            if (colsOf(a) !== other.length) {
                throw new Error(
                    `matrix.mult: matrix has ${colsOf(a)} columns, vector has ${other.length} elements`,
                );
            }
            return a.map(r => r.reduce((acc, x, j) => acc + num(x) * num(other[j]), 0));
        }

        const b = mx(id2, "mult");
        if (colsOf(a) !== rowsOf(b)) {
            throw new Error(
                `matrix.mult: cannot multiply ${rowsOf(a)}x${colsOf(a)} by ${rowsOf(b)}x${colsOf(b)}`,
            );
        }
        return tag(Array.from({ length: rowsOf(a) }, (_, i) =>
            Array.from({ length: colsOf(b) }, (_, j) =>
                a[i].reduce((acc, x, k) => acc + num(x) * num(b[k][j]), 0))));
    },

    /**
     * `matrix.pow(id, power)` — a square matrix multiplied by itself `power`
     * times; the identity at 0. By repeated squaring.
     */
    pow: (id: any, power: any): Matrix => {
        const a = mx(id, "pow");
        const size = rowsOf(a);
        if (colsOf(a) !== size) throw new Error(`matrix.pow: the matrix must be square, it is ${size}x${colsOf(a)}`);
        let p = Math.trunc(num(power));
        if (!(p >= 0)) throw new Error(`matrix.pow: the power must be a non-negative int, got ${val(power)}`);
        const mul = (x: number[][], y: number[][]) => Array.from({ length: size }, (_, i) =>
            Array.from({ length: size }, (_, j) => x[i].reduce((acc, v, k) => acc + v * y[k][j], 0)));
        let result: number[][] = Array.from({ length: size }, (_, i) => Array.from({ length: size }, (_, j) => (i === j ? 1 : 0)));
        let base = a.map(r => r.map(num));
        while (p > 0) {
            if (p & 1) result = mul(result, base);
            base = mul(base, base);
            p >>= 1;
        }
        return tag(result);
    },

    /**
     * `matrix.eigenvectors(id)` — a matrix whose COLUMNS are the eigenvectors,
     * in the order `eigenvalues` returns their values. The accumulated QR
     * rotations, which are the eigenvectors of a symmetric matrix exactly and
     * the Schur vectors of any other.
     */
    eigenvectors: (id: any): Matrix => {
        const a = mx(id, "eigenvectors");
        const size = rowsOf(a);
        if (colsOf(a) !== size) throw new Error(`matrix.eigenvectors: the matrix must be square, it is ${size}x${colsOf(a)}`);
        let m = a.map(r => r.map(num));
        let v: number[][] = Array.from({ length: size }, (_, i) => Array.from({ length: size }, (_, j) => (i === j ? 1 : 0)));
        for (let iter = 0; iter < 500; iter++) {
            const q: number[][] = Array.from({ length: size }, () => new Array(size).fill(0));
            const r: number[][] = Array.from({ length: size }, () => new Array(size).fill(0));
            for (let j = 0; j < size; j++) {
                const col = m.map(row => row[j]);
                for (let k = 0; k < j; k++) {
                    const dot = q.reduce((s, row, i) => s + row[k] * m[i][j], 0);
                    r[k][j] = dot;
                    for (let i = 0; i < size; i++) col[i] -= dot * q[i][k];
                }
                const norm = Math.sqrt(col.reduce((s, x) => s + x * x, 0));
                r[j][j] = norm;
                for (let i = 0; i < size; i++) q[i][j] = norm === 0 ? 0 : col[i] / norm;
            }
            m = Array.from({ length: size }, (_, i) =>
                Array.from({ length: size }, (_, j) => r[i].reduce((s, x, k) => s + x * q[k][j], 0)));
            v = Array.from({ length: size }, (_, i) =>
                Array.from({ length: size }, (_, j) => v[i].reduce((s, x, k) => s + x * q[k][j], 0)));
        }
        const order = m.map((row, i) => [row[i], i] as const).sort((x, y) => y[0] - x[0]).map(p => p[1]);
        return tag(v.map(row => order.map(j => row[j])));
    },

    /**
     * `matrix.eigenvalues(id)` — a square matrix's eigenvalues, largest first.
     * By the unshifted QR algorithm, which converges to the real eigenvalues;
     * a pair of complex ones has no real answer and stays as the 2x2 block's
     * diagonal.
     */
    eigenvalues: (id: any): number[] => {
        const a = mx(id, "eigenvalues");
        const size = rowsOf(a);
        if (colsOf(a) !== size) throw new Error(`matrix.eigenvalues: the matrix must be square, it is ${size}x${colsOf(a)}`);
        let m = a.map(r => r.map(num));
        for (let iter = 0; iter < 500; iter++) {
            // Gram–Schmidt QR.
            const q: number[][] = Array.from({ length: size }, () => new Array(size).fill(0));
            const r: number[][] = Array.from({ length: size }, () => new Array(size).fill(0));
            for (let j = 0; j < size; j++) {
                const v = m.map(row => row[j]);
                for (let k = 0; k < j; k++) {
                    const dot = q.reduce((s, row, i) => s + row[k] * m[i][j], 0);
                    r[k][j] = dot;
                    for (let i = 0; i < size; i++) v[i] -= dot * q[i][k];
                }
                const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
                r[j][j] = norm;
                for (let i = 0; i < size; i++) q[i][j] = norm === 0 ? 0 : v[i] / norm;
            }
            m = Array.from({ length: size }, (_, i) =>
                Array.from({ length: size }, (_, j) => r[i].reduce((s, x, k) => s + x * q[k][j], 0)));
        }
        return m.map((row, i) => row[i]).sort((x, y) => y - x);
    },

    /**
     * Determinant by Gaussian elimination with partial pivoting.
     *
     * Not cofactor expansion: that is O(n!) and loses to rounding well before
     * it loses to time. Partial pivoting is what keeps the result usable when a
     * leading element is near zero, which is the common case for a matrix built
     * from price data.
     */
    det: (id: any): number => {
        const m = clone(mx(id, "det")).map(r => r.map(num));
        const n = rowsOf(m);
        if (n !== colsOf(m)) throw new Error(`matrix.det: matrix is not square`);
        if (n === 0) return 1;

        let determinant = 1;
        for (let col = 0; col < n; col++) {
            let pivot = col;
            for (let r = col + 1; r < n; r++) {
                if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
            }
            if (m[pivot][col] === 0) return 0;
            if (pivot !== col) {
                [m[col], m[pivot]] = [m[pivot], m[col]];
                determinant = -determinant;
            }
            determinant *= m[col][col];
            for (let r = col + 1; r < n; r++) {
                const factor = m[r][col] / m[col][col];
                for (let c = col; c < n; c++) m[r][c] -= factor * m[col][c];
            }
        }
        return determinant;
    },

    /** Inverse by Gauss-Jordan. `na`-filled when the matrix is singular. */
    inv: (id: any): Matrix => {
        const source = mx(id, "inv");
        const n = rowsOf(source);
        if (n !== colsOf(source)) throw new Error(`matrix.inv: matrix is not square`);

        const m = source.map((r, i) => [
            ...r.map(num),
            ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
        ]);

        for (let col = 0; col < n; col++) {
            let pivot = col;
            for (let r = col + 1; r < n; r++) {
                if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
            }
            if (m[pivot][col] === 0) {
                return tag(Array.from({ length: n }, () => new Array(n).fill(NaN)));
            }
            [m[col], m[pivot]] = [m[pivot], m[col]];

            const lead = m[col][col];
            for (let c = 0; c < 2 * n; c++) m[col][c] /= lead;

            for (let r = 0; r < n; r++) {
                if (r === col) continue;
                const factor = m[r][col];
                if (factor === 0) continue;
                for (let c = 0; c < 2 * n; c++) m[r][c] -= factor * m[col][c];
            }
        }
        return tag(m.map(r => r.slice(n)));
    },

    /**
     * Kronecker product. Exact — no tolerance, no iteration.
     *
     * `a` is `m×n` and `b` is `p×q`, so the result is `mp×nq`: every element of
     * `a` is replaced by that element times the whole of `b`.
     */
    kron: (id1: any, id2: any): Matrix => {
        const a = mx(id1, "kron"), b = mx(id2, "kron");
        const br = rowsOf(b), bc = colsOf(b);
        const out: Matrix = Array.from(
            { length: rowsOf(a) * br },
            () => new Array(colsOf(a) * bc).fill(0),
        );
        for (let i = 0; i < rowsOf(a); i++) {
            for (let j = 0; j < colsOf(a); j++) {
                const scale = num(a[i][j]);
                for (let k = 0; k < br; k++) {
                    for (let l = 0; l < bc; l++) {
                        out[i * br + k][j * bc + l] = scale * num(b[k][l]);
                    }
                }
            }
        }
        return tag(out);
    },

    /**
     * Rank — the number of linearly independent rows.
     *
     * Row echelon form with partial pivoting. A pivot counts as zero below a
     * tolerance scaled to the matrix's largest element, because a rank computed
     * against an absolute epsilon is a rank that depends on the units the
     * prices are quoted in.
     */
    rank: (id: any): number => {
        const m = clone(mx(id, "rank")).map(r => r.map(num));
        const rows = rowsOf(m), cols = colsOf(m);
        if (rows === 0 || cols === 0) return 0;

        const scale = Math.max(...m.flat().map(Math.abs), 1);
        const epsilon = scale * 1e-12;

        let rank = 0;
        for (let col = 0; col < cols && rank < rows; col++) {
            let pivot = rank;
            for (let r = rank + 1; r < rows; r++) {
                if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
            }
            if (Math.abs(m[pivot][col]) <= epsilon) continue;

            [m[rank], m[pivot]] = [m[pivot], m[rank]];
            for (let r = rank + 1; r < rows; r++) {
                const factor = m[r][col] / m[rank][col];
                for (let c = col; c < cols; c++) m[r][c] -= factor * m[rank][c];
            }
            rank++;
        }
        return rank;
    },

    /**
     * Moore-Penrose pseudo-inverse, for a FULL-RANK matrix.
     *
     * Computed from the normal equations — `(AᵀA)⁻¹Aᵀ` when the columns are
     * independent, `Aᵀ(AAᵀ)⁻¹` when the rows are — which is exact for a
     * full-rank matrix and is the standard construction.
     *
     * A RANK-DEFICIENT matrix has a pseudo-inverse too, but computing it needs
     * a singular value decomposition, and the cutoff that decides which
     * singular values count as zero is a tolerance TradingView does not
     * publish. Rather than pick one, this returns an `na`-filled matrix of the
     * right shape — the same answer `inv` gives a singular matrix, so a script
     * that checks for `na` catches both.
     */
    pinv: (id: any): Matrix => {
        const a = mx(id, "pinv").map(r => r.map(num));
        const rows = rowsOf(a), cols = colsOf(a);
        const naResult = () =>
            tag(Array.from({ length: cols }, () => new Array(rows).fill(NaN)));
        if (rows === 0 || cols === 0) return naResult();

        if (matrix.rank(a) < Math.min(rows, cols)) return naResult();

        const at = matrix.transpose(a) as number[][];

        if (cols <= rows) {
            // Independent columns: (AᵀA)⁻¹Aᵀ.
            const inverse = matrix.inv(matrix.mult(at, a)) as number[][];
            if (!Number.isFinite(inverse[0]?.[0])) return naResult();
            return tag(matrix.mult(inverse, at) as number[][]);
        }

        // Independent rows: Aᵀ(AAᵀ)⁻¹.
        const inverse = matrix.inv(matrix.mult(a, at)) as number[][];
        if (!Number.isFinite(inverse[0]?.[0])) return naResult();
        return tag(matrix.mult(at, inverse) as number[][]);
    },

    trace: (id: any): number => {
        const m = mx(id, "trace");
        const n = Math.min(rowsOf(m), colsOf(m));
        let total = 0;
        for (let i = 0; i < n; i++) total += num(m[i][i]);
        return total;
    },

    // --- Aggregates --------------------------------------------------------
    //
    // `na` elements are SKIPPED, matching the array aggregates in ./arrays.ts,
    // and an all-`na` matrix aggregates to `na` rather than to 0.

    avg: (id: any): number => {
        const xs = finite(mx(id, "avg"));
        return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;
    },
    max: (id: any): number => {
        const xs = finite(mx(id, "max"));
        return xs.length ? Math.max(...xs) : NaN;
    },
    min: (id: any): number => {
        const xs = finite(mx(id, "min"));
        return xs.length ? Math.min(...xs) : NaN;
    },

    /** Sorts ROWS by the value in `column`, ascending unless told otherwise. */
    sort: (ctx: Context, id: any, column: any = 0, order: any = "ascending", sort_field?: any) => {
        const m = mx(id, "sort");
        const c = colsOf(m) === 0 ? 0 : index(Math.trunc(num(column) || 0), colsOf(m), "sort", "column");
        const descending = String(val(order)) === "descending";
        // v6, April 2026: a matrix of objects sorts its rows by the column's
        // `sort_field`.
        if (byField(ctx, m.map(row => row[c]))) {
            m.sort((a, b) => (descending ? -1 : 1)
                * compareKeys(sortKey(a[c], sort_field), sortKey(b[c], sort_field)));
            return;
        }
        m.sort((a, b) => (descending ? num(b[c]) - num(a[c]) : num(a[c]) - num(b[c])));
    },
};
