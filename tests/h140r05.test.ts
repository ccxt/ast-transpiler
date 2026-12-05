import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';

describe ('rust: H140-R05 native serde_json::from_str and typed Promise.all', () => {
    const transpileFiles = (files: Record<string, string>, targetRel: string): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h140r05-'));
        try {
            const root = path.join (tmp, 'ts', 'src');
            for (const [ rel, content ] of Object.entries (files)) {
                const full = path.join (root, rel);
                fs.mkdirSync (path.dirname (full), { recursive: true });
                fs.writeFileSync (full, content);
            }
            const t = new Transpiler ({ verbose: false, rust: {} });
            return t.transpileRustByPath (path.join (root, targetRel)).content;
        } finally {
            fs.rmSync (tmp, { recursive: true, force: true });
        }
    };

    const baseExchangeSrc =
        'export interface Dict { [key: string]: any }\n' +
        'export type Str = string | undefined;\n' +
        'export default class Exchange {\n' +
        '    privateKey: any = undefined;\n' +
        '    hold (x: any): any { return x; }\n' +
        '    safeString (o: any, k: any, d: Str = undefined): Str { return undefined; }\n' +
        '    safeValue (o: any, k: any, d: any = undefined): any { return o[k]; }\n' +
        '    isDictionary (v: any): boolean { return true; }\n' +
        '    extendedStarknetSign (msgHash: any, pri: any): string { return ""; }\n' +
        '    arrayConcat (a: any, b: any): any[] { return []; }\n' +
        '    async fetchA (params: Dict = {}): Promise<any> { return {}; }\n' +
        '    async fetchListA (params: Dict = {}): Promise<any[]> { return []; }\n' +
        '    async signIn (params: Dict = {}): Promise<any> { return {}; }\n' +
        '    // METHODS BELOW THIS LINE ARE TRANSPILED FROM TYPESCRIPT\n' +
        '    safeDict (dictionaryOrList: any, key: any, defaultValue: Dict = undefined): Dict | undefined {\n' +
        '        const value = this.safeValue (dictionaryOrList, key, defaultValue);\n' +
        '        if (value === undefined) { return defaultValue; }\n' +
        '        if (this.isDictionary (value)) { return value; }\n' +
        '        return defaultValue;\n' +
        '    }\n' +
        '}\n';

    test ('positive: JSON.parse over Option<String>, String, extendedStarknetSign, and narrowed string Value', () => {
        const venue =
            "import Exchange from './base/Exchange.js';\n" +
            "import type { Dict } from './base/Exchange.js';\n" +
            'export default class venue extends Exchange {\n' +
            '    parseOptStr (o: Dict) {\n' +
            "        const raw = this.safeString (o, 'msg');\n" +
            '        if (raw !== undefined) {\n' +
            '            return JSON.parse (raw);\n' +
            '        }\n' +
            '        return undefined;\n' +
            '    }\n' +
            '    parseDefaultStr (o: Dict) {\n' +
            "        const raw = this.safeString (o, 'info', '[]');\n" +
            '        return JSON.parse (raw);\n' +
            '    }\n' +
            '    parseSign (h: any) {\n' +
            '        return JSON.parse (this.extendedStarknetSign (h, this.privateKey));\n' +
            '    }\n' +
            '    parseNarrowed (flag: any, params: Dict = {}) {\n' +
            '        let response: any = this.hold (params);\n' +
            "        if ((flag !== true) && (typeof response === 'string')) {\n" +
            '            response = JSON.parse (response);\n' +
            '        }\n' +
            '        return response;\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({
            'base/Exchange.ts': baseExchangeSrc,
            'venue.ts': venue,
        }, 'venue.ts');
        expect (out).not.toContain ('json_parse(');
        expect (out).toContain ('crate::serde_json::from_str::<crate::serde_json::Value>(raw.as_deref().unwrap_or("")).map(Value::from).unwrap_or(Value::Null)');
        expect (out).toContain ('crate::serde_json::from_str::<crate::serde_json::Value>(&raw).map(Value::from).unwrap_or(Value::Null)');
        expect (out).toContain ('crate::serde_json::from_str::<crate::serde_json::Value>(&self.extendedStarknetSign(');
        expect (out).toContain ('crate::serde_json::from_str::<crate::serde_json::Value>(response.as_str().unwrap_or("")).map(Value::from).unwrap_or(Value::Null)');
    });

    test ('negative: JSON.parse on untyped any keeps json_parse fallback', () => {
        const venue =
            "import Exchange from './base/Exchange.js';\n" +
            'export default class venue extends Exchange {\n' +
            '    parseAny (raw: any) {\n' +
            '        return JSON.parse (raw);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({
            'base/Exchange.ts': baseExchangeSrc,
            'venue.ts': venue,
        }, 'venue.ts');
        expect (out).toContain ('json_parse(&raw)');
    });

    test ('positive: Promise.all over Vec<Value>, List, array literal, dict_rows, and statement drops', () => {
        const venue =
            "import Exchange from './base/Exchange.js';\n" +
            "import type { Dict } from './base/Exchange.js';\n" +
            'export default class venue extends Exchange {\n' +
            '    async allVec (params: Dict = {}) {\n' +
            '        const promises: any[] = [];\n' +
            '        promises.push (this.fetchA (params));\n' +
            '        const results = await Promise.all (promises);\n' +
            '        return results[0];\n' +
            '    }\n' +
            '    async allDictRows (params: Dict = {}) {\n' +
            '        const promises: Promise<any>[] = [ this.fetchA (params) ];\n' +
            '        promises.push (this.fetchA (params));\n' +
            '        const results = await Promise.all (promises);\n' +
            '        const a = this.safeDict (results, 0, {});\n' +
            '        const b = this.safeDict (results, 1, {});\n' +
            '        return [ this.hold (a), this.hold (b) ];\n' +
            '    }\n' +
            '    async allList (params: Dict = {}) {\n' +
            '        const ps = [ this.fetchA (params), this.fetchA (params) ];\n' +
            '        const r = await Promise.all (ps);\n' +
            '        return r;\n' +
            '    }\n' +
            '    async allStmt (params: Dict = {}) {\n' +
            '        await Promise.all ([ this.fetchA (params), this.signIn (params) ]);\n' +
            '    }\n' +
            '    async allNestedLists (params: Dict = {}) {\n' +
            '        const promisesUnresolved = [ this.fetchListA (params), this.fetchListA (params) ];\n' +
            '        const promises = await Promise.all (promisesUnresolved);\n' +
            '        const a = promises[0];\n' +
            '        const b = promises[1];\n' +
            '        return this.arrayConcat (a, b);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({
            'base/Exchange.ts': baseExchangeSrc,
            'venue.ts': venue,
        }, 'venue.ts');
        expect (out).not.toContain ('promise_all(');
        expect (out).toContain ('let mut results: Vec<Value> = promises;');
        expect (out).toContain ('let results: Vec<crate::value::Dict> = crate::value::dict_rows(std::sync::Arc::new(promises));');
        expect (out).toContain ('let mut r: Value = Value::Arr(ps);');
        expect (out).toContain ('drop((self.fetchA(');
        expect (out).not.toContain ('dict_rows(promisesUnresolved)');
        expect (out).toContain ('promisesUnresolved.to_vec()');
    });

    test ('positive: test-tier array literal promises local lowers without promise_all', () => {
        const testSrc =
            'export default class Runner {\n' +
            '    async stepA (): Promise<any> { return true; }\n' +
            '    async stepB (): Promise<any> { return true; }\n' +
            '    async run () {\n' +
            '        const promises = [ this.stepA (), this.stepB () ];\n' +
            '        await Promise.all (promises);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({
            'test/runner.ts': testSrc,
        }, 'test/runner.ts');
        expect (out).not.toContain ('promise_all(');
        expect (out).toContain ('let mut promises: Vec<Value> = vec![');
        expect (out).toContain ('drop(promises);');
    });

    test ('negative: Promise.all on untyped any parameter keeps promise_all fallback', () => {
        const venue =
            "import Exchange from './base/Exchange.js';\n" +
            'export default class venue extends Exchange {\n' +
            '    async allAny (promises: any) {\n' +
            '        const results = await Promise.all (promises);\n' +
            '        const a = this.safeDict (results, 0, {});\n' +
            '        return this.hold (a);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({
            'base/Exchange.ts': baseExchangeSrc,
            'venue.ts': venue,
        }, 'venue.ts');
        expect (out).toContain ('promise_all(&promises)');
    });
});
