import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

const emit = (source: string): string => {
    const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h63g11-'));
    const cwd = process.cwd ();
    try {
        const file = path.join (dir, 'ts', 'src', 'base', 'Exchange.ts');
        fs.mkdirSync (path.dirname (file), { 'recursive': true });
        fs.mkdirSync (path.join (dir, 'go', 'v4'), { 'recursive': true });
        fs.writeFileSync (file, source);
        process.chdir (dir);
        const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
        installCcxtGoHooks (t.goTranspiler);
        return t.transpileGoByPath (file).content;
    } finally {
        process.chdir (cwd);
        fs.rmSync (dir, { 'recursive': true, 'force': true });
    }
};

// `source.options[key]` on a parameter declared as the base Exchange class reads the plain-valued map field natively
describe ('h63g11: options of a base Exchange parameter', () => {
    const HEAD = 'export type Dict = { [key: string]: any };\nexport type Str = string | undefined;\nclass Other {\n    options: Dict = {};\n}\n'
        + 'export default class Exchange {\n    options: Dict = {};\n    markets: Dict = {};\n'
        + '    safeString (o: any, k: any, d: Str = undefined): Str { return o; }\n    safeList (o: any, k: any, d: any = undefined): any { return o; }\n';
    const print = (body: string): string => emit (HEAD + body + '}\n');
    const LOOP = '        const names = this.safeList (source.options, \'names\', []);\n        for (let i = 0; i < names.length; i++) {\n';
    const STRING_KEY = '            const name: string = this.safeString (names, i, \'\');\n';
    const COPY = '            if (source.options[name] !== undefined) {\n                this.options[name] = source.options[name];\n            }\n        }\n    }\n';
    test ('a string key reads and nil-tests the field natively (fails on the base printer)', () => {
        const out = print ('    share (source: Exchange) {\n' + LOOP + STRING_KEY + COPY);
        expect (out).toContain ('if source.Options[name] != nil {');
        expect (out).toContain ('this.Options[name] = source.Options[name]');
        expect (out).not.toContain ('GetValue(source.Options');
        expect (out).not.toContain ('IsEqual(');
    });
    test ('a missing key reads nil from the map: the copy is guarded by the same nil test', () => {
        const out = print ('    share (source: Exchange) {\n' + LOOP + STRING_KEY + COPY);
        expect (out).not.toContain ('AddElementToObject(this.Options');
    });
    test ('negative: a key of unknown kind keeps the helper', () => {
        const out = print ('    share (source: Exchange) {\n' + LOOP + '            const name = names[i];\n' + COPY);
        expect (out).toContain ('GetValue(source.Options, name)');
        expect (out).not.toContain ('source.Options[name]');
    });
    test ('negative: a parameter of another class keeps the helper', () => {
        const out = print ('    share (source: Other) {\n' + LOOP + STRING_KEY + COPY);
        expect (out).toContain ('GetValue(source.Options, name)');
    });
    test ('negative: another field of the parameter keeps the helper', () => {
        const out = print ('    share (source: Exchange) {\n' + LOOP + STRING_KEY + COPY.replace (/source\.options\[name\]/g, 'source.markets[name]'));
        expect (out).toContain ('GetValue(source.Markets, name)');
    });
    test ('negative: a write into the parameter field is not turned into a read', () => {
        const out = print ('    share (source: Exchange) {\n' + LOOP + STRING_KEY + '            source.options[name] = 1;\n        }\n    }\n');
        expect (out).not.toContain ('GetValue(source.Options');
        expect (out).toContain ('source.Options');
    });
});
