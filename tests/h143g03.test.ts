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
    const tmpDir = fs.mkdtempSync (path.join (os.tmpdir (), 'h143g03-'));
    const full = path.join (tmpDir, relPath);
    fs.mkdirSync (path.dirname (full), { 'recursive': true });
    fs.writeFileSync (full, code);
    try {
        return makeTranspiler ().transpileGoByPath (full).content;
    } finally {
        fs.rmSync (tmpDir, { 'recursive': true, 'force': true });
    }
}

describe ('H143-G03 Go test-tier native equality (reflect.DeepEqual / ToArray / ToMap+json.Marshal)', () => {
    test ('positive: base test files emit reflect.DeepEqual with reflect import', () => {
        const out = transpileTestFile ('ts/src/test/base/test.safeMethods.ts', `
function equals (a: any, b: any) {
    return a === b;
}
function testSafe () {
    const compareDict = { 'a': 1 };
    const dictObject = { 'a': 1 };
    assert (equals (dictObject, compareDict));
}
`);
        expect (out).toContain ('import "reflect"');
        expect (out).toContain ('reflect.DeepEqual(dictObject, compareDict)');
        expect (out).not.toContain ('Equals(dictObject');
    });

    test ('positive: test.cryptography.ts emits reflect.DeepEqual', () => {
        const out = transpileTestFile ('ts/src/test/base/test.cryptography.ts', `
function equals (a: any, b: any) {
    return a === b;
}
function testCrypto () {
    assert (equals (ecdsa ('1a', 'k', secp256k1, sha256), { 'r': '1', 's': '2', 'v': 0 }));
}
`);
        expect (out).toContain ('import "reflect"');
        expect (out).toContain ('reflect.DeepEqual(Ecdsa(');
        expect (out).not.toContain ('Equals(Ecdsa');
    });

    test ('positive: test.cache.ts emits reflect.DeepEqual on ArrayCache.ToArray()', () => {
        const out = transpileTestFile ('ts/src/pro/test/base/test.cache.ts', `
function equals (a: any, b: any) {
    return a === b;
}
// ----------------------------------------------------------------------------
function testWsCache () {
    const arrayCache = new ArrayCache (3);
    assert (equals (arrayCache, [ { 'symbol': 'BTC/USDT', 'data': 2 } ]));
    const tsCache = new ArrayCacheByTimestamp ();
    assert (equals (tsCache, [ [ 100, 1, 2, 3 ] ]));
    const byOutcome = new ArrayCacheByOutcomeById ();
    assert (equals (byOutcome, [ { 'symbol': 'X', 'outcome': 'yes' } ]));
}
`);
        expect (out).toContain ('reflect.DeepEqual(arrayCache.ToArray(),');
        expect (out).toContain ('reflect.DeepEqual(tsCache.ToArray(),');
        expect (out).toContain ('reflect.DeepEqual(byOutcome.ToArray(),');
        expect (out).not.toContain ('Equals(arrayCache');
        expect (out).not.toContain ('Equals(tsCache');
        expect (out).not.toContain ('Equals(byOutcome');
    });

    test ('positive: test.orderBook.ts emits ToMap + json.Marshal + bytes.Equal (including reassigned OrderBook)', () => {
        const out = transpileTestFile ('ts/src/pro/test/base/test.orderBook.ts', `
function equals (a: any, b: any) {
    return a === b;
}
// --------------------------------------------------------------------------------------------------------------------
function testWsOrderBook () {
    const target = { 'bids': [], 'asks': [] };
    const ob = new OrderBook (target);
    assert (equals (ob, target));
    let iob = new IndexedOrderBook (target);
    assert (equals (iob, target));
    iob = new IndexedOrderBook (target);
    assert (equals (iob, target));
    const cob = new CountedOrderBook (target);
    assert (equals (cob, target));
}
`);
        expect (out).toContain ('actualJson1, actualErr1 := json.Marshal(ob.ToMap())');
        expect (out).toContain ('expectedJson1, expectedErr1 := json.Marshal(target)');
        expect (out).toContain ('assert(actualErr1 == nil && expectedErr1 == nil && bytes.Equal(actualJson1, expectedJson1))');
        expect (out).toContain ('json.Marshal(iob.ToMap())');
        expect (out).toContain ('json.Marshal(cob.ToMap())');
        expect (out).not.toContain ('Equals(ob');
        expect (out).not.toContain ('Equals(iob');
        expect (out).not.toContain ('Equals(cob');
    });

    test ('negative: non-test exchange file does not rewrite equals', () => {
        const out = transpileTestFile ('ts/src/binance.ts', `
class binance {
    demo (a: any, b: any) {
        return equals (a, b);
    }
}
`);
        expect (out).not.toContain ('reflect.DeepEqual');
        expect (out).toContain ('Equals(a, b)');
    });

    test ('negative: recursive call inside function equals is not rewritten', () => {
        const out = transpileTestFile ('ts/src/test/base/test.safeMethods.ts', `
function equals (a: any, b: any) {
    return equals (a, b);
}
`);
        expect (out).not.toContain ('reflect.DeepEqual');
    });

    test ('negative: shadowed local equals parameter is not rewritten', () => {
        const out = transpileTestFile ('ts/src/test/base/test.safeMethods.ts', `
function demo (equals: any, a: any, b: any) {
    return equals (a, b);
}
`);
        expect (out).not.toContain ('reflect.DeepEqual');
    });

    test ('negative: test.cache.ts does not rewrite non-ArrayCache arg', () => {
        const out = transpileTestFile ('ts/src/pro/test/base/test.cache.ts', `
function testWsCache () {
    const plain = [ 1, 2 ];
    assert (equals (plain, [ 1, 2 ]));
}
`);
        expect (out).not.toContain ('plain.ToArray()');
        expect (out).toContain ('Equals(plain');
    });

    test ('negative: test.orderBook.ts does not rewrite non-OrderBook or non-OrderBook-reassigned var', () => {
        const out = transpileTestFile ('ts/src/pro/test/base/test.orderBook.ts', `
function testWsOrderBook () {
    const target = { 'bids': [] };
    let ob: any = new OrderBook (target);
    ob = target;
    assert (equals (ob, target));
    const plain = { 'bids': [] };
    assert (equals (plain, target));
}
`);
        expect (out).not.toContain ('.ToMap()');
        expect (out).toContain ('Equals(ob, target)');
        expect (out).toContain ('Equals(plain, target)');
    });
});
