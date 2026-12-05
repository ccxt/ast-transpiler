import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';

function emitRust (files: Record<string, string>, entry: string): string {
    const root = fs.mkdtempSync (path.join (os.tmpdir (), 'astfx-h141r02-'));
    try {
        for (const [ rel, text ] of Object.entries (files)) {
            const full = path.join (root, rel);
            fs.mkdirSync (path.dirname (full), { recursive: true });
            fs.writeFileSync (full, text);
        }
        const transpiler = new Transpiler ({ verbose: false, rust: { parser: { NUM_LINES_END_FILE: 0 } } });
        return transpiler.transpileRustByPath (path.join (root, entry)).content;
    } finally {
        fs.rmSync (root, { recursive: true, force: true });
    }
}

const BASE_STUBS: Record<string, string> = {
    'ts/src/base/ws/Cache.ts': [
        'export class ArrayCache {',
        '    hashmap: any = {};',
        '    constructor (maxSize: any = undefined) {}',
        '    append (item: any) {}',
        '    getLimit (symbol: string | undefined, limit: number | undefined): number | undefined { return limit; }',
        '}',
        'export class ArrayCacheByTimestamp extends ArrayCache {}',
        'export class ArrayCacheBySymbolById extends ArrayCache {}',
    ].join ('\n'),
    'ts/src/base/ws/OrderBook.ts': [
        'export class OrderBookSide {',
        '    store (price: any, size: any) {}',
        '    storeArray (delta: any) {}',
        '}',
        'export class OrderBook {',
        '    bids: OrderBookSide;',
        '    asks: OrderBookSide;',
        '    nonce: any;',
        '    timestamp: any;',
        '    maxTimestamp: any;',
        '    reset (snapshot: any = undefined) {}',
        '    limit (): any { return this; }',
        '}',
    ].join ('\n'),
    'ts/src/base/ws/Client.ts': 'export default class Client { resolve (result: any, messageHash: string): any { return result; } }\n',
    'ts/src/base/types.ts': [
        'export interface Dictionary<T> { [key: string]: T }',
        'export interface Dict { [key: string]: any }',
        'export interface OrderBook { bids: any[]; asks: any[]; nonce?: number; timestamp?: number; }',
        'export type WsOrderBook = any;',
    ].join ('\n'),
    'ts/src/base/Exchange.ts': [
        'import { ArrayCache } from "./ws/Cache.js";',
        'import { OrderBook as WsOrderBook } from "./ws/OrderBook.js";',
        'import { Dictionary, Dict, OrderBook } from "./types.js";',
        'export default class Exchange {',
        '    options: Dict = {};',
        '    newUpdates: boolean = true;',
        '    orderbooks: Dictionary<WsOrderBook> = {};',
        '    liquidations: ArrayCache | undefined = undefined;',
        '    looseField: any = undefined;',
        '    orderBook (snapshot: any = {}, depth: any = undefined): WsOrderBook { return new WsOrderBook (); }',
        '    parseOrderBook (ob: any, symbol: string): OrderBook { return { "bids": [], "asks": [] }; }',
        '    async fetchOrderBook (symbol: string): Promise<OrderBook> { return { "bids": [], "asks": [] }; }',
        '    extend (a: any, b: any): any { return a; }',
        '    safeValue (obj: any, key: any, def: any = undefined): any { return obj[key]; }',
        '    safeDict (obj: any, key: any, def: any = undefined): Dict { return obj[key]; }',
        '    safeInteger (obj: any, key: any, def: any = undefined): number { return def; }',
        '    requireValue (val: any, msg: string): any { return val; }',
        '    filterBySinceLimit (a: any, s: any = undefined, l: any = undefined): any { return a; }',
        '    async watch (url: string, hash: string, msg: any = undefined, subHash: any = undefined): Promise<any> { return undefined; }',
        '    async watchMultiple (url: string, hashes: any, msg: any = undefined, subHashes: any = undefined): Promise<any> { return undefined; }',
        '    handleDeltasWithKeys (bookSide: any, deltas: any[]) {',
        '        for (let i = 0; i < deltas.length; i++) {',
        '            bookSide.storeArray (deltas[i]);',
        '        }',
        '    }',
        '}',
    ].join ('\n'),
};

