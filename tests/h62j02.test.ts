import { Transpiler } from '../src/transpiler';

jest.mock('module', () => ({ __esModule: true, default: jest.fn() }));

const run = (body: string): string => {
    const t: any = new Transpiler({ verbose: false, java: { parser: { NUM_LINES_END_FILE: 0 } } });
    return t.transpileJava(
        "type List = Array<any>;\n" +
        "type Dict = { [key: string]: any };\n" +
        "interface Rows extends Dict { }\n" +
        "class T {\n" +
        "    safeString (o: any, k: any, d: string = undefined): string { return d; }\n" +
        "    async watch (url: string): Promise<any> { return url; }\n" +
        "    take (a: any) { }\n" +
        "    symbol (s: string): string { return s; }\n" +
        "    maybe (s: string): string | undefined { return s; }\n" +
        "    async rows (name: string): Promise<Rows> { return undefined; }\n" +
        body +
        "}\n").content;
};

const level = (declaration: string, use: string) =>
    "    checksum (rows: any, i: number) {\n" +
    `        ${declaration}\n` +
    `        ${use}\n` +
    "        return this.safeString (parts, 0, '');\n" +
    "    }\n";

describe('h62-J02 java annotated list locals', () => {
    test('an element-read local annotated List is declared the list and read on the declaration', () => {
        const out = run(level('const row: List = rows[i];', 'const parts = row[2];'));
        expect(out).toMatch(/java\.util\.List<Object> row = \(java\.util\.List<Object>\) \(.*\);/);
        expect(out).toContain('parts = (row == null || 2 >= row.size() ? null : row.get(2));');
        expect(out).not.toContain('Helpers.GetValue(row,');
        expect(out).not.toContain('<?>)row)');
    });
    test('an awaited local annotated List is declared the list', () => {
        const out = run(
            "    async watchRows (url: string) {\n" +
            "        const result: List = await this.watch (url);\n" +
            "        const stored = result[2];\n" +
            "        return stored;\n" +
            "    }\n");
        expect(out).toMatch(/java\.util\.List<Object> result = \(java\.util\.List<Object>\) \(this\.watch\(url\)\)\.join\(\);/);
        expect(out).toContain('stored = (result == null || 2 >= result.size() ? null : result.get(2));');
        expect(out).not.toContain('Helpers.GetValue(');
    });
    test('an unannotated local keeps the helper', () => {
        const out = run(level('const row = rows[i];', 'const parts = row[2];'));
        expect(out).toContain('Object row = ');
        expect(out).toContain('Helpers.GetValue(row, 2)');
    });
    test('a local that escapes into a call stays an Object local', () => {
        const out = run(level('const row: List = rows[i];', 'this.take (row); const parts = row[2];'));
        expect(out).toContain('Object row = ');
        expect(out).not.toContain('java.util.List<Object> row');
    });
    test('a written element keeps the Object local', () => {
        const out = run(level('const row: List = rows[i];', 'row[1] = 5; const parts = row[2];'));
        expect(out).toContain('Object row = ');
    });
    test('a reassigned (let) local keeps the Object local', () => {
        const out = run(level('let row: List = rows[i];', 'row = rows[0]; const parts = row[2];'));
        expect(out).toContain('Object row = ');
    });
    test('a string key read keeps the Object local', () => {
        const out = run(level('const row: List = rows[i];', "const parts = row['k'];"));
        expect(out).toContain('Object row = ');
    });
    test('a Dict annotation is not a list', () => {
        const out = run(level('const row: Dict = rows[i];', 'const parts = row[2];'));
        expect(out).not.toContain('java.util.List<Object> row');
    });
});

const keyed = (declaration: string, use: string) =>
    "    async watchRow (symbol: string) {\n" +
    `        ${declaration}\n` +
    `        ${use}\n` +
    "    }\n";

describe('h62-J02 java awaited dict locals read by a string call key', () => {
    test('the local is declared the map and the read is its get', () => {
        const out = run(keyed("const rows = await this.rows ('a');", 'return rows[this.symbol (symbol)];'));
        expect(out).toMatch(/java\.util\.Map<String, Object> rows = \(java\.util\.Map<String, Object>\) \(this\.rows\("a"\)\)\.join\(\);/);
        expect(out).toContain('return (rows == null ? null : rows.get(this.symbol(symbol)));');
        expect(out).not.toContain('Helpers.GetValue(');
    });
    test('a key call that may answer undefined keeps the helper', () => {
        const out = run(keyed("const rows = await this.rows ('a');", 'return rows[this.maybe (symbol)];'));
        expect(out).toContain('Object rows = ');
        expect(out).toContain('Helpers.GetValue(rows, this.maybe(symbol))');
    });
    test('a local that also escapes keeps the helper', () => {
        const out = run(keyed("const rows = await this.rows ('a');", 'this.take (rows); return rows[this.symbol (symbol)];'));
        expect(out).toContain('Object rows = ');
        expect(out).toContain('Helpers.GetValue(rows, this.symbol(symbol))');
    });
    test('a written element keeps the helper read', () => {
        const out = run(keyed("const rows = await this.rows ('a');", 'rows[this.symbol (symbol)] = 1; return rows[this.symbol (symbol)];'));
        expect(out).toContain('Object rows = ');
    });
    test('an awaited any keeps the helper', () => {
        const out = run(keyed("const rows = await this.watch ('a');", 'return rows[this.symbol (symbol)];'));
        expect(out).toContain('Object rows = ');
        expect(out).toContain('Helpers.GetValue(rows, this.symbol(symbol))');
    });
});
