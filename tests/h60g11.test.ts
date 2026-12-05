import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks, installCcxtGoLocalTypes } from '../src/transpiler';

// `const xs = m[k]` read back out of a `{}` map local whose slots only ever hold lists
describe ('h60g11 list slot read alias', () => {
    const BASE = [
        'export class Exchange {',
        '    safeList (a, b, c?): any { return c; }',
        '    safeDict (a, b, c?): any { return c; }',
        '    safeString (a, b, c?): string { return c; }',
        '    keep (a: any): any { return a; }',
        '    groupBy (a: any, k: any): any { return {}; }',
        '    sortBy (a: any, k: any): any[] { return a; }',
        '}',
        '',
    ].join ('\n');
    const HEADER = 'import { Exchange } from \'../base/Exchange\';\ntype Dict = {[key: string]: any};\n';
    const print = (body: string): string => {
        const tmp = fs.mkdtempSync (path.join (os.tmpdir (), 'h60g11-'));
        try {
            const src = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (path.join (src, 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (src, 'prediction'), { 'recursive': true });
            fs.writeFileSync (path.join (src, 'base', 'Exchange.ts'), BASE);
            fs.writeFileSync (path.join (src, 'prediction', 'ex.ts'), HEADER + 'export class ex extends Exchange {\n' + body + '}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': {} });
            installCcxtGoHooks (t.goTranspiler);
            installCcxtGoLocalTypes (t.goTranspiler);
            return t.transpileGoByPath (path.join (src, 'prediction', 'ex.ts')).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    const method = (fill: string, read: string): string => [
        '    group (rows: any[], keys: string[]) {',
        '        const byKey: Dict = {};',
        '        for (let i = 0; i < rows.length; i++) {',
        '            const key = this.safeString (rows[i], \'k\', \'\');',
        '            if (!(key in byKey)) {',
        '                byKey[key] = [];',
        '            }',
        fill,
        '        }',
        '        let total = 0;',
        '        for (let i = 0; i < keys.length; i++) {',
        '            const key = keys[i];',
        read,
        '        }',
        '        return total;',
        '    }',
        '',
    ].join ('\n');
    const FILL = '            const grouped = this.safeList (byKey, key, []);\n            grouped.push (rows[i]);\n            byKey[key] = grouped;';
    const READ = '            const grouped = byKey[key];\n            for (let j = 0; j < grouped.length; j++) {\n                total += 1;\n            }';
    test ('the read-back local is the comma-ok []any read and its length is len (fails on the base printer)', () => {
        const out = print (method (FILL, READ));
        expect (out).toContain ('var grouped, _ = byKey[key].([]any)\n');
        expect (out).toContain ('j < len(grouped)');
        expect (out).not.toContain ('GetArrayLength(grouped)');
    });
    test ('an `as any[]` wrapper on the slot read reads the same (fails on the base printer)', () => {
        const out = print (method (FILL, READ.replace ('byKey[key];', 'byKey[key] as any[];')));
        expect (out).toContain ('j < len(grouped)');
    });
    test ('an element read of the alias keeps its accessor', () => {
        const out = print (method (FILL, READ.replace ('total += 1;', 'this.keep (grouped[j]);')));
        expect (out).toContain ('j < len(grouped)');
        expect (out).toContain ('GetValue(grouped, j)');
    });
    test ('negative: a slot also written with a non-list keeps the helper', () => {
        const out = print (method (FILL + '\n            byKey[\'n\'] = 1;', READ));
        expect (out).toContain ('GetArrayLength(grouped)');
    });
    test ('negative: a slot written with a dict read keeps the helper', () => {
        const out = print (method ('            byKey[key] = this.safeDict (rows[i], \'d\', {});', READ));
        expect (out).toContain ('GetArrayLength(grouped)');
    });
    test ('negative: the map handed to another method keeps the helper', () => {
        const out = print (method (FILL + '\n            this.keep (byKey);', READ));
        expect (out).toContain ('GetArrayLength(grouped)');
    });
    test ('negative: the alias handed on whole keeps the helper', () => {
        const out = print (method (FILL, READ.replace ('total += 1;', 'this.keep (grouped);')));
        expect (out).toContain ('GetArrayLength(grouped)');
    });
    test ('negative: a rebound `let` alias keeps the helper', () => {
        const out = print (method (FILL, READ.replace ('const grouped = byKey[key];', 'let grouped = byKey[key];\n            grouped = this.keep (grouped);')));
        expect (out).toContain ('GetArrayLength(grouped)');
    });
    const groupBy = (keysLine: string, use: string): string => [
        '    tiers (rows: any[], wanted: string[]) {',
        '        const grouped: Dict = this.groupBy (rows, \'k\');',
        keysLine,
        '        let total = 0;',
        '        for (let i = 0; i < keys.length; i++) {',
        '            const key = keys[i];',
        '            const entry = grouped[key];',
        '            for (let j = 0; j < entry.length; j++) {',
        '                total += 1;',
        '            }',
        use,
        '        }',
        '        return total;',
        '    }',
        '',
    ].join ('\n');
    test ('a groupBy slot read by one of its own keys is the []any read, also when handed to sortBy (fails on the base printer)', () => {
        const out = print (groupBy ('        const keys = Object.keys (grouped);', '            this.keep (this.sortBy (entry, \'id\'));'));
        expect (out).toContain ('var entry, _ = grouped[key].([]any)\n');
        expect (out).toContain ('j < len(entry)');
        expect (out).toContain ('this.SortBy(entry, "id")');
    });
    test ('negative: a groupBy slot read by a foreign key and handed to sortBy keeps the helper (an absent slot panics there)', () => {
        const out = print (groupBy ('        const keys = wanted;', '            this.keep (this.sortBy (entry, \'id\'));'));
        expect (out).toContain ('GetArrayLength(entry)');
    });
    test ('negative: a rebound groupBy map keeps the helper', () => {
        const out = print (groupBy ('        const keys = Object.keys (grouped);', '').replace ('const grouped: Dict = this.groupBy (rows, \'k\');', 'let grouped: Dict = this.groupBy (rows, \'k\');\n        grouped = this.keep (grouped);'));
        expect (out).toContain ('GetArrayLength(entry)');
    });
    test ('negative: a missing key reads nil, so the alias is never indexed natively', () => {
        const out = print (method (FILL, READ.replace ('total += 1;', 'this.keep (grouped[0]);')));
        expect (out).not.toMatch (/[^(]grouped\[0\]/);
    });
});