describe ('h141-r02: concrete Book/Side/Cache typing', () => {
    test ('handleOrderBookMessage and parseWsBidAsk type WsOrderBook params and plain OrderBook locals avoid Value book helpers', () => {
        const venue = [
            'import Exchange from "../base/Exchange.js";',
            'import Client from "../base/ws/Client.js";',
            'import { OrderBook as WsOrderBook } from "../base/ws/OrderBook.js";',
            'import { Dict, OrderBook } from "../base/types.js";',
            'export default class demo extends Exchange {',
            '    handleOrderBookMessage (client: Client, message: Dict, orderbook: WsOrderBook) {',
            '        const bids = orderbook["bids"];',
            '        orderbook["nonce"] = 42;',
            '        return bids;',
            '    }',
            '    parseWsBidAsk (orderbook: WsOrderBook) {',
            '        return orderbook["asks"];',
            '    }',
            '    parseWsBidAskPlain (ticker: Dict) {',
            '        return ticker["asks"];',
            '    }',
            '    handleSnap (client: Client, message: Dict, symbol: string) {',
            '        const ob = this.orderbooks[symbol];',
            '        ob["maxTimestamp"] = 100;',
            '        let snapshot: OrderBook = undefined;',
            '        if (symbol === "BTC/USDT") {',
            '            snapshot = this.parseOrderBook (message, symbol);',
            '        } else {',
            '            snapshot = this.parseOrderBook (message, symbol);',
            '        }',
            '        snapshot["nonce"] = 7;',
            '        ob.reset (snapshot);',
            '        this.handleOrderBookMessage (client, message, ob);',
            '        this.parseWsBidAsk (ob);',
            '    }',
            '    async fetchL2 (symbol: string) {',
            '        const orderbook = await this.fetchOrderBook (symbol);',
            '        return this.extend (orderbook, { "bids": orderbook["bids"] });',
            '    }',
            '}',
        ].join ('\n');
        const out = emitRust ({ ...BASE_STUBS, 'ts/src/pro/demo.ts': venue }, 'ts/src/pro/demo.ts');
        expect (out).toContain ('orderbook: &mut Option<crate::pro::order_book::Book>');
        expect (out).toContain ('ob.set_book_meta("maxTimestamp"');
        expect (out).toContain ('if let Value::Dict(__d) = &mut snapshot');
        expect (out).not.toContain ('snapshot.set_book_meta(');
        expect (out).toContain ('crate::value::KeyRead::key_read(&orderbook, "bids")');
        const fetchL2Body = out.slice (out.indexOf ('fn fetchL2'));
        expect (fetchL2Body).not.toContain ('book_field');
        // negative: non-WsOrderBook parameter keeps Dict/Value type, not Option<Book>
        expect (out).toMatch (/fn parseWsBidAskPlain\([^)]*ticker:/);
        expect (out).not.toMatch (/fn parseWsBidAskPlain\([^)]*Option<crate::pro::order_book::Book>/);
    });

    test ('side locals (dynamic book key, safeValue, alias) and handleDeltasWithKeys param type as Side', () => {
        const venue = [
            'import Exchange from "../base/Exchange.js";',
            'export default class demo extends Exchange {',
            '    applySides (symbol: string, side: string, delta: any) {',
            '        const ob = this.orderbooks[symbol];',
            '        const dynSide = ob[side];',
            '        dynSide.storeArray (delta);',
            '        const safeSide = this.safeValue (ob, side);',
            '        safeSide.store (1, 2);',
            '        const asks = ob["asks"];',
            '        const aliasSide = asks;',
            '        aliasSide.storeArray (delta);',
            '        const plain = this.safeValue (this.options, side);',
            '        return plain;',
            '    }',
            '}',
        ].join ('\n');
        const baseOut = emitRust (BASE_STUBS, 'ts/src/base/Exchange.ts');
        expect (baseOut).toContain ('mut bookSide: crate::pro::order_book::Side');
        const out = emitRust ({ ...BASE_STUBS, 'ts/src/pro/demo.ts': venue }, 'ts/src/pro/demo.ts');
        expect (out).toContain ('let mut dynSide: crate::pro::order_book::Side = ');
        expect (out).toContain ('let mut safeSide: crate::pro::order_book::Side = ');
        expect (out).toContain ('let mut aliasSide: crate::pro::order_book::Side = asks;');
        // negative: safeValue without store/storeArray stays Value
        expect (out).toContain ('let mut plain: Value = ');
    });

    test ('cache param, annotated watch, helper/tuple/undef getLimit, and safeValue bucket append type as Cache', () => {
        const venue = [
            'import Exchange from "../base/Exchange.js";',
            'import { ArrayCache, ArrayCacheBySymbolById } from "../base/ws/Cache.js";',
            'export default class demo extends Exchange {',
            '    async watchSub (hash: string): Promise<any> { return await this.watch ("wss://x", hash); }',
            '    prune (newCache: ArrayCacheBySymbolById, item: any) {',
            '        newCache.append (item);',
            '    }',
            '    pruneUncalled (badCache: ArrayCacheBySymbolById, item: any) {',
            '        badCache.append (item);',
            '    }',
            '    async runCaches (symbol: string, limit: any) {',
            '        const c = new ArrayCacheBySymbolById (10);',
            '        this.prune (c, symbol);',
            '        const annotated: ArrayCache = await this.watch ("wss://x", "t:" + symbol);',
            '        const lim1 = annotated.getLimit (symbol, limit);',
            '        const unannotatedWatch = await this.watch ("wss://x", "u:" + symbol);',
            '        const limWatch = unannotatedWatch.getLimit (symbol, limit);',
            '        const [ s, tf, tupleCache ] = await this.watchMultiple ("wss://x", [ "o:" + symbol ]);',
            '        const lim2 = tupleCache.getLimit (s, limit);',
            '        let branchCache: any = undefined;',
            '        if (symbol === "BTC/USDT") {',
            '            branchCache = await this.watchSub ("a:" + symbol);',
            '        } else {',
            '            branchCache = await this.watchSub ("b:" + symbol);',
            '        }',
            '        branchCache = this.requireValue (branchCache, "req");',
            '        const lim3 = branchCache.getLimit (symbol, limit);',
            '        const caches = this.safeDict (this.options, "liq", {});',
            '        let bucket = this.safeValue (caches, symbol);',
            '        if (bucket === undefined) {',
            '            bucket = new ArrayCache (10);',
            '        }',
            '        bucket.append (symbol);',
            '        return [ lim1, limWatch, lim2, lim3 ];',
            '    }',
            '}',
        ].join ('\n');
        const out = emitRust ({ ...BASE_STUBS, 'ts/src/pro/demo.ts': venue }, 'ts/src/pro/demo.ts');
        expect (out).toContain ('newCache: &mut crate::pro::cache::Cache');
        expect (out).toContain ('self.prune(&mut c,');
        expect (out).toContain ('let mut annotated: Option<crate::pro::cache::Cache> = ');
        expect (out).toContain ('let mut tupleCache: Option<crate::pro::cache::Cache> = ');
        expect (out).toContain ('let mut branchCache: Option<crate::pro::cache::Cache> = None;');
        expect (out).toContain ('let mut bucket: Option<crate::pro::cache::Cache> = ');
        // negative: uncalled cache param stays Value
        expect (out).toContain ('badCache: Value');
        // negative: unannotated direct this.watch stays Value
        expect (out).toContain ('let mut unannotatedWatch: Value = ');
    });

    test ('test.safeMethods.ts types ArrayCache locals as ccxt::pro::cache::Cache while other base tests stay Value', () => {
        const body = [
            'import { ArrayCache, ArrayCacheByTimestamp } from "../../base/ws/Cache.js";',
            'function testCache () {',
            '    const c = new ArrayCache (100);',
            '    c.append ({ "a": 1 });',
            '    const n = c.length;',
            '    const h = c.hashmap;',
            '    const m = { "k": c, "k2": new ArrayCacheByTimestamp (10) };',
            '    return [ n, h, m ];',
            '}',
        ].join ('\n');
        const safeOut = emitRust ({ ...BASE_STUBS, 'ts/src/test/base/test.safeMethods.ts': body }, 'ts/src/test/base/test.safeMethods.ts');
        expect (safeOut).toContain ('let mut c: ccxt::pro::cache::Cache = ArrayCache::new(');
        expect (safeOut).toContain ('c.size()');
        expect (safeOut).toContain ('Value::Dict(c.hashmap())');
        expect (safeOut).toContain ('Value::from(&c)');
        // negative: another base test keeps Value cache stubs
        const otherOut = emitRust ({ ...BASE_STUBS, 'ts/src/test/base/test.other.ts': body }, 'ts/src/test/base/test.other.ts');
        expect (otherOut).not.toContain ('ccxt::pro::cache::Cache');
    });
});
