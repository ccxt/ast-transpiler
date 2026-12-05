import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('h63g01: a nil-declared string local read as a map key beside a nil test binds *string', () => {
    const BASE = 'export type Str = string | undefined;\nexport type Int = number | undefined;\nexport type Dict = { [key: string]: any };\n'
        + 'export class BaseExchange {\n    id: string = \'\';\n    safeString (o: any, k: any, d: Str = undefined): Str { return d; }\n'
        + '    safeInteger (o: any, k: any, d: Int = undefined): Int { return d; }\n'
        + '    extend (a: any, b: any = undefined): any { return a; }\n}\nexport class Exchange extends BaseExchange {}\n';
    const print = (body: string): string => {
        const root = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h63g01-'));
        const src = path.join (root, 'ts', 'src');
        fs.mkdirSync (path.join (src, 'base'), { 'recursive': true });
        fs.writeFileSync (path.join (src, 'base', 'Exchange.ts'), BASE);
        fs.writeFileSync (path.join (src, 'ex.ts'), 'import { Exchange, Str, Dict } from \'./base/Exchange\';\nexport class ex extends Exchange {\n' + body + '}\n');
        const cwd = process.cwd ();
        try {
            process.chdir (root);
            const t: any = new Transpiler ({ 'verbose': false, 'go': {} });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath ('ts/src/ex.ts').content;
        } finally {
            process.chdir (cwd);
            fs.rmSync (root, { 'recursive': true, 'force': true });
        }
    };
    const method = (writes: string, guard: string, tail = '') => '    lockedCodes (order: Dict, market: Dict) {\n'
        + '        const used: Dict = {};\n        const result: Dict = {};\n        result[\'USDT\'] = order;\n        const side = this.safeString (order, \'side\');\n        let code: Str = undefined;\n'
        + writes + '        if (' + guard + ') {\n            return used;\n        }\n'
        + '        const previous = this.safeString (used, code, \'0\');\n        used[code] = previous;\n' + tail + '        return used;\n    }\n';
    const WRITES = '        if (side === \'BUY\') {\n            code = this.safeString (market, \'quote\');\n        } else if (side === \'SELL\') {\n'
        + '            code = this.safeString (market, \'base\');\n        }\n';
    const GUARD = '(code === undefined) || !(code in result)';
    test ('two safeString writes, a nil test and a membership test: the pointer is declared and the lookup is native', () => {
        const out = print (method (WRITES, GUARD));
        expect (out).toContain ('var code *string = nil');
        expect (out).toContain ('code == nil');
        expect (out).toContain ('result[*code]');
        expect (out).not.toContain ('InOp(');
        expect (out).not.toContain ('IsEqual(code, nil)');
    });
    test ('missing key: a nil pointer answers false before the map is indexed', () => {
        const out = print (method (WRITES, GUARD));
        expect (out).toMatch (/if code == nil \{\s+return false\s+\}\s+_, ok := result\[\*code\]/);
    });
    test ('no nil test beside the lookup keeps the box', () => {
        const out = print (method (WRITES, '!(code in result)'));
        expect (out).toContain ('var code any = nil');
        expect (out).toContain ('InOp(result, code)');
    });
    test ('wrong kind: a write of another type keeps the box', () => {
        const out = print (method (WRITES.replace ('this.safeString (market, \'base\')', 'this.safeInteger (market, \'base\')'), GUARD));
        expect (out).toContain ('var code any = nil');
        expect (out).toContain ('InOp(result, code)');
    });
    test ('an untyped receiver keeps the helper for the lookup', () => {
        const out = print (method (WRITES, GUARD).replace ('(order: Dict, market: Dict)', '(order: Dict, market: Dict, result: Dict)').replace ('        const result: Dict = {};\n        result[\'USDT\'] = order;', ''));
        expect (out).toContain ('result any');
        expect (out).toContain ('InOp(result, code)');
        expect (out).not.toContain ('result[*code]');
    });
    test ('escape: the local copied whole into another local keeps the box', () => {
        const out = print (method (WRITES, GUARD, '        let other = undefined;\n        other = code;\n        used[\'other\'] = other;\n'));
        expect (out).toContain ('var code any = nil');
        expect (out).toContain ('InOp(result, code)');
    });
    test ('mutation: a concat-assign on the local keeps the box', () => {
        const out = print (method (WRITES, GUARD, '        code += \'x\';\n'));
        expect (out).toContain ('var code any = nil');
    });
});
