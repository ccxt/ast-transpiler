import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';
import { installCcxtGoHooks, installCcxtGoLocalTypes, installCcxtGoParamTypes } from '../src/goTranspiler';

describe('hx12 H142-G01: concrete typed unified fetch* parameters (GetArgInt64 elimination)', () => {
    function makeTranspiler(extraGoConfig: Record<string, any> = {}) {
        const t = new Transpiler({
            'verbose': false,
            'go': {
                'useTypeScriptChecker': true,
                'unifiedStringParams': { 'fetchOHLCV': [ 0 ], 'fetchTrades': [ 0 ] },
                'unifiedNullableStringParams': { 'fetchOrders': [ 0 ], 'fetchOpenOrders': [ 0 ], 'fetchClosedOrders': [ 0 ], 'fetchMyTrades': [ 0 ], 'market': [ 0 ] },
                ...extraGoConfig,
            },
        });
        installCcxtGoLocalTypes(t.goTranspiler);
        installCcxtGoHooks(t.goTranspiler);
        installCcxtGoParamTypes(t.goTranspiler);
        return t;
    }

    function transpileFile(relPath: string, source: string, extraGoConfig: Record<string, any> = {}): string {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h142g01-'));
        try {
            const file = path.join(dir, relPath);
            fs.mkdirSync(path.dirname(file), { 'recursive': true });
            fs.writeFileSync(file, source);
            const t = makeTranspiler(extraGoConfig);
            return t.transpileGoByPath(file).content;
        } finally {
            fs.rmSync(dir, { 'recursive': true, 'force': true });
        }
    }

    test('fetchOHLCV, fetchOrders, fetchOpenOrders, fetchClosedOrders, fetchMyTrades, fetchTrades emit concrete params with zero GetArgInt64', () => {
        const out = transpileFile('ts/src/ex.ts', `
            type Dict = { [key: string]: any };
            type Int = number | undefined;
            type Str = string | undefined;
            class ex {
                extend (a: any, b: any): Dict { return a; }
                market (s: Str): Dict { return {}; }
                async fetchOHLCV (symbol: string, timeframe: string = '1m', since: Int = undefined, limit: Int = 100, params: Dict = {}): Promise<any[]> {
                    const request: Dict = { 'limit': (limit === undefined) ? 10000 : Math.min (limit, 10000), 'tf': timeframe };
                    return [ request, since, params ];
                }
                async fetchOrders (symbol: Str = undefined, since: Int = undefined, limit: Int = 100, params: Dict = {}): Promise<any[]> {
                    return [ symbol, since, limit, params ];
                }
                async fetchOpenOrders (symbol: Str = undefined, since: Int = undefined, limit: Int = 100, params: Dict = {}): Promise<any[]> {
                    const request: Dict = { 'state': 'ACTIVE' };
                    return await this.fetchOrders (symbol, since, limit, this.extend (request, params));
                }
                async fetchClosedOrders (symbol: Str = undefined, since: Int = undefined, limit: Int = 25, params: Dict = {}): Promise<any[]> {
                    return await this.fetchOrders (symbol);
                }
                async fetchMyTrades (symbol: Str = undefined, since: Int = undefined, limit: Int = 25, params: Dict = {}): Promise<any[]> {
                    return [ symbol, since, limit, params ];
                }
                async fetchTrades (symbol: string, since: Int = undefined, limit: Int = 1000, params: Dict = {}): Promise<any[]> {
                    const request: Dict = {};
                    if (limit !== undefined) {
                        request['size'] = Math.min (limit, 2000);
                    }
                    return [ request, since, params ];
                }
            }
        `);
        expect(out).not.toContain('GetArgInt64');
        expect(out).not.toContain('optionalArgs');
        expect(out).toContain('func (this *ex) FetchOHLCV(symbol string, timeframeArg *string, since *int64, limitArg *int64, params map[string]any)');
        expect(out).toContain('go this.fetchOHLCVBody(ch, symbol, timeframeArg, since, limitArg, params)');
        expect(out).toContain('var timeframe string = "1m"');
        expect(out).toContain('if timeframeArg != nil {');
        expect(out).toContain('var limit int64 = 100');
        expect(out).toContain('if limitArg != nil {');
        expect(out).toContain('if params == nil {');
        expect(out).toContain('min(limit, 10000)');
        expect(out).toContain('func (this *ex) FetchOrders(symbol *string, since *int64, limitArg *int64, params map[string]any)');
        expect(out).toContain('this.FetchOrders(symbol, since, &limit, this.Extend(request, params))');
        expect(out).toContain('this.FetchOrders(symbol, nil, nil, map[string]any{})');
        expect(out).toContain('func (this *ex) FetchMyTrades(symbol *string, since *int64, limitArg *int64, params map[string]any)');
        expect(out).toContain('func (this *ex) FetchTrades(symbol string, since *int64, limitArg *int64, params map[string]any)');
        expect(out).toContain('var limit int64 = 1000');
        expect(out).toContain('min(limit, 2000)');
    });

    test('nil-defaulted limit keeps direct *int64 param and virtual base call takes &timeframe', () => {
        const out = transpileFile('ts/src/base/Exchange.ts', `
            type Dict = { [key: string]: any };
            type Int = number | undefined;
            class Exchange {
                extend (a: any, b: any): Dict { return a; }
                async fetchOHLCV (symbol: string, timeframe: string = '1h', since: Int = undefined, limit: Int = undefined, params: Dict = {}): Promise<any[]> {
                    return [ symbol, timeframe, since, limit, params ];
                }
                async fetchMarkOHLCV (symbol: string, timeframe: string = '1m', since: Int = undefined, limit: Int = undefined, params: Dict = {}): Promise<any[]> {
                    return await this.fetchOHLCV (symbol, timeframe, since, limit, this.extend ({ 'price': 'mark' }, params));
                }
            }
        `, { 'wrapCallMethods': [ 'fetchOHLCV' ] });
        expect(out).toContain('func (this *Exchange) FetchOHLCV(symbol string, timeframeArg *string, since *int64, limit *int64, params map[string]any)');
        expect(out).toContain('var timeframe string = "1h"');
        expect(out).not.toContain('limitArg');
        expect(out).toContain('<-this.callInternal("fetchOHLCV", symbol, &timeframe, since, limit, this.Extend(map[string]any{');
    });

    test('test-tier callers type chosenTimeframeKey as string, fill missing defaults, and hoist literal ptr args', () => {
        const out = transpileFile('ts/src/test/Exchange/test.fetchOHLCV.ts', `
            import assert from 'assert';
            async function testFetchOHLCV (exchange: any, skippedProperties: object, symbol: string) {
                const timeframeKeys = Object.keys (exchange.timeframes);
                assert (timeframeKeys.length > 0, 'no timeframes');
                let chosenTimeframeKey = '1m';
                if (!exchange.inArray (chosenTimeframeKey, timeframeKeys)) {
                    chosenTimeframeKey = timeframeKeys[0];
                }
                const ohlcvs = await exchange.fetchOHLCV (symbol, chosenTimeframeKey, undefined, undefined);
                const fallback = await exchange.fetchOHLCV (symbol, '1d', undefined, 5);
                const trades = await exchange.fetchTrades (symbol, undefined, 12000);
                const orders = await exchange.fetchOrders (symbol);
                return [ ohlcvs, fallback, trades, orders ];
            }
        `);
        expect(out).toContain('var chosenTimeframeKey string = "1m"');
        expect(out).toContain('chosenTimeframeKey = timeframeKeys[0]');
        expect(out).not.toContain('func() any {');
        expect(out).toContain('exchange.FetchOHLCV(symbol, &chosenTimeframeKey, nil, nil, map[string]any{})');
        expect(out).toContain('var argTimeframe string = "1d"');
        expect(out).toContain('var argLimit int64 = 5');
        expect(out).toContain('exchange.FetchOHLCV(symbol, &argTimeframe, nil, &argLimit, map[string]any{})');
        expect(out).toContain('var argLimit2 int64 = 12000');
        expect(out).toContain('exchange.FetchTrades(symbol, nil, &argLimit2, map[string]any{})');
        expect(out).toContain('exchange.FetchOrders(&symbol, nil, nil, map[string]any{})');
    });

    test('negative: non-fetch method with numeric default never emits deleted GetArgInt64 and mismatched fetch arity stays optionalArgs', () => {
        const out = transpileFile('ts/src/ex.ts', `
            type Int = number | undefined;
            class ex {
                async customLimit (symbol: string, limit: Int = 100): Promise<any> {
                    return [ symbol, limit ];
                }
                async fetchOrders (symbol: any = undefined, extra: any = undefined): Promise<any[]> {
                    return [ symbol, extra ];
                }
            }
        `);
        expect(out).not.toContain('GetArgInt64(');
        expect(out).toContain('CustomLimit(symbol any, optionalArgs ...any)');
        expect(out).toContain('FetchOrders(optionalArgs ...any)');
    });
});
