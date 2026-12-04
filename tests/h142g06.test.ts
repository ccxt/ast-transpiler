import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';
import { installCcxtGoHooks, installCcxtGoLocalTypes, installCcxtGoParamTypes } from '../src/goTranspiler';

function makeTranspiler () {
    const t = new Transpiler ({ 'verbose': false, 'go': { 'useTypeScriptChecker': true } });
    installCcxtGoLocalTypes (t.goTranspiler, undefined, { 'isRoundNumber': [ 0 ] });
    installCcxtGoHooks (t.goTranspiler);
    installCcxtGoParamTypes (t.goTranspiler);
    return t;
}

function transpileTestFile (relPath: string, code: string): string {
    const tmpDir = fs.mkdtempSync (path.join (os.tmpdir (), 'h142g06-'));
    const full = path.join (tmpDir, relPath);
    fs.mkdirSync (path.dirname (full), { 'recursive': true });
    fs.writeFileSync (full, code);
    try {
        return makeTranspiler ().transpileGoByPath (full).content;
    } finally {
        fs.rmSync (tmpDir, { 'recursive': true, 'force': true });
    }
}

describe ('H142-G06 Go test-tier concrete non-pointer and bool typing', () => {
    test ('defaulted exchange.safeBool and safeString locals and conditions emit concrete bool/string without EvalTruthy', () => {
        const out = transpileTestFile ('ts/src/test/tests.ts', `
class testMainClass {
    wsTests: boolean = false;
    info: boolean = false;
    requestTestsFailed: boolean = false;
    runCheck (exchange: any, result: any, market: any) {
        const isDisabled = exchange.safeBool (result, 'disabled', false);
        const disabledString = exchange.safeString (result, 'disabled', '');
        if (isDisabled) {
            return;
        }
        if (disabledString !== '') {
            return;
        }
        if (exchange.safeBool (exchange.has, 'prediction', false)) {
            return;
        }
        if (this.wsTests || this.info || this.requestTestsFailed) {
            return;
        }
        if (exchange.alias) {
            return;
        }
        if (!isSync () && !exchange.inArray ('a', [ 'a', 'b' ]) && !exchange.isEmpty (market) && !exchange.isJsonEncodedObject ('x')) {
            return;
        }
        const exists = ioFileExists ('a');
        if (exists && isNullValue (market) && wsClientHasPendingFutures (exchange, 'u') && isWsTestCompleted (exchange, 'u') && isWindows () && isLinux () && isAmd64 ()) {
            return;
        }
    }
}
`);
        expect (out).toContain ('var isDisabled bool = *exchange.SafeBool(result, "disabled", false)');
        expect (out).toContain ('var disabledString string = *exchange.SafeString(result, "disabled", "")');
        expect (out).toContain ('if isDisabled {');
        expect (out).toContain ('if *exchange.SafeBool(exchange.Has, "prediction", false) {');
        expect (out).toContain ('if this.WsTests || this.Info || this.RequestTestsFailed {');
        expect (out).toContain ('if exchange.Alias {');
        expect (out).toContain ('var exists bool = IoFileExists("a")');
        expect (out).not.toContain ('EvalTruthy(');
        expect (out).not.toContain ('DerefScalar(');
    });

    test ('non-defaulted exchange.safeString and safeBool locals type as *string and *bool without DerefScalar', () => {
        const out = transpileTestFile ('ts/src/test/Exchange/base/test.position.ts', `
function testPos (exchange: any, entry: any, currency: any) {
    const status = exchange.safeString (entry, 'status');
    const active = exchange.safeBool (currency, 'active');
    const marginString = exchange.safeString (entry, 'positionMargin');
    let entryMarginString = marginString;
    if (status === 'open') {
        return;
    }
    if (active === false) {
        return;
    }
    if (entryMarginString === undefined) {
        entryMarginString = exchange.safeString (entry, 'collateral');
    }
    const approx = exchange.safeStringN (entry, [ 'open', 'close' ]);
    if (approx !== undefined) {
        return;
    }
}
`);
        expect (out).toContain ('var status *string = exchange.SafeString(entry, "status")');
        expect (out).toContain ('var active *bool = exchange.SafeBool(currency, "active")');
        expect (out).toContain ('var marginString *string = exchange.SafeString(entry, "positionMargin")');
        expect (out).toContain ('var entryMarginString *string = marginString');
        expect (out).toContain ('var approx *string = exchange.SafeStringN(entry, []any{"open", "close"})');
        expect (out).toContain ('status != nil && *status == "open"');
        expect (out).toContain ('active != nil && *active == false');
        expect (out).not.toContain ('DerefScalar(');
        expect (out).not.toContain ('EvalTruthy(');
    });

    test ('test bool parameters, bool return helpers, assertOrderState condition, and await testSafe emit no EvalTruthy', () => {
        const out = transpileTestFile ('ts/src/test/tests.ts', `
class testMainClass {
    isVacantValue (exchange: any, value: any) {
        if (isNullValue (value)) {
            return true;
        }
        return false;
    }
    wsRequestWasSent (exchange: any, url: any, id: any) {
        return false;
    }
    assertStaticError (cond: boolean, message: string, a: any, b: any, key: any = undefined) {
        if (cond) {
            return;
        }
    }
    async testSafe (methodName: string, exchange: any, args: any, isPublic: boolean) {
        if (isPublic) {
            return true;
        }
        return false;
    }
    async loadExchange (exchange: any) {
        const result = await this.testSafe ('loadMarkets', exchange, [], true);
        if (!result) {
            return false;
        }
        return true;
    }
    async runTests (exchange: any, tests: any, isPublicTest: boolean) {
        if (isPublicTest) {
            return true;
        }
        return false;
    }
    check (exchange: any, url: any, frameId: any, val: any) {
        if (this.isVacantValue (exchange, val) && !this.wsRequestWasSent (exchange, url, frameId)) {
            return;
        }
    }
}
`);
        expect (out).toContain ('IsVacantValue(exchange any, value any) bool {');
        expect (out).toContain ('WsRequestWasSent(exchange any, url any, id any) bool {');
        expect (out).toContain ('AssertStaticError(cond bool,');
        expect (out).toContain ('isPublic bool)');
        expect (out).toContain ('isPublicTest bool)');
        expect (out).toContain ('if !(result == true) {');
        expect (out).not.toContain ('EvalTruthy(');
    });

    test ('assertOrderState, tbfeCheckExtended, testTrade, tickerExceptionNeedsOhlcv, and deepEqual emit concrete bools', () => {
        const out = transpileTestFile ('ts/src/test/Exchange/base/test.sharedMethods.ts', `
function tickerExceptionNeedsOhlcv (ex: any, exchange: any, ticker: any) {
    return false;
}
function deepEqual (exchange: any, a: any, b: any) {
    return exchange.json (a) === exchange.json (b);
}
function assertOrderState (exchange: any, skippedProperties: any, method: string, order: any, assertedStatus: string, strictCheck: boolean) {
    let condition: any = undefined;
    const a = true;
    const b = false;
    if (assertedStatus === 'open') {
        condition = strictCheck ? a : b;
        assert (condition);
    }
}
function tbfeCheckExtended (extended: any, hasSub: boolean) {
    if (hasSub) {
        return;
    }
}
function testTrade (exchange: any, skippedProperties: any, method: any, entry: any, symbol: any, now: any, isPublicTrade: boolean) {
    if (isPublicTrade) {
        return;
    }
}
function caller (ex: any, exchange: any, ticker: any) {
    if (tickerExceptionNeedsOhlcv (ex, exchange, ticker)) {
        return;
    }
}
`);
        expect (out).toContain ('func TickerExceptionNeedsOhlcv(ex any, exchange any, ticker any) bool {');
        expect (out).toContain ('func DeepEqual(exchange any, a any, b any) bool {');
        expect (out).toContain ('strictCheck bool)');
        expect (out).toContain ('var condition bool = false');
        expect (out).toContain ('hasSub bool)');
        expect (out).toContain ('isPublicTrade bool)');
        expect (out).not.toContain ('EvalTruthy(');
    });

    test ('pointer-free test list reads and ioFileRead map writes emit no DerefScalar', () => {
        const out = transpileTestFile ('ts/src/test/tests.ts', `
class testMainClass {
    loadStaticData (folder: any, targetExchange: Str = undefined) {
        const result: any = {};
        if (targetExchange !== undefined) {
            result[targetExchange] = ioFileRead (folder);
            return result;
        }
        return result;
    }
    inspectLists (exchange: any, url: any, currentTypeMarkets: any, candidates: any, rawMarkets: any) {
        const sentMessages = getWsSentMessages (exchange, url);
        const a = sentMessages[0];
        const activeMarkets = exchange.filterBy (currentTypeMarkets, 'active', true);
        for (let i = 0; i < activeMarkets.length; i++) {
            const s = exchange.safeString (activeMarkets[i], 'symbol');
            if (s !== undefined) {
                return s;
            }
        }
        const ranked = exchange.sortBy (candidates, 'volume', true);
        const r0 = exchange.safeString (ranked[0], 'symbol');
        const parsed = exchange.parseMarkets (rawMarkets);
        const p0 = parsed[0];
        return [ a, r0, p0 ];
    }
}
`);
        expect (out).not.toContain ('DerefScalar(');
    });

    test ('negative: non-test exchange file does not activate H142-G06 test-tier rules', () => {
        const out = transpileTestFile ('ts/src/binance.ts', `
class binance {
    isVacantValue (exchange: any, value: any) {
        return false;
    }
    check (exchange: any, x: any) {
        if (isSync () || exchange.inArray ('a', x)) {
            return;
        }
    }
}
`);
        expect (out).toContain ('EvalTruthy(');
        expect (out).toContain ('IsVacantValue(exchange any, value any) any {');
    });

    test ('negative: unknown any local in test source still uses EvalTruthy and pointer-holding list keeps DerefScalar', () => {
        const out = transpileTestFile ('ts/src/test/tests.ts', `
class testMainClass {
    checkAny (exchange: any, unknownFlag: any) {
        if (unknownFlag) {
            return;
        }
        const ptrList: any[] = [];
        ptrList.push (exchange.safeString (unknownFlag, 'a'));
        for (let i = 0; i < ptrList.length; i++) {
            const x = ptrList[i];
            if (x !== undefined) {
                return;
            }
        }
    }
}
`);
        expect (out).toContain ('EvalTruthy(unknownFlag)');
        // H142-G07 lowers bounded test slice loop reads directly without DerefScalar
        expect (out).toContain ('var x any = ptrList[i]');
    });

    test ('edge cases: eventQuery reassign, actualSymbol/unifiedCode == any, allCodes/marketValues/row/scopesToTest/ohlcvs, parenthesized bools', () => {
        const out1 = transpileTestFile ('ts/src/test/Exchange/base/test.sharedMethods.ts', `
function assertSymbol (exchange: any, entry: any, key: any, expectedSymbol: any) {
    const actualSymbol = exchange.safeString (entry, key);
    if (expectedSymbol !== undefined) {
        assert (actualSymbol === expectedSymbol);
    }
}
function assertUnifiedNetworkCode (exchange: any, entry: any, networkCode: any) {
    const unifiedCode = exchange.safeString (exchange.networkAliases, networkCode, networkCode);
    assert (unifiedCode === networkCode);
}
function helperFetchOHLCVChecker (exchange: any, skippedProperties: any, symbol: string, ohlcvs: any[]) {
    for (let i = 0; i < ohlcvs.length; i++) {
        testOHLCV (exchange, ohlcvs[i]);
    }
}
`);
        expect (out1).toContain ('var actualSymbol *string = exchange.SafeString(entry, key)');
        expect (out1).toContain ('IsEqual(actualSymbol, expectedSymbol)');
        expect (out1).toContain ('var unifiedCode *string = exchange.SafeString(exchange.NetworkAliases, networkCode, networkCode)');
        expect (out1).toContain ('IsEqual(unifiedCode, networkCode)');
        expect (out1).not.toContain ('DerefScalar(');

        const out2 = transpileTestFile ('ts/src/test/Exchange/base/test.balance.ts', `
function testBalance (exchange: any, entry: any) {
    const totalDict = exchange.safeDict (entry, 'total', {});
    const freeDict = exchange.safeDict (entry, 'free', {});
    const usedDict = exchange.safeDict (entry, 'used', {});
    const codesTotal = Object.keys (totalDict);
    const codesFree = Object.keys (freeDict);
    const codesUsed = Object.keys (usedDict);
    let allCodes = exchange.arrayConcat (codesTotal, codesFree);
    allCodes = exchange.arrayConcat (allCodes, codesUsed);
    for (let i = 0; i < allCodes.length; i++) {
        const code = allCodes[i];
        assert (code !== undefined);
    }
}
`);
        expect (out2).not.toContain ('DerefScalar(');

        const out3 = transpileTestFile ('ts/src/pro/test/base/test.orderBook.ts', `
function testOb () {
    const desyncBook = new OrderBook ({});
    const desyncSides = [ desyncBook['bids'], desyncBook['asks'] ];
    for (let i = 0; i < desyncSides.length; i++) {
        const side = desyncSides[i];
        for (let k = 0; k < side.length; k++) {
            const row = side[k];
            assert (row.length >= 2);
            assert (row[0] !== undefined);
        }
    }
}
`);
        expect (out3).not.toContain ('DerefScalar(');

        const out4 = transpileTestFile ('ts/src/test/tests.ts', `
class testMainClass {
    responseTests: boolean = false;
    skippedSettingsForExchange: any = {};
    parse () {
        this.responseTests = getCliArgValue ('--responseTests') || getCliArgValue ('--response');
    }
    checkEvent (exchange: any, outcomeSymbol: string, result: any) {
        let eventQuery = exchange.safeString (this.skippedSettingsForExchange, 'preferredEventQuery');
        if (eventQuery === undefined) {
            const dedashed = outcomeSymbol.replaceAll ('-', ' ');
            eventQuery = dedashed.replaceAll ('_', ' ');
        }
        const eventParams: any = {};
        if (eventQuery !== undefined) {
            eventParams['query'] = eventQuery;
        }
        const isDisabledCSharp = exchange.safeBool (result, 'disabledCS', false);
        if ((isDisabledCSharp) && (this.lang === 'C#')) {
            return;
        }
        if (!(exchange.inArray ('a', [ 'a' ]))) {
            return;
        }
    }
}
`);
        expect (out4).toContain ('var eventQuery *string = exchange.SafeString(this.SkippedSettingsForExchange, "preferredEventQuery")');
        expect (out4).not.toContain ('DerefScalar(');
        expect (out4).not.toContain ('EvalTruthy(');

        const out5 = transpileTestFile ('ts/src/test/tests.ts', `
class testMainClass {
    assertStaticRequestOutput (exchange: any, type: Str, skipKeys: string[], storedUrl: string, requestUrl: string, storedOutput: any, newOutput: Str, storedOutputStr: Str) {
        if ((type === 'json') && (storedOutput !== undefined) && (newOutput !== undefined)) {
            return true;
        } else if ((type === 'urlencoded') && (storedOutput !== undefined) && (newOutput !== undefined)) {
            return true;
        } else if (type === 'both') {
            return true;
        }
        return false;
    }
    async testRequestStatically (exchange: any, method: string, data: any, type: Str, skipKeys: string[]) {
        const storedUrl = exchange.safeString (data, 'url');
        this.assertStaticRequestOutput (exchange, type, skipKeys, storedUrl as string, storedUrl as string, undefined, undefined, undefined);
    }
    async testExchangeRequestStatically (exchange: any, exchangeData: any, method: string, result: any, skipKeys: string[]) {
        const type = exchange.safeString (exchangeData, 'outputType');
        await this.testRequestStatically (exchange, method, result, type, skipKeys);
    }
}
`);
        expect (out5).toContain ('AssertStaticRequestOutput(exchange any, typeVar *string,');
        expect (out5).toContain ('TestRequestStatically(exchange any, method any, data any, typeVar *string, skipKeys any)');
        expect (out5).toContain ('typeVar != nil && *typeVar == "json"');
        expect (out5).toContain ('typeVar != nil && *typeVar == "urlencoded"');
        expect (out5).toContain ('typeVar != nil && *typeVar == "both"');
    });
});
