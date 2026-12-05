import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';
import { installCcxtGoHooks, installCcxtGoIndexableTypes, installCcxtGoLocalTypes, installCcxtGoParamTypes, installFmGo5OG02 } from '../src/goTranspiler';

function makeTranspiler () {
    const t = new Transpiler ({ 'verbose': false, 'go': { 'useTypeScriptChecker': true, 'unifiedStringParams': { 'fetchLedgerEntry': [ 0 ], 'fetchOHLCV': [ 0 ] } } });
    installCcxtGoLocalTypes (t.goTranspiler, undefined, { 'isRoundNumber': [ 0 ] });
    installCcxtGoIndexableTypes (t.goTranspiler);
    installCcxtGoHooks (t.goTranspiler);
    installCcxtGoParamTypes (t.goTranspiler);
    installFmGo5OG02 (t.goTranspiler);
    return t;
}

function transpileTestFile (relPath: string, code: string): string {
    const tmpDir = fs.mkdtempSync (path.join (os.tmpdir (), 'h142g04-'));
    const full = path.join (tmpDir, relPath);
    fs.mkdirSync (path.dirname (full), { 'recursive': true });
    fs.writeFileSync (full, code);
    try {
        return makeTranspiler ().transpileGoByPath (full).content;
    } finally {
        fs.rmSync (tmpDir, { 'recursive': true, 'force': true });
    }
}

