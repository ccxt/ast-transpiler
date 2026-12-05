import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

// `x.toString ()` on a proven non-nil typed receiver prints a typed stdlib / method call instead of the boxed helper
describe ('h60g06: toString on a guarded tuple slot and on a typed catch variable', () => {
    const HEAD = 'class BaseExchange {\n    keep (o: any): any { return o; }\n    log (o: any): any { return o; }\n'
        + '    handleOptionIntegerAndParams (params: any, m: string, o: string, d?: number): [ number, any ] { return [ 1, params ]; }\n}\nexport default BaseExchange;\n';
    const ERRORS = 'class OperationFailed extends Error {}\n';
    const TABLES = {
        'goTupleSlotTypes': { 'HandleOptionIntegerAndParams': [ '*int64' ] },
        'goTupleValueDefaultArg': { 'HandleOptionIntegerAndParams': 3 },
    };
    const print = (body: string, rel: string[] = [ 'x.ts' ]): string => {
        const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h60g06-'));
        try {
            fs.mkdirSync (path.join (dir, 'ts', 'src', 'base'), { 'recursive': true });
            fs.writeFileSync (path.join (dir, 'ts', 'src', 'base', 'Exchange.ts'), HEAD);
            const file = path.join (dir, 'ts', 'src', ...rel);
            fs.mkdirSync (path.dirname (file), { 'recursive': true });
            const up = rel.map (() => '..').slice (1).concat ([ 'base', 'Exchange.js' ]).join ('/');
            fs.writeFileSync (file, 'import Exchange from \'./' + up + '\';\n' + ERRORS + 'export default class x extends Exchange {\n' + body + '}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': Object.assign ({ 'parser': { 'NUM_LINES_END_FILE': 0 } }, TABLES) });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (file).content;
        } finally {
            fs.rmSync (dir, { 'recursive': true, 'force': true });
        }
    };
    const SLOT = '        const retries = 0;\n        const [ max, rest ] = this.handleOptionIntegerAndParams (params, path, \'maxRetries\', retries);\n';
    const FN = (body: string) => '    f (path: string, params: any) {\n' + SLOT + body + '        return rest;\n    }\n';
    test ('a slot stringified under its own ordered guard is the typed pointer', () => {
        const out = print (FN ('        for (let i = 0; i <= max; i++) {\n            if (i < max) {\n                this.log (\'of \' + max.toString ());\n            }\n        }\n'));
        expect (out).toContain ('var max *int64 = nil');
        expect (out).toContain ('.(*int64); ok {');
        expect (out).toContain ('strconv.FormatInt(*max, 10)');
        expect (out).not.toContain ('ToString(');
    });
    test ('negative: an unguarded stringification keeps the boxed slot and the helper', () => {
        const out = print (FN ('        this.log (\'of \' + max.toString ());\n'));
        expect (out).not.toContain ('var max *int64');
        expect (out).not.toContain ('strconv.FormatInt(*max');
    });
    test ('negative: a guard on another value keeps the boxed slot', () => {
        const out = print (FN ('        const other = 3;\n        if (other < 5) {\n            this.log (\'of \' + max.toString ());\n        }\n'));
        expect (out).not.toContain ('var max *int64');
        expect (out).not.toContain ('strconv.FormatInt(*max');
    });
    test ('negative: the else branch of the ordered guard keeps the boxed slot', () => {
        const out = print (FN ('        if (1 < max) {\n            this.keep (1);\n        } else {\n            this.log (\'of \' + max.toString ());\n        }\n'));
        expect (out).not.toContain ('var max *int64');
    });
    const TRY = (body: string) => '    g (a: any) {\n        try {\n            this.keep (a);\n        } catch (e) {\n' + body + '        }\n    }\n';
    test ('a catch variable stringified under its own type test reads the typed error', () => {
        const out = print (TRY ('            if (e instanceof OperationFailed) {\n                this.log (\'failed: \' + e.toString ());\n            } else {\n                throw e;\n            }\n'));
        expect (out).toContain ('eErr, _ := e.(*Error)');
        expect (out).toContain ('"failed: " + eErr.Error()');
        expect (out).not.toContain ('ToString(e)');
    });
    test ('negative: outside the type test the catch variable keeps the helper', () => {
        const out = print (TRY ('            if (e instanceof OperationFailed) {\n                this.keep (a);\n            } else {\n                this.log (e.toString ());\n            }\n            this.log (e.toString ());\n'));
        expect (out).not.toContain ('eErr.Error()');
        expect (out.split ('ToString(e)').length).toBe (3);
    });
    test ('negative: a negated or compound type test keeps the helper', () => {
        const out = print (TRY ('            if (!(e instanceof OperationFailed)) {\n                this.log (e.toString ());\n            }\n            if ((e instanceof OperationFailed) || (a === 1)) {\n                this.log (e.toString ());\n            }\n'));
        expect (out).not.toContain ('eErr.Error()');
    });
    test ('negative: another value under the type test, and a closure inside it, keep the helper', () => {
        const out = print (TRY ('            if (e instanceof OperationFailed) {\n                this.log (a.toString ());\n                const h = () => e.toString ();\n                this.keep (h);\n            }\n'));
        expect (out).toContain ('ToString(a)');
        expect (out).not.toContain ('eErr.Error()');
    });
    test ('the retry loop shape: both conversions are typed inside the catch block', () => {
        const out = print ('    h (path: string, params: any) {\n' + SLOT
            + '        for (let i = 0; i <= max; i++) {\n            try {\n                return this.keep (rest);\n            } catch (e) {\n'
            + '                if (e instanceof OperationFailed) {\n                    if (i < max) {\n                        const index = i + 1;\n'
            + '                        this.log (\'error: \' + e.toString () + \', retrying \' + index.toString () + \' of \' + max.toString () + \'...\');\n'
            + '                    } else {\n                        throw e;\n                    }\n                } else {\n                    throw e;\n                }\n'
            + '            }\n        }\n        return undefined;\n    }\n');
        expect (out).toContain ('var max *int64 = nil');
        expect (out).toContain ('this.Log("error: " + eErr.Error() + ", retrying " + strconv.Itoa(index) + " of " + strconv.FormatInt(*max, 10) + "...")');
        expect (out).not.toContain ('ToString(');
        expect (out).not.toContain ('max.(*int64)');
    });
    test ('test sources emit ccxt-qualified catch narrowing and eErr.Error() without ToString', () => {
        const out = print (TRY ('            if (e instanceof OperationFailed) {\n                this.log (e.toString ());\n            }\n'), [ 'test', 'x.ts' ]);
        expect (out).toContain ('eErr, _ := e.(*ccxt.Error)');
        expect (out).toContain ('ccxt.OperationFailedFamily[eErr.Type]');
        expect (out).toContain ('eErr.Error()');
        expect (out).not.toContain ('ToString(e)');
    });
});
