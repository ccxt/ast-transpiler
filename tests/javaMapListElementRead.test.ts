import { Transpiler } from '../src/transpiler';

jest.mock('module', () => ({ __esModule: true, default: jest.fn() }));

const TYPES: { [name: string]: string } = {
    rows: 'java.util.List<java.util.Map<String, Object>>',
    plain: 'java.util.List<Object>',
};

const run = (body: string): string => {
    const t: any = new Transpiler({ verbose: false, java: { parser: { NUM_LINES_END_FILE: 0 } } });
    t.javaTranspiler.javaDeclaredLocalTypeResolver = (declaration: any) => TYPES[declaration.name?.text];
    const src = [
        'type Dict = { [key: string]: any };',
        'class T {',
        '    toArray (a: any): any[] { return []; }',
        body,
        '}',
    ].join('\n');
    return t.transpileJava(src).content;
};

describe('javaDeclaredMapListElementRead', () => {
    test('reads Map element by String key from declared List<Map<String, Object>> without Helpers.GetValue', () => {
        const out = run([
            '    pick (objects: any, key: string): any[] {',
            '        const rows: Dict[] = this.toArray (objects);',
            '        const results: any[] = [];',
            '        for (let i = 0; i < rows.length; i++) {',
            '            results.push (rows[i][key]);',
            '        }',
            '        return results;',
            '    }',
        ].join('\n'));
        expect(out).not.toContain('Helpers.GetValue');
        expect(out).toContain('(rows == null || i < 0 || i >= rows.size() || rows.get(i) == null || key == null ? null : rows.get(i).get(key))');
    });

    test('keeps Helpers.GetValue when list is List<Object> or key is not string', () => {
        const outPlain = run([
            '    pickPlain (objects: any, key: string): any[] {',
            '        const plain = this.toArray (objects);',
            '        const results: any[] = [];',
            '        for (let i = 0; i < plain.length; i++) {',
            '            results.push (plain[i][key]);',
            '        }',
            '        return results;',
            '    }',
        ].join('\n'));
        expect(outPlain).toContain('Helpers.GetValue');

        const outAnyKey = run([
            '    pickAnyKey (objects: any, key: any): any[] {',
            '        const rows: Dict[] = this.toArray (objects);',
            '        const results: any[] = [];',
            '        for (let i = 0; i < rows.length; i++) {',
            '            results.push (rows[i][key]);',
            '        }',
            '        return results;',
            '    }',
        ].join('\n'));
        expect(outAnyKey).toContain('Helpers.GetValue');
    });
});
