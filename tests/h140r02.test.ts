import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';

describe('H140-R02: rust order-book side handle in pro/test/base', () => {
    const orderBookTs = 'export class OrderBookSide {\n'
        + '    store (price: number, size: number) {}\n'
        + '    storeArray (delta: any[]) {}\n'
        + '    length: number = 0;\n'
        + '    [key: number]: any;\n'
        + '}\n'
        + 'export class OrderBook {\n'
        + '    asks: OrderBookSide;\n'
        + '    bids: OrderBookSide;\n'
        + '    constructor (snapshot: any = {}, depth: any = undefined) {}\n'
        + '    limit () { return this; }\n'
        + '}\n'
        + 'export class IndexedOrderBook extends OrderBook {}\n';
    const testSrc = "import { OrderBook, IndexedOrderBook } from '../../../base/ws/OrderBook.js';\n"
        + 'function hold (x: any) { return x; }\n'
        + 'function testWsOrderBook () {\n'
        + '    const book = new IndexedOrderBook ({});\n'
        + "    const indexedBids = book['bids'];\n"
        + "    indexedBids.storeArray ([ 10, 2, '1231' ]);\n"
        + "    const indexedAsks = book['asks'];\n"
        + "    indexedAsks.storeArray ([ 13.5, 13, '1244' ]);\n"
        + "    const escaped = book['bids'];\n"
        + '    hold (escaped);\n'
        + '}\n';
    const printAt = (relDir: string): string => {
        const root = fs.mkdtempSync (path.join (os.tmpdir (), 'h140r02-'));
        try {
            fs.mkdirSync (path.join (root, 'ts', 'src', 'base', 'ws'), { 'recursive': true });
            fs.mkdirSync (path.join (root, ...relDir.split ('/')), { 'recursive': true });
            fs.writeFileSync (path.join (root, 'ts', 'src', 'base', 'ws', 'OrderBook.ts'), orderBookTs);
            const filePath = path.join (root, ...relDir.split ('/'), 'test.orderBook.ts');
            fs.writeFileSync (filePath, testSrc);
            const transpiler = new Transpiler ({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } } as any);
            return transpiler.transpileRustByPath (filePath).content;
        } finally {
            fs.rmSync (root, { 'recursive': true, 'force': true });
        }
    };
    test('pro/test/base side locals print ccxt::pro::order_book::Side (fails on base printer)', () => {
        const out = printAt ('ts/src/pro/test/base');
        expect (out).toContain ('let mut indexedBids: ccxt::pro::order_book::Side = ccxt::pro::order_book::Side::of(');
        expect (out).toContain ('let mut indexedAsks: ccxt::pro::order_book::Side = ccxt::pro::order_book::Side::of(');
        expect (out).toContain ('indexedBids.storeArray(');
        expect (out).toContain ('indexedAsks.storeArray(');
    });
    test('negative: escaped side local in pro/test/base stays Value', () => {
        const out = printAt ('ts/src/pro/test/base');
        expect (out).not.toMatch (/let mut escaped: [\w:]*order_book::Side/);
    });
    test('negative: Exchange WS test tier keeps Value', () => {
        const out = printAt ('ts/src/pro/test/Exchange');
        expect (out).not.toContain ('order_book::Side::of(');
    });
});