describe ('H142-G04 Go test-tier concrete typing (GetArg, SafeStringPtr, IsBool, IsInt, ToString)', () => {
    test ('testMainClass optional params emit concrete Go signatures without GetArg', () => {
        const out = transpileTestFile ('ts/src/test/tests.ts', `
class testMainClass {
    getExchangeCode (exchange: any, codes: any = undefined) {
        if (codes === undefined) {
            codes = [ 'BTC', 'ETH', 'USDT' ];
        }
        const code = codes[0];
        for (let i = 0; i < codes.length; i++) {
            if (codes[i] in exchange.currencies) {
                return codes[i];
            }
        }
        return code;
    }
    varToString (obj: any = undefined) {
        if (obj === undefined) {
            return 'undefined';
        }
        return obj;
    }
    async testExchangeWsStatically (exchangeName: any, exchangeData: any, testName: any = undefined) {
        const description = exchangeData['description'];
        if (testName !== undefined && testName !== description) {
            return false;
        }
        return true;
    }
    async testExchangeRequestStatically (exchangeName: any, exchangeData: any, testName: any = undefined) {
        const description = exchangeData['description'];
        if (testName !== undefined && testName !== description) {
            return false;
        }
        return true;
    }
    async testExchangeResponseStatically (exchangeName: any, exchangeData: any, testName: any = undefined) {
        const description = exchangeData['description'];
        if (testName !== undefined && testName !== description) {
            return false;
        }
        return true;
    }
    async caller (exchange: any, exchangeName: any, exchangeData: any) {
        const code = this.getExchangeCode (exchange);
        const s = this.varToString (code);
        await this.testExchangeWsStatically (exchangeName, exchangeData);
        await this.testExchangeRequestStatically (exchangeName, exchangeData);
        await this.testExchangeResponseStatically (exchangeName, exchangeData);
        return s;
    }
}
`);
        expect (out).toContain ('GetExchangeCode(exchange any, codes []string)');
        expect (out).toContain ('codes = []string{"BTC", "ETH", "USDT"}');
        expect (out).toContain ('this.GetExchangeCode(exchange, nil)');
        expect (out).toContain ('VarToString(obj any)');
        expect (out).toContain ('TestExchangeWsStatically(exchangeName any, exchangeData any, testName *string)');
        expect (out).toContain ('TestExchangeRequestStatically(exchangeName any, exchangeData any, testName *string)');
        expect (out).toContain ('TestExchangeResponseStatically(exchangeName any, exchangeData any, testName *string)');
        expect (out).toContain ('(*testName != description)');
        expect (out).toContain ('if _, ok := exchange.Currencies[codes[i]]; ok {');
        expect (out).toContain ('if obj == nil {');
        expect (out).not.toContain ('GetArg(');
        expect (out).not.toContain ('func() bool');
    });

    test ('test.sharedMethods optional params emit concrete signatures without GetArg', () => {
        const out = transpileTestFile ('ts/src/test/Exchange/base/test.sharedMethods.ts', `
function concat (a: any = undefined, b: any = undefined) {
    if (a === undefined) {
        return b;
    }
    return a;
}
function exchangeProp (exchange: any, key: string, defaultValue: any = undefined) {
    return exchange.getProperty (exchange, key, defaultValue);
}
function validateTickerExceptionForPercentage (ex: any, exchange: any, ticker: any, ohlcv: any = undefined) {
    if (ohlcv !== undefined) {
        return ohlcv;
    }
    return undefined;
}
function caller (exchange: any) {
    const c = concat ([ 1 ], [ 2 ]);
    const p = exchangeProp (exchange, 'tokenBucket');
    return [ c, p ];
}
`);
        expect (out).toContain ('func Concat(a any, b any)');
        expect (out).toContain ('func ExchangeProp(exchange any, key string, defaultValue any)');
        expect (out).toContain ('func ValidateTickerExceptionForPercentage(ex any, exchange any, ticker any, ohlcv []any)');
        expect (out).toContain ('ExchangeProp(exchange, "tokenBucket", nil)');
        expect (out).not.toContain ('GetArg(');
    });

    test ('SafeStringPtr eliminated for market/currency/symbolForMarket/tickerSymbol/ledgerId', () => {
        const outMarket = transpileTestFile ('ts/src/test/tests.ts', `
class testMainClass {
    runPublicTests (exchange: any, symbols: any) {
        const primarySymbol = exchange.safeString (symbols, 0);
        const tests: any = { 'fetchTicker': [ primarySymbol ] };
        const market = exchange.market (primarySymbol);
        return [ tests, market ];
    }
}
`);
        expect (outMarket).toContain ('var primarySymbol *string = exchange.SafeString(symbols, 0)');
        expect (outMarket).toContain ('exchange.Market(primarySymbol)');
        expect (outMarket).not.toContain ('SafeStringPtr(');

        const outPos = transpileTestFile ('ts/src/test/Exchange/base/test.position.ts', `
type Str = string | undefined;
function testPosition (exchange: any, skippedProperties: object, method: string, entry: object, symbol: Str) {
    const symbolForMarket = (symbol !== undefined) ? symbol : exchange.safeString (entry, 'symbol');
    let market: any = undefined;
    if ((symbolForMarket !== undefined) && (exchange.markets !== undefined) && (symbolForMarket in exchange.markets)) {
        market = exchange.market (symbolForMarket);
    }
    return market;
}
`);
        // H142-G05 lowers symbolForMarket for both string and *string with hasIn
        expect (outPos).toContain ('var symbolForMarket *string');
        expect (outPos).toContain ('if symStr, ok := symbol.(string); ok {');
        expect (outPos).toContain ('if _, hasIn := exchange.Markets[*symbolForMarket]; hasIn {');
        expect (outPos).toContain ('exchange.Market(symbolForMarket)');
        expect (outPos).not.toContain ('SafeStringPtr(');
        expect (outPos).not.toContain ('func() bool');

        const outCur = transpileTestFile ('ts/src/test/Exchange/base/test.sharedMethods.ts', `
function assertValidCurrencyIdAndCode (exchange: any, skippedProperties: object, method: string, entry: object, currencyId: any, currencyCode: any, allowNull = true) {
    const definedValues = (currencyId !== undefined) && (currencyCode !== undefined);
    if (definedValues) {
        const currencyByCode = exchange.currency (currencyCode);
        const currencyById = exchange.safeCurrency (currencyId);
        assert (currencyById['code'] === currencyCode);
        return currencyByCode;
    }
    return undefined;
}
function callCur (exchange: any, skippedProperties: object, method: string, entry: any) {
    assertValidCurrencyIdAndCode (exchange, skippedProperties, method, entry, entry['id'], entry['code'], true);
}
`);
        expect (outCur).toContain ('currencyCode *string');
        expect (outCur).toContain ('exchange.Currency(currencyCode)');
        // H142-G07 types currencyById as map[string]any for native map lookup
        expect (outCur).toContain ('(currencyById["code"] == *currencyCode)');
        expect (outCur).toContain ('exchange.SafeString(entry, "code")');
        expect (outCur).not.toContain ('SafeStringPtr(');

        const outLedger = transpileTestFile ('ts/src/test/Exchange/test.fetchLedgerEntry.ts', `
interface LedgerEntry { id: string | undefined; }
interface Exchange { fetchLedger (code: string): Promise<LedgerEntry[]>; fetchLedgerEntry (id: string): Promise<any>; }
async function testFetchLedgerEntry (exchange: Exchange, skippedProperties: object, code: string) {
    const items = await exchange.fetchLedger (code);
    const length = items.length;
    if (length > 0) {
        const firstItem = items[0];
        const id = firstItem["id"];
        if (id !== undefined) {
            await exchange.fetchLedgerEntry (id);
        }
    }
}
`);
        expect (outLedger).toContain ('if s, ok := firstItem["id"].(string); ok {');
        expect (outLedger).not.toContain ('SafeStringPtr(');

        const outTickers = transpileTestFile ('ts/src/test/Exchange/test.fetchTickers.ts', `
interface Ticker { symbol: string | undefined; }
interface Exchange { fetchOHLCV (symbol: string, timeframe?: string, since?: number, limit?: number): Promise<any>; json (v: any): string; }
async function fetchTickersHelperTest (exchange: Exchange, skippedProperties: object, values: Ticker[]) {
    for (let i = 0; i < values.length; i++) {
        const ticker = values[i];
        try {
            exchange.json (ticker);
        } catch (ex) {
            let ohlcv = undefined;
            const tickerSymbol = ticker['symbol'];
            if (tickerSymbol !== undefined) {
                ohlcv = await exchange.fetchOHLCV (tickerSymbol, '1d', undefined, 5);
            }
            testSharedMethods.validateTickerExceptionForPercentage (ex, exchange, ticker, ohlcv);
        }
    }
}
`);
        expect (outTickers).toContain ('var tickerSymbol *string = exchange.SafeString(ticker, "symbol")');
        expect (outTickers).not.toContain ('SafeStringPtr(');
    });

    test ('testMainClass typeof boolean lowers to native comma-ok without IsBool', () => {
        const out = transpileTestFile ('ts/src/test/tests.ts', `
class testMainClass {
    assertPredictionEvent (exchange: any, event: any) {
        const active = exchange.safeValue (event, 'active');
        if (active !== undefined) {
            assert (typeof active === 'boolean', 'event active must be a bool');
        }
    }
    isEmptyOutputValue (exchange: any, value: any) {
        if ((typeof value === 'string') || (typeof value === 'boolean')) {
            return false;
        }
        return true;
    }
    assertStaticOutput (sanitizedNewOutput: any, sanitizedStoredOutput: any) {
        const isComputedBool = (typeof sanitizedNewOutput === 'boolean');
        const isStoredBool = (typeof sanitizedStoredOutput === 'boolean');
        return isComputedBool === isStoredBool;
    }
}
`);
        expect (out).toContain ('_, isBool := active.(bool)');
        expect (out).toContain ('assert(isBool, "event active must be a bool")');
        // H142-G04 + H142-G05 lower both typeof string and typeof boolean natively
        expect (out).toContain ('_, isStr := value.(string)');
        expect (out).toContain ('if _, isBool := value.(bool); (isStr) || isBool {');
        expect (out).not.toContain ('IsString(');
        expect (out).toContain ('_, isComputedBool := sanitizedNewOutput.(bool)');
        expect (out).toContain ('_, isStoredBool := sanitizedStoredOutput.(bool)');
        expect (out).not.toContain ('IsBool(');
    });

    test ('assertFeeStructure Number.isInteger(key) lowers to comma-ok int check, while assertInteger keeps IsInt', () => {
        const out = transpileTestFile ('ts/src/test/Exchange/base/test.sharedMethods.ts', `
function assertFeeStructure (exchange: any, skippedProperties: object, method: string, entry: object, key: any, allowNull = true) {
    if (Number.isInteger (key)) {
        return true;
    }
    return false;
}
function assertInteger (exchange: any, skippedProperties: object, method: string, entry: object, key: string, allowNull = true) {
    const value = exchange.safeValue (entry, key);
    const isInteger = Number.isInteger (value);
    return isInteger;
}
`);
        expect (out).toContain ('if _, isInt := key.(int); isInt {');
        expect (out).toContain ('var isInteger bool = reflect.ValueOf(value).CanInt() || reflect.ValueOf(value).CanUint()');
    });

    test ('safeDict element .toString() in tests lowers to *exchange.SafeString without ToString', () => {
        const out = transpileTestFile ('ts/src/test/tests.ts', `
class testMainClass {
    testBuilder (exchange: any, action: any) {
        const builder = exchange.safeDict (action, 'builder', {});
        const brokerId = builder['b'].toString ();
        return brokerId;
    }
}
`);
        expect (out).toContain ('var brokerId string = *exchange.SafeString(builder, "b", "")');
        expect (out).not.toContain ('ToString(');
    });

    test ('negative: non-test exchange code is not rewritten by test-tier hooks', () => {
        const out = transpileTestFile ('ts/src/binance.ts', `
class binance {
    checkFlag (active: any, key: any) {
        const isFlag = (typeof active === 'boolean');
        if (Number.isInteger (key)) {
            return isFlag;
        }
        return false;
    }
}
`);
        expect (out).toContain ('IsBool(active)');
        expect (out).toContain ('IsInt(key)');
    });
});
