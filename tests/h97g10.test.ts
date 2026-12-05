import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

// `x[i]` under `if (Array.isArray (x))` in a counting loop over x's own length reads the asserted slice the head binds
describe('h97g10: the element of a box inside its own Array.isArray guard', () => {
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
        const tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'h97g10-'));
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
    const method = (inner: string) => '    async m (a: any, names: string[]) {\n        const response = await this.publicGetA (a);\n        const data = this.safeValue (response, \'data\', {});\n        let n = 0;\n' + inner + '        return n;\n    }\n';

    test('positive: the loop-bounded element is the index of the asserted slice', () => {
        const out = print(method('        if (Array.isArray (data)) {\n            for (let i = 0; i < data.length; i++) {\n                const item = data[i];\n                n = n + this.other (item);\n            }\n        }\n'));
        expect(out).toContain('if dataList, isArr := data.([]any); isArr {');
        expect(out).toContain('var item any = dataList[i]');
        expect(out).not.toContain('GetValue(');
    });
    test('positive: an element passed straight to a call', () => {
        const out = print(method('        if (Array.isArray (data)) {\n            for (let i = 0; i < data.length; i++) {\n                n = n + this.other (data[i]);\n            }\n        }\n'));
        expect(out).toContain('this.Other(dataList[i])');
        expect(out).not.toContain('GetValue(');
    });
    test('negative: a literal index has no loop bound and keeps the helper', () => {
        const out = print(method('        if (Array.isArray (data)) {\n            n = data.length + this.other (data[0]);\n        }\n'));
        expect(out).toContain('len(dataList)');
        expect(out).toContain('GetValue(data, 0)');
    });
    test('negative: a loop over another list does not bound the read', () => {
        const out = print(method('        if (Array.isArray (data)) {\n            n = data.length;\n            for (let i = 0; i < names.length; i++) {\n                n = n + this.other (data[i]);\n            }\n        }\n'));
        expect(out).toContain('GetValue(data, i)');
    });
    test('negative: a box rewritten inside the block keeps the helper', () => {
        const out = print('    async m (a: any) {\n        const response = await this.publicGetA (a);\n        let data = this.safeValue (response, \'data\', {});\n        let n = 0;\n        if (Array.isArray (data)) {\n            for (let i = 0; i < data.length; i++) {\n                n = n + this.other (data[i]);\n            }\n            data = this.safeValue (data, 0);\n        }\n        return n;\n    }\n');
        expect(out).toContain('GetValue(data, i)');
        expect(out).not.toContain('dataList');
    });
    test('negative: a read outside the guarded block keeps the helper', () => {
        const out = print(method('        if (Array.isArray (data)) {\n            n = data.length;\n        }\n        for (let i = 0; i < data.length; i++) {\n            n = n + this.other (data[i]);\n        }\n'));
        expect(out).toContain('GetValue(data, i)');
    });
    test('negative: a write of the element keeps its own printing', () => {
        const out = print(method('        if (Array.isArray (data)) {\n            for (let i = 0; i < data.length; i++) {\n                data[i] = 1;\n            }\n        }\n'));
        expect(out).not.toContain('dataList[i] = 1');
    });
});

// `const xs = m[k]` out of a method-owned `{}` map whose slots only take object rows: the loop-bounded element is the plain index
describe('h97g10: the element of a list read back out of an owned map slot', () => {
    const BASE = [
        'export default class BaseExchange {',
        '    safeString (a, b, c?): string { return \'\'; }',
        '    other (a): any { return a; }',
        '}',
        '',
    ].join('\n');
    const print = (body: string): string => {
        const tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'h97g10s-'));
        try {
            const src = path.join(tmp, 'ts', 'src');
            fs.mkdirSync(path.join(src, 'base'), { 'recursive': true });
            fs.writeFileSync(path.join(src, 'base', 'Exchange.ts'), BASE);
            fs.writeFileSync(path.join(src, 'ex.ts'), 'import Exchange from \'./base/Exchange.js\';\ntype Dict = {[key: string]: any};\nexport class ex extends Exchange {\n' + body + '}\n');
            const t: any = new Transpiler({ 'verbose': false, 'go': {} });
            installCcxtGoHooks(t.goTranspiler);
            return t.transpileGoByPath(path.join(src, 'ex.ts')).content;
        } finally {
            fs.rmSync(tmp, { 'recursive': true, 'force': true });
        }
    };
    const method = (pushed: string, extra: string) => '    m (names: string[]) {\n        const byKey: Dict = {};\n        const keys: string[] = [];\n        for (let i = 0; i < names.length; i++) {\n'
        + '            const key = names[i];\n' + pushed + '            if (!(key in byKey)) {\n                byKey[key] = [];\n                keys.push (key);\n            }\n'
        + '            const grouped = byKey[key];\n            grouped.push (row);\n            byKey[key] = grouped;\n        }\n' + extra + '        let n = 0;\n'
        + '        for (let i = 0; i < keys.length; i++) {\n            const key = keys[i];\n            const grouped = byKey[key] as any[];\n            for (let j = 0; j < grouped.length; j++) {\n'
        + '                const item = grouped[j];\n                n = n + this.other (item);\n            }\n        }\n        return n;\n    }\n';
    const ROW = '            const row: Dict = { \'name\': key };\n';

    test('positive: object rows stored through the slot read natively', () => {
        const out = print(method(ROW, ''));
        expect(out).toContain('var item any = grouped[j]');
        expect(out).not.toContain('GetValue(grouped');
    });
    test('negative: a pushed scalar pointer keeps the dereferencing helper', () => {
        const out = print(method('            const row = this.safeString (names, i);\n', ''));
        expect(out).not.toContain('var item any = grouped[j]');
    });
    test('negative: a map handed out of the method keeps the helper', () => {
        const out = print(method(ROW, '        this.other (byKey);\n'));
        expect(out).not.toContain('var item any = grouped[j]');
    });
    test('negative: a slot written with another value keeps the helper', () => {
        const out = print(method(ROW, '        byKey[\'x\'] = this.other (names);\n'));
        expect(out).not.toContain('var item any = grouped[j]');
    });
});
