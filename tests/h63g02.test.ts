import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('h63g02: Object.keys on a safeDict local rebound to a guarded safeDict map, and on a base-file Dict extend copy', () => {
    const BASE = [
        'export default class BaseExchange {',
        '    safeValue (a, b, c?): any { return undefined; }',
        '    safeDict (a, b, c?): any { return undefined; }',
        '    safeDict2 (a, b, c, d?): any { return undefined; }',
        '    safeString (a, b, c?): string { return \'\'; }',
        '    extend (...args: any[]): any { return args[0]; }',
        '    other (a): any { return a; }',
        '    keysOf (x: any): string[] {',
        '        const copy: Dict = this.extend ({}, x);',
        '        const keys = Object.keys (copy);',
        '        return keys;',
        '    }',
        '}',
        'type Dict = {[key: string]: any};',
        '',
    ].join ('\n');
    const ABSTRACT = 'import _Exchange from \'../base/Exchange.js\';\ninterface Exchange {\n    publicGetA (params?: {}): Promise<any>;\n}\n'
        + 'abstract class Exchange extends _Exchange {}\nexport default Exchange;\n';
    const tree = (pro: string): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h63g02-'));
        const src = path.join (tmp, 'ts', 'src');
        fs.mkdirSync (path.join (src, 'base'), { 'recursive': true });
        fs.mkdirSync (path.join (src, 'abstract'), { 'recursive': true });
        fs.mkdirSync (path.join (src, 'pro'), { 'recursive': true });
        fs.writeFileSync (path.join (src, 'base', 'Exchange.ts'), BASE);
        fs.writeFileSync (path.join (src, 'abstract', 'ex.ts'), ABSTRACT);
        fs.writeFileSync (path.join (src, 'ex.ts'), 'import Exchange from \'./abstract/ex.js\';\ntype Dict = {[key: string]: any};\nexport default class ex extends Exchange {\n}\n');
        fs.writeFileSync (path.join (src, 'pro', 'ex.ts'), 'import exRest from \'../ex.js\';\ntype Dict = {[key: string]: any};\nexport default class ex extends exRest {\n' + pro + '}\n');
        return tmp;
    };
    const go = (pro: string): string => {
        const tmp = tree (pro);
        try {
            const t: any = new Transpiler ({ 'verbose': false, 'go': {} });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (path.join (tmp, 'ts', 'src', 'pro', 'ex.ts')).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    const rust = (): string => {
        const tmp = tree ('');
        try {
            const t: any = new Transpiler ({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
            return t.transpileRustByPath (path.join (tmp, 'ts', 'src', 'base', 'Exchange.ts')).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    const handler = (write: string, snapshot = 'this.safeDict2 (message, \'snapshot\', \'data\')') => '    handleOrderBook (client: any, message: Dict) {\n'
        + '        const snapshot = ' + snapshot + ';\n'
        + '        let data: Dict = this.safeDict (message, \'update\', {});\n'
        + write
        + '        const ids = Object.keys (data);\n'
        + '        for (let i = 0; i < ids.length; i++) {\n            this.other (data[ids[i]]);\n        }\n    }\n';
    const GUARDED = '        if (snapshot !== undefined) {\n            data = snapshot;\n        }\n';
    test ('a guarded rebind to a const safeDict map keeps the map: its keys are ranged natively', () => {
        const out = go (handler (GUARDED));
        if (process.env.H63G02_DUMP) { fs.writeFileSync (path.join (process.env.TMPDIR as string, 'h63g02.go'), out); fs.writeFileSync (path.join (process.env.TMPDIR as string, 'h63g02.rs'), rust ()); }
        expect (out).toContain ('for objectKey := range data {');
        expect (out).not.toContain ('ObjectKeys(');
    });
    test ('an unguarded rebind, a rebind to an unproven value or to a reassigned local keeps the helper', () => {
        expect (go (handler ('        data = snapshot;\n'))).toContain ('ObjectKeys(data)');
        expect (go (handler ('        if (snapshot !== undefined) {\n            data = this.other (snapshot);\n        }\n'))).toContain ('ObjectKeys(data)');
        expect (go (handler (GUARDED, 'this.other (message)'))).toContain ('ObjectKeys(data)');
        expect (go (handler ('        if (client !== undefined) {\n            data = snapshot;\n        }\n'))).toContain ('ObjectKeys(data)');
    });
    test ('rust: a Dict extend copy in a base file lists its own keys', () => {
        const out = rust ();
        expect (out).toContain ('copy: crate::value::Dict = ');
        expect (out).toContain ('copy.keys()');
        expect (out).not.toContain ('object_keys(&copy)');
    });
});
