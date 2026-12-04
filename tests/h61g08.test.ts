import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe('h61g08: the length of a box inside its own Array.isArray guard', () => {
    const BASE = [
        'export default class BaseExchange {',
        '    safeValue (a, b, c?): any { return undefined; }',
        '    safeString (a, b, c?): string { return \'\'; }',
        '    other (a): any { return a; }',
        '}',
        '',
    ].join('\n');
    const ABSTRACT = 'import _Exchange from \'../base/Exchange.js\';\ninterface Exchange {\n    publicGetA (params?: {}): Promise<any>;\n}\n'
        + 'abstract class Exchange extends _Exchange {}\nexport default Exchange;\n';
    const print = (body: string): string => {
        const tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'h61g08-'));
        try {
            const src = path.join(tmp, 'ts', 'src');
            fs.mkdirSync(path.join(src, 'base'), { 'recursive': true });
            fs.mkdirSync(path.join(src, 'abstract'), { 'recursive': true });
            fs.writeFileSync(path.join(src, 'base', 'Exchange.ts'), BASE);
            fs.writeFileSync(path.join(src, 'abstract', 'ex.ts'), ABSTRACT);
            fs.writeFileSync(path.join(src, 'ex.ts'), 'import Exchange from \'./abstract/ex.js\';\ntype Dict = {[key: string]: any};\nexport class ex extends Exchange {\n' + body + '}\n');
            const t: any = new Transpiler({ 'verbose': false, 'go': {} });
            installCcxtGoHooks(t.goTranspiler);
            return t.transpileGoByPath(path.join(src, 'ex.ts')).content;
        } finally {
            fs.rmSync(tmp, { 'recursive': true, 'force': true });
        }
    };
    const method = (inner: string) => '    async m (a: any, flag: boolean) {\n        const response = await this.publicGetA (a);\n        const data = this.safeValue (response, \'data\', {});\n        let n = 0;\n' + inner + '        return n;\n    }\n';

    test('positive: the guard binds the asserted slice and the length is its len', () => {
        const out = print(method('        if (Array.isArray (data)) {\n            n = data.length;\n        }\n'));
        expect(out).toContain('if dataList, isArr := data.([]any); isArr {');
        expect(out).toContain('n = len(dataList)');
        expect(out).not.toContain('GetArrayLength(');
    });
    test('positive: a loop bound and a second read inside the block', () => {
        const out = print(method('        if (Array.isArray (data)) {\n            for (let i = 0; i < data.length; i++) {\n                n = n + 1;\n            }\n            const size = data.length;\n            n = n + size;\n        }\n'));
        expect(out).toContain('if dataList, isArr := data.([]any); isArr {');
        expect(out).toContain('i < len(dataList)');
        expect(out).toContain('var size int = len(dataList)');
        expect(out).not.toContain('GetArrayLength(');
    });
    test('a negated early-return guard narrows data to dataArr and emits len(dataArr)', () => {
        const out = print(method('        if (!Array.isArray (data)) {\n            return 1;\n        }\n        n = data.length;\n'));
        expect(out).toContain('dataArr, isArr := data.([]any)');
        expect(out).toContain('if !isArr {');
        expect(out).toContain('n = len(dataArr)');
        expect(out).not.toContain('GetArrayLength(');
    });
    test('negative: a box rewritten inside the block keeps the helper', () => {
        const out = print('    async m (a: any) {\n        const response = await this.publicGetA (a);\n        let data = this.safeValue (response, \'data\', {});\n        let n = 0;\n        if (Array.isArray (data)) {\n            data = this.safeValue (data, 0);\n            n = data.length;\n        }\n        return n;\n    }\n');
        expect(out).toContain('GetArrayLength(data)');
        expect(out).not.toContain('dataList');
    });
    test('negative: a length read only outside the block binds nothing', () => {
        const out = print(method('        if (Array.isArray (data)) {\n            n = 1;\n        }\n        n = n + data.length;\n'));
        expect(out).toContain('if _, isArr := data.([]any); isArr {');
        expect(out).toContain('GetArrayLength(data)');
        expect(out).not.toContain('dataList');
    });
    test('negative: a taken name keeps the helper', () => {
        const out = print(method('        const dataList = 3;\n        if (Array.isArray (data)) {\n            n = data.length + dataList;\n        }\n'));
        expect(out).toContain('if _, isArr := data.([]any); isArr {');
        expect(out).toContain('GetArrayLength(data)');
    });
    test('negative: a conjunction head keeps the discarded assertion', () => {
        const out = print(method('        if (flag && Array.isArray (data)) {\n            n = data.length;\n        }\n'));
        expect(out).toContain('GetArrayLength(data)');
        expect(out).not.toContain('dataList');
    });
    test('negative: an unproven box keeps IsArray and the helper', () => {
        const out = print('    m (a: any) {\n        const data = this.other (a);\n        let n = 0;\n        if (Array.isArray (data)) {\n            n = data.length;\n        }\n        return n;\n    }\n');
        expect(out).toContain('IsArray(data)');
        expect(out).toContain('GetArrayLength(data)');
        expect(out).not.toContain('dataList');
    });
    test('negative: the length of another box inside the block keeps the helper', () => {
        const out = print(method('        const other = this.safeValue (response, \'other\');\n        if (Array.isArray (data)) {\n            n = other.length + data.length;\n        }\n'));
        expect(out).toContain('GetArrayLength(other)');
        expect(out).toContain('len(dataList)');
    });
});
