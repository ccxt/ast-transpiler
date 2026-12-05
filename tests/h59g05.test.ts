import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

// an element read used only as a ws client message hash (reject / resolve / subscription table key) needs no DerefScalar
describe ('h59g05: element reads used only as ws client hash keys print bare', () => {
    const CLEAN = '        if ((unsubHash !== undefined) && (unsubHash in client.subscriptions)) {\n            delete client.subscriptions[unsubHash];\n        }\n        client.resolve (true, unsubHash);\n';
    const head = (clean: string): string => 'type Dict = { [key: string]: any };\n'
        + 'export class Client {\n    subscriptions: Dict = {};\n    reject (result: any, messageHash: any = undefined) { return result; }\n    resolve (result: any, messageHash: any) { return result; }\n    send (message: any) { return message; }\n}\n'
        + 'class BaseExchange {\n'
        + '    safeString (o: any, k: any, d: string = undefined): string { return d; }\n'
        + '    safeList (o: any, k: any, d: any[] = undefined): any[] { return d; }\n'
        + '    keep (o: any): any { return o; }\n'
        + '    cleanUnsubscription (client: any, subHash: string, unsubHash: string) {\n' + clean + '    }\n'
        + '    other (client: any, subHash: string, unsubHash: string) {\n' + CLEAN + '    }\n}\nexport default BaseExchange;\n';
    const print = (body: string, clean: string = CLEAN): string => {
        const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h59g05-'));
        try {
            fs.mkdirSync (path.join (dir, 'ts', 'src', 'base'), { 'recursive': true });
            fs.writeFileSync (path.join (dir, 'ts', 'src', 'base', 'Exchange.ts'), head (clean));
            const file = path.join (dir, 'ts', 'src', 'x.ts');
            fs.writeFileSync (file, 'import Exchange, { Client } from \'./base/Exchange.js\';\ntype Dict = { [key: string]: any };\nexport default class x extends Exchange {\n' + body + '}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (file).content;
        } finally {
            fs.rmSync (dir, { 'recursive': true, 'force': true });
        }
    };
    const loop = (inner: string): string => '    f (client: Client, doc: any) {\n        const holder = this.keep (doc);\n        const hashes = this.safeList (holder, \'hashes\', []);\n        const out = [];\n'
        + '        for (let i = 0; i < hashes.length; i++) {\n' + inner + '        }\n        return out;\n    }\n';
    const LOCAL = '            const hash = hashes[i];\n            client.reject (doc, hash);\n            if (hash in client.subscriptions) {\n                delete client.subscriptions[hash];\n            }\n';
    test ('a const element local read only by client.reject and the subscription table is bare', () => {
        const out = print (loop (LOCAL));
        expect (out).toContain ('= hashes[i]');
        expect (out).not.toContain ('DerefScalar(hashes[i])');
    });
    test ('an element handed to the base cleanUnsubscription hash slot is bare', () => {
        const out = print (loop ('            this.cleanUnsubscription (client, \'s\', hashes[i]);\n'));
        expect (out).toContain (', hashes[i])');
        expect (out).not.toContain ('DerefScalar(hashes[i])');
    });
    test ('negative: an element local also pushed keeps DerefScalar', () => {
        const out = print (loop (LOCAL + '            out.push (hash);\n'));
        expect (out).toContain ('DerefScalar(hashes[i])');
    });
    test ('negative: an element local handed to another client method keeps DerefScalar', () => {
        const out = print (loop (LOCAL + '            client.send (hash);\n'));
        expect (out).toContain ('DerefScalar(hashes[i])');
    });
    test ('negative: an element local used as the reject payload keeps DerefScalar', () => {
        const out = print (loop ('            const hash = hashes[i];\n            client.reject (hash, \'h\');\n'));
        expect (out).toContain ('DerefScalar(hashes[i])');
    });
    test ('negative: a base method outside the table keeps DerefScalar', () => {
        const out = print (loop ('            this.other (client, \'s\', hashes[i]);\n'));
        expect (out).toContain ('DerefScalar(hashes[i])');
    });
    test ('negative: a cleanUnsubscription body that stores the hash keeps DerefScalar', () => {
        const out = print (loop ('            this.cleanUnsubscription (client, \'s\', hashes[i]);\n'), CLEAN + '        client.subscriptions[\'last\'] = unsubHash;\n');
        expect (out).toContain ('DerefScalar(hashes[i])');
    });
    test ('negative: a list written in the function keeps DerefScalar', () => {
        const out = print (loop (LOCAL + '            hashes.push (\'x\');\n'));
        expect (out).not.toContain ('any = hashes[i]\n');
    });
});
