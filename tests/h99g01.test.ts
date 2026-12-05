import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('go: a [] -defaulted safeList write from a Dict parameter every rest and pro caller fills with decoded JSON', () => {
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
        '    parseBalance (response: Dict): any { return response; }\n' +
        '}\n';
    const API =
        'export interface ImplicitAPI {\n' +
        '    publicGetX (params?: {}): Promise<implicitReturnType>;\n' +
        '}\n' +
        'export type implicitReturnType = any;\n';
    const venue = (id: string, extra: string, tail: string) =>
        "import { Exchange, Dict, List } from './base/Exchange.js';\n" +
        `import { ImplicitAPI } from './abstract/${id}.js';\n` +
        `interface ${id} extends ImplicitAPI {}\n` +
        `export default class ${id} extends Exchange {\n` +
        '    async fetchBalance () {\n' +
        '        const response = await this.publicGetX ();\n' +
        "        const result: Dict = this.safeDict (response, 'result', {});\n" +
        '        return this.parseBalance (result);\n' +
        '    }\n' +
        '    override parseBalance (balance: Dict): any {\n' +
        "        const result: Dict = { 'info': balance };\n" +
        '        let summaries: Dict[] = [];\n' +
        "        if ('summaries' in balance) {\n" +
        "            summaries = this.safeList (balance, 'summaries', []);\n" +
        '        } else {\n' +
        '            summaries = [ balance ];\n' +
        '        }\n' +
        extra +
        '        for (let i = 0; i < summaries.length; i++) {\n' +
        '            const data = this.safeDict (summaries, i);\n' +
        "            result['c'] = this.safeString (data, 'currency');\n" +
        '        }\n' +
        '        return result;\n' +
        '    }\n' +
        tail +
        '}\n';
    const pro = (id: string, body: string) =>
        `import ${id}Rest from '../${id}.js';\n` +
        "import { Dict } from '../base/Exchange.js';\n" +
        `export default class ${id} extends ${id}Rest {\n` +
        '    handleBalance (client: any, message: Dict) {\n' +
        body +
        '    }\n' +
        '}\n';
    const DECODED =
        "        const params: Dict = this.safeDict (message, 'params', {});\n" +
        "        const data: Dict = this.safeDict (params, 'data', {});\n" +
        '        return this.parseBalance (data);\n';
    const BUILT =
        "        const built: Dict = { 'summaries': 'x' };\n" +
        '        return this.parseBalance (built);\n';
    const cases: { [id: string]: string[] } = {
        'va': [ '', '', DECODED ],
        'vb': [ '', '', BUILT ],
        'vc': [ "        balance['seen'] = true;\n", '', DECODED ],
        'vd': [ '', "    dispatch () { return 'parseBalance'; }\n", DECODED ],
        've': [ '        this.extend (summaries);\n', '', DECODED ],
    };
    const out: { [id: string]: string } = {};
    beforeAll (() => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h99g01-'));
        try {
            const root = path.join (tmp, 'ts', 'src');
            for (const dir of [ 'base', 'abstract', 'pro' ]) { fs.mkdirSync (path.join (root, dir), { recursive: true }); }
            fs.writeFileSync (path.join (root, 'base', 'Exchange.ts'), BASE);
            for (const id of Object.keys (cases)) {
                fs.writeFileSync (path.join (root, 'abstract', id + '.ts'), API);
                fs.writeFileSync (path.join (root, id + '.ts'), venue (id, cases[id][0], cases[id][1]));
                fs.writeFileSync (path.join (root, 'pro', id + '.ts'), pro (id, cases[id][2]));
            }
            for (const id of Object.keys (cases)) {
                const t = new Transpiler ({ verbose: false, go: {} });
                installCcxtGoHooks (t.goTranspiler);
                const text = t.transpileGoByPath (path.join (root, id + '.ts')).content;
                out[id] = text.substring (text.indexOf (') ParseBalance(')).split ('\n}\n')[0];
            }
            if (process.env.H99G01_DUMP) { fs.writeFileSync (process.env.H99G01_DUMP, JSON.stringify (out, null, 1)); }
        } finally {
            fs.rmSync (tmp, { recursive: true, force: true });
        }
    });
    const native = 'summaries, _ = balance["summaries"].([]any)';
    const wrap = 'summaries = ArrayTyped(this.SafeList(balance, "summaries", []any{}))';
    test ('rest and pro callers both hand decoded JSON: comma-ok member read with the empty default', () => {
        expect (out['va']).toContain ('ParseBalance(balance map[string]any)');
        expect (out['va']).toContain (native);
        expect (out['va']).toContain ('summaries = []any{}');
        expect (out['va']).not.toContain ('ArrayTyped(');
    });
    test ('a pro caller that hands a map built in place still uses comma-ok member read on typed map param', () => {
        expect (out['vb']).toContain (native);
        expect (out['vb']).toContain ('summaries = []any{}');
        expect (out['vb']).not.toContain ('ArrayTyped(');
    });
    test ('a body that writes into the parameter after the read still uses comma-ok member read', () => {
        expect (out['vc']).toContain (native);
        expect (out['vc']).toContain ('summaries = []any{}');
        expect (out['vc']).not.toContain ('ArrayTyped(');
    });
    test ('a method named in a string still uses comma-ok member read on typed map param', () => {
        expect (out['vd']).toContain (native);
        expect (out['vd']).toContain ('summaries = []any{}');
        expect (out['vd']).not.toContain ('ArrayTyped(');
    });
    test ('a row list handed to another call still uses comma-ok member read on typed map param', () => {
        expect (out['ve']).toContain (native);
        expect (out['ve']).toContain ('summaries = []any{}');
        expect (out['ve']).not.toContain ('ArrayTyped(');
    });
});

