import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

const emit = (files: { [name: string]: string }, entry: string): string => {
    const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h65g04-'));
    const cwd = process.cwd ();
    try {
        for (const name of Object.keys (files)) {
            const file = path.join (dir, 'ts', 'src', name);
            fs.mkdirSync (path.dirname (file), { 'recursive': true });
            fs.writeFileSync (file, files[name]);
        }
        fs.mkdirSync (path.join (dir, 'go', 'v4'), { 'recursive': true });
        process.chdir (dir);
        const t: any = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
        installCcxtGoHooks (t.goTranspiler);
        return t.transpileGoByPath (path.join (dir, 'ts', 'src', entry)).content;
    } finally {
        process.chdir (cwd);
        fs.rmSync (dir, { 'recursive': true, 'force': true });
    }
};

// `dst[k] = src[k]` where src is the result of a venue parser that only ever builds pointer-free entries
describe ('h65g04: copy loop out of a pointer-free balance producer', () => {
    const BASE = 'export type Dict = { [key: string]: any };\nexport type Str = string | undefined;\nexport type Int = number | undefined;\n'
        + 'export interface Balance { free: any; used: any; total: any }\n'
        + 'export interface Balances extends Dict { info: any }\n'
        + 'export default class Exchange {\n    balance: Dict = {};\n'
        + '    safeString (o: any, k: any, d: any = undefined): Str { return o[k]; }\n'
        + '    safeInteger (o: any, k: any, d: any = undefined): Int { return o[k]; }\n'
        + '    safeDict (o: any, k: any, d: any = undefined): Dict { return o[k]; }\n'
        + '    safeList (o: any, k: any, d: any = undefined): any[] { return o[k]; }\n'
        + '    account (): Dict { return {}; }\n'
        + '    other (o: any): any { return o; }\n'
        + '    safeBalance (balance: Dict): Balances { return balance as Balances; }\n}\n';
    const PRODUCER = '        const result: Dict = { \'info\': response };\n        for (let i = 0; i < response.length; i++) {\n'
        + '            const entry = this.safeDict (response, i);\n            const code = this.safeString (entry, \'currency\');\n'
        + '            const account = this.account ();\n            account[\'free\'] = this.safeString (entry, \'available\');\n'
        + '            if (code !== undefined) {\n                result[code] = account;\n            }\n        }\n';
    const print = (producer = PRODUCER, tail = '        return this.safeBalance (result);\n', declaration = 'const parsed'): string => emit ({ 'base/Exchange.ts': BASE,
        'venue.ts': 'import Exchange from \'./base/Exchange.js\';\nimport type { Dict, Balances } from \'./base/Exchange.js\';\n'
            + 'export default class venue extends Exchange {\n    parseBalanceList (response: Dict[]): Balances {\n' + producer + tail + '    }\n}\n',
        'pro/venue.ts': 'import venueRest from \'../venue.js\';\nimport type { Dict } from \'../base/Exchange.js\';\n'
            + 'export default class venue extends venueRest {\n    handleBalance (message: Dict) {\n'
            + '        const data = this.safeList (message, \'data\', []);\n        ' + declaration + ' = this.parseBalanceList (data);\n'
            + '        const parsedKeys = Object.keys (parsed);\n        const balance = this.safeDict (this.balance, \'acc\', {});\n'
            + '        for (let i = 0; i < parsedKeys.length; i++) {\n            const parsedKey = parsedKeys[i];\n'
            + '            balance[parsedKey] = parsed[parsedKey];\n        }\n    }\n}\n' }, 'pro/venue.ts');
    const NATIVE = 'balance[parsedKey] = parsed[parsedKey]';
    const HELPER = 'AddElementToObject(balance, parsedKey, parsed[parsedKey])';
    test ('the copy is the plain map store (fails on the base printer)', () => {
        const out = print ();
        expect (out).toContain (NATIVE);
        expect (out).not.toContain ('AddElementToObject(');
    });
    test ('kept: the producer stores a scalar pointer under a literal key', () => {
        const out = print (PRODUCER + '        result[\'timestamp\'] = this.safeInteger (response, \'ts\');\n');
        expect (out).toContain (HELPER);
    });
    test ('kept: the producer seeds its map with a scalar pointer', () => {
        const out = print (PRODUCER.replace ('{ \'info\': response }', '{ \'info\': response, \'ts\': this.safeInteger (response, \'ts\') }'));
        expect (out).toContain (HELPER);
    });
    test ('kept: the producer does not return the safeBalance of its own map', () => {
        const out = print (PRODUCER, '        return this.other (result);\n');
        expect (out).toContain (HELPER);
    });
    test ('kept: the producer has a second return of another value', () => {
        const out = print (PRODUCER + '        if (response.length === 0) {\n            return this.safeBalance (this.other (result));\n        }\n');
        expect (out).toContain (HELPER);
    });
    test ('kept: the producer map escapes into a call before it is returned', () => {
        const out = print (PRODUCER + '        this.other (result);\n');
        expect (out).toContain (HELPER);
    });
    test ('kept: the source local is rebound', () => {
        const out = print (PRODUCER, '        return this.safeBalance (result);\n', 'let parsed = this.parseBalanceList ([])  as any;\n        parsed');
        expect (out).not.toContain (NATIVE);
    });
});
