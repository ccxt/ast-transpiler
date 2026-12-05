import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';
import { installCcxtGoHooks, installCcxtGoLocalTypes, installCcxtGoParamTypes } from '../src/goTranspiler';

describe('Go concrete optional bool-default typing (GetArgBool elimination)', () => {
    function makeTranspiler() {
        const t = new Transpiler({ verbose: false, go: { useTypeScriptChecker: true, unifiedNullableStringParams: { market: [0] } } });
        installCcxtGoLocalTypes(t.goTranspiler);
        installCcxtGoHooks(t.goTranspiler);
        installCcxtGoParamTypes(t.goTranspiler);
        return t;
    }

    function transpileFile(relPath: string, source: string, extraFiles: Record<string, string> = {}): string {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h141g01-'));
        try {
            for (const [ extraRel, extraSrc ] of Object.entries(extraFiles)) {
                const p = path.join(dir, extraRel);
                fs.mkdirSync(path.dirname(p), { recursive: true });
                fs.writeFileSync(p, extraSrc);
            }
            const file = path.join(dir, relPath);
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, source);
            const t = makeTranspiler();
            return t.transpileGoByPath(file).content;
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }

    test('base optional bool-default methods print concrete params and default-filled callers with zero GetArgBool', () => {
        const out = transpileFile('ts/src/base/Exchange.ts', `
            type Int = number | undefined;
            type Str = string | undefined;
            type Dict = { [key: string]: any };
            class Exchange {
                filterByLimit (array: any, limit: Int = undefined, key: any = 'timestamp', fromStart: boolean = false): any {
                    if (fromStart) {
                        return array;
                    }
                    return limit;
                }
                parseOHLCVs (ohlcvs: any, market: any = undefined, timeframe: string = '1m', since: Int = undefined, limit: Int = undefined, tail: boolean = false): any {
                    if (tail) {
                        return ohlcvs;
                    }
                    return this.filterByLimit (ohlcvs, limit);
                }
                caller (rows: any): any {
                    return this.parseOHLCVs (rows);
                }
            }
        `);
        expect(out).toContain('func (this *Exchange) FilterByLimit(array any, limit *int64, key any, fromStart bool) any');
        expect(out).toContain('func (this *Exchange) ParseOHLCVs(ohlcvs any, market any, timeframe string, since *int64, limit *int64, tail bool) any');
        expect(out).toContain('this.FilterByLimit(ohlcvs, limit, "timestamp", false)');
        expect(out).toContain('this.ParseOHLCVs(rows, nil, "1m", nil, nil, false)');
        expect(out).not.toContain('GetArgBool');
    });

    test('bybit getUrlByMarketType takes concrete *string/bool/string/map and takes address of marketSymbols(..., false)[0]', () => {
        const baseSrc = `
            type Str = string | undefined;
            type Bool = boolean | undefined;
            type Strings = string[] | undefined;
            type Dict = { [key: string]: any };
            export default class Exchange {
                markets: any;
                async loadMarkets (reload: boolean = false, params: Dict = {}): Promise<Dict> { return params; }
                marketSymbols (symbols: Strings = undefined, type: Str = undefined, allowEmpty: boolean = true, sameTypeOnly: boolean = false, sameSubTypeOnly: boolean = false): string[] { return []; }
            }
        `;
        const out = transpileFile('ts/src/pro/bybit.ts', `
            import Exchange from '../base/Exchange.js';
            type Str = string | undefined;
            type Bool = boolean | undefined;
            type Strings = string[] | undefined;
            type Dict = { [key: string]: any };
            class bybit extends Exchange {
                async getUrlByMarketType (symbol: Str = undefined, isPrivate: Bool = false, method: Str = undefined, params: Dict = {}): Promise<string> {
                    const accessibility: string = (isPrivate) ? 'private' : 'public';
                    const methodValue: Str = (method === undefined) ? '' : method;
                    return accessibility + methodValue;
                }
                async watchTickers (symbols: Strings = undefined, params: Dict = {}): Promise<string> {
                    const symbolsValue: Strings = this.marketSymbols (symbols, undefined, false);
                    return await this.getUrlByMarketType (symbolsValue[0], false, 'watchTickers', params);
                }
                async unWatchTradesForSymbols (symbols: string[], params: Dict = {}): Promise<string> {
                    const symbolsNormalized: string[] = this.marketSymbols (symbols, undefined, false, true);
                    return await this.getUrlByMarketType (symbolsNormalized[0], false, 'unWatchTradesForSymbols', params);
                }
            }
        `, { 'ts/src/base/Exchange.ts': baseSrc });
        expect(out).toContain('func (this *bybit) GetUrlByMarketType(symbol *string, isPrivate bool, method string, params map[string]any)');
        expect(out).toContain('this.GetUrlByMarketType(&symbolsValue[0], false, "watchTickers", params)');
        expect(out).toContain('this.GetUrlByMarketType(&symbolsNormalized[0], false, "unWatchTradesForSymbols", params)');
        expect(out).not.toContain('GetUrlByMarketType(symbolsValue[0]');
        expect(out).not.toContain('GetUrlByMarketType(symbolsNormalized[0]');
        expect(out).not.toContain('GetValue(symbolsValue, 0)');
        expect(out).not.toContain('GetValue(symbolsNormalized, 0)');
        expect(out).not.toContain('GetArgBool');
    });

    test('negative: marketSymbols with allowEmpty=true or index 1 does not skip bounds guard', () => {
        const baseSrc = `
            type Str = string | undefined;
            type Strings = string[] | undefined;
            export default class Exchange {
                marketSymbols (symbols: Strings = undefined, type: Str = undefined, allowEmpty: boolean = true, sameTypeOnly: boolean = false, sameSubTypeOnly: boolean = false): string[] { return []; }
            }
        `;
        const out = transpileFile('ts/src/pro/bybit.ts', `
            import Exchange from '../base/Exchange.js';
            type Strings = string[] | undefined;
            class bybit extends Exchange {
                readAllowEmpty (symbols: Strings = undefined): any {
                    const syms: string[] = this.marketSymbols (symbols, undefined, true);
                    return syms[0];
                }
                readIndexOne (symbols: Strings = undefined): any {
                    const syms: string[] = this.marketSymbols (symbols, undefined, false);
                    return syms[1];
                }
            }
        `, { 'ts/src/base/Exchange.ts': baseSrc });
        expect(out).not.toContain('return syms[0]');
        expect(out).not.toContain('return syms[1]');
        expect(out).toContain('return GetValue(syms, 0)');
        expect(out).toContain('return GetValue(syms, 1)');
    });

    test('test helpers with optional bool-default emit concrete bool params and zero GetArgBool', () => {
        const out = transpileFile('ts/src/test/Exchange/base/test.sharedMethods.ts', `
            function assertCurrencyCode (exchange: any, skippedProperties: any, method: any, entry: any, actualCode: any, expectedCode: any = undefined, allowNull: boolean = true) {
                if (allowNull) {
                    return expectedCode;
                }
                return actualCode;
            }
            function runCheck (exchange: any, skippedProperties: any, method: any, entry: any) {
                return assertCurrencyCode (exchange, skippedProperties, method, entry, 'BTC');
            }
        `);
        expect(out).toContain('func AssertCurrencyCode(exchange any, skippedProperties any, method any, entry any, actualCode any, expectedCode any, allowNull bool)');
        expect(out).toContain('AssertCurrencyCode(exchange, skippedProperties, method, entry, "BTC", nil, true)');
        expect(out).not.toContain('GetArgBool');
    });

    test('narrowed string local from safeString is passed directly to string slot without deref', () => {
        const baseSrc = `
            export default class Exchange {
                timeframes: any;
                safeString (obj: any, key: any, defaultValue: any = undefined): any { return defaultValue; }
                parseOHLCVs (ohlcvs: any[], market: any = undefined, timeframe: string = '1m', since: any = undefined, limit: any = undefined, tail: boolean = false): any[] {
                    return ohlcvs;
                }
            }
        `;
        const out = transpileFile('ts/src/hibachi.ts', `
            import Exchange from './base/Exchange.js';
            class hibachi extends Exchange {
                fetchA (klines: any[], market: any, timeframe: string = '1m'): any[] {
                    const timeframeValue: string = this.safeString (this.timeframes, timeframe, timeframe);
                    return this.parseOHLCVs (klines, market, timeframeValue);
                }
                fetchB (klines: any[], market: any, timeframe: string = '1m'): any[] {
                    const interval = this.safeString (this.timeframes, timeframe, timeframe);
                    return this.parseOHLCVs (klines, market, interval);
                }
            }
        `, { 'ts/src/base/Exchange.ts': baseSrc });
        expect(out).toContain('var timeframeValue string = *this.SafeString(this.Timeframes, timeframe, timeframe)');
        expect(out).toContain('this.ParseOHLCVs(klines, market, timeframeValue, nil, nil, false)');
        expect(out).not.toContain('*timeframeValue');
        expect(out).toContain('var interval *string = this.SafeString(this.Timeframes, timeframe, timeframe)');
        expect(out).toContain('this.ParseOHLCVs(klines, market, *interval, nil, nil, false)');
    });

    test('bybit cleanParams returns map[string]any and coinbase unSubscribe takes concrete string', () => {
        const baseSrc = `
            type Str = string | undefined;
            type Dict = { [key: string]: any };
            export default class Exchange {
                omit (obj: Dict, keys: any): Dict { return obj; }
                symbol (s: Str): string { return ''; }
                market (symbol: Str): Dict { if (symbol === undefined) { return {}; } return {}; }
            }
        `;
        const bybitOut = transpileFile('ts/src/pro/bybit.ts', `
            import Exchange from '../base/Exchange.js';
            type Dict = { [key: string]: any };
            class bybit extends Exchange {
                cleanParams (params: Dict): Dict {
                    const paramsOmitted: Dict = this.omit (params, [ 'type' ]);
                    return paramsOmitted;
                }
                async getUrlByMarketType (symbol: string | undefined = undefined, isPrivate: boolean | undefined = false, method: string | undefined = undefined, params: Dict = {}): Promise<string> {
                    return isPrivate ? 'a' : 'b';
                }
                async caller (params: Dict = {}): Promise<string> {
                    const paramsValue: Dict = this.cleanParams (params);
                    return await this.getUrlByMarketType (undefined, false, 'watchTrades', paramsValue);
                }
            }
        `, { 'ts/src/base/Exchange.ts': baseSrc });
        expect(bybitOut).toContain('func (this *bybit) CleanParams(params map[string]any) map[string]any');
        expect(bybitOut).toContain('var paramsValue map[string]any = this.CleanParams(params)');

        const cbOut = transpileFile('ts/src/pro/coinbase.ts', `
            import Exchange from '../base/Exchange.js';
            type Str = string | undefined;
            class coinbase extends Exchange {
                async unSubscribe (topic: string, name: string, isPrivate: boolean = false, symbol: Str = undefined) {
                    if (symbol !== undefined) {
                        const m = this.market (symbol);
                        return name + '::' + symbol;
                    }
                    return name;
                }
                async unWatchOrders (symbol: Str = undefined) {
                    return await this.unSubscribe ('orders', 'user', true, this.symbol (symbol));
                }
            }
        `, { 'ts/src/base/Exchange.ts': baseSrc });
        expect(cbOut).toContain('func (this *coinbase) UnSubscribe(topic string, name string, isPrivate bool, symbol string)');
        expect(cbOut).toContain('if symbol != ""');
        expect(cbOut).toContain('this.Market(&symbol)');
        expect(cbOut).toContain('this.UnSubscribe("orders", "user", true, this.Symbol(symbol))');
    });

    test('handleRouteAndParams alias local upgrades with its downstream map[string]any local', () => {
        const baseSrc = `
            type Dict = { [key: string]: any };
            export default class Exchange {
                extend (a: any, b: any): Dict { return {}; }
                handleRouteAndParams (methodName: string, params: Dict = {}): Dict { return params; }
            }
        `;
        const out = transpileFile('ts/src/pro/coinbaseinternational.ts', `
            import Exchange from '../base/Exchange.js';
            type Dict = { [key: string]: any };
            class coinbaseinternational extends Exchange {
                async requestWs (method: string, params: Dict = {}, isPrivate: boolean = false) {
                    return params;
                }
                async cancelAllOrdersWs (params: Dict = {}) {
                    const paramsResolved = this.handleRouteAndParams ('cancelAllOrdersWs', params);
                    let paramsRequest: Dict = paramsResolved;
                    paramsRequest = this.extend ({ 'a': 1 }, paramsResolved);
                    return await this.requestWs ('m', paramsRequest, true);
                }
            }
        `, { 'ts/src/base/Exchange.ts': baseSrc });
        expect(out).toContain('var paramsResolved map[string]any = this.HandleRouteAndParams("cancelAllOrdersWs", params)');
        expect(out).toContain('var paramsRequest map[string]any = paramsResolved');
    });

    test('negative: generic unspec method keeps GetArgBool binding unchanged', () => {
        const out = transpileFile('ts/src/custom.ts', `
            class Custom {
                helper (params: any, flag: boolean = false): number {
                    if (flag) {
                        return 1;
                    }
                    return 0;
                }
            }
        `);
        expect(out).toContain('var flag bool = GetArgBool(optionalArgs, 0, false)');
    });
});
