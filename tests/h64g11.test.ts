import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

// `.length` of a `const xs: List = await this.m (..)` local bound by the comma-ok `.([]any)` receive is `len(xs)`
describe('go length of a comma-ok awaited List local', () => {
    const SRC = 'type Dict = { [key: string]: any };\ntype List = any[];\n'
        + 'class BaseExchange {\n'
        + '    async request (p: Dict = {}): Promise<any> { return p; }\n'
        + '    parseRow (row: any): any { return row; }\n'
        + '    safeString (o: any, k: any, d: string = undefined): string { return o[k]; }\n'
        + '}\n'
        + 'class Demo extends BaseExchange {\n'
        + '    async fetchRows (params: Dict = {}) { return await this.request (params); }\n'
        + '    async positive (params: Dict = {}) {\n'
        + '        const rows: List = await this.fetchRows (params);\n'
        + '        const n = rows.length;\n'
        + '        for (let i = 0; i < rows.length; i++) {\n'
        + '            this.safeString (rows[i], \'id\');\n'
        + '        }\n'
        + '        return n;\n'
        + '    }\n'
        + '    async untyped (params: Dict = {}) {\n'
        + '        const loose = await this.fetchRows (params);\n'
        + '        return loose.length;\n'
        + '    }\n'
        + '    async handedOn (params: Dict = {}) {\n'
        + '        const kept: List = await this.fetchRows (params);\n'
        + '        const n = kept.length;\n'
        + '        this.parseRow (kept);\n'
        + '        return n;\n'
        + '    }\n'
        + '    async rebound (params: Dict = {}) {\n'
        + '        let again: List = await this.fetchRows (params);\n'
        + '        if (again.length === 0) {\n'
        + '            again = undefined;\n'
        + '        }\n'
        + '        return again;\n'
        + '    }\n'
        + '    async asDict (params: Dict = {}) {\n'
        + '        const keyed: Dict = await this.fetchRows (params);\n'
        + '        return this.safeString (keyed, \'id\');\n'
        + '    }\n'
        + '}\n';
    let out = '';
    beforeAll(() => {
        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'h64g11-'));
        try {
            const dir = path.join(tmp, 'ts', 'src');
            fs.mkdirSync(dir, { 'recursive': true });
            const file = path.join(dir, 'demo.ts');
            fs.writeFileSync(file, SRC);
            const t: any = new Transpiler({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 }, 'asyncMethodSuffix': 'Async' } });
            installCcxtGoHooks(t.goTranspiler);
            out = t.transpileGoByPath(file).content;
        } finally {
            fs.rmSync(tmp, { 'recursive': true, 'force': true });
        }
    });
    test('positive: the comma-ok bound list reads its length natively (fails on the base printer)', () => {
        expect(out).toMatch(/rows, _ := PanicOnError\([^\n]*\)\.\(\[\]any\)/);
        expect(out).toContain('var n int = len(rows)');
        expect(out).toContain('i < len(rows)');
        expect(out).not.toContain('GetArrayLength(rows)');
    });
    test('negative: an unannotated awaited local keeps the helper', () => {
        expect(out).toContain('GetArrayLength(loose)');
    });
    test('negative: a local handed on as a value is not comma-ok bound and keeps the helper', () => {
        expect(out).not.toMatch(/kept, _ := /);
        expect(out).toContain('GetArrayLength(kept)');
    });
    test('negative: a rebound (nil-written) local keeps the helper', () => {
        expect(out).not.toContain('len(again)');
    });
    test('negative: a Dict local is a map, never a length', () => {
        expect(out).toMatch(/keyed, _ := PanicOnError\([^\n]*\)\.\(map\[string\]any\)/);
        expect(out).not.toContain('len(keyed)');
    });
});
