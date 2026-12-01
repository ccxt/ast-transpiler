import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('h65g05: Array.isArray on the list-or-dict slot of a base parse* method', () => {
    const base = (extra = '') => [
        'type Dict = {[key: string]: any};',
        'type List = any[];',
        'export default class Exchange {',
        '    safeValue (a, b, c?): any { return undefined; }',
        '    safeDict (a, b, c?): any { return undefined; }',
        '    safeList (a, b, c?): any { return undefined; }',
        '    extend (a, b?): Dict { return a; }',
        '    groupBy (a, b): Dict { return a; }',
        '    parseRows (rows: any, extra: any = undefined): number {',
        '        if (Array.isArray (rows)) {',
        '            return 1;',
        '        }',
        '        return 2;',
        '    }',
        extra + '}',
        '',
    ].join ('\n');
    const ABSTRACT = 'import _Exchange from \'../base/Exchange.js\';\ninterface Exchange {\n    publicGetA (params?: {}): Promise<any>;\n}\n'
        + 'abstract class Exchange extends _Exchange {}\nexport default Exchange;\n';
    const print = (body: string, baseExtra = '', baseName = 'Exchange.ts'): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h65g05-'));
        try {
            const src = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (path.join (src, 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (src, 'abstract'), { 'recursive': true });
            fs.writeFileSync (path.join (src, 'base', 'Exchange.ts'), base (baseExtra));
            if (baseName !== 'Exchange.ts') { fs.writeFileSync (path.join (src, 'base', baseName), base (baseExtra)); }
            fs.writeFileSync (path.join (src, 'abstract', 'ex.ts'), ABSTRACT);
            fs.writeFileSync (path.join (src, 'ex.ts'), 'import Exchange from \'./abstract/ex.js\';\ntype Dict = {[key: string]: any};\ntype List = any[];\nexport default class ex extends Exchange {\n' + body + '}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': {} });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (path.join (src, 'base', baseName)).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    const caller = (lines: string[], arg: string, name = 'fetchRows', params = 'params: Dict = {}') => '    async ' + name + ' (' + params + ') {\n'
        + lines.map ((l) => '        ' + l + '\n').join ('') + '        return this.parseRows (' + arg + ');\n    }\n';
    const ENDPOINT = 'const response = await this.publicGetA (params);';
    const NATIVE = 'if _, isArr := rows.([]any); isArr {';
    const HELPER = 'IsArray(rows)';
    test ('decoded lists, maps built in place and a missing value take the comma-ok assertion', () => {
        const out = print (
            caller ([ ENDPOINT ], 'response')
            + caller ([ ENDPOINT, 'const data = this.safeList (response, \'data\', []);' ], 'data', 'fetchList')
            + caller ([ ENDPOINT, 'const data = this.safeDict (response, \'data\');' ], 'data', 'fetchDict')
            + caller ([ ENDPOINT, 'const byId = this.groupBy (response, \'id\');' ], 'byId', 'fetchGrouped')
            + caller ([ ENDPOINT, 'const built: Dict = {};', 'built[\'k\'] = this.safeValue (response, 0);' ], 'built', 'fetchBuilt')
            + caller ([ 'let response = undefined;', 'response = await this.publicGetA (params);' ], 'response', 'fetchLate')
            + caller ([], 'undefined', 'fetchNone')
        );
        expect (out).toContain (NATIVE);
        expect (out).not.toContain ('IsArray(');
    });
    test ('the base file printed from its temp copy takes it too', () => {
        expect (print (caller ([ ENDPOINT ], 'response'), '', 'Exchange.nooverloads.' + String (process.pid) + '.ts')).toContain (NATIVE);
    });
    test ('wrong kind: a typed slice, a string-literal slice, a pushed typed slice or a caller parameter keeps the helper', () => {
        expect (print (caller ([ 'const ids: string[] = [];' ], 'ids'))).toContain (HELPER);
        expect (print (caller ([ ENDPOINT ], "[ 'a', 'b' ]"))).toContain (HELPER);
        expect (print (caller ([ ENDPOINT, 'const ids: string[] = [];', "ids.push ('a');" ], 'ids'))).toContain (HELPER);
        expect (print (caller ([], 'rows', 'fetchRows', 'rows: any'))).toContain (HELPER);
        expect (print (caller ([ ENDPOINT, 'const data = this.safeList (params, \'data\', []);' ], 'data'))).toContain (HELPER);
        expect (print (caller ([ ENDPOINT ], '[ response ]'))).toContain (NATIVE);
        expect (print (caller ([ ENDPOINT, 'const list: List = [];', 'list.push (response);' ], 'list'))).toContain (NATIVE);
    });
    test ('mutation and escape: a slot write, a rebind, a held reference, super, or no caller keeps the helper', () => {
        expect (print (caller ([ ENDPOINT, 'response[0] = params;' ], 'response'))).toContain (HELPER);
        expect (print (caller ([ 'let response = await this.publicGetA (params);', 'response = params;' ], 'response'))).toContain (HELPER);
        expect (print (caller ([ ENDPOINT, 'const held = this.parseRows;' ], 'response'))).toContain (HELPER);
        expect (print (caller ([ ENDPOINT ], 'response') + '    other (a: any) {\n        return super.parseRows (a);\n    }\n')).toContain (HELPER);
        expect (print ('')).toContain (HELPER);
        expect (print (caller ([ ENDPOINT ], 'response'), '    again (a: any) {\n        return this.parseRows (a);\n    }\n')).toContain (HELPER);
        expect (print (caller ([ ENDPOINT, 'const data = this.safeValue (response, \'data\').rows;' ], 'data'))).toContain (HELPER);
    });
    test ('a flag local named isArray binds the comma-ok result, and keeps the helper without a proven caller', () => {
        const FLAG = '    parseFlag (rows: any): number {\n        const isArray = Array.isArray (rows);\n        if (isArray) {\n            return 1;\n        }\n        if (!isArray) {\n            return 3;\n        }\n        return 2;\n    }\n';
        const proven = print (caller ([ ENDPOINT ], 'response') + caller ([ ENDPOINT ], 'response', 'fetchFlag').replace ('this.parseRows (response)', 'this.parseFlag (response)'), FLAG);
        expect (proven).toContain ('_, isArray := rows.([]any)');
        expect (proven).not.toContain ('IsArray(');
        const unproven = print (caller ([ ENDPOINT ], 'response') + caller ([], 'params', 'fetchFlag').replace ('this.parseRows (params)', 'this.parseFlag (params)'), FLAG);
        expect (unproven).toContain ('IsArray(rows)');
    });
    test ('a slot other than the first keeps the helper', () => {
        const out = print (caller ([ ENDPOINT ], 'response'), '    parseOther (a: any, more: any): number {\n        if (Array.isArray (more)) {\n            return 1;\n        }\n        return 2;\n    }\n');
        expect (out).toContain (NATIVE);
        expect (out).toContain ('IsArray(more)');
    });
    test ('a typed local seeded empty, a reader default that is not empty, and a list the method does not declare keep the helper', () => {
        expect (print (caller ([ 'let ids: string[] = undefined;', 'ids = [];' ], 'ids'))).toContain (HELPER);
        expect (print (caller ([ ENDPOINT, 'const data = this.safeList (response, \'data\', params);' ], 'data'))).toContain (HELPER);
        expect (print (caller ([], 'await this.elsewhere (params)'))).toContain (HELPER);
    });
});
