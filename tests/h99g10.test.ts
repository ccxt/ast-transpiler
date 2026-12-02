import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('go: [] -defaulted safeList reads of decoded JSON maps (slot answers, pointer keys, inline member maps)', () => {
    const BASE =
        'export type Dict = { [key: string]: any };\n' +
        'export type List = any[];\n' +
        'export type NullableList = any[] | undefined;\n' +
        'export class Exchange {\n' +
        '    safeList (o: any, k: any, d: any[]): any[];\n' +
        '    safeList (o: any, k: any, d?: any[]): any[] | undefined;\n' +
        '    safeList (o: any, k: any, d: any = undefined): any[] | undefined { return o; }\n' +
        '    safeDict (o: any, k: any, d: any = undefined): any { return o; }\n' +
        '    safeString (o: any, k: any, d: string | undefined = undefined): string | undefined { return d; }\n' +
        '    extend (...a: any[]): any { return a; }\n' +
        '    async fetchOther (params: Dict = {}): Promise<any> { return {}; }\n' +
        '}\n';
    const API =
        'export interface ImplicitAPI {\n' +
        '    publicGetA (params?: {}): Promise<implicitReturnType>;\n' +
        '    publicGetB (params?: {}): Promise<implicitReturnType>;\n' +
        '}\n' +
        'export type implicitReturnType = any;\n';
    const print = (body: string): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h99g10-'));
        try {
            const root = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (path.join (root, 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (root, 'abstract'), { 'recursive': true });
            fs.writeFileSync (path.join (root, 'base', 'Exchange.ts'), BASE);
            fs.writeFileSync (path.join (root, 'abstract', 'v.ts'), API);
            fs.writeFileSync (path.join (root, 'v.ts'), "import { Exchange, Dict, List, NullableList } from './base/Exchange.js';\nimport { ImplicitAPI } from './abstract/v.js';\ninterface v extends ImplicitAPI {}\nclass v extends Exchange {\n" + body + '}\nexport default v;\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': {} });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (path.join (root, 'v.ts')).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    const slot = (seed: string, index: string, extra = '') =>
        '    async fetchBoth (params: Dict = {}) {\n' +
        `        const promises = [ ${seed} ];\n` +
        '        promises.push (this.fetchOther (params));\n' +
        '        const responses = await Promise.all (promises);\n' +
        extra +
        `        const first = this.safeDict (responses, ${index}, {});\n` +
        "        const rows = this.safeList (first, 'list', []);\n" +
        '        return rows;\n' +
        '    }\n';
    const SLOT_READ = /var rows \[\]any\n\s*rows, _ = first\["list"\]\.\(\[\]any\)\n\s*if rows == nil \{\n\s*rows = \[\]any\{\}\n\s*\}/;
    test ('slot 0 of a seeded task list whose first task is an endpoint', () => {
        const out = print (slot ('this.publicGetA (params)', '0'));
        expect (out).toMatch (SLOT_READ);
        expect (out).not.toContain ('SafeListSlice');
    });
    test ('negative: the slot of a pushed task that is not an endpoint', () => {
        const out = print (slot ('this.publicGetA (params)', '1'));
        expect (out).not.toContain ('first["list"].([]any)');
    });
    test ('negative: a seed task that is not an endpoint', () => {
        const out = print (slot ('this.fetchOther (params)', '0'));
        expect (out).not.toContain ('first["list"].([]any)');
    });
    test ('negative: results written through', () => {
        const out = print (slot ('this.publicGetA (params)', '0', '        responses[0] = params;\n'));
        expect (out).not.toContain ('first["list"].([]any)');
    });
    test ('negative: a slot picked by a variable', () => {
        const out = print (slot ('this.publicGetA (params)', 'n', '        const n = 0;\n'));
        expect (out).not.toContain ('first["list"].([]any)');
    });
    const frame = (read: string, extra = '') =>
        '    handleBook (client: any, message: Dict) {\n' +
        "        const data: Dict = this.safeDict (message, 'data', {});\n" +
        "        const id = this.safeString (message, 'id');\n" +
        extra +
        read +
        '        return rows;\n' +
        '    }\n';
    test ('a nil-seeded list local rebound through a *string key', () => {
        const out = print (frame ('        let rows: NullableList = undefined;\n        rows = this.safeList (data, id, []);\n'));
        expect (out).toMatch (/rows = nil\n\s*if id != nil \{\n\s*rows, _ = data\[\*id\]\.\(\[\]any\)\n\s*\}\n\s*if rows == nil \{\n\s*rows = \[\]any\{\}\n\s*\}/);
        expect (out).not.toContain ('SafeList');
    });
    test ('negative: a nil default through a *string key keeps the helper read', () => {
        const out = print (frame ('        let rows: NullableList = undefined;\n        rows = this.safeList (data, id);\n'));
        expect (out).not.toContain ('data[*id].([]any)');
    });
    test ('negative: a member map written into keeps the helper read', () => {
        const out = print (frame ('        let rows: NullableList = undefined;\n        rows = this.safeList (data, id, []);\n', "        data['x'] = client;\n"));
        expect (out).not.toContain ('data[*id].([]any)');
    });
    const HOP = /var rows \[\]any\n\s*if rowsParent, ok := data\["inner"\]\.\(map\[string\]any\); ok \{\n\s*rows, _ = rowsParent\["rows"\]\.\(\[\]any\)\n\s*\}\n\s*if rows == nil \{\n\s*rows = \[\]any\{\}\n\s*\}/;
    const inline = (receiver: string, extra = '') =>
        '    handleRows (client: any, message: Dict) {\n' +
        "        const data: Dict = this.safeDict (message, 'data', {});\n" +
        extra +
        `        const rows = this.safeList (${receiver}, 'rows', []);\n` +
        '        return rows;\n' +
        '    }\n';
    test ('an inline safeDict member of a frame as the receiver', () => {
        expect (print (inline ("this.safeDict (data, 'inner', {})"))).toMatch (HOP);
        const bare = print (inline ("this.safeDict (data, 'inner')"));
        expect (bare).toMatch (HOP);
        expect (bare).not.toContain ('SafeList');
    });
    test ('negative: an inline member with a non-empty default keeps the helper read', () => {
        const out = print (inline ("this.safeDict (data, 'inner', data)"));
        expect (out).not.toContain ('rowsParent');
    });
    test ('negative: an inline member of a frame written into keeps the helper read', () => {
        const out = print (inline ("this.safeDict (data, 'inner', {})", "        data['inner'] = client;\n"));
        expect (out).not.toContain ('rowsParent');
    });
    test ('negative: a taken temp name keeps the helper read', () => {
        const out = print (inline ("this.safeDict (data, 'inner', {})", "        const rowsParent = this.safeString (message, 'p');\n"));
        expect (out).not.toContain ('rowsParent, ok :=');
    });
    const keyed = (key: string, extra = '') =>
        '    handleKeyed (client: any, message: Dict, pair: string) {\n' +
        "        const data: Dict = this.safeDict (message, 'data', {});\n" +
        extra +
        `        const rows = this.safeList (data, ${key}, []);\n` +
        '        return rows;\n' +
        '    }\n';
    test ('an inline safeString key is bound once and nil-tested', () => {
        const out = print (keyed ("this.safeString (message, 'id')"));
        expect (out).toMatch (/var rows \[\]any\n\s*if rowsKey := this\.SafeString\(message, "id"\); rowsKey != nil \{\n\s*rows, _ = data\[\*rowsKey\]\.\(\[\]any\)\n\s*\}\n\s*if rows == nil \{\n\s*rows = \[\]any\{\}\n\s*\}/);
        expect (out).not.toContain ('SafeList');
    });
    test ('a case-folded string key', () => {
        const out = print (keyed ('pair.toLowerCase ()'));
        expect (out).toMatch (/rows, _ = data\[strings\.ToLower\(pair\)\]\.\(\[\]any\)\n\s*if rows == nil \{/);
        expect (out).not.toContain ('SafeList');
    });
    test ('negative: a defaulted or computed inline key keeps the helper read', () => {
        expect (print (keyed ("this.safeString (message, 'id', pair)"))).not.toContain ('rowsKey');
        expect (print (keyed ("this.safeString (message, 'id') + pair"))).not.toContain ('].([]any)');
    });
    test ('negative: a taken key name, or a map written into, keeps the helper read', () => {
        expect (print (keyed ("this.safeString (message, 'id')", "        const rowsKey = this.safeString (message, 'p');\n"))).not.toContain ('rowsKey := ');
        expect (print (keyed ("this.safeString (message, 'id')", "        data['x'] = client;\n"))).not.toContain ('rowsKey');
        expect (print (keyed ('pair.toLowerCase ()', "        data['x'] = client;\n"))).not.toContain ('].([]any)');
    });
    test ('negative: an inline member of a caller-built map keeps the helper read', () => {
        const out = print ('    buildRows (params: Dict = {}) {\n        const own: Dict = { \'data\': params };\n' +
            "        const rows = this.safeList (this.safeDict (own, 'data', {}), 'rows', []);\n        return rows;\n    }\n");
        expect (out).not.toContain ('rowsParent');
    });
});
