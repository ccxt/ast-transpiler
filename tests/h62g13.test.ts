import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

const emit = (files: { [name: string]: string }, entry: string): string => {
    const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h62g13-'));
    const cwd = process.cwd ();
    try {
        for (const name of Object.keys (files)) {
            const file = path.join (dir, 'ts', 'src', name);
            fs.mkdirSync (path.dirname (file), { 'recursive': true });
            fs.writeFileSync (file, files[name]);
        }
        fs.mkdirSync (path.join (dir, 'go', 'v4'), { 'recursive': true });
        process.chdir (dir);
        const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
        installCcxtGoHooks (t.goTranspiler);
        return t.transpileGoByPath (path.join (dir, 'ts', 'src', entry)).content;
    } finally {
        process.chdir (cwd);
        fs.rmSync (dir, { 'recursive': true, 'force': true });
    }
};

// `const flag = Array.isArray (x); const xs = (flag) ? x : []` reads the []any the comma-ok flag asserted
describe ('h62g13: Array.isArray flag feeding a list ternary', () => {
    const BASE = 'export default class BaseExchange {\n    safeValue (a, b, c?): any { return undefined; }\n    safeList (a, b, c?): any { return undefined; }\n    other (a): any { return a; }\n}\n';
    const ABSTRACT = 'import _Exchange from \'../base/Exchange.js\';\ninterface Exchange {\n    publicGetA (params?: {}): Promise<any>;\n}\n'
        + 'abstract class Exchange extends _Exchange {}\nexport default Exchange;\n';
    const print = (body: string): string => emit ({ 'base/Exchange.ts': BASE, 'abstract/ex.ts': ABSTRACT,
        'ex.ts': 'import Exchange from \'./abstract/ex.js\';\ntype Dict = {[key: string]: any};\nexport class ex extends Exchange {\n' + body + '}\n' }, 'ex.ts');
    const HEAD = '    async m (a: any) {\n        const response = await this.publicGetA (a);\n';
    const FLAG = '        const isList = Array.isArray (response);\n        const rows: Dict[] = (isList) ? response : [];\n';
    const TAIL = '        return rows.length;\n    }\n';
    test ('the flag binds the asserted list and the arm reads it (fails on the base printer)', () => {
        const out = print (HEAD + FLAG + TAIL);
        expect (out).toContain ('responseList, isList := response.([]any)');
        expect (out).toContain ('rows = responseList\n');
        expect (out).not.toContain ('ArrayTyped(');
    });
    test ('nil and wrong kinds fail the assertion: the empty arm stays', () => {
        const out = print (HEAD + FLAG + TAIL);
        expect (out).toContain ('rows = []any{}');
        expect (out).not.toContain ('rows = response\n');
    });
    test ('negative: a rebindable operand keeps the wrap', () => {
        const out = print ('    async m (a: any) {\n        let response = await this.publicGetA (a);\n        const isList = Array.isArray (response);\n'
            + '        response = this.other (response);\n        const rows: Dict[] = (isList) ? response : [];\n' + TAIL);
        expect (out).not.toContain ('responseList');
    });
    test ('negative: an arm reading another value keeps the wrap', () => {
        const out = print (HEAD + '        const second = await this.publicGetA (a);\n        const isList = Array.isArray (response);\n        const rows: Dict[] = (isList) ? second : [];\n' + TAIL);
        expect (out).not.toContain ('responseList');
        expect (out).not.toContain ('rows = response\n');
    });
    test ('negative: a taken name is skipped, never shadowed', () => {
        const out = print (HEAD + '        const responseList = 1;\n' + FLAG + '        this.other (responseList);\n' + TAIL);
        expect (out).toContain ('responseRows, isList := response.([]any)');
        expect (out).toContain ('rows = responseRows\n');
    });
    test ('negative: a flag with no list ternary keeps the discarded assertion', () => {
        const out = print (HEAD + '        const isList = Array.isArray (response);\n        if (isList) {\n            this.other (a);\n        }\n        return 1;\n    }\n');
        expect (out).toContain ('_, isList := response.([]any)');
    });
    test ('negative: an unproven Array.isArray flag stays IsArray and keeps ArrayTyped', () => {
        const out = print ('    async m (a: any) {\n        const response = this.other (a);\n' + FLAG + TAIL);
        expect (out).toContain ('var isList bool = IsArray(response)');
        expect (out).toContain ('rows = ArrayTyped(response)');
        expect (out).not.toContain ('responseList');
    });
});

// slot 0 of a venue `[string, Dict]` pair holder read into a *string local is the address of the slot local
describe ('h62g13: string slot of a venue pair holder', () => {
    const HEAD = 'export type Dict = { [key: string]: any };\nexport type Str = string | undefined;\nclass BaseExchange {\n'
        + '    id: string = \'\';\n'
        + '    safeDict (o: any, k: any, d: Dict = undefined): Dict { return o; }\n'
        + '    safeString (o: any, k: any, d: Str = undefined): Str { return o; }\n'
        + '    extend (...args: any[]): Dict { return args[0]; }\n'
        + '    keep (o: any): any { return o; }\n}\nexport default BaseExchange;\n';
    const print = (body: string): string => emit ({ 'base/Exchange.ts': HEAD,
        'x.ts': 'import Exchange from \'./base/Exchange.js\';\nimport type { Dict, Str } from \'./base/Exchange.js\';\nclass x extends Exchange {\n' + body + '}\n' }, 'x.ts');
    const MAKE = '    makeRequest (symbol: Str, params: Dict = {}): [string, Dict] {\n        const orderId: string = this.safeString (params, \'id\', \'\');\n'
        + '        return [ orderId, this.extend (params, {}) ];\n    }\n';
    const CALLER = '    async createA (symbol: string, params = {}) {\n        const res = this.makeRequest (symbol, params);\n        const orderId = res[0];\n        const request = res[1];\n'
        + '        return { \'id\': orderId, \'info\': request };\n    }\n';
    test ('the holder slot is read by address (fails on the base printer)', () => {
        const out = print (MAKE + CALLER);
        expect (out).toContain ('optionalArgs ...any) (string, map[string]any) {');
        expect (out).toContain ('resSlot0, resSlot1 := this.MakeRequest(');
        expect (out).toContain ('var orderId *string = &resSlot0');
        expect (out).not.toContain ('SafeStringPtr(resSlot0)');
    });
    test ('negative: a string parameter stays a plain string', () => {
        const out = print (MAKE + CALLER);
        expect (out).not.toContain ('symbol *string');
        expect (out).not.toContain ('&symbol');
    });
    test ('negative: a nilable slot 0 keeps its pointer, no address taken', () => {
        const out = print (MAKE.replace ('[string, Dict]', '[Str, Dict]').replace ('const orderId: string = this.safeString (params, \'id\', \'\');', 'const orderId = this.safeString (params, \'id\');') + CALLER);
        expect (out).not.toContain ('&resSlot0');
    });
});
