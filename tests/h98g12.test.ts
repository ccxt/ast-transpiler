import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('go: a [] -defaulted safeList of a promiseAll market slot reads the slot by index', () => {
    const BASE =
        'export type Dict = { [key: string]: any };\n' +
        'export type List = any[];\n' +
        'export type Market = { [key: string]: any };\n' +
        'export class Exchange {\n' +
        '    safeList (o: any, k: any, d: any[]): any[];\n' +
        '    safeList (o: any, k: any, d?: any[]): any[] | undefined;\n' +
        '    safeList (o: any, k: any, d: any = undefined): any[] | undefined { return o; }\n' +
        '    safeDict (o: any, k: any, d: any = undefined): any { return o; }\n' +
        '    safeString (o: any, k: any, d: any = undefined): any { return o; }\n' +
        '    arrayConcat (a: any[], b: any[]): any[] { return a; }\n' +
        '    async fetchSpotMarkets (params: Dict = {}): Promise<Market[]> { return []; }\n' +
        '    async fetchSwapMarkets (params: Dict = {}): Promise<Market[]> { return []; }\n' +
        '    async fetchOther (params: Dict = {}): Promise<any> { return []; }\n' +
        '}\n';
    const venue = (body: string) =>
        "import { Exchange, Dict, List, Market } from './base/Exchange.js';\n" +
        'class v extends Exchange {\n' + body + '}\n';
    const print = (body: string): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h98g12-'));
        try {
            const root = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (path.join (root, 'base'), { 'recursive': true });
            fs.writeFileSync (path.join (root, 'base', 'Exchange.ts'), BASE);
            fs.writeFileSync (path.join (root, 'v.ts'), venue (body));
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'asyncMarketListCallees': [ 'FetchSpotMarkets', 'FetchSwapMarkets' ] } });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (path.join (root, 'v.ts')).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    const markets = (tasks: string, reads: string, extra = '') =>
        '    async fetchAll (params: Dict = {}): Promise<Market[]> {\n' +
        tasks +
        '        const slots = await Promise.all (requests);\n' +
        extra +
        reads +
        '        return this.arrayConcat (spot, swap);\n' +
        '    }\n';
    const LITERAL = '        const requests = [ this.fetchSpotMarkets (params), this.fetchSwapMarkets (params) ];\n';
    const READS = '        const spot = this.safeList (slots, 0, []);\n        const swap = this.safeList (slots, 1, []);\n';
    const SLOT = /var spot \[\]any\n\s*if 0 < len\(slots\) \{\n\s*spot, _ = slots\[0\]\.\(\[\]any\)\n\s*\}\n\s*if spot == nil \{\n\s*spot = \[\]any\{\}\n\s*\}/;
    test ('a literal task list', () => {
        const out = print (markets (LITERAL, READS));
        expect (out).toMatch (SLOT);
        expect (out).toMatch (/if 1 < len\(slots\) \{\n\s*swap, _ = slots\[1\]\.\(\[\]any\)/);
        expect (out).not.toContain ('SafeListSlice');
    });
    test ('a task list filled by pushes', () => {
        const out = print (markets ('        const requests = [ this.fetchSpotMarkets (params) ];\n        requests.push (this.fetchSwapMarkets (params));\n', READS));
        expect (out).toMatch (SLOT);
    });
    test ('negative: a task whose channel is not a market list', () => {
        const out = print (markets ('        const requests = [ this.fetchSpotMarkets (params), this.fetchOther (params) ];\n', READS));
        expect (out).not.toContain ('slots[0].([]any)');
        expect (out).not.toContain ('slots[1].([]any)');
    });
    test ('negative: a pushed task whose channel is not a market list', () => {
        const out = print (markets ('        const requests = [ this.fetchSpotMarkets (params) ];\n        requests.push (this.fetchOther (params));\n', READS));
        expect (out).not.toContain ('slots[0].([]any)');
    });
    test ('negative: a task list handed elsewhere', () => {
        const out = print (markets ('        const requests = [ this.fetchSpotMarkets (params), this.fetchSwapMarkets (params) ];\n        this.arrayConcat (requests, requests);\n', READS));
        expect (out).not.toContain ('slots[0].([]any)');
    });
    test ('negative: results written through', () => {
        const out = print (markets (LITERAL, READS, '        slots[0] = params;\n'));
        expect (out).not.toContain ('slots[0].([]any)');
    });
    test ('negative: a nil default is not the empty default', () => {
        const out = print (markets (LITERAL, '        const spot = this.safeList (slots, 0);\n        const swap = this.safeList (slots, 1, []);\n'));
        expect (out).not.toMatch (/spot = \[\]any\{\}/);
    });
    test ('negative: a slot picked by a variable keeps the helper read', () => {
        const out = print (markets (LITERAL, '        const i = 0;\n        const spot = this.safeList (slots, i, []);\n        const swap = this.safeList (slots, 1, []);\n'));
        expect (out).not.toContain ('spot, _ = slots[');
    });
});

