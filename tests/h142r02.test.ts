import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';

function emitRust (files: Record<string, string>, entry: string): string {
    const root = fs.mkdtempSync (path.join (os.tmpdir (), 'astfx-h142r02-'));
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
    'ts/src/base/ws/OrderBook.ts': [
        'export class OrderBook {',
        '    limit (): any { return this; }',
        '    reset (snapshot: any = undefined) {}',
        '}',
    ].join ('\n'),
    'ts/src/base/ws/Client.ts': 'export default class Client { resolve (result: any, messageHash: string): any { return result; } }\n',
    'ts/src/base/types.ts': [
        'export interface Dictionary<T> { [key: string]: T }',
        'export interface Dict { [key: string]: any }',
        'export interface OrderBook { bids: any[]; asks: any[]; }',
        'export type WsOrderBook = any;',
    ].join ('\n'),
    'ts/src/base/Exchange.ts': [
        'import { OrderBook as WsOrderBook } from "./ws/OrderBook.js";',
        'import { Dictionary, Dict, OrderBook } from "./types.js";',
        'export default class Exchange {',
        '    orderbooks: Dictionary<WsOrderBook> = {};',
        '    orderBook (snapshot: any = {}, depth: any = undefined): WsOrderBook { return new WsOrderBook (); }',
        '    async watch (url: string, hash: string, msg: any = undefined, subHash: any = undefined): Promise<any> { return undefined; }',
        '    async watchMultiple (url: string, hashes: any, msg: any = undefined, subHashes: any = undefined): Promise<any> { return undefined; }',
        '}',
    ].join ('\n'),
};

describe ('h142-r02: awaited WsOrderBook locals type as Option<Book>', () => {
    test ('positive: prediction await-flight, pro wrapper await, and unannotated watch+limit emit Option<Book>', () => {
        const predictionVenue = [
            'import Exchange from "../base/Exchange.js";',
            'import { OrderBook as WsOrderBook } from "../base/ws/OrderBook.js";',
            'import { OrderBook } from "../base/types.js";',
            'export default class predDemo extends Exchange {',
            '    async watchOrderBook (outcome: string): Promise<OrderBook> {',
            '        const future = this.watch ("wss://example", "orderbook::" + outcome);',
            '        const orderbook: WsOrderBook = await future;',
            '        return orderbook.limit ();',
            '    }',
            '}',
        ].join ('\n');
        const predOut = emitRust ({ ...BASE_STUBS, 'ts/src/prediction/predDemo.ts': predictionVenue }, 'ts/src/prediction/predDemo.ts');
        expect (predOut).toContain ('let mut orderbook: Option<crate::pro::order_book::Book> = future.await.into();');
        expect (predOut).toContain ('return orderbook.limit();');
        expect (predOut).not.toContain ('let mut orderbook: Value');

        const proVenue = [
            'import Exchange from "../base/Exchange.js";',
            'import { OrderBook as WsOrderBook } from "../base/ws/OrderBook.js";',
            'import { OrderBook } from "../base/types.js";',
            'export default class proDemo extends Exchange {',
            '    async watchPublic (topic: string): Promise<any> {',
            '        return await this.watch ("wss://example", topic);',
            '    }',
            '    async watchOrderBook (symbol: string, incremental: boolean): Promise<OrderBook> {',
            '        const orderbook: WsOrderBook = await this.watchPublic ("book:" + symbol);',
            '        if (incremental) {',
            '            return orderbook.limit ();',
            '        } else {',
            '            return orderbook;',
            '        }',
            '    }',
            '    async watchOrderBookUnannotated (symbol: string): Promise<OrderBook> {',
            '        const ob = await this.watch ("wss://example", "ob:" + symbol);',
            '        return ob.limit ();',
            '    }',
            '}',
        ].join ('\n');
        const proOut = emitRust ({ ...BASE_STUBS, 'ts/src/pro/proDemo.ts': proVenue }, 'ts/src/pro/proDemo.ts');
        expect (proOut).toContain ('let mut orderbook: Option<crate::pro::order_book::Book> = self.watchPublic(');
        expect (proOut).toContain ('.await.into();');
        expect (proOut).toContain ('return Value::from(&orderbook);');
        expect (proOut).toContain ('let mut ob: Option<crate::pro::order_book::Book> = self.watch(');
        expect (proOut).not.toContain ('let mut orderbook: Value');
        expect (proOut).not.toContain ('let mut ob: Value');
    });

    test ('negative: non-book watch locals and unannotated non-OrderBook methods stay Value', () => {
        const proVenue = [
            'import Exchange from "../base/Exchange.js";',
            'export default class proNeg extends Exchange {',
            '    async watchPublic (topic: string): Promise<any> {',
            '        return await this.watch ("wss://example", topic);',
            '    }',
            '    async watchTicker (symbol: string): Promise<any> {',
            '        const ticker = await this.watchPublic ("ticker:" + symbol);',
            '        return ticker;',
            '    }',
            '    async watchUnannotatedBook (symbol: string) {',
            '        const ob = await this.watch ("wss://example", "ob:" + symbol);',
            '        return ob.limit ();',
            '    }',
            '}',
        ].join ('\n');
        const proOut = emitRust ({ ...BASE_STUBS, 'ts/src/pro/proNeg.ts': proVenue }, 'ts/src/pro/proNeg.ts');
        expect (proOut).not.toContain ('Option<crate::pro::order_book::Book>');
        expect (proOut).toContain ('let mut ticker: Value = self.watchPublic(');
        expect (proOut).toContain ('let mut ob: Value = self.watch(');
    });
});