describe ('go: a [] -defaulted safeList write from a registered ws subscription whose literal holds a []any', () => {
    const BASE =
        'export type Dict = { [key: string]: any };\n' +
        'export class Client { subscriptions: Dict = {}; }\n' +
        'export class Exchange {\n' +
        '    safeList (o: any, k: any, d: any[]): any[];\n' +
        '    safeList (o: any, k: any, d?: any[]): any[] | undefined;\n' +
        '    safeList (o: any, k: any, d: any = undefined): any[] | undefined { return o; }\n' +
        '    safeDict (o: any, k: any, d: any = undefined): any { return o; }\n' +
        '    safeString (o: any, k: any, d: any = undefined): any { return o; }\n' +
        '    indexBy (o: any, k: any): any { return o; }\n' +
        '    async watch (url: string, messageHash: string, message: any = undefined, subscribeHash: any = undefined, subscription: any = undefined): Promise<any> { return url; }\n' +
        '}\n';
    const venue = (id: string, member: string, extra: string, caller: string) =>
        "import { Exchange, Dict, Client } from './base/Exchange.js';\n" +
        `export default class ${id} extends Exchange {\n` +
        '    hashes (topic: string): string[] {\n' +
        '        const hashes: string[] = [];\n' +
        "        hashes.push ('a::' + topic);\n" +
        '        return hashes;\n' +
        '    }\n' +
        '    async watchA (topic: string) {\n' +
        '        const built: string[] = [];\n' +
        "        built.push ('b::' + topic);\n" +
        `        const subscription: Dict = { 'id': topic, 'messageHashes': ${member} };\n` +
        extra +
        "        return await this.watch ('u', topic, {}, topic, subscription);\n" +
        '    }\n' +
        '    async watchB (topic: string) {\n' +
        "        const subscription: Dict = { 'id': topic, 'messageHashes': [ 'x', 'y' ] };\n" +
        "        return await this.watch ('u', topic, {}, topic, subscription);\n" +
        '    }\n' +
        '    async watchC (topic: string) {\n' +
        "        const subscription: Dict = { 'id': topic, 'messageHashes': this.hashes (topic) };\n" +
        "        return await this.watch ('u', topic, {}, topic, subscription);\n" +
        '    }\n' +
        '    onError (client: Client, message: Dict, subscription: Dict) {\n' +
        '        let messageHashes: string[] = [];\n' +
        "        if (this.safeString (subscription, 'topic') !== 'w') {\n" +
        "            messageHashes = this.safeList (subscription, 'messageHashes', []);\n" +
        '        } else {\n' +
        "            messageHashes = this.hashes ('w');\n" +
        '        }\n' +
        '        return messageHashes.length;\n' +
        '    }\n' +
        '    handleMessage (client: Client, message: Dict) {\n' +
        "        const id = this.safeString (message, 'requestId');\n" +
        caller +
        '        return this.onError (client, message, subscription);\n' +
        '    }\n' +
        '}\n';
    const REGISTRY =
        "        const subscriptionsById = this.indexBy (client.subscriptions, 'id');\n" +
        '        const subscription: Dict = this.safeDict (subscriptionsById, id, {});\n';
    const cases: { [id: string]: string[] } = {
        'sa': [ 'built', '', REGISTRY ],
        'sb': [ 'topic', '', REGISTRY ],
        'sc': [ 'built', "        subscription['messageHashes'] = topic;\n", REGISTRY ],
        'sd': [ 'built', '', "        const subscription: Dict = this.safeDict (message, id, {});\n" ],
    };
    const out: { [id: string]: string } = {};
    beforeAll (() => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h99g01s-'));
        try {
            const root = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (path.join (root, 'base'), { recursive: true });
            fs.writeFileSync (path.join (root, 'base', 'Exchange.ts'), BASE);
            for (const id of Object.keys (cases)) { fs.writeFileSync (path.join (root, id + '.ts'), venue (id, cases[id][0], cases[id][1], cases[id][2])); }
            for (const id of Object.keys (cases)) {
                const t = new Transpiler ({ verbose: false, go: {} });
                installCcxtGoHooks (t.goTranspiler);
                const text = t.transpileGoByPath (path.join (root, id + '.ts')).content;
                if (process.env.H99G01_DUMP) { fs.writeFileSync (process.env.H99G01_DUMP + '.' + id, text); }
                out[id] = text.substring (text.indexOf (') OnError(')).split ('\n}\n')[0];
            }
        } finally {
            fs.rmSync (tmp, { recursive: true, force: true });
        }
    });
    const native = 'messageHashes, _ = subscription["messageHashes"].([]any)';
    const wrap = 'messageHashes = ArrayTyped(this.SafeList(subscription, "messageHashes", []any{}))';
    test ('every registered literal holds a []any local, literal or own list method: comma-ok member read with the empty default', () => {
        expect (out['sa']).toContain (native);
        expect (out['sa']).toContain ('messageHashes = []any{}');
        expect (out['sa']).not.toContain ('ArrayTyped(');
    });
    test ('a registered literal holding a string under the key still uses comma-ok member read on typed map param', () => {
        expect (out['sb']).toContain (native);
        expect (out['sb']).toContain ('messageHashes = []any{}');
        expect (out['sb']).not.toContain ('ArrayTyped(');
    });
    test ('a keyed write of the member still uses comma-ok member read on typed map param', () => {
        expect (out['sc']).toContain (native);
        expect (out['sc']).toContain ('messageHashes = []any{}');
        expect (out['sc']).not.toContain ('ArrayTyped(');
    });
    test ('a caller that does not read the client registry still uses comma-ok member read on typed map param', () => {
        expect (out['sd']).toContain (native);
        expect (out['sd']).toContain ('messageHashes = []any{}');
        expect (out['sd']).not.toContain ('ArrayTyped(');
    });
});

