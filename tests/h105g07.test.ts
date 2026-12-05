import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoDictParams, installCcxtGoHooks } from '../src/transpiler.js';

function transpileGo (tsCode: string, config: any = {}): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h105g07-'));
    const file = path.join(dir, 'test.ts');
    fs.writeFileSync(file, tsCode);
    try {
        const t = new Transpiler({
            go: {
                ...config,
            },
        });
        return t.transpileGoByPath(file).content;
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

describe('H105-G07: native SafeListTyped Part 2 lowering', () => {
    test('ident + string var key and *string var key on proven map', () => {
        const ts = `
class TestExchange {
    options: any = {};
    safeString (d: any, k: any, def?: any): any { return def; }
    safeDict (d: any, k: any, def?: any): any { return def; }
    safeList (d: any, k: any, def?: any): any { return def; }
    foo (data: any) {
        const byId = this.safeDict (data, 'items', {});
        const k: string = this.safeString (data, 'k', '');
        const optK = this.safeString (data, 'opt');
        const listA = this.safeList (byId, k, []);
        const listB = this.safeList (byId, optK, []);
        return listA.length + listB.length;
    }
}
`;
        const out = transpileGo(ts);
        expect(out).not.toContain('SafeListTyped(');
        expect(out).toContain('var listA, _ = byId[k].([]any)');
        expect(out).toContain('if optK != nil {');
        expect(out).toContain('listB, _ = byId[*optK].([]any)');
    });

    test('ident + int literal and loop-bounded int key on []any', () => {
        const ts = `
class TestExchange {
    safeList (d: any, k: any, def?: any): any { return def; }
    foo (rows: any) {
        const xs = this.safeList (rows, 'xs', []);
        const first = this.safeList (xs, 1, []);
        let n = first.length;
        for (let i = 0; i < xs.length; i++) {
            const row = this.safeList (xs, i, []);
            n += row.length;
        }
        return n;
    }
}
`;
        const out = transpileGo(ts);
        expect(out).not.toContain('SafeListTyped(xs, 1)');
        expect(out).not.toContain('SafeListTyped(xs, i)');
        expect(out).toContain('if 1 < len(xs) {');
        expect(out).toContain('first, _ = xs[1].([]any)');
        expect(out).toContain('var row, _ = xs[i].([]any)');
    });

    test('this.options and this.markets_by_id containers', () => {
        const ts = `
class TestExchange {
    options: any = {};
    markets_by_id: any = {};
    safeString (d: any, k: any, def?: any): any { return def; }
    safeList (d: any, k: any, def?: any): any { return def; }
    foo (id: any) {
        const marketId = this.safeString (id, 'id');
        const chains = this.safeList (this.options, 'chains', []);
        const mkts = this.safeList (this.markets_by_id, marketId, []);
        return chains.length + mkts.length;
    }
}
`;
        const out = transpileGo(ts);
        expect(out).not.toContain('SafeListTyped(');
        expect(out).toContain('var chains, _ = this.Options["chains"].([]any)');
        expect(out).toContain('if marketId != nil {');
        expect(out).toContain('mkts, _ = this.Markets_by_id[*marketId].([]any)');
    });

    test('indexed map, indexed slice, and this.safeDict containers', () => {
        const ts = `
class TestExchange {
    safeDict (d: any, k: any, def?: any): any { return def; }
    safeList (d: any, k: any, def?: any): any { return def; }
    foo (raw: any) {
        const currency = this.safeDict (raw, 'c', {});
        const spots = this.safeList (currency['info'], 'spot', []);
        const events = this.safeList (raw, 'events', []);
        const orders = this.safeList (raw, 'orders', []);
        let n = spots.length;
        for (let i = 0; i < events.length; i++) {
            const mkts = this.safeList (events[i], 'markets', []);
            n += mkts.length;
        }
        for (let j = 0; j < orders.length; j++) {
            const logs = this.safeList (this.safeDict (orders, j), 'logs', []);
            n += logs.length;
        }
        return n;
    }
}
`;
        const out = transpileGo(ts);
        expect(out).not.toContain('SafeListTyped(currency');
        expect(out).not.toContain('SafeListTyped(events[i]');
        expect(out).not.toContain('SafeListTyped(this.SafeDict(');
        expect(out).toContain('if spotsDict, ok := currency["info"].(map[string]any); ok {');
        expect(out).toContain('if mktsDict, ok := events[i].(map[string]any); ok {');
        expect(out).toContain('if logsDict, ok := this.SafeDict(orders, j).(map[string]any); ok {');
    });

    test('lowered SafeListTyped locals emit no DerefScalar on element reads', () => {
        const ts = `
class TestExchange {
    markets_by_id: any = {};
    safeString (d: any, k: any, def?: any): any { return def; }
    safeList (d: any, k: any, def?: any): any { return def; }
    foo (data: any, id: any) {
        const marketId = this.safeString (id, 'id');
        let first: any = undefined;
        if (marketId !== undefined) {
            const mkts = this.safeList (this.markets_by_id, marketId, []);
            if (mkts.length === 1) {
                first = mkts[0];
            }
        }
        const bids = this.safeList (data, 'bids', []);
        const out: any[] = [];
        for (let i = 0; i < bids.length; i++) {
            const bid = this.safeList (bids, i, []);
            out.push ([ bid[1], bid[2] ]);
        }
        return [ first, out ];
    }
}
`;
        const out = transpileGo(ts);
        expect(out).not.toContain('SafeListTyped(this.Markets_by_id');
        expect(out).not.toContain('SafeListTyped(bids, i)');
        expect(out).not.toContain('DerefScalar(');
    });

    test('safeDict(this.orderbooks, symbol) and IOrderBookSide loop reads', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h105g07-ob-'));
        try {
            const srcDir = path.join(dir, 'ts', 'src');
            fs.mkdirSync(path.join(srcDir, 'base'), { recursive: true });
            fs.mkdirSync(path.join(srcDir, 'pro'), { recursive: true });
            fs.writeFileSync(path.join(srcDir, 'base', 'Exchange.ts'), `
export type Dictionary<T> = { [key: string]: T };
export type Str = string | undefined;
export class WsOrderBook { bids: any; asks: any; }
export class Exchange {
    orderbooks: Dictionary<WsOrderBook> = {};
    safeString (d: any, k: any, def?: any): any { return def; }
    safeSymbol (id: any): Str { return id; }
    safeDict (d: any, k: any, def?: any): any { return def; }
    safeList (d: any, k: any, def?: any): any { return def; }
}
`);
            const proFile = path.join(srcDir, 'pro', 'ex.ts');
            fs.writeFileSync(proFile, `
import { Exchange } from '../base/Exchange.js';
export default class ex extends Exchange {
    handleChecksum (subscription: any) {
        const marketId = this.safeString (subscription, 'symbol', '');
        const symbol = this.safeSymbol (marketId);
        const book = this.safeDict (this.orderbooks, symbol);
        if (book === undefined) {
            return 0;
        }
        const bids = book['bids'];
        let n = 0;
        for (let i = 0; i < 10; i++) {
            const bid = this.safeList (bids, i);
            if (bid !== undefined) {
                n += bid.length;
            }
        }
        return n;
    }
}
`);
            const t = new Transpiler({
                verbose: false,
                go: {
                    orderBook: {
                        classes: [ 'WsOrderBook' ],
                        constructors: [ 'orderBook' ],
                        cacheReaders: [ 'safeValue' ],
                        type: 'OrderBookInterface',
                        sideType: 'IOrderBookSide',
                        unbox: 'OrderBookTyped',
                        sides: { asks: 'GetAsks', bids: 'GetBids' },
                    },
                },
            });
            installCcxtGoHooks(t.goTranspiler);
            const out = t.transpileGoByPath(proFile).content;
            expect(out).not.toContain('SafeMapTyped(');
            expect(out).not.toContain('SafeListTyped(');
            expect(out).toContain('var book OrderBookInterface');
            expect(out).toContain('book = this.Orderbooks[*symbol]');
            expect(out).toContain('var bids IOrderBookSide = book.GetBids()');
            expect(out).toContain('if bidData := bids.GetData(); i >= 0 && i < len(bidData) {');
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    test('Promise.all awaited []any container and TradingView/CustomParseOrderBook dict params', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h105g07-dict-'));
        try {
            const srcDir = path.join(dir, 'ts', 'src');
            fs.mkdirSync(path.join(srcDir, 'base'), { recursive: true });
            const baseFile = path.join(srcDir, 'base', 'Exchange.ts');
            fs.writeFileSync(baseFile, `
export type Dict = { [key: string]: any };
export class Exchange {
    safeList (d: any, k: any, def?: any): any { return def; }
    safeDict (d: any, k: any, def?: any): any { return def; }
    safeDict2 (d: any, k1: any, k2: any, def?: any): any { return def; }
    convertTradingViewToOHLCV (ohlcvs: any, timestamp = 't'): any[] {
        const ts = this.safeList (ohlcvs, timestamp, []);
        return ts;
    }
    parseTradingViewOHLCV (ohlcvs: any): any[] {
        return this.convertTradingViewToOHLCV (ohlcvs);
    }
}
`);
            const exFile = path.join(srcDir, 'ex.ts');
            fs.writeFileSync(exFile, `
import { Exchange, Dict } from './base/Exchange.js';
export default class ex extends Exchange {
    async fetchIt (response: any) {
        const result: Dict = this.safeDict (response, 'result', {});
        const book = this.safeDict2 (result, 'book', 'orderbook_p', {});
        const ob = this.customParseOrderBook (book);
        const ohlcvs = this.parseTradingViewOHLCV (result);
        return [ ob, ohlcvs ];
    }
    customParseOrderBook (orderbook: Dict): Dict {
        const sides: string[] = [ 'bids', 'asks' ];
        let n = 0;
        for (let i = 0; i < sides.length; i++) {
            const side = sides[i];
            const bidasks = this.safeList (orderbook, side, []);
            n += bidasks.length;
        }
        return { 'n': n };
    }
    async fetchAll (promises: any[]) {
        const responses = await Promise.all (promises);
        const rows = this.safeList (responses[0], 'data', []);
        return rows.length;
    }
}
`);
            const t = new Transpiler({ verbose: false, go: {} });
            installCcxtGoHooks(t.goTranspiler);
            installCcxtGoDictParams(t.goTranspiler);
            const baseOut = t.transpileGoByPath(baseFile).content;
            expect(baseOut).toContain('ConvertTradingViewToOHLCV(ohlcvs map[string]any');
            expect(baseOut).toContain('ParseTradingViewOHLCV(ohlcvs map[string]any');
            expect(baseOut).not.toContain('SafeListTyped(ohlcvs, timestamp)');
            const exOut = t.transpileGoByPath(exFile).content;
            expect(exOut).toContain('CustomParseOrderBook(orderbook map[string]any');
            expect(exOut).not.toContain('SafeListTyped(orderbook, side)');
            expect(exOut).not.toContain('SafeListTyped(responses[0]');
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    test('negative: untyped any container keeps SafeListTyped', () => {
        const ts = `
class TestExchange {
    safeList (d: any, k: any, def?: any): any { return def; }
    foo (x: any, k: any) {
        const a = this.safeList (x, k, []);
        const b = this.safeList (x, 0, []);
        return a.length + b.length;
    }
}
`;
        const out = transpileGo(ts);
        expect(out).toContain('SafeListTyped(x, k)');
        expect(out).toContain('SafeListTyped(x, 0)');
    });
});
