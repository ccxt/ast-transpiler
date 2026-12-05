import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';

describe('go order-book side row read with an integer literal index', () => {
    const BOOK = {
        'classes': [ 'OrderBook', 'WsOrderBook' ],
        'constructors': [ 'orderBook', 'indexedOrderBook', 'countedOrderBook' ],
        'cacheReaders': [ 'safeValue' ],
        'type': 'OrderBookInterface',
        'sideType': 'IOrderBookSide',
        'unbox': 'OrderBookTyped',
        'sides': { 'asks': 'GetAsks', 'bids': 'GetBids' },
        'setters': {},
        'clears': { 'accessor': 'Fields', 'fields': {} },
    };
    const HEAD = 'type Dict = { [key: string]: any };\n'
        + 'class Side { store (p: number, a: number) { return p + a; } }\n'
        + 'class WsOrderBook { asks: Side; bids: Side; cache: any[]; timestamp: number; datetime: string; nonce: number; symbol: string; reset (x: Dict = {}) { return x; } limit () { return this; } }\n'
        + 'class Exchange {\n'
        + '    orderbooks: Dictionary<WsOrderBook> = {};\n'
        + '    orderBook (snapshot = {}, limit: number = undefined): WsOrderBook { return new WsOrderBook (); }\n'
        + '    safeValue (o: any, k: string, d: any = undefined): any { return o[k]; }\n'
        + '    safeNumber (o: any, k: number): number | undefined { return o[k]; }\n'
        + '    safeString (o: any, k: string): string | undefined { return o[k]; }\n';
    const print = (body: string): string => {
        const dir = fs.mkdtempSync (path.join (os.tmpdir (), 'h64g14-'));
        try {
            fs.mkdirSync (path.join (dir, 'ts', 'src', 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (dir, 'ts', 'src', 'pro'), { 'recursive': true });
            const file = path.join (dir, 'ts', 'src', 'pro', 'x.ts');
            fs.writeFileSync (path.join (dir, 'ts', 'src', 'base', 'Exchange.ts'), 'type Dictionary<T> = { [key: string]: T };\n' + HEAD + '}\nexport { WsOrderBook };\nexport default Exchange;\n');
            fs.writeFileSync (file, 'type Dict = { [key: string]: any };\nimport Exchange, { WsOrderBook } from \'../base/Exchange.js\';\nclass x extends Exchange {\n    best (message: Dict, symbol: string) {\n' + body + '\n    }\n}\n');
            const config: any = { 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 }, 'orderBook': BOOK } };
            return new Transpiler (config).transpileGoByPath (file).content;
        } finally {
            fs.rmSync (dir, { 'recursive': true, 'force': true });
        }
    };
    const BODY = (pre: string, read: string) => "const orderbook = this.orderbooks[symbol];\nconst asks = orderbook['asks'];\n" + pre
        + 'let best = undefined;\nif (message !== undefined) {\n    best = this.safeNumber (' + read + ', 0);\n}\nreturn best;';
    test('a literal index after a length statement reads the data row (fails on the base printer)', () => {
        const out = print (BODY ('const n = asks.length;\n', 'asks[0]'));
        expect (out).toContain ('asks.GetData()[0]');
        expect (out).not.toContain ('GetValue(asks, 0)');
    });
    test('negative: no earlier length statement keeps the helper (nil side answers nil)', () => {
        const out = print (BODY ('', 'asks[0]'));
        expect (out).not.toContain ('GetData()');
    });
    test('negative: a string literal key keeps the helper', () => {
        const out = print (BODY ('const n = asks.length;\n', "asks['0']"));
        expect (out).not.toContain ('GetData()');
    });
    test('negative: a negative index keeps the helper', () => {
        const out = print (BODY ('const n = asks.length;\n', 'asks[-1]'));
        expect (out).not.toContain ('GetData()');
    });
    test('negative: a box local is not a side', () => {
        const out = print (BODY ('const n = asks.length;\nconst other = this.safeValue (message, "x");\n', 'other[0]'));
        expect (out).not.toContain ('GetData()');
    });
    test('negative: a write through the index is not a read', () => {
        const out = print ("const orderbook = this.orderbooks[symbol];\nconst asks = orderbook['asks'];\nconst n = asks.length;\nasks[0] = message;\nreturn n;");
        expect (out).not.toContain ('GetData()');
    });
});

describe('rust order-book side handle in the prediction tier', () => {
    const base = 'export interface Dict { [key: string]: any }\nexport type Num = number | undefined;\n'
        + 'export class OrderBook { bids: any; asks: any; cache: any[] = []; }\n'
        + 'export default class Exchange {\n    orderbooks: Dict = {};\n'
        + '    orderBook (s: any = {}, d: any = undefined): OrderBook { return new OrderBook (); }\n'
        + '    safeNumber (o: any, k: any, d: any = undefined): Num { return o; }\n    hold (x: any): any { return x; }\n}\n';
    const venue = "import Exchange from '../base/Exchange.js';\nimport type { Dict, Num } from '../base/Exchange.js';\n"
        + 'export default class venue extends Exchange {\n'
        + "    best (symbol: string) {\n        const book = this.orderBook ({}, 10);\n        const bids = book['bids'];\n        const n = bids.length;\n        let best: Num = undefined;\n"
        + '        if (n > 0) {\n            best = this.safeNumber (bids[0], 0);\n        }\n        return best;\n    }\n'
        + "    escaped (symbol: string) {\n        const book = this.orderBook ({}, 10);\n        const asks = book['asks'];\n        return this.hold (asks);\n    }\n}\n";
    const print = (tier: string): string => {
        const root = fs.mkdtempSync (path.join (os.tmpdir (), 'h64g14r-'));
        try {
            fs.mkdirSync (path.join (root, 'ts', 'src', 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (root, 'ts', 'src', tier), { 'recursive': true });
            fs.writeFileSync (path.join (root, 'ts', 'src', 'base', 'Exchange.ts'), base);
            fs.writeFileSync (path.join (root, 'ts', 'src', tier, 'venue.ts'), venue);
            const transpiler = new Transpiler ({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } } as any);
            return transpiler.transpileRustByPath (path.join (root, 'ts', 'src', tier, 'venue.ts')).content;
        } finally {
            fs.rmSync (root, { 'recursive': true, 'force': true });
        }
    };
    test('a prediction side local prints the Side handle (fails on the base printer)', () => {
        const out = print ('prediction');
        expect (out).toContain ('order_book::Side::of(');
        expect (out).toContain ('bids.level(');
        expect (out).not.toContain ('get_value(&bids');
    });
    test('the pro tier prints the same handle', () => {
        const out = print ('pro');
        expect (out).toContain ('bids.level(');
    });
    test('negative: a side that escapes into a call stays a boxed value', () => {
        const out = print ('prediction');
        expect (out).not.toMatch (/asks: [\w:]*order_book::Side/);
    });
    test('negative: another tier keeps the boxed read', () => {
        const out = print ('other');
        expect (out).not.toContain ('order_book::Side::of(');
    });
});
