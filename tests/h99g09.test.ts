import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe('h99g09: element reads of decoded ws frames', () => {
    const BASE = [
        'export default class BaseExchange {',
        '    safeValue (a, b, c?): any { return undefined; }',
        '    safeDict (a, b, c?): any { return undefined; }',
        '    safeDict2 (a, b, c, d?): any { return undefined; }',
        '    safeList (a, b, c?): any { return undefined; }',
        '    safeString (a, b, c?): string { return \'\'; }',
        '    other (a): any { return a; }',
        '    handleDelta (bookside: any, delta: any) { return 0; }',
        '    handleDeltas (bookside: any, deltas: any[]) {\n        for (let i = 0; i < deltas.length; i++) {\n            this.handleDelta (bookside, this.safeValue (deltas, i));\n        }\n    }',
        'EXTRA',
        '}',
        '',
    ].join('\n');
    const print = (body: string, baseExtra = ''): string => {
        const tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'h99g09-'));
        try {
            const src = path.join(tmp, 'ts', 'src');
            fs.mkdirSync(path.join(src, 'base'), { 'recursive': true });
            fs.mkdirSync(path.join(src, 'pro'), { 'recursive': true });
            fs.writeFileSync(path.join(src, 'base', 'Exchange.ts'), BASE.replace('EXTRA', baseExtra));
            fs.writeFileSync(path.join(src, 'ex.ts'), 'import Exchange from \'./base/Exchange.js\';\nexport default class ex extends Exchange {\n}\n');
            fs.writeFileSync(path.join(src, 'pro', 'ex.ts'), 'import exRest from \'../ex.js\';\ntype Dict = {[key: string]: any};\ntype Client = any;\nexport default class ex extends exRest {\n' + body + '}\n');
            const t: any = new Transpiler({ 'verbose': false, 'go': { 'unifiedSliceParams': { 'handleDeltas': { 1: '[]any' } } } });
            installCcxtGoHooks(t.goTranspiler);
            return t.transpileGoByPath(path.join(src, 'pro', 'ex.ts')).content;
        } finally {
            fs.rmSync(tmp, { 'recursive': true, 'force': true });
        }
    };
    const DELTA = '    override handleDelta (bookside: any, delta: any) {\n        const kept = [];\n        kept.push (delta);\n        return this.other (kept);\n    }\n';
    const LOOP = '    override handleDeltas (bookside: any, deltas: any[]) {\n        for (let i = 0; i < deltas.length; i++) {\n            this.handleDelta (bookside, deltas[i]);\n        }\n    }\n';
    const feed = (list: string) => '    run (line: string, side: any, a: any) {\n        const content = JSON.parse (line);\n        const asks = this.safeList (content, \'asks\', []);\n        this.handleDeltas (side, ' + list + ');\n    }\n';

    test('positive: the loop of a handleDeltas override fed decoded lists reads the element natively', () => {
        const out = print(feed('asks') + DELTA + LOOP);
        expect(out).toContain('this.HandleDelta(bookside, deltas[i])');
        expect(out).not.toContain('GetValue(deltas, i)');
    });
    test('negative: an unproven list or a list built in place keeps the helper', () => {
        expect(print(feed('a') + DELTA + LOOP)).toContain('GetValue(deltas, i)');
        expect(print(feed('[ this.other (line) ]') + DELTA + LOOP)).toContain('GetValue(deltas, i)');
    });
    test('negative: a base that calls handleDeltas itself keeps the helper', () => {
        expect(print(feed('asks') + DELTA + LOOP, '    replay (a) { this.handleDeltas (a, a); }')).toContain('GetValue(deltas, i)');
    });
    test('negative: a read the loop does not bound keeps the helper', () => {
        expect(print(feed('asks') + DELTA + LOOP.replace('deltas[i]);', 'deltas[i + 1]);'))).toContain('GetValue(deltas,');
    });

    const frame = (seed: string, extra = '', use = '            this.other (item);\n') => '    handleBook (client: Client, message: Dict) {\n        const snapshot = this.safeDict2 (message, \'snapshot\', \'data\');\n'
        + '        let data: Dict = ' + seed + ';\n        if (snapshot !== undefined) {\n            data = snapshot;\n        }\n' + extra
        + '        const ids = Object.keys (data);\n        for (let i = 0; i < ids.length; i++) {\n            const id = ids[i];\n            const item = data[id];\n' + use + '        }\n    }\n';
    test('positive: a map local cut from the frame and never written reads its member natively', () => {
        const out = print(frame('this.safeDict (message, \'update\', {})'));
        expect(out).toContain('= data[id]');
        expect(out).not.toContain('GetValue(data, id)');
    });
    test('negative: a map written through keeps the helper', () => {
        expect(print(frame('this.safeDict (message, \'update\', {})', '        data[\'k\'] = this.safeString (message, \'k\');\n'))).toContain('GetValue(data, id)');
    });
    test('negative: a map seeded from somewhere else keeps the helper', () => {
        expect(print(frame('this.other (message)'))).toContain('GetValue(data, id)');
    });
    test('negative: a map handed to an unknown method keeps the helper', () => {
        expect(print(frame('this.safeDict (message, \'update\', {})', '        this.mutate (data);\n') + '    mutate (d: any) {\n        d[\'k\'] = 1;\n    }\n')).toContain('GetValue(data, id)');
    });
});

