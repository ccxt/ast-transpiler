import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

// `cache[n - 1]` on a ws list cache local with n a Go int: the row of the cache's array under a nil and bounds test
describe ('h97g11: last row of a ws list cache local', () => {
    const HEAD = 'export type Dict = { [key: string]: any };\nexport type Str = string | undefined;\nclass ArrayCache extends Array<any> {}\nclass BaseExchange {\n'
        + '    orders: ArrayCache | undefined = undefined;\n'
        + '    safeString (o: any, k: any, d: Str = undefined): Str { return o; }\n'
        + '    keep (o: any): any { return o; }\n}\nexport default BaseExchange;\n';
    const print = (body: string): string => {
        const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h97g11-'));
        const cwd = process.cwd ();
        try {
            fs.mkdirSync (path.join (dir, 'ts', 'src', 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (dir, 'go', 'v4'), { 'recursive': true });
            fs.writeFileSync (path.join (dir, 'ts', 'src', 'base', 'Exchange.ts'), HEAD);
            const file = path.join (dir, 'ts', 'src', 'x.ts');
            fs.writeFileSync (file, 'import Exchange from \'./base/Exchange.js\';\nimport type { Dict, Str } from \'./base/Exchange.js\';\nclass x extends Exchange {\n' + body + '}\n');
            process.chdir (dir);
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (file).content;
        } finally {
            process.chdir (cwd);
            fs.rmSync (dir, { 'recursive': true, 'force': true });
        }
    };
    const CACHE = '    handleOrder (client: any, message: Dict) {\n        const stored = this.orders;\n        const length = stored.length;\n';
    test ('the last row reads the cache array inside its bounds (fails on the base printer)', () => {
        const out = print (CACHE + '        const last = stored[length - 1];\n        this.keep (last);\n    }\n');
        expect (out).toContain ('var last any\n');
        expect (out).toContain ('if stored != nil {');
        expect (out).toContain ('if lastRows := stored.ToArray(); length-1 >= 0 && length-1 < len(lastRows) {');
        expect (out).toContain ('last = lastRows[length-1]');
        expect (out).not.toContain ('GetValue(stored');
    });
    test ('an empty or nil cache answers nil: the read stays behind both tests', () => {
        const out = print (CACHE + '        const last = stored[length - 1];\n        this.keep (last);\n    }\n');
        expect (out).not.toContain ('var last any = stored');
        expect (out).not.toContain ('last := ');
    });
    test ('negative: a boxed or string index, a sum, a non-cache receiver keep the helper', () => {
        expect (print (CACHE + '        const n = this.keep (message);\n        const last = stored[n - 1];\n        this.keep (last);\n    }\n')).toContain ('GetValue(stored, ');
        expect (print (CACHE + '        const key = this.safeString (message, \'k\');\n        const last = stored[key];\n        this.keep (last);\n    }\n')).toContain ('GetValue(stored, key)');
        expect (print (CACHE + '        const last = stored[length + 1];\n        this.keep (last);\n    }\n')).toContain ('GetValue(stored, ');
        expect (print ('    handleOrder (client: any, message: Dict) {\n        const stored = this.keep (message);\n        const length = 3;\n        const last = stored[length - 1];\n        this.keep (last);\n    }\n')).toContain ('GetValue(stored, ');
    });
    test ('negative: a name already taken by the rows local keeps the helper', () => {
        const out = print (CACHE + '        const lastRows = 1;\n        const lastItems = 2;\n        this.keep (lastRows + lastItems);\n        const last = stored[length - 1];\n        this.keep (last);\n    }\n');
        expect (out).toContain ('GetValue(stored, ');
    });
});
