import fs from 'fs';
import path from 'path';
import { Transpiler, installCcxtGoLocalTypes } from '../src/transpiler';

describe ('go *string ternary join stored into a map element behind its throw guard', () => {
    const root = path.join (__dirname, 'files', 'tmp-h98g07', 'ts', 'src');
    const BASE =
        'export class Exchange {\n' +
        '    apiKey: string = undefined;\n' +
        '    options: any = {};\n' +
        '    safeString (a, b, c?): string | undefined { return c; }\n' +
        '    isEmptyString (a): boolean { return true; }\n' +
        '    use (a): any { return a; }\n' +
        '}\n';
    const VENUE = (body: string) =>
        "import { Exchange } from '../base/Exchange';\n" +
        'type Dict = { [key: string]: any };\n' +
        'export class ex extends Exchange {\n' +
        '    sign (path: string): Dict {\n' +
        '        const headers: Dict = {};\n' +
        '        const direct = !this.isEmptyString (this.apiKey);\n' + body +
        '        return headers;\n' +
        '    }\n' +
        '}\n';
    const print = (body: string): string => {
        fs.mkdirSync (path.join (root, 'base'), { recursive: true });
        fs.mkdirSync (path.join (root, 'prediction'), { recursive: true });
        fs.writeFileSync (path.join (root, 'base', 'Exchange.ts'), BASE);
        fs.writeFileSync (path.join (root, 'prediction', 'ex.ts'), VENUE (body));
        const t = new Transpiler ({ verbose: false, go: {} });
        installCcxtGoLocalTypes (t.goTranspiler);
        return t.transpileGoByPath (path.join (root, 'prediction', 'ex.ts')).content;
    };
    afterAll (() => fs.rmSync (path.join (__dirname, 'files', 'tmp-h98g07'), { recursive: true, force: true }));

    const JOIN = "        const apiKey = (direct) ? this.apiKey : this.safeString (this.options, 'apiKey');\n";
    const GUARD = "        if (apiKey === undefined) {\n            throw new Error ('apiKey is required');\n        }\n";
    const STORE = "        headers['apikey'] = apiKey;\n";

    test ('a guarded store types the join *string and tests nil natively', () => {
        const out = print (JOIN + GUARD + STORE);
        expect (out).toContain ('var apiKey *string');
        expect (out).toContain ('apiKeyValue := this.ApiKey');
        expect (out).toContain ('if apiKey == nil {');
        expect (out).toContain ('headers["apikey"] = apiKey');
        expect (out).not.toContain ('IsEqual(apiKey, nil)');
    });
    test ('a store with no guard keeps the box', () => {
        const out = print (JOIN + STORE);
        expect (out).not.toContain ('var apiKey *string');
    });
    test ('a store ahead of the guard keeps the box', () => {
        const out = print (JOIN + STORE + GUARD);
        expect (out).not.toContain ('var apiKey *string');
        expect (out).toContain ('IsEqual(apiKey, nil)');
    });
    test ('a guard that does not throw keeps the box', () => {
        const out = print (JOIN + "        if (apiKey === undefined) {\n            headers['none'] = true;\n        }\n" + STORE);
        expect (out).not.toContain ('var apiKey *string');
        expect (out).toContain ('IsEqual(apiKey, nil)');
    });
    test ('a join handed to a call keeps the box', () => {
        const out = print (JOIN + GUARD + STORE + '        this.use (apiKey);\n');
        expect (out).not.toContain ('var apiKey *string');
        expect (out).toContain ('IsEqual(apiKey, nil)');
    });
    test ('a rebound join keeps the box', () => {
        const out = print (JOIN.replace ('const apiKey', 'let apiKey') + "        apiKey = this.safeString (this.options, 'other');\n" + GUARD + STORE);
        expect (out).not.toContain ('apiKeyValue := this.ApiKey');
        expect (out).toContain ('IsEqual(apiKey, nil)');
    });
});
