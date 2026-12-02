import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('go: [] -defaulted safeList reads of a decoded JSON map by a key local whose declaration prints a Go string', () => {
    const BASE =
        'export type Dict = { [key: string]: any };\n' +
        'export type List = any[];\n' +
        'export type NullableList = any[] | undefined;\n' +
        'export type NullableDict = Dict | undefined;\n' +
        'export class Exchange {\n' +
        '    safeList (o: any, k: any, d: any[]): any[];\n' +
        '    safeList (o: any, k: any, d?: any[]): any[] | undefined;\n' +
        '    safeList (o: any, k: any, d: any = undefined): any[] | undefined { return o; }\n' +
        '    safeDict (o: any, k: any, d: any = undefined): any { return o; }\n' +
        '    safeString (o: any, k: any, d: string | undefined = undefined): string | undefined { return d; }\n' +
        '    parseRows (rows: any[]): any[] { return rows; }\n' +
        '    extend (...a: any[]): any { return a; }\n' +
        '    async fetchOther (params: Dict = {}): Promise<any> { return {}; }\n' +
        '    keep (o: any): void { o[\'x\'] = 1; }\n' +
        '}\n';
    const API =
        'export interface ImplicitAPI {\n' +
        '    publicGetA (params?: {}): Promise<implicitReturnType>;\n' +
        '    publicGetB (params?: {}): Promise<implicitReturnType>;\n' +
        '}\n' +
        'export type implicitReturnType = any;\n';
    const print = (body: string): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h100g10-'));
        try {
            const root = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (path.join (root, 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (root, 'abstract'), { 'recursive': true });
            fs.writeFileSync (path.join (root, 'base', 'Exchange.ts'), BASE);
            fs.writeFileSync (path.join (root, 'abstract', 'v.ts'), API);
            fs.writeFileSync (path.join (root, 'v.ts'), "import { Exchange, Dict, List, NullableList, NullableDict } from './base/Exchange.js';\nimport { ImplicitAPI } from './abstract/v.js';\ninterface v extends ImplicitAPI {}\nclass v extends Exchange {\n" + body + '}\nexport default v;\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': {} });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (path.join (root, 'v.ts')).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    const join = (key: string, extra = '', first = 'await this.publicGetA (params)', read = "this.safeList (response, key, [])", arms = [ "key = 'rows';", "key = 'list';" ]) =>
        '    async fetchRows (flag: boolean, params: Dict = {}) {\n' +
        `        ${key}\n` +
        `        const outer = ${first};\n` +
        "        const response = this.safeDict (outer, 'data', {});\n" +
        '        if (flag) {\n' +
        `            ${arms[0]}\n` +
        '        } else {\n' +
        `            ${arms[1]}\n` +
        '        }\n' +
        extra +
        `        const rows = ${read};\n` +
        '        return this.parseRows (rows);\n' +
        '    }\n';
    const READ = /var rows \[\]any\n\s*rows, _ = response\[key\]\.\(\[\]any\)\n\s*if rows == nil \{\n\s*rows = \[\]any\{\}\n\s*\}/;
    test ('a nil-seeded Str key every branch assigns a literal', () => {
        const out = print (join ('let key: string | undefined = undefined;'));
        expect (out).toContain ('var key string');
        expect (out).toMatch (READ);
        expect (out).not.toContain ('SafeListSlice');
    });
    test ('the read keeps a non-empty literal default', () => {
        const out = print (join ('let key: string | undefined = undefined;', '', 'await this.publicGetA (params)', "this.safeList (response, key, [ 'a' ])"));
        expect (out).toMatch (/rows, _ = response\[key\]\.\(\[\]any\)\n\s*if rows == nil \{\n\s*rows = \[\]any\{"a"\}/);
    });
    test ('negative: a key one branch leaves nil stays a pointer and keeps the helper', () => {
        const out = print (join ('let key: string | undefined = undefined;', '', 'await this.publicGetA (params)', "this.safeList (response, key, [])", [ "key = 'rows';", 'flag = false;' ]));
        expect (out).not.toContain ('response[key].([]any)');
    });
    test ('negative: an untyped key', () => {
        const out = print (join ('let key: any = params;', '', 'await this.publicGetA (params)', "this.safeList (response, key, [])", [ 'key = 1;', "key = 'list';" ]));
        expect (out).not.toContain ('response[key].([]any)');
    });
    test ('negative: a receiver that is not an endpoint answer', () => {
        const out = print (join ('let key: string | undefined = undefined;', '', 'await this.fetchOther (params)'));
        expect (out).not.toContain ('response[key].([]any)');
    });
    test ('negative: the map is written through before the read', () => {
        const out = print (join ('let key: string | undefined = undefined;', "        response['list'] = params;\n"));
        expect (out).not.toContain ('response[key].([]any)');
    });
    test ('negative: the map escapes to a method that is not a reader', () => {
        const out = print (join ('let key: string | undefined = undefined;', '        this.keep (response);\n'));
        expect (out).not.toContain ('response[key].([]any)');
    });
    test ('negative: a read without a default keeps its nil answer', () => {
        const out = print (join ('let key: string | undefined = undefined;', '', 'await this.publicGetA (params)', 'this.safeList (response, key)'));
        expect (out).not.toContain ('response[key].([]any)');
        expect (out).not.toContain ('rows = []any{}');
    });
});
