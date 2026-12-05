import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

// a venue `Str` parameter fed by string locals and by slot 0 of a base string pair prints `*string`
describe ('h61g11: string pair slots and pro handle helpers type a venue Str parameter', () => {
    const HEAD = 'type Dict = { [key: string]: any };\ntype Str = string | undefined;\nclass Exchange {\n'
        + '    handleOptionStringAndParams (params: Dict, m: string, k: string, d: Str = undefined): [Str, Dict] { return [ d, params ]; }\n'
        + '    safeString (d: any, k: any, v: Str = undefined): Str { return v; }\n'
        + '    safeValue (d: any, k: any, v: any = undefined): any { return v; }\n'
        + '    note (h: any): any { return h; }\n}\nexport default Exchange;\n';
    const print = (body: string, pro = false): string => {
        const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h61g11-'));
        try {
            fs.mkdirSync (path.join (dir, 'ts', 'src', 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (dir, 'ts', 'src', 'pro'), { 'recursive': true });
            fs.writeFileSync (path.join (dir, 'ts', 'src', 'base', 'Exchange.ts'), HEAD);
            const file = pro ? path.join (dir, 'ts', 'src', 'pro', 'x.ts') : path.join (dir, 'ts', 'src', 'x.ts');
            const base = pro ? '../base/Exchange.js' : './base/Exchange.js';
            fs.writeFileSync (file, 'import Exchange from \'' + base + '\';\ntype Dict = { [key: string]: any };\ntype Str = string | undefined;\nexport default class x extends Exchange {\n' + body + '}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (file).content;
        } finally {
            fs.rmSync (dir, { 'recursive': true, 'force': true });
        }
    };
    const CALLEE = '    send (channel: Str) {\n        if (channel === \'a.b\') {\n            return 1;\n        }\n        return 2;\n    }\n';
    const plain = '    one (kind: string) {\n        const channel = kind + \'.b\';\n        return this.send (channel);\n    }\n';
    const slot = (decl: string, arg: string) => '    two (kind: string, params: Dict = {}) {\n        const channel = kind + \'.c\';\n'
        + '        ' + decl + ' [ picked, rest ] = this.handleOptionStringAndParams (params, \'two\', \'channel\', channel);\n'
        + '        return this.send (' + arg + ');\n    }\n';
    test ('string callers plus a const pair slot 0 make the parameter *string', () => {
        const out = print (CALLEE + plain + slot ('const', 'picked'));
        expect (out).toContain ('Send(channel *string)');
        expect (out).toContain ('channel != nil && *channel == "a.b"');
        expect (out).toContain ('this.Send(&channel)');
        expect (out).toContain ('this.Send(picked)');
        expect (out).not.toContain ('IsEqual(');
    });
    test ('slot 1 of the pair (the params map) keeps the box', () => {
        const out = print (CALLEE + plain + slot ('const', 'rest'));
        expect (out).toContain ('Send(channel any)');
    });
    test ('a rebindable pair slot keeps the box', () => {
        const out = print (CALLEE + plain + slot ('let', 'picked'));
        expect (out).toContain ('Send(channel any)');
    });
    test ('a caller passing an untyped value keeps the box', () => {
        const out = print (CALLEE + plain + slot ('const', 'picked') + '    three (o: any) {\n        const raw = this.note (o);\n        return this.send (raw);\n    }\n');
        expect (out).toContain ('Send(channel any)');
    });
    const HANDLER = '    handleDrop (client: any, id: Str) {\n        if (id === \'all\') {\n            return 1;\n        }\n        return 2;\n    }\n';
    test ('a pro handle helper whose callers all pass a *string local is typed', () => {
        const out = print (HANDLER + '    handleAck (client: any, message: Dict) {\n        const id = this.safeString (message, \'id\');\n        return this.handleDrop (client, id);\n    }\n', true);
        expect (out).toContain ('id *string)');
        expect (out).toContain ('id != nil && *id == "all"');
    });
    test ('a pro handle method with no direct caller stays a frame handler', () => {
        const out = print (HANDLER, true);
        expect (out).toContain ('id any)');
    });
    test ('a pro handle helper fed an untyped value keeps the box', () => {
        const out = print (HANDLER + '    handleAck (client: any, message: Dict) {\n        const id = this.safeValue (message, \'id\');\n        return this.handleDrop (client, id);\n    }\n', true);
        expect (out).toContain ('id any)');
    });
    test ('a pro handle helper fed a string literal keeps the box', () => {
        const out = print (HANDLER + '    handleAck (client: any, message: Dict) {\n        return this.handleDrop (client, \'all\');\n    }\n', true);
        expect (out).toContain ('id any)');
    });
});
