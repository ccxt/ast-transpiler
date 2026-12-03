import fs from 'fs';
import path from 'path';
import { Transpiler, installCcxtGoLocalTypes } from '../src/transpiler';

// `const xs: List = JSON.parse (s)` read only by `.length` and typed safe readers is one comma-ok read, so its length is len(xs)
describe ('go JSON.parse into a declared List local', () => {
    const root = path.join (__dirname, 'files', 'tmp-h65g13', 'ts', 'src');
    const SRC =
        'type Dict = { [key: string]: any };\n' +
        'type List = Array<any>;\n' +
        'class Exchange {\n' +
        '    safeString (o: any, k: any, d: string = undefined): string { return o[k]; }\n' +
        '    use (o: any): any { return o; }\n' +
        '}\n' +
        'class venue extends Exchange {\n' +
        '    typed (s: string) {\n' +
        '        const info: List = JSON.parse (s);\n' +
        '        const infoLength = info.length;\n' +
        '        return this.safeString (info, infoLength - 1, \'\');\n' +
        '    }\n' +
        '    unannotated (s: string) {\n' +
        '        const loose = JSON.parse (s);\n' +
        '        const looseLength = loose.length;\n' +
        '        return this.safeString (loose, looseLength - 1, \'\');\n' +
        '    }\n' +
        '    rebound (s: string) {\n' +
        '        let again: List = JSON.parse (s);\n' +
        '        again = [];\n' +
        '        return again.length;\n' +
        '    }\n' +
        '    escapes (s: string) {\n' +
        '        const leaked: List = JSON.parse (s);\n' +
        '        this.use (leaked);\n' +
        '        return leaked.length;\n' +
        '    }\n' +
        '    indexed (s: string) {\n' +
        '        const picked: List = JSON.parse (s);\n' +
        '        const first = picked[0];\n' +
        '        return this.use (first) + picked.length;\n' +
        '    }\n' +
        '    asDict (s: string) {\n' +
        '        const record: Dict = JSON.parse (s);\n' +
        '        return this.safeString (record, \'k\', \'\');\n' +
        '    }\n' +
        '}\n';
    let out = '';
    beforeAll (() => {
        fs.mkdirSync (root, { recursive: true });
        const file = path.join (root, 'venue.ts');
        fs.writeFileSync (file, SRC);
        const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
        installCcxtGoLocalTypes (t.goTranspiler);
        out = t.transpileGoByPath (file).content;
    });
    afterAll (() => fs.rmSync (path.join (__dirname, 'files', 'tmp-h65g13'), { recursive: true, force: true }));

    test ('positive: the declared list is a comma-ok read and its length is len', () => {
        expect (out).toMatch (/var info, _ = this\.ParseJson\(s\)\.\(\[\]any\)/);
        expect (out).toMatch (/var infoLength int = len\(info\)/);
        expect (out).not.toMatch (/GetArrayLength\(info\)/);
    });

    test ('negative: an unannotated local keeps the box and the helper', () => {
        expect (out).toMatch (/var loose any = this\.ParseJson\(s\)/);
        expect (out).toMatch (/GetArrayLength\(loose\)/);
    });

    test ('negative: a rebound local is not asserted', () => {
        expect (out).not.toMatch (/again, _ = this\.ParseJson/);
    });

    test ('negative: a local that escapes into an untyped call keeps the box', () => {
        expect (out).not.toMatch (/leaked, _ = this\.ParseJson/);
        expect (out).toMatch (/GetArrayLength\(leaked\)/);
    });

    test ('negative: an element read keeps the box', () => {
        expect (out).not.toMatch (/picked, _ = this\.ParseJson/);
    });

    test ('negative: a Dict annotation is not a list', () => {
        expect (out).not.toMatch (/record, _ = this\.ParseJson\(s\)\.\(\[\]any\)/);
    });
});
