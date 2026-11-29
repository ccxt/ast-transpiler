import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';

// `.length` on a book-side parameter typed by the slice table, when every caller hands a side local
describe ('h61g09 book-side parameter length', () => {
    const BOOK = {
        'classes': [ 'OrderBook' ], 'constructors': [ 'orderBook' ], 'cacheReaders': [ 'safeValue' ],
        'type': 'OrderBookInterface', 'sideType': 'IOrderBookSide', 'unbox': 'OrderBookTyped',
        'sides': { 'asks': 'GetAsks', 'bids': 'GetBids' }, 'setters': {},
    };
    const TABLE = { 'reduce': { 0: 'IOrderBookSide' } };
    const BASE = 'export class Side { store (p: number, a: number) { return p + a; } storeArray (x: any[]) {} }\n'
        + 'export class OrderBook { asks: Side; bids: Side; }\n'
        + 'export class Exchange {\n'
        + '    orderBook (snapshot = {}): OrderBook { return new OrderBook (); }\n'
        + '}\n';
    const HEAD = 'import { Exchange, Side } from \'../base/Exchange\';\nexport class x extends Exchange {\n';
    const REDUCE = '    reduce (side: Side, id: string): boolean {\n'
        + '        const n = side.length;\n'
        + '        for (let i = 0; i < n; i++) {\n'
        + '            side.storeArray ([ 1, 0, id ]);\n'
        + '        }\n'
        + '        return n > 0;\n'
        + '    }\n';
    const print = (body: string, table: any = TABLE): string => {
        const dir = fs.mkdtempSync (path.join (os.tmpdir (), 'h61g09-'));
        try {
            fs.mkdirSync (path.join (dir, 'ts', 'src', 'pro'), { 'recursive': true });
            fs.mkdirSync (path.join (dir, 'ts', 'src', 'base'), { 'recursive': true });
            fs.writeFileSync (path.join (dir, 'ts', 'src', 'base', 'Exchange.ts'), BASE);
            const file = path.join (dir, 'ts', 'src', 'pro', 'x.ts');
            fs.writeFileSync (file, HEAD + body + '}\n');
            const config: any = { 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 }, 'orderBook': BOOK, 'unifiedSliceParams': table } };
            return new Transpiler (config).transpileGoByPath (file).content;
        } finally {
            fs.rmSync (dir, { 'recursive': true, 'force': true });
        }
    };
    const CALLER = '    handle (id: string) {\n        const orderbook = this.orderBook ();\n        const asks = orderbook[\'asks\'];\n'
        + '        const bids = orderbook[\'bids\'];\n        if (!this.reduce (bids, id)) {\n            this.reduce (asks, id);\n        }\n    }\n';

    test ('side locals at every call site: the parameter length is the interface Len (fails on the base printer)', () => {
        const out = print (CALLER + REDUCE);
        expect (out).toContain ('Reduce(side IOrderBookSide, id ');
        expect (out).toContain ('var n int = IOrderBookSide.Len(side)');
        expect (out).not.toContain ('GetArrayLength(side)');
    });

    test ('negative: no table slot, the parameter stays any and the helper stays', () => {
        const out = print (CALLER + REDUCE, {});
        expect (out).toContain ('GetArrayLength(side)');
        expect (out).not.toContain ('.Len(side)');
    });

    test ('negative: a caller handing something other than a side local keeps the helper', () => {
        const other = '    handle (id: string, other: any) {\n        const orderbook = this.orderBook ();\n        const asks = orderbook[\'asks\'];\n'
            + '        this.reduce (asks, id);\n        this.reduce (other, id);\n    }\n';
        const out = print (other + REDUCE);
        expect (out).toContain ('GetArrayLength(side)');
        expect (out).not.toContain ('.Len(side)');
    });

    test ('negative: a rebound side local at the call site keeps the helper', () => {
        const rebound = '    handle (id: string, other: any) {\n        const orderbook = this.orderBook ();\n        let asks = orderbook[\'asks\'];\n'
            + '        asks = other;\n        this.reduce (asks, id);\n    }\n';
        const out = print (rebound + REDUCE);
        expect (out).toContain ('GetArrayLength(side)');
        expect (out).not.toContain ('.Len(side)');
    });

    test ('negative: no caller in the file, nothing proves the side non-nil', () => {
        const out = print (REDUCE);
        expect (out).toContain ('GetArrayLength(side)');
        expect (out).not.toContain ('.Len(side)');
    });
});
