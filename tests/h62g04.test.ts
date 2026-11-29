import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('h62g04: Array.isArray on the delta slots of ws book overrides and on rows of decoded lists', () => {
    const base = (extra: string) => [
        'export default class BaseExchange {',
        '    safeValue (a, b, c?): any { return undefined; }',
        '    safeValue2 (a, b, c, d?): any { return undefined; }',
        '    safeDict (a, b, c?): any { return undefined; }',
        '    safeString (a, b, c?): string { return \'\'; }',
        '    extend (a, b?): any { return a; }',
        '    other (a): any { return a; }',
        '    safeList (a, b, c?): any { return undefined; }',
        '    handleDelta (bookside: any, delta: any) { return 0; }',
        '    handleBookDelta (orderbook: any, delta: any) { return 0; }',
        '    parseBalance (response: Dict): any { return response; }',
        extra,
        '}',
        'type Dict = {[key: string]: any};',
        '',
    ].join ('\n');
    const ABSTRACT = 'import _Exchange from \'../base/Exchange.js\';\ninterface Exchange {\n    publicGetA (params?: {}): Promise<any>;\n}\n'
        + 'abstract class Exchange extends _Exchange {}\nexport default Exchange;\n';
    const print = (body: string, pro = '', baseExtra = '', target = 'ex.ts'): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h62g04-'));
        try {
            const src = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (path.join (src, 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (src, 'abstract'), { 'recursive': true });
            fs.mkdirSync (path.join (src, 'pro'), { 'recursive': true });
            fs.writeFileSync (path.join (src, 'base', 'Exchange.ts'), base (baseExtra));
            fs.writeFileSync (path.join (src, 'abstract', 'ex.ts'), ABSTRACT);
            if (pro !== '') {
                fs.writeFileSync (path.join (src, 'pro', 'ex.ts'), 'import exRest from \'../ex.js\';\ntype Dict = {[key: string]: any};\nexport default class ex extends exRest {\n' + pro + '}\n');
            }
            fs.writeFileSync (path.join (src, 'ex.ts'), 'import Exchange from \'./abstract/ex.js\';\ntype Dict = {[key: string]: any};\nexport default class ex extends Exchange {\n' + body + '}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': {} });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (path.join (src, target)).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    const LOOP = '    handleDeltas (bookside: any, deltas: any[]) {\n        for (let i = 0; i < deltas.length; i++) {\n            this.handleDelta (bookside, this.safeValue (deltas, i));\n        }\n    }\n';
    const DELTA = '    override handleDelta (bookside: any, delta: any) {\n        if (Array.isArray (delta)) {\n            return 1;\n        }\n        return 2;\n    }\n';
    const feed = (list: string, extra = '') => '    run (line: string, side: any, a: any) {\n        const content = JSON.parse (line);\n        const asks = this.safeList (content, \'asks\', []);\n        this.handleDeltas (side, ' + list + ');\n' + extra + '    }\n';
    const pro = (body: string, baseExtra = LOOP) => print ('', body, baseExtra, path.join ('pro', 'ex.ts'));
    test ('a handleDelta override fed only by handleDeltas over decoded lists reads a decoded delta', () => {
        const out = pro (feed ('asks') + DELTA);
        expect (out).toContain ('if _, isArr := delta.([]any); isArr {');
        expect (out).not.toContain ('IsArray(');
    });
    test ('an unproven list, a list built in place or a direct call keeps the helper', () => {
        expect (pro (feed ('a') + DELTA)).toContain ('IsArray(delta)');
        expect (pro (feed ('[ this.other (line) ]') + DELTA)).toContain ('IsArray(delta)');
        expect (pro (feed ('asks', '        this.handleDelta (side, a);\n') + DELTA)).toContain ('IsArray(delta)');
    });
    test ('a base that calls handleDelta or handleDeltas elsewhere, or a method that is no override, keeps the helper', () => {
        expect (pro (feed ('asks') + DELTA, LOOP + '    replay (a) { this.handleDelta (a, a); }\n')).toContain ('IsArray(delta)');
        expect (pro (feed ('asks') + DELTA, LOOP + '    replay (a) { this.handleDeltas (a, a); }\n')).toContain ('IsArray(delta)');
        expect (pro (feed ('asks') + DELTA.replace ('override ', ''))).toContain ('IsArray(delta)');
    });
    const BOOK = '    override handleBookDelta (orderbook: any, delta: any) {\n        const bids = this.safeValue (delta, \'b\');\n        if (Array.isArray (bids)) {\n            return 1;\n        }\n        return 2;\n    }\n';
    const book = (arg: string, cached: string) => '    run (line: string, stored: any, a: any) {\n        const delta = this.safeDict (JSON.parse (line), \'result\');\n' + cached + '        this.handleBookDelta (stored, ' + arg + ');\n    }\n';
    test ('a handleBookDelta override whose calls and cache pushes are decoded reads a decoded delta', () => {
        const out = pro (book ('delta', '        stored.cache.push (delta);\n') + BOOK);
        expect (out).toContain ('if _, isArr := bids.([]any); isArr {');
        expect (out).not.toContain ('IsArray(');
        expect (pro (book ('delta', '        stored.cache = [];\n') + BOOK)).toContain ('if _, isArr := bids.([]any); isArr {');
    });
    test ('an unproven call, an unproven cache push or a cache written whole keeps the helper', () => {
        expect (pro (book ('a', '') + BOOK)).toContain ('IsArray(bids)');
        expect (pro (book ('delta', '        stored.cache.push (a);\n') + BOOK)).toContain ('IsArray(bids)');
        expect (pro (book ('delta', '        stored.cache = a;\n') + BOOK)).toContain ('IsArray(bids)');
        expect (pro (book ('delta', '        stored.cache.push ({ \'b\': a });\n') + BOOK)).toContain ('IsArray(bids)');
    });
    test ('nil and a map delta fail the assertion as the helper does: the negated test keeps the same operand', () => {
        const out = pro (book ('delta', '') + BOOK.replace ('Array.isArray', '!Array.isArray'));
        expect (out).toContain ('if _, isArr := bids.([]any); !isArr {');
    });
});
