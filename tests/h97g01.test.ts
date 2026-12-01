import fs from 'fs';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('go [] -seeded list local written from a decoded JSON source reads natively', () => {
    const root = path.join (__dirname, 'files', 'tmp-h97g01', 'ts', 'src');
    const BASE =
        'export type Dict = { [key: string]: any };\n' +
        'export type List = any[];\n' +
        'export class Exchange {\n' +
        '    safeList (o: any, k: any, d: any[]): any[];\n' +
        '    safeList (o: any, k: any, d?: any[]): any[] | undefined;\n' +
        '    safeList (o: any, k: any, d: any = undefined): any[] | undefined { return o; }\n' +
        '    safeDict (o: any, k: any, d: any = undefined): any { return o; }\n' +
        '    extend (...a: any[]): any { return a; }\n' +
        '    keep (t: any): any { return t; }\n' +
        '}\n';
    const API =
        "import { List } from '../base/Exchange.js';\n" +
        'export interface ImplicitAPI {\n' +
        '    privateGetFutures (params?: {}): Promise<implicitReturnType>;\n' +
        '    publicGetSymbols (params?: {}): Promise<List>;\n' +
        '}\n' +
        'export type implicitReturnType = any;\n';
    const VENUE =
        "import { Exchange, Dict, List } from './base/Exchange.js';\n" +
        "import { ImplicitAPI } from './abstract/v.js';\n" +
        'interface v extends ImplicitAPI {}\n' +
        'class v extends Exchange {\n' +
        '    async rawList (params: Dict = {}) {\n' +
        '        const idsRaw = await this.publicGetSymbols (params);\n' +
        '        let ids: string[] = [];\n' +
        '        if (idsRaw !== undefined) {\n' +
        '            ids = idsRaw;\n' +
        '        }\n' +
        '        return ids.length;\n' +
        '    }\n' +
        '    async rawMember (params: Dict = {}, flag: boolean = false) {\n' +
        '        let response = undefined;\n' +
        '        if (flag) {\n' +
        '            response = await this.privateGetFutures (params);\n' +
        '        } else {\n' +
        '            response = await this.publicGetSymbols (params);\n' +
        '        }\n' +
        '        let candles: List = [];\n' +
        '        if (Array.isArray (response)) {\n' +
        '            candles = response;\n' +
        '        } else {\n' +
        "            candles = this.safeList (response, 'data', []);\n" +
        '        }\n' +
        '        return candles.length;\n' +
        '    }\n' +
        '    async ternary (params: Dict = {}) {\n' +
        '        const response = await this.privateGetFutures (params);\n' +
        "        const rows: Dict[] = Array.isArray (response) ? response : this.safeList (response, 'data', []);\n" +
        '        return rows.length;\n' +
        '    }\n' +
        '    async nested (params: Dict = {}) {\n' +
        '        const response = await this.privateGetFutures (params);\n' +
        "        const data = this.safeDict (response, 'data');\n" +
        '        let rows: Dict[] = [];\n' +
        '        if (data !== undefined) {\n' +
        "            rows = this.safeList (this.safeDict (data, 'page', {}), 'items', []);\n" +
        '        }\n' +
        '        return rows.length;\n' +
        '    }\n' +
        '    async fetchRawRows (params: Dict = {}): Promise<Dict[]> {\n' +
        '        const response = await this.privateGetFutures (params);\n' +
        "        return this.safeList (response, 'rows', []);\n" +
        '    }\n' +
        '    async fetchOther (params: Dict = {}): Promise<Dict[]> {\n' +
        '        const response = await this.privateGetFutures (params);\n' +
        "        return this.safeList (response, 'rows', []);\n" +
        '    }\n' +
        '    async slots (params: Dict = {}) {\n' +
        '        let first: Dict[] = [];\n' +
        '        let second: Dict[] = [];\n' +
        '        let third: Dict[] = [];\n' +
        '        if (params !== undefined) {\n' +
        '            const responses = await Promise.all ([ this.fetchRawRows (params), this.fetchOther (params) ]);\n' +
        '            first = this.safeList (responses, 0, []);\n' +
        '            second = this.safeList (responses, 1, []);\n' +
        '            third = this.safeList (responses, 2, []);\n' +
        '        }\n' +
        '        return first.length + second.length + third.length;\n' +
        '    }\n' +
        '    async flag (): Promise<boolean> { return true; }\n' +
        '    async tasked (params: Dict = {}, flag: boolean = false) {\n' +
        '        const promises: List = [];\n' +
        '        promises.push (this.privateGetFutures (params));\n' +
        '        if (flag) {\n' +
        '            promises.push (this.flag ());\n' +
        '        }\n' +
        '        const responses = await Promise.all (promises);\n' +
        '        let rows: Dict[] = [];\n' +
        '        if (flag) {\n' +
        "            rows = this.safeList (this.safeDict (responses, 0, {}), 'data', []);\n" +
        '        }\n' +
        '        return rows.length;\n' +
        '    }\n' +
        '    async mapTasked (params: Dict = {}, flag: boolean = false) {\n' +
        '        const promises: List = [];\n' +
        '        promises.push (this.fetchOne (params));\n' +
        '        const responses = await Promise.all (promises);\n' +
        '        let rows: Dict[] = [];\n' +
        '        if (flag) {\n' +
        "            rows = this.safeList (this.safeDict (responses, 0, {}), 'data', []);\n" +
        '        }\n' +
        '        return rows.length;\n' +
        '    }\n' +
        '    async fetchOne (params: Dict = {}): Promise<Dict> {\n' +
        '        return this.extend ({}, params);\n' +
        '    }\n' +
        '    async handed (params: Dict = {}) {\n' +
        '        const response = await this.privateGetFutures (params);\n' +
        '        this.keep (response);\n' +
        '        let rows: Dict[] = [];\n' +
        '        if (Array.isArray (response)) {\n' +
        '            rows = response;\n' +
        '        } else {\n' +
        "            rows = this.safeList (response, 'data', []);\n" +
        '        }\n' +
        '        return rows.length;\n' +
        '    }\n' +
        '    async rebound (params: Dict = {}) {\n' +
        '        let response = await this.privateGetFutures (params);\n' +
        '        if (response === undefined) {\n' +
        '            response = this.keep (params);\n' +
        '        }\n' +
        '        let rows: Dict[] = [];\n' +
        '        if (Array.isArray (response)) {\n' +
        '            rows = response;\n' +
        '        } else {\n' +
        "            rows = this.safeList (response, 'data', []);\n" +
        '        }\n' +
        '        return rows.length;\n' +
        '    }\n' +
        '    notJson (data: any, flag: boolean) {\n' +
        '        let rows: Dict[] = [];\n' +
        '        if (flag) {\n' +
        "            rows = this.safeList (data, 'rows', []);\n" +
        '        }\n' +
        '        let more: Dict[] = [];\n' +
        '        if (data !== undefined) {\n' +
        "            more = this.safeList (this.safeDict (data, 'page', {}), 'items', []);\n" +
        '        }\n' +
        '        return rows.length + more.length;\n' +
        '    }\n' +
        '}\n' +
        'export default v;\n';
    let out = '';
    beforeAll (() => {
        fs.mkdirSync (path.join (root, 'base'), { recursive: true });
        fs.mkdirSync (path.join (root, 'abstract'), { recursive: true });
        fs.writeFileSync (path.join (root, 'base', 'Exchange.ts'), BASE);
        fs.writeFileSync (path.join (root, 'abstract', 'v.ts'), API);
        fs.writeFileSync (path.join (root, 'v.ts'), VENUE);
        const t = new Transpiler ({ verbose: false, go: { asyncMapRowListCallees: [ 'FetchRawRows' ] } as any });
        installCcxtGoHooks (t.goTranspiler);
        out = t.transpileGoByPath (path.join (root, 'v.ts')).content;
        if (process.env.H97G01_DUMP) { fs.writeFileSync (process.env.H97G01_DUMP, out); }
    });
    afterAll (() => fs.rmSync (path.join (__dirname, 'files', 'tmp-h97g01'), { recursive: true, force: true }));
    const body = (name: string) => out.substring (out.indexOf (name)).split ('\n}\n')[0];
    test ('a raw endpoint answer copied into the list local is asserted', () => {
        const f = body ('rawListBody(ch chan');
        expect (f).toContain ('ids, _ = idsRaw.([]any)');
        expect (f).not.toContain ('ArrayTyped(');
    });
    test ('the member of a raw answer that is not a list reads through its map', () => {
        const f = body ('rawMemberBody(ch chan');
        expect (f).toContain ('responseDict, _ := response.(map[string]any)');
        expect (f).toContain ('candles, _ = responseDict["data"].([]any)');
        expect (f).toContain ('if candles == nil {');
        expect (f).not.toContain ('ArrayTyped(');
    });
    test ('the list ternary of a raw answer reads the member the same way', () => {
        const f = body ('ternaryBody(ch chan');
        expect (f).toContain ('rows, _ = responseDict["data"].([]any)');
        expect (f).not.toContain ('ArrayTyped(');
    });
    test ('a {} -defaulted safeDict receiver of a decoded map reads its member map first', () => {
        const f = body ('nestedBody(ch chan');
        expect (f).toContain ('pageDict, _ := data["page"].(map[string]any)');
        expect (f).toContain ('rows, _ = pageDict["items"].([]any)');
        expect (f).not.toContain ('ArrayTyped(');
    });
    test ('a Promise.all slot of a map-row channel is asserted, any other slot keeps the wrap', () => {
        const f = body ('slotsBody(ch chan');
        expect (f).toContain ('first, _ = responses[0].([]any)');
        expect (f).toContain ('second = ArrayTyped(this.SafeList(responses, 1, []any{}))');
        expect (f).toContain ('third = ArrayTyped(this.SafeList(responses, 2, []any{}))');
    });
    test ('a promiseAll slot of endpoint and scalar tasks reads the object it holds, in range', () => {
        const f = body ('taskedBody(ch chan');
        expect (f).toContain ('var responsesDict map[string]any\n\t\tif len(responses) > 0 {\n\t\t\tresponsesDict, _ = responses[0].(map[string]any)\n\t\t}');
        expect (f).toContain ('rows, _ = responsesDict["data"].([]any)');
        expect (f).not.toContain ('ArrayTyped(');
    });
    test ('a task answering a map that is not an endpoint keeps the wrap', () => {
        expect (body ('mapTaskedBody(ch chan')).toContain ('rows = ArrayTyped(this.SafeList(this.SafeDict(responses, 0, map[string]any{}), "data", []any{}))');
    });
    test ('a raw answer handed to another method keeps the wrap', () => {
        expect (body ('handedBody(ch chan')).toContain ('rows = ArrayTyped(this.SafeList(response, "data", []any{}))');
    });
    test ('a local rebound to something that is not an endpoint answer keeps the wrap', () => {
        expect (body ('reboundBody(ch chan')).toContain ('rows = ArrayTyped(this.SafeList(response, "data", []any{}))');
    });
    test ('a receiver that is not a decoded map keeps the wrap', () => {
        const f = body ('func (this *v) NotJson');
        expect (f).toContain ('rows = ArrayTyped(this.SafeList(data, "rows", []any{}))');
        expect (f).toContain ('more = ArrayTyped(this.SafeList(this.SafeDict(data, "page", map[string]any{}), "items", []any{}))');
    });
});
