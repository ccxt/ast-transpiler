import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

// `xs[k]` on a const list that is never written, with k in range by construction and decoded rows as elements
describe('h99g08: a proven in-range read of a const row list', () => {
    const BASE = [
        'export default class BaseExchange {',
        '    safeValue (a, b, c?): any { return undefined; }',
        '    safeString (a, b, c?): string { return \'\'; }',
        '    safeList (a, b, c?): any[] { return []; }',
        '    safeDict (a, b, c?): any { return undefined; }',
        '    other (a): any { return a; }',
        '}',
        '',
    ].join('\n');
    const ABSTRACT = 'import _Exchange from \'../base/Exchange.js\';\ninterface Exchange {\n    publicGetA (params?: {}): Promise<any>;\n}\n'
        + 'abstract class Exchange extends _Exchange {}\nexport default Exchange;\n';
    const print = (body: string, dir = ''): string => {
        const tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'h99g08-'));
        try {
            const src = path.join(tmp, 'ts', 'src');
            fs.mkdirSync(path.join(src, 'base'), { 'recursive': true });
            fs.mkdirSync(path.join(src, 'abstract'), { 'recursive': true });
            fs.writeFileSync(path.join(src, 'base', 'Exchange.ts'), BASE);
            fs.writeFileSync(path.join(src, 'abstract', 'ex.ts'), ABSTRACT);
            fs.mkdirSync(path.join(src, 'pro'), { 'recursive': true });
            fs.writeFileSync(path.join(src, dir, 'ex.ts'), 'import Exchange from \'' + ((dir === '') ? './' : '../') + 'abstract/ex.js\';\ntype Dict = {[key: string]: any};\ntype List = Array<any>;\nexport class ex extends Exchange {\n' + body + '}\n');
            const t: any = new Transpiler({ 'verbose': false, 'go': {} });
            installCcxtGoHooks(t.goTranspiler);
            return t.transpileGoByPath(path.join(src, dir, 'ex.ts')).content;
        } finally {
            fs.rmSync(tmp, { 'recursive': true, 'force': true });
        }
    };
    const mirrored = (decl: string, bound: string, key: string, extra = '') => '    async m (a: any) {\n        const response = await this.publicGetA (a);\n        ' + decl + '\n'
        + '        const out = [];\n        const n = rows.length;\n' + extra + '        for (let i = 0; i < ' + bound + '; i++) {\n            const index = ' + key + ';\n'
        + '            const row = rows[index];\n            out.push (row);\n        }\n        return out;\n    }\n';
    const ROWS = 'const rows = this.safeList (response, \'data\', []);';

    test('positive: the mirrored index of a counting loop over the list length', () => {
        const out = print(mirrored(ROWS, 'n', 'n - i - 1'));
        expect(out).toContain('= rows[index]');
        expect(out).not.toContain('GetValue(rows');
        expect(out).not.toContain('DerefScalar(');
    });
    test('negative: the ws tier keeps its own late read', () => {
        expect(print(mirrored(ROWS, 'n', 'n - i - 1'), 'pro')).not.toContain('= rows[index]');
    });
    test('negative: an index one past the mirror keeps the helper', () => {
        expect(print(mirrored(ROWS, 'n', 'n - i'))).toContain('GetValue(rows, index)');
    });
    test('negative: a loop bounded by another count keeps the helper', () => {
        expect(print(mirrored(ROWS, 'n + 1', 'n - i - 1'))).toContain('GetValue(rows, index)');
    });
    test('negative: a list that is rebound keeps the helper', () => {
        const out = print(mirrored('let rows = this.safeList (response, \'data\', []);', 'n', 'n - i - 1', '        rows = this.safeList (response, \'other\', []);\n'));
        expect(out).not.toContain('= rows[index]');
    });
    test('negative: a list whose elements may be boxed scalars keeps the helper', () => {
        const out = print(mirrored('const rows: any[] = this.other (response);', 'n', 'n - i - 1'));
        expect(out).not.toContain('= rows[index]');
    });

    const slots = (push2: string, read2: string, decl = 'const ps = [];') => '    async m (a: any) {\n        const flag = this.safeString (a, \'x\') === undefined;\n        ' + decl + '\n'
        + '        ps.push (this.publicGetA (a));\n' + push2 + '        const rs = await Promise.all (ps);\n'
        + '        const first = this.safeDict (rs[0], \'r\', {});\n        let n = this.other (first);\n' + read2 + '        return n;\n    }\n';
    const PUSH = '        if (flag) {\n            ps.push (this.publicGetA (a));\n        }\n';
    const READ = '        if (flag) {\n            const ids = this.safeList (rs[1], \'k\', []);\n            n = n + ids.length;\n        }\n';

    test('positive: a task slot sent under the flag the read sits under', () => {
        const out = print(slots(PUSH, READ));
        expect(out).toContain('rs[1]');
        expect(out).toContain('rs[0]');
        expect(out).not.toContain('GetValue(rs');
    });
    test('negative: a slot read outside the flag that sent it keeps a bounds guard', () => {
        const out = print(slots(PUSH, '        const ids = this.safeList (rs[1], \'k\', []);\n        n = n + ids.length;\n'));
        expect(out).toMatch(/if 1 < len\(rs\) \{\n\s*if idsDict, ok := rs\[1\]\.\(map\[string\]any\); ok \{\n\s*ids, _ = idsDict\["k"\]\.\(\[\]any\)/);
        expect(out).not.toContain('GetValue(rs, 1)');
    });
    test('negative: a slot past the tasks sent keeps a bounds guard', () => {
        const out = print(slots(PUSH, READ.replace('rs[1]', 'rs[2]')));
        expect(out).toMatch(/if 2 < len\(rs\) \{\n\s*if idsDict, ok := rs\[2\]\.\(map\[string\]any\); ok \{\n\s*ids, _ = idsDict\["k"\]\.\(\[\]any\)/);
        expect(out).not.toContain('GetValue(rs, 2)');
    });
    test('negative: a task that is not an endpoint call keeps GetValue(rs, 0) and a bounds guard on rs[1]', () => {
        const out = print(slots(PUSH.replace('this.publicGetA (a)', 'this.other (a)'), READ));
        expect(out).toContain('GetValue(rs, 0)');
        expect(out).toMatch(/if 1 < len\(rs\) \{\n\s*if idsDict, ok := rs\[1\]\.\(map\[string\]any\); ok \{\n\s*ids, _ = idsDict\["k"\]\.\(\[\]any\)/);
    });

    const awaited = (ret: string, loop = 'rows.length') => '    async load (a: any) {\n        const data = await this.publicGetA (a);\n        return ' + ret + ';\n    }\n'
        + '    async m (a: any) {\n        const rows: List = await this.load (a);\n        let n = 0;\n        for (let i = 0; i < ' + loop + '; i++) {\n'
        + '            const row = rows[i];\n            n = n + this.other (row);\n        }\n        return n;\n    }\n';

    test('positive: the loop-bounded element of an awaited list of decoded rows', () => {
        const out = print(awaited('data'));
        expect(out).toContain('= rows[i]');
        expect(out).not.toContain('GetValue(rows');
    });
    test('negative: a producer that may hand back something not decoded keeps the helper', () => {
        expect(print(awaited('this.other (data)'))).not.toContain('= rows[i]');
    });
    test('negative: a loop over another bound keeps the helper', () => {
        expect(print(awaited('data', '3'))).not.toContain('= rows[i]');
    });
});
