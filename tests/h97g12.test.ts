import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('go: a [] -defaulted safeList of a decoded JSON map reads by comma-ok', () => {
    const BASE =
        'export type Dict = { [key: string]: any };\n' +
        'export type List = any[];\n' +
        'export class Exchange {\n' +
        '    safeList (o: any, k: any, d: any[]): any[];\n' +
        '    safeList (o: any, k: any, d?: any[]): any[] | undefined;\n' +
        '    safeList (o: any, k: any, d: any = undefined): any[] | undefined { return o; }\n' +
        '    safeDict (o: any, k: any, d: any = undefined): any { return o; }\n' +
        '    safeString (o: any, k: any, d: any = undefined): any { return o; }\n' +
        '    extend (...a: any[]): any { return {}; }\n' +
        '    mutate (a: any): any { return a; }\n' +
        '}\n';
    const venue = (body: string) =>
        "import { Exchange, Dict, List } from './base/Exchange.js';\n" +
        'class v extends Exchange {\n' + body + '}\n';
    const print = (body: string): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h97g12-'));
        try {
            const root = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (path.join (root, 'base'), { 'recursive': true });
            fs.writeFileSync (path.join (root, 'base', 'Exchange.ts'), BASE);
            fs.writeFileSync (path.join (root, 'v.ts'), venue (body));
            const t: any = new Transpiler ({ 'verbose': false, 'go': {} });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (path.join (root, 'v.ts')).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    const row = (extra: string, read = "this.safeList (order, 'fills', [])", params = 'order: Dict') =>
        `    parseRow (${params}): Dict {\n` +
        "        const id = this.safeString (order, 'id');\n" +
        `        const fills = ${read};\n` +
        extra +
        "        return { 'info': order, 'id': id, 'trades': fills };\n" +
        '    }\n';
    test ('the row parameter of a parse method: declaration', () => {
        const out = print (row (''));
        expect (out).toMatch (/var fills \[\]any\n\s*fills, _ = order\["fills"\]\.\(\[\]any\)\n\s*if fills == nil \{\n\s*fills = \[\]any\{\}\n\s*\}/);
        expect (out).not.toContain ('SafeList');
    });
    test ('a safeDict member of the row, and an assignment to a list local', () => {
        const out = print (row ("        const data: Dict = this.safeDict (order, 'data', {});\n        let rows: any[] = [];\n        if (id !== undefined) {\n            rows = this.safeList (data, 'rows', []);\n        }\n        const m = rows.length;\n"));
        expect (out).toMatch (/rows, _ = data\["rows"\]\.\(\[\]any\)\n\s*if rows == nil \{\n\s*rows = \[\]any\{\}\n\s*\}/);
        expect (out).not.toContain ('SafeList');
    });
    test ('a row written through after the read still emits the comma-ok list read', () => {
        const out = print (row ("        order['fills'] = id;\n"));
        expect (out).toMatch (/fills, _ = order\["fills"\]\.\(\[\]any\)\n\s*if fills == nil \{\n\s*fills = \[\]any\{\}\n\s*\}/);
        expect (out).not.toContain ('SafeList');
    });
    test ('a row handed to a method after the read still emits the comma-ok list read', () => {
        const out = print (row ('        this.mutate (order);\n'));
        expect (out).toMatch (/fills, _ = order\["fills"\]\.\(\[\]any\)\n\s*if fills == nil \{\n\s*fills = \[\]any\{\}\n\s*\}/);
        expect (out).not.toContain ('SafeList');
    });
    test ('negative: a nil default is not the empty default', () => {
        const out = print (row ('', "this.safeList (order, 'fills')"));
        expect (out).not.toMatch (/fills = \[\]any\{\}/);
    });
    test ('a default of plain names fills the nil read', () => {
        const out = print (row ('', "this.safeList (order, 'fills', [ id ])"));
        expect (out).toMatch (/fills, _ = order\["fills"\]\.\(\[\]any\)\n\s*if fills == nil \{\n\s*fills = \[\]any\{id\}\n\s*\}/);
    });
    test ('negative: a default that calls keeps the helper read', () => {
        const out = print (row ('', "this.safeList (order, 'fills', [ this.safeString (order, 'x') ])"));
        expect (out).not.toContain ('order["fills"].([]any)');
    });
    test ('a row cut from a list member of the row', () => {
        const out = print (row ("        const items = this.safeList (order, 'items', []);\n        const first: Dict = this.safeDict (items, 0, {});\n        const legs = this.safeList (first, 'legs', []);\n        const keep: Dict = { 'legs': legs, 'n': items.length };\n"));
        expect (out).toMatch (/legs, _ = first\["legs"\]\.\(\[\]any\)/);
    });
    test ('an aliased row written after the read still emits the comma-ok list read', () => {
        const out = print (row ("        const copy = order;\n        copy['fills'] = id;\n"));
        expect (out).toMatch (/fills, _ = order\["fills"\]\.\(\[\]any\)\n\s*if fills == nil \{\n\s*fills = \[\]any\{\}\n\s*\}/);
        expect (out).not.toContain ('SafeList');
    });
    test ('negative: a second parameter of a parse method is not a row', () => {
        const out = print (row ('', "this.safeList (order, 'fills', [])", 'market: Dict, order: Dict'));
        expect (out).not.toContain ('order["fills"].([]any)');
    });
    test ('a row a caller in the file builds with []any emits the comma-ok list read', () => {
        const out = print (row ('') + "    build (): Dict {\n        return this.parseRow ({ 'fills': [ 'a' ] });\n    }\n");
        expect (out).toMatch (/fills, _ = order\["fills"\]\.\(\[\]any\)\n\s*if fills == nil \{\n\s*fills = \[\]any\{\}\n\s*\}/);
        expect (out).not.toContain ('SafeList');
    });
    test ('a row a caller in the file merges with []any emits the comma-ok list read', () => {
        const out = print (row ('') + "    build (a: Dict): Dict {\n        return this.parseRow (this.extend (a, { 'fills': [ 'a' ] }));\n    }\n");
        expect (out).toMatch (/fills, _ = order\["fills"\]\.\(\[\]any\)\n\s*if fills == nil \{\n\s*fills = \[\]any\{\}\n\s*\}/);
        expect (out).not.toContain ('SafeList');
    });
    test ('a row handed to a venue method that writes []any after the read still emits the comma-ok list read', () => {
        const out = print (row ('        this.fill (order);\n') + "    fill (o: Dict) {\n        o['fills'] = [ 'a' ];\n    }\n");
        expect (out).toMatch (/fills, _ = order\["fills"\]\.\(\[\]any\)\n\s*if fills == nil \{\n\s*fills = \[\]any\{\}\n\s*\}/);
        expect (out).not.toContain ('SafeList');
    });
    test ('a row handed to a venue method that only reads it', () => {
        const out = print (row ('        this.peek (order);\n') + "    peek (o: Dict) {\n        return this.safeString (o, 'x');\n    }\n");
        expect (out).toContain ('order["fills"].([]any)');
    });
    test ('negative: a row the caller stores a member into first', () => {
        const out = print (row ('') + "    build (a: Dict): Dict {\n        a['fills'] = [ 'a' ];\n        return this.parseRow (a);\n    }\n");
        expect (out).not.toContain ('order["fills"].([]any)');
    });
    test ('a row rebound after the read still emits the comma-ok list read', () => {
        const out = print (row ('        order = this.extend (order, {});\n'));
        expect (out).toMatch (/fills, _ = order\["fills"\]\.\(\[\]any\)\n\s*if fills == nil \{\n\s*fills = \[\]any\{\}\n\s*\}/);
        expect (out).not.toContain ('SafeList');
    });
});
