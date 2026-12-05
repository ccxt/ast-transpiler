import { Transpiler } from '../src/transpiler';
import * as os from 'os';
import * as fs from 'fs';
import * as path from 'path';

// a venue method declared `string[]` whose return is `safeList (x, 'k', d)` with `d` a const local built from list
// literals returns the typed list: the member when it is a list, else `d` (never Null, never a wrong kind)
const base = "export interface Dict { [key: string]: any }\nexport type List = any[];\nexport default class Exchange {\n    options: Dict = {};\n    safeDict (o: any, k: any, d: Dict = undefined): Dict { return o; }\n    safeList (o: any, k: any, d: List = undefined): List { return o; }\n    hold (x: any): any { return x; }\n    safeBool (o: any, k: any, d: any = undefined): any { return o; }\n}\n";
const venue = "import venueApi from './abstract/venue.js';\nimport type { Dict } from './base/Exchange.js';\nexport default class venue extends venueApi {\n    getSettle (type: string): string[] {\n        const options = this.safeDict (this.options, type, {});\n        const d = (type === 'swap') ? [ 'usdt' ] : [ 'btc' ];\n        return this.safeList (options, 'settlementCurrencies', d);\n    }\n    getOne (type: string): string[] {\n        const options = this.safeDict (this.options, type, {});\n        const one = [ 'btc' ];\n        return this.safeList (options, 'one', one);\n    }\n    getParam (type: string, d: string[]): string[] {\n        const options = this.safeDict (this.options, type, {});\n        return this.safeList (options, 'param', d);\n    }\n    getHeld (type: string): string[] {\n        const options = this.safeDict (this.options, type, {});\n        const held: string[] = this.hold (type);\n        return this.safeList (options, 'held', held);\n    }\n    getLet (type: string): string[] {\n        const options = this.safeDict (this.options, type, {});\n        let d = [ 'btc' ];\n        if (type === 'swap') {\n            d = this.hold (type);\n        }\n        return this.safeList (options, 'let', d);\n    }\n    getMaybe (type: string): string[] {\n        const options = this.safeDict (this.options, type, {});\n        return this.safeList (options, 'maybe');\n    }\n}\n";
const api = "import Exchange from '../base/Exchange.js';\nimport type { Dict } from '../base/Exchange.js';\nexport default abstract class venueApi extends Exchange {\n    publicGetRows (params = {}): Promise<Dict> { return this.hold (params); }\n}\n";
const root = fs.mkdtempSync (path.join (os.tmpdir (), 'astfx-rs-h99r02-'));
for (const [rel, text] of Object.entries ({ 'ts/src/base/Exchange.ts': base, 'ts/src/abstract/venue.ts': api, 'ts/src/venue.ts': venue })) {
    fs.mkdirSync (path.dirname (path.join (root, rel)), { recursive: true });
    fs.writeFileSync (path.join (root, rel), text);
}
afterAll (() => fs.rmSync (root, { recursive: true, force: true }));

jest.mock ('module', () => ({ __esModule: true, default: jest.fn () }));

let out = '';
beforeAll (() => {
    const transpiler = new Transpiler ({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
    out = transpiler.transpileRustByPath (path.join (root, 'ts/src/venue.ts')).content;
});

describe ('rust venue list return through a list-defaulted reader', () => {
    test ('a ternary of list literals as the default: List return, typed reader', () => {
        expect (out).toMatch (/fn getSettle\([^\n]*\) -> crate::value::List \{/);
        expect (out).toMatch (/return self\.safe_list_k_or\(&options, "settlementCurrencies", &d\);/);
    });
    test ('a list literal as the default: List return, typed reader', () => {
        expect (out).toMatch (/fn getOne\([^\n]*\) -> crate::value::List \{/);
        expect (out).toMatch (/return self\.safe_list_k_or\(&options, "one", &one\);/);
    });
    test ('negative: a parameter default (may be Null) stays Value', () => {
        expect (out).toMatch (/fn getParam\([^\n]*\) -> Value \{/);
    });
    test ('negative: a default held from an untyped producer (wrong kind possible) stays Value', () => {
        expect (out).toMatch (/fn getHeld\([^\n]*\) -> Value \{/);
    });
    test ('negative: a reassigned default (mutation) stays Value', () => {
        expect (out).toMatch (/fn getLet\([^\n]*\) -> Value \{/);
    });
    test ('negative: no default (a missing key answers undefined) stays Value', () => {
        expect (out).toMatch (/fn getMaybe\([^\n]*\) -> Value \{/);
        expect (out).not.toMatch (/"(?:param|held|let|maybe)", \w+\);/);
    });
});
