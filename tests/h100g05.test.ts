import { Transpiler, installCcxtGoHooks } from '../src/transpiler';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

jest.mock('module', () => ({ __esModule: true, default: jest.fn () }));

// `const xs: List = await this[method] (..)`: the declared list decides the receive, also when the local is the tail of arrayConcat
describe ('go declared list receive of a dynamic call', () => {
    const TYPES = 'export type Dict = { [key: string]: any };\nexport type List = any[];\n';
    const BASE = 'import { Dict, List } from \'./types.js\';\n'
        + 'export class Exchange {\n'
        + '    arrayConcat (a: any[], b: any[]): any[] {\n        return a;\n    }\n'
        + '    safeDict (o: any, k: any, d: Dict = undefined): Dict {\n        return o[k];\n    }\n'
        + '    keep (o: any): any {\n        return o;\n    }\n'
        + '    async fetchRows (method: string, symbol: string) {\n        let result: any[] = [];\nBODY        return result;\n    }\n}\n';
    const print = (body: string): string => {
        const tmp = fs.mkdtempSync (path.join (os.tmpdir (), 'h100g05-'));
        try {
            const src = path.join (tmp, 'ts', 'src', 'base');
            fs.mkdirSync (src, { 'recursive': true });
            fs.writeFileSync (path.join (src, 'types.ts'), TYPES);
            fs.writeFileSync (path.join (src, 'Exchange.ts'), BASE.replace ('BODY', body));
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } } as any);
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (path.join (src, 'Exchange.ts')).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    const RECEIVE = '        const rows: List = await this[method] (symbol);\n';
    const READS = '        const n: number = rows.length;\n        if (n === 0) {\n            return result;\n        }\n'
        + '        result = this.arrayConcat (result, rows);\n        const first = this.safeDict (rows, 0);\n        result.push (first);\n';

    test ('the declared list is received through one comma-ok read and its length is native', () => {
        const out = print (RECEIVE + READS);
        expect (out).toContain ('rows, _ := PanicOnError((<-callDynamically(method, symbol))).([]any)');
        expect (out).toContain ('var n int = len(rows)');
        expect (out).toContain ('this.ArrayConcat(result, rows)');
        expect (out).not.toContain ('GetArrayLength(rows)');
    });

    test ('an undeclared dynamic receive keeps the box and the helper', () => {
        const out = print (RECEIVE.replace (': List', '') + READS);
        expect (out).toContain ('rows := (<-callDynamically(method, symbol))');
        expect (out).toContain ('GetArrayLength(rows)');
    });

    test ('a local handed on whole keeps the box', () => {
        const out = print (RECEIVE + READS + '        this.keep (rows);\n');
        expect (out).toContain ('rows := (<-callDynamically(method, symbol))');
        expect (out).toContain ('GetArrayLength(rows)');
    });

    test ('a local stored in a container keeps the box', () => {
        const out = print (RECEIVE + READS + '        result.push (rows);\n');
        expect (out).toContain ('rows := (<-callDynamically(method, symbol))');
        expect (out).toContain ('GetArrayLength(rows)');
    });

    test ('a declared dict as the tail of arrayConcat keeps the box', () => {
        const out = print ('        const rows: Dict = await this[method] (symbol);\n        result = this.arrayConcat (result, rows);\n');
        expect (out).toContain ('rows := (<-callDynamically(method, symbol))');
    });

    test ('a three argument concat call keeps the box', () => {
        const out = print (RECEIVE + '        result = this.arrayConcat (result, rows, rows);\n');
        expect (out).toContain ('rows := (<-callDynamically(method, symbol))');
    });
});