describe('h99g09: a cell of an order-book side row', () => {
    const BOOK = {
        'classes': [ 'OrderBook' ], 'constructors': [ 'orderBook' ], 'cacheReaders': [ 'safeValue' ],
        'type': 'OrderBookInterface', 'sideType': 'IOrderBookSide', 'unbox': 'OrderBookTyped',
        'sides': { 'asks': 'GetAsks', 'bids': 'GetBids' },
    };
    const HEAD = 'type Dict = { [key: string]: any };\n'
        + 'class Side { length: number; store (p: number, a: number) { return p + a; } }\n'
        + 'class OrderBook { asks: Side; bids: Side; reset (x: Dict) { return x; } }\n'
        + 'class Exchange {\n'
        + '    orderbooks: { [key: string]: OrderBook } = {};\n'
        + '    orderBook (snapshot = {}): OrderBook { return new OrderBook (); }\n'
        + '    safeString (a, b, c?): string { return \'\'; }\n'
        + '    other (a): any { return a; }\n';
    const print = (body: string, book: any = BOOK): string => {
        const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'h99g09b-'));
        try {
            fs.mkdirSync(path.join(dir, 'ts', 'src', 'pro'), { 'recursive': true });
            const file = path.join(dir, 'ts', 'src', 'pro', 'x.ts');
            fs.writeFileSync(file, HEAD + body + '}\n');
            const config: any = { 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } };
            if (book !== null) { config.go.orderBook = book; }
            return new Transpiler(config).transpileGoByPath(file).content;
        } finally {
            fs.rmSync(dir, { 'recursive': true, 'force': true });
        }
    };
    const body = (cell: string, use: string) => '    handle () {\n        const orderbook = this.orderBook ();\n        const bids = orderbook[\'bids\'];\n        const n = bids.length;\n'
        + '        const out: string[] = [];\n        for (let i = 0; i < 25; i++) {\n            if (i < n) {\n                const level = bids[i];\n' + cell + use + '            }\n        }\n        return out;\n    }\n';
    const CELL = '                const parts = level[2];\n';
    const USE = '                out.push (this.safeString (parts, 0, \'\'));\n';
    test('positive: the row is the side\'s own slice and its cell a bounds-checked index', () => {
        const out = print(body(CELL, USE));
        expect(out).toContain('var level []any = bids.GetData()[i]');
        expect(out).toMatch(/var parts any\n\s+if len\(level\) > 2 \{\n\s+parts = level\[2\]\n\s+\}/);
        expect(out).not.toContain('GetValue(level');
    });
    test('negative: a cell used outside a dereferencing reader keeps the helper', () => {
        const out = print(body(CELL, USE + '                this.other (parts);\n'));
        expect(out).toContain('GetValue(level, 2)');
        expect(out).not.toContain('var level []any');
    });
    test('negative: a row handed on whole keeps the helper', () => {
        const out = print(body(CELL, USE + '                this.other (level);\n'));
        expect(out).toContain('GetValue(level, 2)');
        expect(out).not.toContain('var level []any');
    });
    test('negative: a computed cell index keeps the helper', () => {
        const out = print(body('                const parts = level[i];\n', USE));
        expect(out).toContain('GetValue(level, i)');
        expect(out).not.toContain('var level []any');
    });
    test('negative: without the book config nothing is typed', () => {
        expect(print(body(CELL, USE), null)).not.toContain('var level []any');
    });
});
