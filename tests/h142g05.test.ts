import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';

function makeTranspiler () {
    return new Transpiler({
        'verbose': false,
        'go': {
            'parser': { 'NUM_LINES_END_FILE': 0 },
        },
    });
}

function transpileFile (relPath: string, source: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h142g05-'));
    try {
        const file = path.join(dir, relPath);
        fs.mkdirSync(path.dirname(file), { 'recursive': true });
        fs.writeFileSync(file, source);
        const t = makeTranspiler();
        return t.transpileGoByPath(file).content;
    } finally {
        fs.rmSync(dir, { 'recursive': true, 'force': true });
    }
}

describe('H142-G05: Go test concrete slice/string/map typing (IsArray, IsString, InOp, GetArrayLength)', () => {
    test('positive: exchange.safeList and removeRepeatedElementsFromArray type as []any with native len', () => {
        const out = transpileFile('ts/src/test/Exchange/test.sample.ts', `
            class Exchange {
                safeList (o: any, k: any, d?: any): any { return d; }
                removeRepeatedElementsFromArray (a: any[], b: boolean): any[] { return a; }
            }
            function testSample (exchange: Exchange, entry: any) {
                const trades = exchange.safeList (entry, 'trades');
                if (trades !== undefined) {
                    for (let i = 0; i < trades.length; i++) {
                        const x = trades[i];
                    }
                }
                const bids = exchange.safeList (entry, 'bids', []);
                const bidsLength = bids.length;
                const res1 = exchange.removeRepeatedElementsFromArray (bids, false);
                return res1.length + bidsLength;
            }
        `);
        expect(out).toContain('trades, _ := exchange.SafeList(entry, "trades").([]any)');
        expect(out).toContain('bids, _ := exchange.SafeList(entry, "bids", []any{}).([]any)');
        expect(out).toContain('res1, _ := exchange.RemoveRepeatedElementsFromArray(bids, false).([]any)');
        expect(out).toContain('len(trades)');
        expect(out).toContain('len(bids)');
        expect(out).toContain('len(res1)');
        expect(out).not.toContain('GetArrayLength(');
    });

    test('positive: testMainClass.skippedMethods, getExchangeCode, !IsString else-if, and SafeDict InOp lower natively', () => {
        const out = transpileFile('ts/src/test/tests.ts', `
            type Dict = Record<string, any>;
            type Strings = string[] | undefined;
            class Exchange {
                currencies: Dict = {};
                safeDict (o: any, k: any, d?: any): any { return d; }
            }
            class testMainClass {
                skippedMethods: Dict = {};
                wsTests = false;
                init (exchange: Exchange, cfg: any) {
                    this.skippedMethods = exchange.safeDict (cfg, 'skipMethods', {});
                }
                getSkips (exchange: Exchange, mName: string) {
                    if (mName in this.skippedMethods) {
                        if (typeof this.skippedMethods[mName] === 'string') {
                            return this.skippedMethods[mName];
                        }
                    }
                    if ((mName in this.skippedMethods) && (typeof this.skippedMethods[mName] === 'string')) {
                        return this.skippedMethods[mName];
                    }
                    const sapiGet = exchange.safeDict (this.skippedMethods, 'get', {});
                    assert ('a' in sapiGet);
                    return {};
                }
                testHas (wSkips: any, fSkips: any) {
                    if (this.wsTests && !(typeof wSkips === 'string')) {
                        return 1;
                    } else if (!this.wsTests && !(typeof fSkips === 'string')) {
                        return 2;
                    }
                    return 0;
                }
                getExchangeCode (exchange: any, codes: Strings = undefined) {
                    if (codes === undefined) {
                        codes = [ 'BTC', 'ETH' ];
                    }
                    for (let i = 0; i < codes.length; i++) {
                        if (codes[i] in exchange.currencies) {
                            return codes[i];
                        }
                    }
                    return codes[0];
                }
            }
        `);
        expect(out).toContain('SkippedMethods');
        expect(out).toContain('map[string]any');
        expect(out).toContain('this.SkippedMethods, _ = exchange.SafeDict(cfg, "skipMethods", map[string]any{}).(map[string]any)');
        expect(out).toContain('_, isStr2 := this.SkippedMethods[mName].(string); isStr2');
        expect(out).toContain('sapiGet, _ := exchange.SafeDict(this.SkippedMethods, "get", map[string]any{}).(map[string]any)');
        expect(out).toContain('_, ok := exchange.Currencies[codes[i]]; ok');
        expect(out).toContain('len(codes)');
        expect(out).not.toContain('InOp(');
        expect(out).not.toContain('IsString(');
        expect(out).not.toContain('GetArrayLength(');
        expect(out).not.toContain('func() bool');
    });

    test('positive: IsArray, IsString, InOp, and native comparisons in test.sharedMethods', () => {
        const out = transpileFile('ts/src/test/Exchange/base/test.sharedMethods.ts', `
            type Dict = Record<string, any>;
            class Exchange {
                safeValue (o: any, k: any): any { return undefined; }
                isDictionary (v: any): boolean { return false; }
            }
            function assertType (exchange: Exchange, skippedProperties: Dict, entry: any, key: any, format: any) {
                if (key in skippedProperties) {
                    return undefined;
                }
                const a = exchange.safeValue (entry, key);
                const b = exchange.safeValue (format, key);
                const same_string = (typeof a === 'string') && (typeof b === 'string');
                const same_array = Array.isArray (a) && Array.isArray (b);
                let empty = false;
                const formatKeyVal = b;
                if (Array.isArray (formatKeyVal)) {
                    const n = formatKeyVal.length;
                    empty = (n === 0);
                }
                return same_string || same_array || empty;
            }
            function assertNonEmtpyArray (exchange: Exchange, skippedProperties: Dict, method: string, entry: any) {
                assert (Array.isArray (entry), 'not array');
                assert (entry.length > 0, 'empty');
            }
            function assertTimestampOrder (exchange: Exchange, method: string, codeOrSymbol: any, items: any[], ascending = true) {
                for (let i = 0; i < items.length; i++) {
                    const cur = items[i];
                }
            }
        `);
        expect(out).toContain('func AssertTimestampOrder[T any](');
        expect(out).toContain('reflect.TypeOf(entry).Kind() == reflect.Slice');
        expect(out).toContain('(reflect.ValueOf(entry).Len() > 0)');
        expect(out).toContain('reflect.ValueOf(formatKeyVal).Len()');
        expect(out).toContain('len(items)');
        expect(out).not.toContain('IsGreaterThan(');
        expect(out).not.toContain('IsArray(');
        expect(out).not.toContain('IsString(');
        expect(out).not.toContain('InOp(');
        expect(out).not.toContain('GetArrayLength(');
    });

    test('positive: symbolForMarket *string ternary lowers market InOp cleanly in test.position/test.ticker', () => {
        const out = transpileFile('ts/src/test/Exchange/base/test.position.ts', `
            type Dict = Record<string, any>;
            class Exchange {
                markets: Dict = {};
                safeString (o: any, k: any): string | undefined { return undefined; }
                market (s: string): any { return undefined; }
            }
            function testPosition (exchange: Exchange, entry: any, symbol: any) {
                const symbolForMarket = (symbol !== undefined) ? symbol : exchange.safeString (entry, 'symbol');
                let market: any = undefined;
                if ((symbolForMarket !== undefined) && (exchange.markets !== undefined) && (symbolForMarket in exchange.markets)) {
                    market = exchange.market (symbolForMarket);
                }
                return market;
            }
        `);
        expect(out).toContain('var symbolForMarket *string');
        expect(out).toContain('symbolForMarket = SafeStringPtr(symbol)');
        expect(out).toContain('exchange.Markets[*symbolForMarket]');
        expect(out).not.toContain('InOp(');
    });

    test('positive: testOrderBook keeps bids/asks polymorphic with reflect Len', () => {
        const out = transpileFile('ts/src/test/Exchange/base/test.orderBook.ts', `
            class Exchange {
                safeList (o: any, k: any, d?: any): any { return d; }
            }
            function testOrderBook (exchange: Exchange, orderbook: any) {
                const bids = exchange.safeList (orderbook, 'bids', []);
                const bidsLength = bids.length;
                return bidsLength;
            }
        `);
        expect(out).toContain('var bids any = exchange.SafeList(orderbook, "bids", []any{})');
        expect(out).toContain('reflect.ValueOf(bids).Len()');
        expect(out).not.toContain('GetArrayLength(');
    });

    test('negative: non-test exchange sources are unaffected by H142-G05 test rules', () => {
        const out = transpileFile('ts/src/sample.ts', `
            class sample {
                foo (x: any, y: any) {
                    if (Array.isArray (x)) {
                        return x.length;
                    }
                    if (typeof y === 'string') {
                        return y;
                    }
                    return undefined;
                }
            }
        `);
        expect(out).not.toContain('reflect.TypeOf');
        expect(out).not.toContain('reflect.ValueOf');
        expect(out).not.toContain('y.(string)');
    });
});
