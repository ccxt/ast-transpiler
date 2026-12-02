import { Transpiler, installCcxtGoHooks } from '../src/transpiler';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

jest.mock('module', () => ({ __esModule: true, default: jest.fn () }));

// a one-line `[]any` endpoint receive also stored as `info` keeps the typed view; the slot reads the holder's Raw
describe ('go list endpoint receive stored as info', () => {
    const TYPES = 'export type Dict = { [key: string]: any };\nexport type List = any[];\n';
    const BASE = 'import { Dict } from \'./types.js\';\n'
        + 'export class Exchange {\n    request (path: string, api: string[], method: string, params: Dict = {}): Promise<any> {\n        return undefined;\n    }\n'
        + '    safeDict (o: any, k: any, d: Dict = undefined): Dict {\n        return o[k];\n    }\n'
        + '    keep (o: any): any {\n        return o;\n    }\n}\n';
    const ABSTRACT = 'import { Dict, List } from \'../base/types.js\';\nimport { Exchange as _Exchange } from \'../base/Exchange.js\';\n'
        + 'abstract class Exchange extends _Exchange {\n'
        + '    privateGetRows (params = {}): Promise<List> {\n        return this.request ("rows", [ "private" ], "GET", params);\n    }\n}\n'
        + 'export default Exchange;\n';
    const STUBS = 'package ccxt\n\nfunc (this *Ex) PrivateGetRows(args ...any) <-chan EndpointResult[[]any] {\n\treturn nil\n}\n';
    const print = (body: string): string => {
        const tmp = fs.mkdtempSync (path.join (os.tmpdir (), 'h99g06-info-'));
        try {
            const src = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (path.join (src, 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (src, 'abstract'), { 'recursive': true });
            fs.mkdirSync (path.join (tmp, 'go', 'v4'), { 'recursive': true });
            fs.writeFileSync (path.join (src, 'base', 'types.ts'), TYPES);
            fs.writeFileSync (path.join (src, 'base', 'Exchange.ts'), BASE);
            fs.writeFileSync (path.join (src, 'abstract', 'ex.ts'), ABSTRACT);
            fs.writeFileSync (path.join (tmp, 'go', 'v4', 'ex_api.go'), STUBS);
            fs.writeFileSync (path.join (src, 'ex.ts'), 'import Exchange from \'./abstract/ex.js\';\nimport { Dict } from \'./base/types.js\';\n'
                + 'export default class ex extends Exchange {\n    async fetchRows (params = {}) {\n        const rows = await this.privateGetRows (params);\n' + body + '    }\n}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 }, 'asyncMethodSuffix': 'Async', 'asyncSuffixExemptPaths': [ '(^|/)ts/src/abstract/' ] } } as any);
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (path.join (src, 'ex.ts')).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    const READ = '        const result: Dict = { \'info\': rows };\n'
        + '        for (let i = 0; i < rows.length; i++) {\n            result[\'k\'] = this.safeDict (rows, i);\n        }\n        return result;\n';

    test ('the receive is typed and info reads the raw answer', () => {
        const out = print (READ);
        expect (out).toContain ('rowsRecv := (<-this.PrivateGetRows(params))');
        expect (out).toContain ('PanicOnError(rowsRecv.Raw)');
        expect (out).toContain ('var rows []any = rowsRecv.Value');
        expect (out).toContain ('"info": rowsRecv.Raw');
    });

    test ('a local stored only as info keeps the box', () => {
        const out = print ('        return { \'info\': rows };\n');
        expect (out).not.toContain ('rowsRecv');
        expect (out).toMatch (/"info": rows\b/);
    });

    test ('a local that escapes whole elsewhere keeps the box', () => {
        const out = print (READ.replace ('return result;', 'return this.keep ([ rows, result ]);'));
        expect (out).not.toContain ('rowsRecv');
        expect (out).toMatch (/"info": rows\b/);
    });

    test ('a store under another key keeps the box', () => {
        const out = print (READ.replace ('\'info\': rows', '\'raw\': rows'));
        expect (out).not.toContain ('rowsRecv');
    });
});
