import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

// `slot.toString ()` on a nullable integer tuple slot under its own ordered guard prints the typed pointee's digits
describe ('h61g04: toString on a nullable *int64 tuple slot under its own ordered guard', () => {
    const HEAD = 'class BaseExchange {\n    keep (o: any): any { return o; }\n    log (o: any): any { return o; }\n'
        + '    handleOptionIntegerAndParams (params: any, m: string, o: string, d: number | undefined = undefined): [ number | undefined, any ] { return [ d, params ]; }\n}\nexport default BaseExchange;\n';
    const ERRORS = 'class OperationFailed extends Error {}\n';
    const TABLES = {
        'goTupleSlotTypes': { 'HandleOptionIntegerAndParams': [ '*int64' ] },
        'goTupleValueDefaultArg': { 'HandleOptionIntegerAndParams': 3 },
    };
    const print = (body: string, rel: string[] = [ 'x.ts' ]): string => {
        const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h61g04-'));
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
    const SLOT = (kind: string) => '        const retries = 0;\n        ' + kind + ' [ max, rest ] = this.handleOptionIntegerAndParams (params, path, \'maxRetries\', retries);\n';
    const FN = (body: string, kind = 'const') => '    f (path: string, params: any) {\n' + SLOT (kind) + body + '        return rest;\n    }\n';
    test ('a nullable slot stringified under its own ordered guard prints the pointee digits', () => {
        const out = print (FN ('        for (let i = 0; i <= max; i++) {\n            if (i < max) {\n                this.log (\'of \' + max.toString ());\n            }\n        }\n'));
        expect (out).toContain ('var max *int64 = nil');
        expect (out).toContain ('"of " + strconv.FormatInt(*max, 10)');
        expect (out).not.toContain ('ToString(');
    });
    test ('the retry loop shape inside a catch block', () => {
        const out = print ('    h (path: string, params: any) {\n' + SLOT ('const')
            + '        for (let i = 0; i <= max; i++) {\n            try {\n                return this.keep (rest);\n            } catch (e) {\n'
            + '                if (e instanceof OperationFailed) {\n                    if (i < max) {\n                        const index = i + 1;\n'
            + '                        this.log (\'error: \' + e.toString () + \', retrying \' + index.toString () + \' of \' + max.toString () + \'...\');\n'
            + '                    } else {\n                        throw e;\n                    }\n                } else {\n                    throw e;\n                }\n'
            + '            }\n        }\n        return undefined;\n    }\n');
        expect (out).toContain ('" of " + strconv.FormatInt(*max, 10) + "..."');
        expect (out).not.toContain ('ToString(');
    });
    test ('negative: an unguarded stringification keeps the helper', () => {
        const out = print (FN ('        this.log (\'of \' + max.toString ());\n'));
        expect (out).not.toContain ('strconv.FormatInt(*max');
        expect (out).toContain ('ToString(max)');
    });
    test ('negative: a guard on another value keeps the helper', () => {
        const out = print (FN ('        const other = 3;\n        if (other < 5) {\n            this.log (\'of \' + max.toString ());\n        }\n'));
        expect (out).not.toContain ('strconv.FormatInt(*max');
    });
    test ('negative: the else branch of the ordered guard keeps the helper', () => {
        const out = print (FN ('        if (1 < max) {\n            this.keep (1);\n        } else {\n            this.log (\'of \' + max.toString ());\n        }\n'));
        expect (out).not.toContain ('strconv.FormatInt(*max');
    });
    test ('negative: a slot rebound inside the guard keeps the helper', () => {
        const out = print (FN ('        if (1 < max) {\n            max = undefined;\n            this.log (\'of \' + max.toString ());\n        }\n', 'let'));
        expect (out).not.toContain ('strconv.FormatInt(*max');
    });
    test ('negative: a closure inside the guard keeps the helper', () => {
        const out = print (FN ('        if (1 < max) {\n            const h = () => max.toString ();\n            this.keep (h);\n        }\n'));
        expect (out).not.toContain ('strconv.FormatInt(*max');
    });
});
