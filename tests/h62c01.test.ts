import { Transpiler } from '../src/transpiler';
import { describe, test, expect } from '@jest/globals';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const PARSER = { 'NUM_LINES_END_FILE': 0, 'ELEMENT_ACCESS_WRAPPER_OPEN': 'getValue(', 'ELEMENT_ACCESS_WRAPPER_CLOSE': ')' };
const HELPERS = '    safeString (a: any, b: any): string | undefined { return undefined; }\n    use (a: any): any { return a; }\n';

function emit (body: string): string {
    const t: any = new Transpiler ({ 'verbose': false, 'csharp': { 'parser': PARSER } } as any);
    // the embedding build layer's record of the string locals
    t.csharpTranspiler.csharpLocalTypeOf = (n: any) => ((n?.text === 'rateKey') ? 'string?' : undefined);
    const dir = path.join (fs.mkdtempSync (path.join (os.tmpdir (), 'h62c01-')), 'ts', 'src');
    fs.mkdirSync (dir, { recursive: true });
    const file = path.join (dir, 'venue.ts');
    fs.writeFileSync (file, 'type Dict = { [key: string]: any };\nclass Test {\n' + HELPERS + body + '\n}\n');
    return t.transpileCSharpByPath (file).content;
}

const REDUCE = (branch: string) => '    reduce (code: string, rate: string) {\n        const reduced: Dict = {};\n        reduced[code] = {};\n'
    + '        const rateKey: string = rate;\n        if (rateKey in reduced[code]) {\n' + branch + '        }\n        return 0;\n    }';
const READ = '            const previous = this.safeString (reduced[code][rateKey], \'cost\');\n';

describe ('h62c01 a read of the tested key before the slot is replaced', () => {
    test ('the read ahead of a later store into the tested slot goes through the bound dictionary', () => {
        const out = emit (REDUCE (READ + '            const summed: Dict = { \'cost\': previous };\n            reduced[code][rateKey] = summed;\n'));
        expect (out).toMatch (/ is IDictionary<string, object> inOpDict0 && rateKey != null && inOpDict0\.ContainsKey\(rateKey\)\)/);
        expect (out).toContain ('this.safeString(inOpDict0[rateKey], "cost")');
        expect (out).not.toContain ('this.safeString(getValue(');
    });
    test ('a read after the store keeps the helper', () => {
        const out = emit (REDUCE ('            reduced[code][rateKey] = 1;\n' + READ));
        expect (out).not.toContain ('this.safeString(inOpDict0[rateKey]');
        expect (out).toContain ('this.safeString(getValue(getValue(reduced, code), rateKey), "cost")');
    });
    test ('a store inside a loop of the branch keeps the helper', () => {
        const out = emit (REDUCE ('            for (let i = 0; i < 2; i++) {\n' + '    ' + READ + '                reduced[code][rateKey] = 1;\n            }\n'));
        expect (out).not.toContain ('this.safeString(inOpDict0[rateKey]');
    });
    test ('a compound write, a delete, a store nested in an expression and a rebound row keep the helper', () => {
        expect (emit (REDUCE (READ + '            reduced[code][rateKey] += 1;\n'))).not.toContain ('this.safeString(inOpDict0[rateKey]');
        expect (emit (REDUCE (READ + '            delete reduced[code][rateKey];\n'))).not.toContain ('this.safeString(inOpDict0[rateKey]');
        expect (emit (REDUCE (READ + '            this.use (reduced[code][rateKey] = 1);\n'))).not.toContain ('this.safeString(inOpDict0[rateKey]');
        expect (emit (REDUCE (READ + '            reduced[code] = {};\n'))).not.toContain ('this.safeString(inOpDict0[rateKey]');
    });
    test ('a store to another key of the row keeps the helper', () => {
        expect (emit (REDUCE (READ + '            reduced[code][code] = 1;\n'))).not.toContain ('this.safeString(inOpDict0[rateKey]');
    });
});
