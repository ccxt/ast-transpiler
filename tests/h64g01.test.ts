import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';

const base = 'export default class Exchange {\n    parseToInt (x: any): number { return x; }\n    json (x: any): string { return x; }\n    safeString (o: any, k: any, d: any = undefined): string { return o[k] ?? d; }\n}\n';
const venue = (head: string, tail: string, type = 'string') => 'import Exchange from \'./base/Exchange.js\';\n'
    + 'export default class venue extends Exchange {\n'
    + '    paramsToString (object: any, level: number): ' + type + ' {\n'
    + '        const depth = this.parseToInt (level);\n'
    + '        let returnString: string = \'\';\n'
    + head
    + '        const keys = Object.keys (object);\n'
    + '        for (let i = 0; i < keys.length; i++) {\n'
    + '            const key = this.safeString (keys, i, \'\');\n'
    + '            returnString += key;\n'
    + '            const value = object[key];\n'
    + '            if (Array.isArray (value)) {\n'
    + '                for (let j = 0; j < value.length; j++) {\n'
    + '                    const itemString: string = this.safeString (value, j, \'\');\n'
    + '                    if (itemString !== \'\') {\n'
    + '                        returnString += itemString;\n'
    + '                    } else {\n'
    + '                        returnString += this.paramsToString (value[j], depth + 1);\n'
    + '                    }\n'
    + '                }\n'
    + '            }\n'
    + '        }\n'
    + tail
    + '    }\n}\n';
const print = (source: string): string => {
    const root = fs.mkdtempSync (path.join (process.env.TMPDIR ?? os.tmpdir (), 'h64g01-'));
    fs.mkdirSync (path.join (root, 'ts/src/base'), { 'recursive': true });
    fs.writeFileSync (path.join (root, 'ts/src/base/Exchange.ts'), base);
    fs.writeFileSync (path.join (root, 'ts/src/venue.ts'), source);
    const t = new Transpiler ({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
    try {
        return t.transpileRustByPath (path.join (root, 'ts/src/venue.ts')).content;
    } finally {
        fs.rmSync (root, { 'recursive': true, 'force': true });
    }
};
const HEAD = '        if (typeof object === \'string\') {\n            return returnString;\n        }\n'
    + '        if (depth >= 3) {\n            returnString += this.json (object);\n            return returnString;\n        }\n';

describe ('h64g01 rust table-typed String method whose every return is its own string local', () => {
    test ('the recursive call appends its String without an Option box', () => {
        const out = print (venue (HEAD, '        return returnString;\n'));
        expect (out).toMatch (/pub fn paramsToString\(&self, [^)]*\) -> String \{/);
        expect (out).toMatch (/returnString\.push_str\(&self\.paramsToString\([^\n]*\)\);/);
        expect (out).not.toMatch (/self\.paramsToString\([^\n]*\.map\(Value::from\)\.unwrap_or\(Value::Null\)/);
    });
    test ('a head that returns a boxed value keeps the String signature and the bare append', () => {
        const out = print (venue ('        if (depth >= 3) {\n            return object.toString ();\n        }\n', '        return returnString;\n'));
        expect (out).toMatch (/pub fn paramsToString\(&self, [^)]*\) -> String \{/);
        expect (out).not.toMatch (/self\.paramsToString\([^\n]*\.map\(Value::from\)\.unwrap_or\(Value::Null\)/);
    });
    test ('a Str-declared method is outside the table and is not printed -> String', () => {
        const out = print (venue (HEAD, '        return returnString;\n', 'Str').replace ('export default class venue', 'type Str = string | undefined;\nexport default class venue'));
        expect (out).not.toMatch (/pub fn paramsToString\(&self, [^)]*\) -> String \{/);
    });
    test ('a method that can answer undefined is not printed -> String', () => {
        const out = print (venue (HEAD, '        return undefined;\n', 'any'));
        expect (out).not.toMatch (/pub fn paramsToString\(&self, [^)]*\) -> String \{/);
    });
});
