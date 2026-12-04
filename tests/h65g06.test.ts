import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
    Transpiler,
    installCcxtGoHooks,
    installCcxtGoLocalTypes,
    installCcxtGoIndexableTypes,
    installCcxtGoParamTypes,
    installCcxtGoDictParams,
} from '../src/transpiler';

describe ('h65g06: Array.isArray on a value read from the row a rest parseOrder override is handed by the base loop', () => {
    const TYPES = 'type Dict = { [key: string]: any };\ntype List = any[];\n';
    const base = (extra: string) => [
        TYPES,
        'export default class BaseExchange {',
        '    safeValue (a, b, c?): any { return undefined; }',
        '    safeDict (a, b, c?): Dict { return undefined; }',
        '    safeList (a, b, c?): any[] { return undefined; }',
        '    extend (a, b?): Dict { return a; }',
        '    parseOrder (order: Dict, market: any = undefined): any { return order; }',
        '    parseOrders (orders: any, market: any = undefined): any {',
        '        if (orders.length > 0) {',
        '            return this.parseOrder (this.safeDict (orders, 0, {}), market);',
        '        }',
        '        return this.parseOrders (this.extend (orders), market);',
        '    }',
        extra,
        '}',
        '',
    ].join ('\n');
    const ABSTRACT = 'import _Exchange from \'../base/Exchange.js\';\nabstract class Exchange extends _Exchange {}\nexport default Exchange;\n';
    const print = (body: string, pro = '', baseExtra = ''): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h65g06-'));
        try {
            const src = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (path.join (src, 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (src, 'abstract'), { 'recursive': true });
            fs.mkdirSync (path.join (src, 'pro'), { 'recursive': true });
            fs.writeFileSync (path.join (src, 'base', 'Exchange.ts'), base (baseExtra));
            fs.writeFileSync (path.join (src, 'abstract', 'ex.ts'), ABSTRACT);
            if (pro !== '') {
                fs.writeFileSync (path.join (src, 'pro', 'ex.ts'), 'import exRest from \'../ex.js\';\n' + TYPES + 'export default class ex extends exRest {\n' + pro + '}\n');
            }
            fs.writeFileSync (path.join (src, 'ex.ts'), 'import Exchange from \'./abstract/ex.js\';\n' + TYPES + 'export default class ex extends Exchange {\n' + body + '}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'useTypeScriptChecker': true } });
            installCcxtGoLocalTypes (t.goTranspiler);
            installCcxtGoIndexableTypes (t.goTranspiler);
            installCcxtGoParamTypes (t.goTranspiler, {});
            installCcxtGoDictParams (t.goTranspiler);
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (path.join (src, 'ex.ts')).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    const ROW = '    override parseOrder (order: Dict, market: any = undefined): any {\n        let fills = this.safeValue (order, \'fills\');\n        if (fills !== undefined) {\n'
        + '            if (!Array.isArray (fills)) {\n                fills = this.safeValue (fills, \'k\');\n            }\n        }\n        return fills;\n    }\n';
    const feed = (call: string, extra = '') => '    run (line: string, side: string, a: any) {\n        const decoded = JSON.parse (line);\n        let response: Dict = {};\n        response = this.safeDict (decoded, \'data\', {});\n'
        + '        response = this.extend (response, {\n            \'side\': side,\n            \'kind\': \'limit\',\n        });\n        const rows: List = this.safeList (decoded, \'rows\', []);\n'
        + extra + '        this.parseOrders (rows);\n        return ' + call + ';\n    }\n';
    const NATIVE = 'if _, isArr := fills.([]any); !isArr {';
    const HELPER = 'IsArray(fills)';
    const GOOD = 'this.parseOrder (this.extend ({}, response))';
    test ('decoded rows merged with string-only literals make the slot a decoded value', () => {
        const out = print (feed (GOOD) + ROW);
        expect (out).toContain (NATIVE);
        expect (out).not.toContain ('IsArray(');
    });
    test ('nil, a missing key and a scalar slot fail the assertion as the helper does: the positive test keeps the operand', () => {
        const out = print (feed (GOOD) + ROW.replace ('!Array.isArray', 'Array.isArray'));
        expect (out).toContain ('fills.([]any); isArr {');
        expect (out).not.toContain ('IsArray(');
    });
    test ('an unproven row, a literal holding a non-string, a built list or a row stored into keeps the helper', () => {
        expect (print (feed ('this.parseOrder (this.safeDict (a, \'k\', {}))') + ROW)).toContain (HELPER);
        expect (print (feed ('this.parseOrder (this.extend (response, { \'fills\': a }))') + ROW)).toContain (HELPER);
        expect (print (feed ('this.parseOrder (this.extend (response, { \'fills\': [ side ] }))') + ROW)).toContain (HELPER);
        expect (print (feed (GOOD, '        response[\'fills\'] = [ side ];\n') + ROW)).toContain (HELPER);
        expect (print (feed (GOOD, '        response = a;\n') + ROW)).toContain (HELPER);
        expect (print (feed (GOOD, '        side = a;\n') + ROW)).toContain (HELPER);
        expect (print (feed (GOOD).replace ('side: string', 'side: any') + ROW)).toContain (HELPER);
        expect (print (feed (GOOD, '        rows.push (a);\n') + ROW)).toContain (HELPER);
        expect (print (feed ('this.parseOrders ([ a ])') + ROW)).toContain (HELPER);
        expect (print (feed ('this.parseOrders (a)') + ROW)).toContain (HELPER);
    });
    test ('a []any literal write inside the override stays native while an unproven reassignment keeps the helper', () => {
        expect (print (feed (GOOD) + ROW.replace ('        let fills', '        order[\'fills\'] = [ \'1\' ];\n        let fills'))).toContain (NATIVE);
        expect (print (feed (GOOD) + ROW.replace ('        if (fills !== undefined) {', '        fills = market;\n        if (fills !== undefined) {'))).toContain (HELPER);
    });
    test ('one more base caller, a held reference or a derived caller keeps the helper', () => {
        expect (print (feed (GOOD) + ROW, '', '    replay (a) { return this.parseOrder (a); }\n')).toContain (HELPER);
        expect (print (feed (GOOD) + ROW, '', '    replay (a) { return this.parseOrders (a); }\n')).toContain (HELPER);
        expect (print (feed (GOOD, '        const held = this.parseOrder;\n') + ROW)).toContain (HELPER);
        expect (print (feed (GOOD) + ROW, '    other (a: any) {\n        return this.parseOrder (this.safeDict (a, \'k\', {}));\n    }\n')).toContain (HELPER);
        expect (print (feed (GOOD) + ROW, '    other (a: any) {\n        return this.safeDict (a, \'k\');\n    }\n')).toContain (NATIVE);
    });
    test ('a caller no file names is skipped, a named one is not', () => {
        const unnamed = '    parseLegacyRows (a: any) {\n        return this.parseOrder (this.safeDict (a, \'k\', {}));\n    }\n';
        expect (print (feed (GOOD) + unnamed + ROW)).toContain (NATIVE);
        expect (print (feed (GOOD, '        this.parseLegacyRows (a);\n') + unnamed + ROW)).toContain (HELPER);
        expect (print (unnamed + ROW)).toContain (HELPER);
        expect (print (feed (GOOD) + unnamed.replace ('parseLegacyRows', 'legacyRows') + ROW)).toContain (HELPER);
    });
});
