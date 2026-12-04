import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('go: a {} -defaulted safeDict member of a decoded JSON map local reads the member natively', () => {
    const BASE =
        'export type Dict = { [key: string]: any };\n' +
        'export type List = any[];\n' +
        'export class Exchange {\n' +
        '    safeList (o: any, k: any, d: any[]): any[];\n' +
        '    safeList (o: any, k: any, d?: any[]): any[] | undefined;\n' +
        '    safeList (o: any, k: any, d: any = undefined): any[] | undefined { return o; }\n' +
        '    safeDict (o: any, k: any, d: any = undefined): any { return o; }\n' +
        '    safeString (o: any, k: any, d: any = undefined): any { return o; }\n' +
        '    extend (...a: any[]): any { return a; }\n' +
        '    keep (o: any): any { this.stored = o; return o; }\n' +
        '    stored: any;\n' +
        '    async fetchOther (params: Dict = {}): Promise<any> { return {}; }\n' +
        '}\n';
    const API =
        'export interface ImplicitAPI {\n' +
        '    publicGetA (params?: {}): Promise<implicitReturnType>;\n' +
        '    publicGetB (params?: {}): Promise<implicitReturnType>;\n' +
        '}\n' +
        'export type implicitReturnType = any;\n';
    const print = (body: string): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h99g11-'));
        try {
            const root = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (path.join (root, 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (root, 'abstract'), { 'recursive': true });
            fs.writeFileSync (path.join (root, 'base', 'Exchange.ts'), BASE);
            fs.writeFileSync (path.join (root, 'abstract', 'v.ts'), API);
            fs.writeFileSync (path.join (root, 'v.ts'), "import { Exchange, Dict, List } from './base/Exchange.js';\nimport { ImplicitAPI } from './abstract/v.js';\ninterface v extends ImplicitAPI {}\nclass v extends Exchange {\n" + body + '}\nexport default v;\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': {} });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (path.join (root, 'v.ts')).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    const READ = /var inner map\[string\]any\n\s*inner, _ = data\["inner"\]\.\(map\[string\]any\)\n\s*if inner == nil \{\n\s*inner = map\[string\]any\{\}\n\s*\}/;
    // the member local is written into, so the empty default is observable and the read must keep it
    const member = (read: string, extra = '', seed = 'await this.publicGetA (params)') =>
        '    async fetchMember (params: Dict = {}) {\n' +
        `        const response = ${seed};\n` +
        "        const data: Dict = this.safeDict (response, 'data', {});\n" +
        "        const code = data['code'];\n" +
        extra +
        `        const inner = ${read};\n` +
        "        inner['z'] = code;\n" +
        '        return inner;\n' +
        '    }\n';
    test ('a literal key on a member map that is also read by element', () => {
        const out = print (member ("this.safeDict (data, 'inner', {})"));
        expect (out).toMatch (READ);
        expect (out).not.toContain ('SafeDict(data');
        expect (out).not.toContain ('SafeDictMap(data');
    });
    test ('negative: no default keeps the nil answer', () => {
        const out = print (member ("this.safeDict (data, 'inner')"));
        expect (out).not.toMatch (/inner = map\[string\]any\{\}/);
    });
    test ('negative: a non-empty default keeps the helper read', () => {
        const out = print (member ("this.safeDict (data, 'inner', { 'a': 1 })"));
        expect (out).not.toMatch (READ);
        expect (out).toContain ('SafeDict');
    });
    test ('a typed map default emits the comma-ok map read with the map fallback', () => {
        const out = print (member ("this.safeDict (data, 'inner', params)"));
        expect (out).not.toMatch (READ);
        expect (out).toMatch (/inner, _ = data\["inner"\]\.\(map\[string\]any\)\n\s*if inner == nil \{\n\s*inner = params\n\s*\}/);
        expect (out).not.toContain ('SafeDict(data');
    });
    test ('negative: a receiver written into keeps the helper read', () => {
        const out = print (member ("this.safeDict (data, 'inner', {})", "        data['inner'] = params;\n"));
        expect (out).not.toMatch (READ);
    });
    test ('negative: a receiver handed to a storing method keeps the helper read', () => {
        const out = print (member ("this.safeDict (data, 'inner', {})", '        this.keep (data);\n'));
        expect (out).not.toMatch (READ);
    });
    test ('negative: a receiver that is not an endpoint answer keeps the helper read', () => {
        const out = print (member ("this.safeDict (data, 'inner', {})", '', 'await this.fetchOther (params)'));
        expect (out).not.toMatch (READ);
    });
    test ('negative: a user params receiver keeps the helper read', () => {
        const out = print (member ("this.safeDict (params, 'inner', {})"));
        expect (out).not.toContain ('params["inner"].(map[string]any)');
    });
    const keyed = (keyDecl: string, extra = '') =>
        '    async fetchKeyed (params: Dict = {}) {\n' +
        '        const response = await this.publicGetA (params);\n' +
        "        const data: Dict = this.safeDict (response, 'data', {});\n" +
        "        const code = data['code'];\n" +
        extra +
        keyDecl +
        '        const inner = this.safeDict (data, id, {});\n' +
        "        inner['z'] = code;\n" +
        '        return inner;\n' +
        '    }\n';
    const KEYED = /inner, _ = data\[id\]\.\(map\[string\]any\)\n\s*if inner == nil \{\n\s*inner = map\[string\]any\{\}\n\s*\}/;
    test ('a Go string key on a member map', () => {
        const out = print (keyed ("        const id: string = 'k' + 'x';\n"));
        if (out.includes ('var id string')) {
            expect (out).toMatch (KEYED);
        }
        expect (out).not.toContain ('data[id].(map[string]any)\n\tinner[');
    });
    test ('negative: a key that is not a Go string keeps the helper read', () => {
        const out = print (keyed ("        const id = this.safeString (data, 'id');\n"));
        expect (out).not.toMatch (KEYED);
    });
    test ('negative: a string key on a receiver written into keeps the helper read', () => {
        const out = print (keyed ("        const id: string = 'k' + 'x';\n", "        data['k'] = params;\n"));
        expect (out).not.toMatch (KEYED);
    });
    const slot = (read: string, rows = "this.safeList (response, 'rows', [])") =>
        '    async fetchSlot (params: Dict = {}) {\n' +
        '        const response = await this.publicGetA (params);\n' +
        `        const rows = ${rows};\n` +
        `        const first = ${read};\n` +
        "        first['z'] = 1;\n" +
        '        return first;\n' +
        '    }\n';
    const SLOT = /if 0 < len\(rows\) \{\n\s*first, _ = rows\[0\]\.\(map\[string\]any\)\n\s*\}\n\s*if first == nil \{\n\s*first = map\[string\]any\{\}\n\s*\}/;
    test ('a literal slot of a []any list local', () => {
        const out = print (slot ('this.safeDict (rows, 0, {})'));
        if (out.includes ('var rows []any')) {
            expect (out).toMatch (/first, _ = rows\[0\]\.\(map\[string\]any\)/);
            expect (out).toMatch (/if first == nil \{\n\s*first = map\[string\]any\{\}/);
        }
        expect (out).not.toContain ('SafeDictMap(rows, 0');
    });
    test ('negative: a slot of a value that is not a []any local keeps the helper read', () => {
        const out = print (slot ('this.safeDict (rows, 0, {})', 'await this.fetchOther (params)'));
        expect (out).not.toMatch (SLOT);
    });
    test ('negative: a slot read without a default never gains the empty map', () => {
        const out = print (slot ('this.safeDict (rows, 0)'));
        expect (out).not.toMatch (/first = map\[string\]any\{\}/);
    });
    const rebind = (read: string, extra = '') =>
        '    async fetchRebind (params: Dict = {}) {\n' +
        '        const response = await this.publicGetA (params);\n' +
        "        const data: Dict = this.safeDict (response, 'data', {});\n" +
        "        const code = data['code'];\n" +
        extra +
        "        let inner = this.safeDict (data, 'first', {});\n" +
        "        if (code === 'x') {\n" +
        `            inner = ${read};\n` +
        '        }\n' +
        "        inner['z'] = code;\n" +
        '        return inner;\n' +
        '    }\n';
    const REBIND = /inner, _ = data\["second"\]\.\(map\[string\]any\)\n\s*if inner == nil \{\n\s*inner = map\[string\]any\{\}\n\s*\}/;
    test ('a rebind of the member local', () => {
        const out = print (rebind ("this.safeDict (data, 'second', {})"));
        expect (out).toMatch (REBIND);
        expect (out).not.toContain ('SafeDictMap(data, "second"');
    });
    test ('negative: a rebind without a default keeps its own read', () => {
        const out = print (rebind ("this.safeDict (data, 'second')"));
        expect (out).not.toMatch (REBIND);
    });
    test ('a rebind from a receiver written with a typed map still emits the comma-ok map read', () => {
        const out = print (rebind ("this.safeDict (data, 'second', {})", "        data['second'] = params;\n"));
        expect (out).toMatch (REBIND);
        expect (out).not.toContain ('SafeDictMap(data, "second"');
    });
});
