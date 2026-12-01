import { Transpiler, installCcxtGoHooks } from '../src/transpiler';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

jest.mock('module', () => ({ __esModule: true, default: jest.fn () }));

// a safeList element read handed to a `[]any` slice-table slot is read once by comma-ok
describe ('go list element handed to a slice-table slot', () => {
    const BASE = 'export type Dict = { [key: string]: any };\n'
        + 'class Exchange {\n'
        + '    safeList (o: any, k: any, d: any[] = undefined): any[] { return o[k]; }\n'
        + '    safeString (o: any, k: any, d: string = undefined): string { return o[k]; }\n'
        + '}\nexport default Exchange;\n';
    const print = (body: string, table: any): string => {
        const dir = fs.mkdtempSync (path.join (os.tmpdir (), 'h98g05-'));
        try {
            fs.mkdirSync (path.join (dir, 'ts', 'src', 'base'), { 'recursive': true });
            fs.writeFileSync (path.join (dir, 'ts', 'src', 'base', 'Exchange.ts'), BASE);
            const file = path.join (dir, 'ts', 'src', 'x.ts');
            fs.writeFileSync (file, 'import Exchange from \'./base/Exchange.js\';\nimport type { Dict } from \'./base/Exchange.js\';\n' + body);
            const transpiler: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 }, 'unifiedSliceParams': table } } as any);
            installCcxtGoHooks (transpiler.goTranspiler);
            return transpiler.transpileGoByPath (file).content;
        } finally {
            fs.rmSync (dir, { 'recursive': true, 'force': true });
        }
    };
    const venue = (caller: string): string => 'class x extends Exchange {\n'
        + '    parseRow (row: any[], tag: string = undefined): number {\n'
        + '        const n = row.length;\n'
        + '        return n;\n'
        + '    }\n'
        + '    run (response: Dict, other: any) {\n'
        + '        const rows = this.safeList (response, \'data\', []);\n'
        + '        const out: number[] = [];\n'
        + caller
        + '        return out;\n'
        + '    }\n'
        + '}\n';
    const LOOP = '        for (let i = 0; i < rows.length; i++) {\n            out.push (this.parseRow (this.safeList (rows, i, [])));\n        }\n';
    const TABLE = { 'parseRow': { 0: '[]any' } };

    test ('a loop-bounded element is read by comma-ok and the slot takes the slice', () => {
        const out = print (venue (LOOP), TABLE);
        expect (out).toContain ('ParseRow(row []any');
        expect (out).toContain ('var n int = len(row)');
        expect (out).toMatch (/(rowsList\d+), _ := rows\[i\]\.\(\[\]any\)\n\s+if \1 == nil \{\n\s+\1 = \[\]any\{\}\n\s+\}\n\s+out = append\(out, this\.ParseRow\(\1\)\)/);
        expect (out).not.toContain ('SafeListSlice(');
    });

    test ('an integer literal index is bounds-tested first', () => {
        const out = print (venue ('        out.push (this.parseRow (this.safeList (rows, 2, [])));\n'), TABLE);
        expect (out).toMatch (/var (rowsList\d+) \[\]any\n\s+if len\(rows\) > 2 \{\n\s+\1, _ = rows\[2\]\.\(\[\]any\)\n\s+\}\n\s+if \1 == nil \{/);
        expect (out).not.toContain ('SafeListSlice(');
    });

    test ('no table slot: the parameter and the call keep their boxes', () => {
        const out = print (venue (LOOP), {});
        expect (out).not.toMatch (/rowsList\d+/);
        expect (out).toContain ('this.SafeList(rows, i, []any{})');
    });

    test ('an index the loop does not bound keeps the reader', () => {
        const out = print (venue ('        for (let i = 0; i < 3; i++) {\n            out.push (this.parseRow (this.safeList (rows, i, [])));\n        }\n'), TABLE);
        expect (out).not.toMatch (/rowsList\d+/);
        expect (out).toContain ('(rows, i, []any{})');
    });

    test ('a non-empty default keeps the reader', () => {
        const out = print (venue (LOOP.replace ('i, []', 'i, [ 1 ]')), TABLE);
        expect (out).not.toMatch (/rowsList\d+/);
    });

    test ('a boxed receiver keeps the reader', () => {
        const out = print (venue ('        out.push (this.parseRow (this.safeList (other, 0, [])));\n'), TABLE);
        expect (out).not.toMatch (/otherList\d+/);
        expect (out).toContain ('(other, 0, []any{})');
    });

    test ('a string key keeps the reader', () => {
        const out = print (venue ('        out.push (this.parseRow (this.safeList (response, \'k\', [])));\n'), TABLE);
        expect (out).not.toMatch (/responseList\d+/);
    });
});
