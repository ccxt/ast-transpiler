import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoLocalTypes } from '../src/transpiler.js';

describe('H113 Go OrderBookTyped elimination', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'h113ob-'));
    let seq = 0;
    afterAll(() => { fs.rmSync(root, { recursive: true, force: true }); });

    const compilePro = (body: string, withUnbox: boolean): string => {
        const orderBook: any = {
            'classes': [ 'OrderBook', 'WsOrderBook', 'IndexedOrderBook', 'CountedOrderBook' ],
            'constructors': [ 'orderBook', 'indexedOrderBook', 'countedOrderBook' ],
            'cacheReaders': [ 'safeValue' ],
            'type': 'OrderBookInterface',
            'sideType': 'IOrderBookSide',
            'sides': { 'asks': 'GetAsks', 'bids': 'GetBids' },
        };
        if (withUnbox) { orderBook.unbox = 'OrderBookTyped'; }
        const transpiler = new Transpiler({ 'go': { 'verbose': false, 'orderBook': orderBook } });
        installCcxtGoLocalTypes(transpiler.goTranspiler);
        const full = path.join(root, 'ts/src/pro/ex' + (seq++) + '.ts');
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, body);
        return transpiler.transpileGoByPath(full).content;
    };

    test('awaited orderbook local returned directly from Promise<OrderBook> is typed OrderBookInterface', () => {
        const ts = `
interface OrderBook { asks: any[]; bids: any[]; }
interface WsOrderBook extends OrderBook { limit (): OrderBook; }
class Bitget {
    async watchPublicMultiple (): Promise<any> {
        return undefined;
    }
    async watchOrderBookForSymbols (incrementalFeed: boolean): Promise<OrderBook> {
        const orderbook: WsOrderBook = await this.watchPublicMultiple ();
        if (incrementalFeed) {
            return orderbook.limit ();
        } else {
            return orderbook;
        }
    }
}
`;
        const out = compilePro(ts, false);
        expect(out).toContain('var orderbook OrderBookInterface = PanicOnError((<-this.WatchPublicMultiple())).(OrderBookInterface)');
        expect(out).toContain('ch <- orderbook');
        expect(out).toContain('orderbook.Limit()');
        expect(out).not.toContain('OrderBookTyped(');
    });

    test('awaited orderbook local returned from Promise<any> stays untyped', () => {
        const ts = `
class Demo {
    async watchPublicMultiple (): Promise<any> {
        return undefined;
    }
    async watchOther (): Promise<any> {
        const orderbook = await this.watchPublicMultiple ();
        return orderbook;
    }
}
`;
        const out = compilePro(ts, false);
        expect(out).not.toContain('var orderbook OrderBookInterface');
    });

    test('omitting orderBook.unbox never emits OrderBookTyped on unguarded cache reads', () => {
        const ts = `
class Demo {
    orderbooks: any = {};
    safeValue (o: any, k: any): any { return undefined; }
    orderBook (): any { return undefined; }
    handleDeltas (a: any, b: any): void {}
    handle (symbol: string) {
        let orderbook = this.safeValue (this.orderbooks, symbol);
        if (orderbook === undefined) {
            orderbook = this.orderBook ();
        }
        this.handleDeltas (orderbook['asks'], []);
        this.orderbooks[symbol] = orderbook;
    }
}
`;
        const out = compilePro(ts, false);
        expect(out).not.toContain('OrderBookTyped(');
    });
});
