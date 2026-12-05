import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';
import { installCcxtGoHooks, installCcxtGoLocalTypes, installCcxtGoParamTypes } from '../src/goTranspiler';

describe('H141-G04 Go test helper concrete typing (IsLessThan, IsGreaterThan, ToLower, GetIndexOf, Split)', () => {
    function makeTranspiler () {
        const t = new Transpiler({ verbose: false, go: { useTypeScriptChecker: true } });
        installCcxtGoLocalTypes(t.goTranspiler, undefined, { isRoundNumber: [ 0 ] });
        installCcxtGoHooks(t.goTranspiler);
        installCcxtGoParamTypes(t.goTranspiler);
        return t;
    }

    function transpileTestFile (relPath: string, source: string): string {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h141g04-'));
        try {
            const file = path.join(dir, relPath);
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, source);
            return makeTranspiler().transpileGoByPath(file).content;
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }

    test('parseToInt, incrementingNonce, intToBase16, exceptionMessage emit native operators and strings.* in base tests', () => {
        const out = transpileTestFile('ts/src/test/base/test.sample.ts', `
function assert (cond: any, msg?: any) {}
class Exchange {
    options: { [key: string]: any } = {};
    parseToInt (v: any): number { return 0; }
    incrementingNonce (): number { return 0; }
    intToBase16 (v: any): string { return ''; }
    exceptionMessage (e: any, includeStack?: boolean): string { return ''; }
    safeString (o: any, k: any, d?: any): string | undefined { return undefined; }
}
function runBase (exchange: Exchange, ts: any, nowToCheck: any, key: any, entry: any[], e: any) {
    const tsInt = exchange.parseToInt (ts);
    const minTs = 1230940800000;
    const maxTs = 2147483648000;
    assert (tsInt > minTs);
    assert (tsInt < maxTs);
    const maxMsOffset = 60000;
    const nowInt = exchange.parseToInt (nowToCheck);
    assert (tsInt < nowInt + maxMsOffset);
    assert (exchange.parseToInt (key) < entry.length);
    const seed = 9999999999999;
    const first = exchange.incrementingNonce ();
    const second = exchange.incrementingNonce ();
    assert (first > seed);
    assert (second > first);
    const hexRaw: string = exchange.intToBase16 (seed);
    const hex = hexRaw.toLowerCase ();
    const message = exchange.exceptionMessage (e);
    if (message.indexOf ('id') >= 0) {
        assert (hex === '');
    }
}
function assertOrderState (exchange: Exchange, order: any) {
    const filled = exchange.safeString (order, 'filled');
    const amount = exchange.safeString (order, 'amount');
    const filledDefined = (filled !== undefined);
    const amountDefined = (amount !== undefined);
    const strictOpen = filledDefined && amountDefined && filled < amount;
    assert (strictOpen);
}
`);
        expect(out).toContain('var tsInt int64 = exchange.ParseToInt(ts)');
        expect(out).toContain('var minTs int64 = 1230940800000');
        expect(out).toContain('var maxTs int64 = 2147483648000');
        expect(out).toContain('var maxMsOffset int64 = 60000');
        expect(out).toContain('Assert((tsInt > minTs))');
        expect(out).toContain('Assert((tsInt < maxTs))');
        expect(out).toContain('Assert((tsInt < nowInt+maxMsOffset))');
        expect(out).toContain('var seed int64 = 9999999999999');
        expect(out).toContain('var first int64 = exchange.IncrementingNonce()');
        expect(out).toContain('Assert((first > seed))');
        expect(out).toContain('Assert((second > first))');
        expect(out).toContain('var hexRaw string = exchange.IntToBase16(seed)');
        expect(out).toContain('var hex string = strings.ToLower(hexRaw)');
        expect(out).toContain('var message string = exchange.ExceptionMessage(e)');
        expect(out).toContain('if strings.Index(message, "id") >= 0');
        expect(out).toContain('var filled *string = exchange.SafeString(order, "filled")');
        expect(out).toContain('var amount *string = exchange.SafeString(order, "amount")');
        expect(out).toContain('var strictOpen bool = filledDefined && amountDefined && (*filled < *amount)');
        expect(out).not.toContain('IsGreaterThan(');
        expect(out).not.toContain('IsLessThan(');
        expect(out).not.toMatch(/(?<!strings\.)ToLower\(/);
        expect(out).not.toContain('GetIndexOf(');
    });

    test('testMainClass typing removes Split, ToLower, GetIndexOf, and IsGreaterThan', () => {
        const out = transpileTestFile('ts/src/test/tests.ts', `
type Dict = { [key: string]: any };
type Str = string | undefined;
type Num = number | undefined;
function assert (cond: any, msg?: any) {}
function exceptionMessage (e: any): string { return ''; }
class Exchange {
    id: string = '';
    last_request_url: Str = undefined;
    last_request_body: any = undefined;
    safeString (o: any, k: any, d?: any): Str { return undefined; }
    safeNumber (o: any, k: any, d?: any): Num { return undefined; }
}
class testMainClass {
    skippedSettingsForExchange: any = {};
    async init (exchangeId: any, symbolArgv: any, methodArgv: any) {
        await this.initInner (exchangeId, symbolArgv, methodArgv);
        return true;
    }
    async initInner (exchangeId: any, symbolArgv: any, methodArgv: any) {
        this.checkIfSpecificTestIsChosen (methodArgv);
        return true;
    }
    checkIfSpecificTestIsChosen (methodArgv: any) {
        if (methodArgv !== undefined) {
            const possibleMethodNames = methodArgv.split (',');
            assert (possibleMethodNames.length >= 1);
        }
    }
    getTickerVolume (exchange: Exchange, ticker: any) {
        const quoteVolume = exchange.safeNumber (ticker, 'quoteVolume');
        if (quoteVolume !== undefined) {
            return quoteVolume;
        }
        const baseVolume = exchange.safeNumber (ticker, 'baseVolume');
        if (baseVolume === undefined) {
            return 0;
        }
        const last = exchange.safeNumber (ticker, 'last');
        if (last !== undefined) {
            return baseVolume * last;
        }
        return baseVolume;
    }
    checkVolume (exchange: Exchange, ticker: any) {
        const volume = this.getTickerVolume (exchange, ticker);
        if (volume > 0) {
            assert (true);
        }
    }
    runPredictionTests (exchange: Exchange, e: any) {
        let unscopedError = '';
        unscopedError = exceptionMessage (e);
        assert (unscopedError.indexOf ('requires') >= 0);
        let outcomeSymbol = exchange.safeString (this.skippedSettingsForExchange, 'preferred');
        if (outcomeSymbol !== undefined) {
            outcomeSymbol = undefined;
        }
        if (outcomeSymbol === undefined) {
            outcomeSymbol = exchange.safeString (this.skippedSettingsForExchange, 'fallback');
        }
        if (outcomeSymbol === undefined) {
            return false;
        }
        const handleParts = outcomeSymbol.split (':');
        const marketPart = exchange.safeString (handleParts, 0, '');
        const lowerPart = marketPart.toLowerCase ();
        assert (lowerPart === '');
        return true;
    }
    removeHostnamefromUrl (url: Str) {
        if (url === undefined) {
            return undefined;
        }
        const urlParts = url.split ('/');
        return urlParts;
    }
    urlencodedToDict (url: Str) {
        const result: Dict = {};
        if (url === undefined) {
            return result;
        }
        const parts = url.split ('&');
        return parts;
    }
    assertStaticRequestOutput (exchange: Exchange, type: Str, skipKeys: string[], storedUrl: string, requestUrl: string, storedOutput: any, newOutput: Str, storedOutputStr: Str) {
        if ((storedUrl !== undefined) && (requestUrl !== undefined)) {
            const storedUrlParts = storedUrl.split ('?');
            const newUrlParts = requestUrl.split ('?');
            assert (storedUrlParts.length > 0 && newUrlParts.length > 0);
        }
        let newOutputVal: any = undefined;
        if (newOutput !== undefined) {
            newOutputVal = newOutput;
        }
        if (type === 'urlencoded') {
            newOutputVal = this.urlencodedToDict (newOutput);
        }
        assert (newOutputVal !== '');
        return true;
    }
    async testRequestStatically (exchange: Exchange, data: Dict) {
        let output: Str = undefined;
        let requestUrl: Str = undefined;
        output = exchange.last_request_body;
        requestUrl = exchange.last_request_url;
        const storedUrl = exchange.safeString (data, 'url');
        const callOutputStr = exchange.safeString (data, 'output');
        this.assertStaticRequestOutput (exchange, 'json', [], storedUrl, requestUrl, undefined, output, callOutputStr);
        return true;
    }
    testCoinbaseinternational (exchange: Exchange) {
        const url = exchange.last_request_url as string;
        const urlParts = url.split ('?');
        assert (urlParts.length > 1);
    }
}
`);
        // H141-G05 also concretely types exchangeId and symbolArgv as *string
        expect(out).toContain('func (this *testMainClass) Init(exchangeId *string, symbolArgv *string, methodArgv *string)');
        expect(out).toContain('func (this *testMainClass) initBody(ch chan any, exchangeId *string, symbolArgv *string, methodArgv *string)');
        expect(out).toContain('func (this *testMainClass) CheckIfSpecificTestIsChosen(methodArgv *string)');
        expect(out).toContain('strings.Split(*methodArgv, ",")');
        expect(out).toContain('func (this *testMainClass) GetTickerVolume(exchange any, ticker any) float64');
        expect(out).toContain('return *quoteVolume');
        expect(out).toContain('return *baseVolume');
        expect(out).toContain('var volume float64 = this.GetTickerVolume(exchange, ticker)');
        expect(out).toContain('if volume > 0');
        expect(out).toContain('var unscopedError string = ""');
        expect(out).toContain('strings.Index(unscopedError, "requires") >= 0');
        expect(out).toContain('var outcomeSymbol *string = exchange.SafeString(');
        expect(out).toContain('strings.Split(*outcomeSymbol, ":")');
        expect(out).toContain('var marketPart *string = exchange.SafeString(handleParts, 0, "")');
        expect(out).toContain('strings.ToLower(*marketPart)');
        expect(out).toContain('strings.Split(*url, "/")');
        expect(out).toContain('strings.Split(*url, "&")');
        expect(out).toContain('strings.Split(*storedUrl, "?")');
        expect(out).toContain('strings.Split(*requestUrl, "?")');
        expect(out).toContain('newOutputVal = *newOutput');
        expect(out).toContain('var output *string = nil');
        expect(out).toContain('var requestUrl *string = nil');
        expect(out).toContain('requestUrlStr := exchange.Last_request_url');
        expect(out).toContain('requestUrl = &requestUrlStr');
        expect(out).toContain('var storedUrl *string = exchange.SafeString(data, "url")');
        expect(out).toContain('var callOutputStr *string = exchange.SafeString(data, "output")');
        expect(out).toContain('var url string = exchange.Last_request_url');
        expect(out).toContain('strings.Split(url, "?")');
        expect(out).not.toMatch(/(?<!strings\.)Split\(/);
        expect(out).not.toMatch(/(?<!strings\.)ToLower\(/);
        expect(out).not.toContain('GetIndexOf(');
        expect(out).not.toContain('IsGreaterThan(');
    });

    test('negative: afterConstructor nil check on exchange.last_request_url and unguarded pointer compare stay safe', () => {
        const out = transpileTestFile('ts/src/test/base/test.afterConstructor.ts', `
function assert (cond: any, msg?: any) {}
class Exchange {
    last_request_url: any = undefined;
    safeString (o: any, k: any): string | undefined { return undefined; }
}
function checkAfter (exchange: Exchange, order: any) {
    assert (exchange.last_request_url === undefined, 'last_request_url should be undefined');
    const a = exchange.safeString (order, 'a');
    const b = exchange.safeString (order, 'b');
    assert (a < b);
}
`);
        expect(out).toContain('IsEqual(exchange.Last_request_url, nil)');
        expect(out).toContain('IsLessThan(a, b)');
    });
});
