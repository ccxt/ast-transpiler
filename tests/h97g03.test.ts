import { Transpiler, installCcxtGoHooks } from '../src/transpiler';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

describe('go Dict local read from a JSON list or a typed map local reads the map natively', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'h97g03-'));
    afterAll(() => { fs.rmSync(tmp, { 'recursive': true, 'force': true }); });
    const run = (members: string): string => {
        const dir = path.join(tmp, 'ts', 'src');
        fs.mkdirSync(dir, { 'recursive': true });
        const file = path.join(dir, 'venue.ts');
        fs.writeFileSync(file, 'type Dict = { [key: string]: any };\ntype Str = string | undefined;\nclass Exchange {\n    safeList (a: any, b: any, c: any = undefined): any[] { return a; }\n    safeDict (a: any, b: any, c: any = undefined): Dict { return a; }\n    safeString (a: any, b: any, c: any = undefined): Str { return a; }\n}\n'
            + 'class venue extends Exchange {\n' + members + '}\n');
        const inst: any = new Transpiler({ verbose: false, go: { parser: { NUM_LINES_END_FILE: 0 }, asyncMethodSuffix: 'Async' } });
        installCcxtGoHooks(inst.goTranspiler);
        return inst.transpileGoByPath(file).content;
    };
    const first = (extra: string) => '    handleRows (rows: any[], k: number) {\n' + extra + "        const first = rows[0];\n        const id = this.safeString (first, 'symbol', '');\n        for (let i = 0; i < rows.length; i++) {\n            const entry = this.safeDict (rows, i);\n            this.safeString (entry, 'side');\n        }\n        return id;\n    }\n";
    const ladder = (decl: string) => "    handleLadder (sub: Dict) {\n        const ladder = this.safeDict (sub, 'ladder', {});\n        const rowIds = Object.keys (ladder);\n        const out = [];\n        for (let i = 0; i < rowIds.length; i++) {\n            " + decl + "\n            out.push (this.safeString (row, 'price'));\n        }\n        return out;\n    }\n";
    const lists = "        const rows = this.safeList (trade, 'r', []);\n";
    const guarded = (extra: string) => '    run (trade: Dict) {\n' + lists + extra + "        const first: Dict = rows[0];\n        return this.safeString (first, 'symbol');\n    }\n";
    test('a guarded list element bound to a Dict local is the comma-ok map read (fails on the base printer)', () => {
        const out = run(guarded(''));
        expect(out).toContain('\tvar first map[string]any = nil\n\tif 0 >= 0 && 0 < len(rows) {\n\t\tfirst, _ = rows[0].(map[string]any)\n\t}\n');
        expect(out).not.toContain('MapTyped(rows[0])');
    });
    test('a typed map local read by an element of its []string key list is the comma-ok read (fails on the base printer)', () => {
        const out = run(ladder('const row = ladder[rowIds[i]];'));
        expect(out).toContain('\t\tvar row, _ = ladder[rowIds[i]].(map[string]any)\n');
        expect(out).not.toContain('MapTyped(ladder[rowIds[i]])');
    });
    test('negative: an out-of-range index keeps the bounds guard, the local stays the nil map', () => {
        const out = run(guarded('').replace('rows[0]', 'rows[7]'));
        expect(out).toContain('\tvar first map[string]any = nil\n\tif 7 >= 0 && 7 < len(rows) {\n');
        expect(out).not.toContain('var first, _ = rows[7]');
    });
    test('negative: a key read from a list that is not []string keeps the boxed read', () => {
        const out = run(ladder('const row = ladder[out[i]];'));
        expect(out).not.toContain('.(map[string]any)');
        expect(out).toContain('GetValue(ladder, ');
    });
    test('negative: a key list of another map receiver kind (an untyped box) is left alone', () => {
        const out = run(ladder('const row = sub[rowIds[i]];'));
        expect(out).not.toContain('var row, _ = sub[rowIds[i]].(map[string]any)');
    });
    test('negative: the *string twin of the guarded read keeps its own store', () => {
        const out = run("    run (trade: Dict) {\n        const hashes: string[] = this.safeList (trade, 'h', []);\n        const h = hashes[3];\n        return h;\n    }\n");
        expect(out).not.toContain('h, _ = hashes[3].(map[string]any)');
    });
    const venue = (members: string): string => {
        const dir = fs.mkdtempSync(path.join(tmp, 'pair-'));
        const cwd = process.cwd();
        try {
            fs.mkdirSync(path.join(dir, 'ts', 'src', 'base'), { 'recursive': true });
            fs.mkdirSync(path.join(dir, 'go', 'v4'), { 'recursive': true });
            fs.writeFileSync(path.join(dir, 'ts', 'src', 'base', 'Exchange.ts'), 'export type Dict = { [key: string]: any };\nexport type Str = string | undefined;\nclass BaseExchange {\n    omit (a: any, b: any): any { return a; }\n    extend (a: any, b: any = undefined): any { return a; }\n}\nexport default BaseExchange;\n');
            const file = path.join(dir, 'ts', 'src', 'x.ts');
            fs.writeFileSync(file, "import Exchange from './base/Exchange.js';\nimport type { Dict, Str } from './base/Exchange.js';\nclass x extends Exchange {\n" + members + '}\n');
            process.chdir(dir);
            const t: any = new Transpiler({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
            installCcxtGoHooks(t.goTranspiler);
            return t.transpileGoByPath(file).content;
        } finally {
            process.chdir(cwd);
        }
    };
    const prepare = "    prepare (status: Str, params: Dict = {}): [Dict, Dict] {\n        const request: Dict = {};\n        request['s'] = status;\n        return [ request, params ];\n    }\n";
    const fetchWs = (bind: string) => '    async fetchWs (status: string, params: Dict = {}) {\n' + bind + "        const newRequest = this.omit (request, [ 'settle' ]);\n        return this.extend (newRequest, requestParams);\n    }\n";
    const bound = '        const [ request, requestParams ] = this.prepare (status, params);\n';
    test('Omit of a venue pair map slot is its OmitDict twin (fails on the base printer)', () => {
        const out = venue(prepare + fetchWs(bound));
        expect(out).toContain('\trequest, requestParams := this.Prepare(status, params)\n\tvar newRequest map[string]any = this.OmitDict(request, []any{"settle"})\n');
        expect(out).not.toContain('MapTyped(this.Omit(request');
    });
    test('a typed map local from this.extend also lowers omit to OmitDict', () => {
        const out = venue(prepare + fetchWs("        const request = this.extend ({}, params);\n        const requestParams = params;\n"));
        expect(out).toContain('var request map[string]any = this.Extend(map[string]any{}, params)');
        expect(out).toContain('var newRequest map[string]any = this.OmitDict(request, []any{"settle"})');
    });
    test('negative: slot 0 of a [Str, Dict] pair is a *string, its Omit stays boxed', () => {
        const out = venue(prepare.replace('[Dict, Dict]', '[Str, Dict]').replace('[ request, params ]', '[ status, params ]') + fetchWs(bound));
        expect(out).toContain('var newRequest any = this.Omit(request, []any{"settle"})');
        expect(out).not.toContain('OmitDict(');
    });
});