describe ('go: the deltas argument cut from a decoded JSON map local', () => {
    const BASE =
        'export type Dict = { [key: string]: any };\n' +
        'export class Exchange {\n' +
        '    safeList (o: any, k: any, d: any[]): any[];\n' +
        '    safeList (o: any, k: any, d?: any[]): any[] | undefined;\n' +
        '    safeList (o: any, k: any, d: any = undefined): any[] | undefined { return o; }\n' +
        '    safeDict (o: any, k: any, d: any = undefined): any { return o; }\n' +
        '    handleDeltas (bookside: any, deltas: any[]) { }\n' +
        '}\n';
    const print = (body: string): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h98g12-'));
        try {
            const root = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (path.join (root, 'base'), { 'recursive': true });
            fs.writeFileSync (path.join (root, 'base', 'Exchange.ts'), BASE);
            fs.writeFileSync (path.join (root, 'v.ts'), "import { Exchange, Dict } from './base/Exchange.js';\nclass v extends Exchange {\n" + body + '}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': {} });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (path.join (root, 'v.ts')).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    const book = (extra: string) =>
        '    handleBook (client: any, message: Dict, orderbook: any) {\n' +
        "        const data: Dict = this.safeDict (message, 'data', {});\n" +
        extra +
        "        this.handleDeltas (orderbook['asks'], this.safeList (data, 'asks', []));\n" +
        '    }\n';
    test ('a safeDict member of the frame', () => {
        const out = print (book (''));
        expect (out).toMatch (/, _ = data\["asks"\]\.\(\[\]any\)/);
        expect (out).not.toContain ('SafeList');
    });
    test ('negative: a member map written into keeps the helper read', () => {
        const out = print (book ("        data['asks'] = orderbook;\n"));
        expect (out).not.toContain ('data["asks"].([]any)');
    });
});

describe ('go: list members of endpoint answers gathered by promiseAll, and rebinds of a nil-seeded list local', () => {
    const BASE =
        'export type Dict = { [key: string]: any };\n' +
        'export type List = any[];\n' +
        'export type NullableList = any[] | undefined;\n' +
        'export class Exchange {\n' +
        '    safeList (o: any, k: any, d: any[]): any[];\n' +
        '    safeList (o: any, k: any, d?: any[]): any[] | undefined;\n' +
        '    safeList (o: any, k: any, d: any = undefined): any[] | undefined { return o; }\n' +
        '    safeDict (o: any, k: any, d: any = undefined): any { return o; }\n' +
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
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h98g12-'));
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
    const both = (second: string, extra = '') =>
        '    async fetchBoth (params: Dict = {}) {\n' +
        `        const promises = [ this.publicGetA (params), ${second} ];\n` +
        '        const responses = await Promise.all (promises);\n' +
        extra +
        "        const data: Dict = this.safeDict (responses[0], 'data', {});\n" +
        "        const rows = this.safeList (data, 'list', [ 'none' ]);\n" +
        '        const out: List = [];\n' +
        '        for (let i = 0; i < rows.length; i++) {\n' +
        '            out.push (this.extend (rows[i], { \'i\': i }));\n' +
        '        }\n' +
        '        return out;\n' +
        '    }\n';
    test ('a member map of an endpoint answer in the results', () => {
        const out = print (both ('this.publicGetB (params)'));
        expect (out).toMatch (/rows, _ = data\["list"\]\.\(\[\]any\)\n\s*if rows == nil \{\n\s*rows = \[\]any\{"none"\}\n\s*\}/);
    });
    test ('negative: a task that is not an endpoint keeps the helper read', () => {
        const out = print (both ('this.fetchOther (params)'));
        expect (out).not.toContain ('data["list"].([]any)');
    });
    test ('negative: results written through keep the helper read', () => {
        const out = print (both ('this.publicGetB (params)', '        responses[0] = params;\n'));
        expect (out).not.toContain ('data["list"].([]any)');
    });
    const rebind = (read: string, extra = '') =>
        '    async fetchRows (params: Dict = {}) {\n' +
        '        let data: NullableList = undefined;\n' +
        "        if ('a' in params) {\n" +
        '            const response = await this.publicGetA (params);\n' +
        extra +
        `            data = ${read};\n` +
        '        } else {\n' +
        '            data = [];\n' +
        '        }\n' +
        '        return data;\n' +
        '    }\n';
    test ('a nil-seeded list local rebound from an endpoint answer', () => {
        const out = print (rebind ("this.safeList (response, 'data', [])"));
        if (out.includes ('var response map[string]any')) {
            expect (out).toMatch (/data, _ = response\["data"\]\.\(\[\]any\)\n\s*if data == nil \{\n\s*data = \[\]any\{\}\n\s*\}/);
        }
        expect (out).not.toContain ('SafeListSlice');
    });
    test ('negative: a nil default keeps the helper read', () => {
        const out = print (rebind ("this.safeList (response, 'data')"));
        expect (out).not.toMatch (/data = \[\]any\{\}\n\s*\}\n\s*\} else/);
        expect (out).not.toContain ('response["data"].([]any)\n\t\tif data == nil');
    });
    test ('negative: an answer written into keeps the helper read', () => {
        const out = print (rebind ("this.safeList (response, 'data', [])", "            response['data'] = params;\n"));
        expect (out).not.toContain ('response["data"].([]any)');
    });
});
