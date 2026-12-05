import { Transpiler } from '../src/transpiler';
import { describe, test, expect } from '@jest/globals';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const PARSER = { 'NUM_LINES_END_FILE': 0, 'ELEMENT_ACCESS_WRAPPER_OPEN': 'getValue(', 'ELEMENT_ACCESS_WRAPPER_CLOSE': ')' };
const HELPERS = '    omit (a: any, b: any): any { return a; }\n    safeString (a: any, b: any): string | undefined { return undefined; }\n    keysOf (a: any): any { return a; }\n';

function emit (body: string, inSources = true): string {
    const t: any = new Transpiler ({ 'verbose': false, 'csharp': { 'parser': PARSER } } as any);
    // the embedding build layer's record of the string locals
    t.csharpTranspiler.csharpLocalTypeOf = (n: any) => (((n?.text === 'name') || (n?.text === 'rateKey')) ? 'string?' : undefined);
    const dir = inSources ? path.join (fs.mkdtempSync (path.join (os.tmpdir (), 'h59c02-')), 'ts', 'src') : fs.mkdtempSync (path.join (os.tmpdir (), 'h59c02-'));
    fs.mkdirSync (dir, { recursive: true });
    const file = path.join (dir, 'venue.ts');
    fs.writeFileSync (file, 'type Dict = { [key: string]: any };\nclass Test {\n' + HELPERS + body + '\n}\n');
    return t.transpileCSharpByPath (file).content;
}

const HANDLE = (name: string, extra = '') => '    ' + name + ' (code: number, reason: string, url: string, method: string, headers: Dict, body: string, response: any) {\n' + extra
    + '        if (!(\'data\' in response)) {\n            return 1;\n        }\n        return 0;\n    }';
const REDUCE = (write: string, extra = '') => '    reduce (code: string, rate: string) {\n        const reduced: Dict = {};\n        ' + write + '\n' + extra
    + '        const rateKey: string = rate;\n        if (rateKey in reduced[code]) {\n            return 1;\n        }\n        return 0;\n    }';

describe ('c# `in` on a parsed-JSON box', () => {
    test ('handleErrors response with a literal key', () => {
        const out = emit (HANDLE ('handleErrors'));
        expect (out).toContain ('(response is IDictionary<string, object> inOpDict0 && inOpDict0.ContainsKey("data"))');
        expect (out).not.toContain ('inOp(');
    });
    test ('a parser subject typed any', () => {
        const out = emit ('    parseFee (fee: any, currency: any = undefined) {\n        if (\'chains\' in fee) {\n            return 1;\n        }\n        return 0;\n    }');
        expect (out).toContain ('(fee is IDictionary<string, object> inOpDict0 && inOpDict0.ContainsKey("chains"))');
    });
    test ('the rate limiter params with a string local key keeps the null-key test', () => {
        const out = emit ('    calculateRateLimiterCost (api: string[], method: string, path: string, params: Dict, config: Dict = {}) {\n        const name: string = method;\n        if (name in params) {\n            return 1;\n        }\n        return 0;\n    }');
        expect (out).toContain ('(parameters is IDictionary<string, object> inOpDict0 && name != null && inOpDict0.ContainsKey(name))');
    });
    test ('an omit chain off the sign params', () => {
        const out = emit ('    sign (path: string, api: any = \'public\', method: string = \'GET\', params: Dict = {}) {\n        const a: Dict = this.omit (params, \'version\');\n        const b: Dict = this.omit (a, path);\n        if (\'orderIds\' in b) {\n            return 1;\n        }\n        return 0;\n    }');
        expect (out).toContain ('(b is IDictionary<string, object> inOpDict0 && inOpDict0.ContainsKey("orderIds"))');
    });
    test ('a checker-proven string key with no printed string declaration is type-tested', () => {
        const out = emit ('    calculateRateLimiterCost (api: string[], method: string, path: string, params: Dict, config: Dict = {}) {\n        const other: string = method;\n        if (other in params) {\n            return 1;\n        }\n        return 0;\n    }');
        expect (out).toContain ('(parameters is IDictionary<string, object> inOpDict0 && other is string inOpKey0 && inOpDict0.ContainsKey(inOpKey0))');
    });
    test ('a local with a name key keeps the helper for the host rules', () => {
        const out = emit ('    sign (path: string, api: any = \'public\', method: string = \'GET\', params: Dict = {}) {\n        const b: Dict = this.omit (params, \'version\');\n        const name: string = method;\n        if (name in b) {\n            return 1;\n        }\n        return 0;\n    }');
        expect (out).toContain ('inOp(b, name)');
    });
    test ('a row of a local that only stores object literals', () => {
        const out = emit (REDUCE ('reduced[code] = {};'));
        expect (out).toMatch (/ is IDictionary<string, object> inOpDict0 && rateKey != null && inOpDict0\.ContainsKey\(rateKey\)\)/);
        expect (out).not.toContain ('inOp(');
    });
    test ('other methods and positions keep the helper', () => {
        expect (emit (HANDLE ('handleOther'))).toContain ('inOp(response, "data")');
        expect (emit ('    handleErrors (response: any) {\n        return (\'data\' in response);\n    }')).toContain ('inOp(response, "data")');
    });
    test ('a rewritten parameter keeps the helper', () => {
        expect (emit (HANDLE ('handleErrors', '        response = this.keysOf (response);\n'))).toContain ('inOp(response, "data")');
    });
    test ('a key that is not a printed string keeps the helper', () => {
        const out = emit ('    handleErrors (code: number, reason: string, url: string, method: string, headers: Dict, body: string, response: any, key: any) {\n        return (key in response);\n    }');
        expect (out).toContain ('inOp(response, key)');
    });
    test ('a row local with another kind of write, or one that escapes, keeps the helper', () => {
        expect (emit (REDUCE ('reduced[code] = this.keysOf (rate);'))).toContain ('inOp(');
        expect (emit (REDUCE ('reduced[code] = {};', '        this.keysOf (reduced);\n'))).toContain ('inOp(');
    });
    test ('outside exchange sources the helper stays', () => {
        expect (emit (HANDLE ('handleErrors'), false)).toContain ('inOp(response, "data")');
    });
});
