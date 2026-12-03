import { Transpiler } from '../src/transpiler';

jest.mock('module', () => ({
    __esModule: true,
    default: jest.fn()
}));

const make = (): Transpiler => new Transpiler({
    verbose: false,
    csharp: {
        parser: { NUM_LINES_END_FILE: 0 },
    },
});

describe('h141-C02 C# ArrayCache/OrderBook-side length and multi-conjunct Array.isArray length guard', () => {
    test('ArrayCache* local and OrderBook bids/asks emit native .Count', () => {
        const src =
            'function sample () {\n' +
            '    const cache = new ArrayCache (10);\n' +
            '    const n1 = cache.length;\n' +
            '    const book = new IndexedOrderBook ({}, 2);\n' +
            '    const n2 = book[\'bids\'].length;\n' +
            '    const n3 = book[\'asks\'].length;\n' +
            '    return n1 + n2 + n3;\n' +
            '}\n';
        const out = make().transpileCSharp(src).content;
        expect(out).toContain('cache.Count');
        expect(out).toContain('book.bids.Count');
        expect(out).toContain('book.asks.Count');
        expect(out).not.toContain('getArrayLength(cache)');
        expect(out).not.toContain('getArrayLength(getValue(book');
    });

    test('multi-conjunct Array.isArray guard binds hxLen and emits native .Count', () => {
        const src =
            'function compare (a: any, b: any) {\n' +
            '    if (Array.isArray (a) && Array.isArray (b)) {\n' +
            '        const lenA = a.length;\n' +
            '        const lenB = b.length;\n' +
            '        return lenA === lenB;\n' +
            '    }\n' +
            '    return false;\n' +
            '}\n';
        const out = make().transpileCSharp(src).content;
        expect(out).toMatch(/is System\.Collections\.IList hxLen\d+/);
        expect(out).toMatch(/int lenA = hxLen\d+\.Count;/);
        expect(out).toMatch(/int lenB = hxLen\d+\.Count;/);
        expect(out).not.toContain('getArrayLength');
    });

    test('negative: reassigned cache local and mutated guarded variable keep getArrayLength', () => {
        const src =
            'function neg (x: any, y: any) {\n' +
            '    let cache: any = new ArrayCache (10);\n' +
            '    cache = x;\n' +
            '    const n1 = cache.length;\n' +
            '    if (Array.isArray (x) && Array.isArray (y)) {\n' +
            '        x = y;\n' +
            '        const n2 = x.length;\n' +
            '        return n1 + n2;\n' +
            '    }\n' +
            '    return n1;\n' +
            '}\n';
        const out = make().transpileCSharp(src).content;
        expect(out).toContain('getArrayLength(cache)');
        expect(out).toContain('getArrayLength(x)');
    });
});
