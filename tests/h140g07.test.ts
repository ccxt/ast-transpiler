import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler } from '../src/transpiler';
import { installCcxtGoHooks, installCcxtGoLocalTypes, installCcxtGoParamTypes } from '../src/goTranspiler';

describe('Go test-tier helper typing (OpNeg, IsInstance, SafeStringPtr, IsArray, IsString, ToString)', () => {
    function makeTranspiler() {
        const t = new Transpiler({ verbose: false, go: { useTypeScriptChecker: true } });
        installCcxtGoLocalTypes(t.goTranspiler, undefined, { isRoundNumber: [ 0 ] });
        installCcxtGoHooks(t.goTranspiler);
        installCcxtGoParamTypes(t.goTranspiler);
        return t;
    }

    function transpileTestFile(relPath: string, code: string): string {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h140g07-'));
        try {
            const file = path.join(dir, relPath);
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, code);
            return makeTranspiler().transpileGoByPath(file).content;
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }

    test('OpNeg in test equality against crc32 prints negative integer literal natively', () => {
        const out = transpileTestFile('ts/src/test/base/test.cryptography.ts', `
function testCryptography () {
    assert (crc32 ('abc', true) === -51055998);
}
`);
        expect(out).toContain('Crc32("abc", true), -51055998');
        expect(out).not.toContain('OpNeg(');
    });

    test('OpNeg on untyped any equality stays OpNeg (negative)', () => {
        const out = transpileTestFile('ts/src/test/base/test.sample.ts', `
function f () {
    return getVal () === -5;
}
`);
        expect(out).toContain('OpNeg(5)');
    });

    test('IsInstance in test catch blocks and isTemporaryFailure emits ccxt.*Family', () => {
        const sharedOut = transpileTestFile('ts/src/test/Exchange/base/test.sharedMethods.ts', `
function isTemporaryFailure (e: any) {
    return (e instanceof OperationFailed) && (!(e instanceof OnMaintenance));
}
`);
        expect(sharedOut).toContain('func IsTemporaryFailure(e *ccxt.Error) bool');
        expect(sharedOut).toContain('ccxt.OperationFailedFamily[e.Type]');
        expect(sharedOut).toContain('ccxt.OnMaintenanceFamily[e.Type]');
        expect(sharedOut).not.toContain('IsInstance(');
        expect(sharedOut).not.toContain('EvalTruthy(');

        const watchOut = transpileTestFile('ts/src/pro/test/Exchange/test.watchOrderBook.ts', `
function testWatch () {
    try {
        return 1;
    } catch (e) {
        if (!testSharedMethods.isTemporaryFailure (e) && !(e instanceof InvalidNonce)) {
            throw e;
        }
    }
    return 0;
}
`);
        expect(watchOut).toContain('eErr, _ := e.(*ccxt.Error)');
        expect(watchOut).toContain('!testSharedMethods.IsTemporaryFailure(eErr)');
        expect(watchOut).toContain('eErr != nil && ccxt.InvalidNonceFamily[eErr.Type]');
        expect(watchOut).not.toContain('IsInstance(');
    });

    test('IsInstance via getRootException in testMainClass catch emits ccxt.*Family', () => {
        const out = makeTranspiler().transpileGo(`
class testMainClass {
    run () {
        try {
            return 1;
        } catch (ex) {
            const e = getRootException (ex);
            const isAuth = (e instanceof AuthenticationError);
            return isAuth;
        }
    }
}
`).content;
        expect(out).toContain('exErr, _ := ex.(*ccxt.Error)');
        expect(out).toContain('var isAuth bool = (exErr != nil && ccxt.AuthenticationErrorFamily[exErr.Type])');
        expect(out).not.toContain('IsInstance(');
    });

    test('IsInstance outside catch block stays IsInstance (negative)', () => {
        const out = transpileTestFile('ts/src/test/base/test.sample.ts', `
function check (x: any) {
    return x instanceof NetworkError;
}
`);
        expect(out).toContain('IsInstance(x, NetworkError)');
    });

    test('exchange.safeString with !exchange.isEmptyString and .toString() emits *string deref', () => {
        const out = makeTranspiler().transpileGo(`
class testMainClass {
    run (exchange: any, result: any) {
        const apiKey = exchange.safeString (result, 'apiKey');
        if (!exchange.isEmptyString (apiKey)) {
            exchange.apiKey = (apiKey as string).toString ();
        }
    }
}
`).content;
        expect(out).toContain('var apiKey *string = exchange.SafeString(result, "apiKey")');
        expect(out).toContain('apiKey != nil && *apiKey != ""');
        expect(out).toContain('*apiKey');
        expect(out).not.toContain('ToString(');
    });

    test('float64 .toString() in test file emits strconv.FormatFloat', () => {
        const out = transpileTestFile('ts/src/test/Exchange/test.fetchCurrencies.ts', `
function f (values: any) {
    const n = values.length;
    const a = 1;
    if (n > 0) {
        const pct = (a / n) * 100;
        return pct.toString ();
    }
    return '';
}
`);
        expect(out).toContain('import "strconv"');
        expect(out).toContain('strconv.FormatFloat(');
        expect(out).not.toContain('ToString(');
    });

    test('concrete slice receives and exchange.symbols eliminate IsArray; dynamic any uses native reflect.Slice check', () => {
        const out = transpileTestFile('ts/src/test/Exchange/test.fetchOrders.ts', `
async function testFetchOrders (exchange: any, symbol: string, dynamicVal: any) {
    const orders = await exchange.fetchOrders (symbol);
    assert (Array.isArray (orders));
    assert (Array.isArray (exchange.symbols));
    assert (Array.isArray (dynamicVal));
}
`);
        expect(out).toContain('Assert((orders != nil))');
        expect(out).toContain('Assert((exchange.Symbols != nil))');
        expect(out).toContain('Assert((dynamicVal != nil && reflect.TypeOf(dynamicVal).Kind() == reflect.Slice))');
        expect(out).not.toContain('IsArray(');
    });

    test('testOHLCV string symbol folds IsString; dynamic any uses native comma-ok string check', () => {
        const out = transpileTestFile('ts/src/test/Exchange/base/test.ohlcv.ts', `
function testOHLCV (exchange: any, skippedProperties: any, method: any, entry: any, symbol: any, now: any) {
    assert ((symbol === undefined) || (typeof symbol === 'string'));
    assert (typeof entry === 'string');
}
`);
        expect(out).toContain('symbol string');
        expect(out).not.toContain('IsString(');
        expect(out).toContain('_, isStr := entry.(string)');
        expect(out).toContain('Assert(isStr)');
    });

    test('test.extend / element reads not feeding typed string slots avoid SafeStringPtr', () => {
        const out = transpileTestFile('ts/src/test/base/test.extend.ts', `
function testExtend () {
    const obj1 = { 'other1': 'x' };
    const snap = obj1['other1'];
    assert (obj1['other1'] === snap);
}
`);
        expect(out).not.toContain('SafeStringPtr(');
    });

    test('multi-line HandleOptionStringAndParams pair bind avoids TupleSlice and SafeStringPtr', () => {
        const out = transpileTestFile('ts/src/test/base/test.handleMethods.ts', `
function testHandle (exchange: any) {
    const [ fromParams, params4 ] = exchange.handleOptionAndParams ({
        'absentKey': 'p',
    }, 'fetchX', 'absentKey', 'fallback');
    return [ fromParams, params4 ];
}
`);
        expect(out).not.toContain('SafeStringPtr(');
    });

    test('getSkips methodNames uses native string concat with this.ext', () => {
        const out = makeTranspiler().transpileGo(`
class testMainClass {
    ext: string = '';
    getSkips (exchange: any, methodName: any) {
        const methodNames = [ methodName, methodName + '.' + this.ext ];
        return methodNames;
    }
}
`).content;
        expect(out).toContain('var methodNames []string = []string{methodName, methodName + "." + this.Ext}');
    });

    test('helperFetchOHLCVChecker ohlcvs[i - 1] inside if (i > 0) emits direct index without IIFE', () => {
        const out = transpileTestFile('ts/src/test/Exchange/test.fetchOHLCV.ts', `
function helperFetchOHLCVChecker (exchange: any, skippedProperties: any, symbol: any, ohlcvs: any, timeframe: any, since: any, limit: any) {
    const barsLength = ohlcvs.length;
    for (let i = 0; i < barsLength; i++) {
        if (i > 0) {
            const prev = exchange.safeInteger (ohlcvs[i - 1], 0);
            assert (prev !== undefined);
        }
    }
}
`);
        expect(out).toContain('DerefScalar(ohlcvs[i-1])');
        expect(out).not.toContain('func() any');
    });
});
