import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';
import { rustDispatch } from '../src/rustTranspiler';

describe ('rust: native strvec dispatch and arraySlice Vec<String> handoff', () => {
    const transpileFiles = (files: Record<string, string>, targetRel: string): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h105r02-'));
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

    const baseWithSlice =
        'export type Dict = { [key: string]: any };\n' +
        'export type Int = number | undefined;\n' +
        'export default class Exchange {\n' +
        '    arraySlice (array: any, first: any, second: Int = undefined) {\n' +
        '        if (second === undefined) { return array.slice (first); }\n' +
        '        return array.slice (first, second);\n' +
        '    }\n' +
        '    hold (x: any): any { return x; }\n' +
        '}\n';

    test ('positive: rustDispatch.arg and wsArg lower strvec natively without to_str_vec or cloned', () => {
        const expected = 'args.get(0).and_then(crate::Value::as_array).into_iter().flatten().map(crate::Value::to_string).collect()';
        expect (rustDispatch.arg ('strvec', 0)).toBe (expected);
        expect (rustDispatch.wsArg ('strvec', 0)).toBe (expected);
        expect (rustDispatch.arg ('strvec', 2)).toBe ('args.get(2).and_then(crate::Value::as_array).into_iter().flatten().map(crate::Value::to_string).collect()');
        expect (rustDispatch.arg ('strvec', 0)).not.toContain ('.to_str_vec()');
        expect (rustDispatch.arg ('strvec', 0)).not.toContain ('.cloned()');
    });

    test ('positive: base arraySlice local passed to a Vec<String> slot stays crate::value::List and maps natively', () => {
        const venue =
            "import Exchange from '../base/Exchange.js';\n" +
            "import type { Dict } from '../base/Exchange.js';\n" +
            'export default class venue extends Exchange {\n' +
            '    async fetchBestOdds (marketHashes: string[], params: Dict = {}) {\n' +
            '        const request: Dict = { "marketHashes": marketHashes.join (",") };\n' +
            '        return request;\n' +
            '    }\n' +
            '    async fetchAll (hashesOrder: string[], params: Dict = {}) {\n' +
            '        const chunk = this.arraySlice (hashesOrder, 0, 100);\n' +
            '        return await this.fetchBestOdds (chunk, params);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({
            'base/Exchange.ts': baseWithSlice,
            'prediction/venue.ts': venue,
        }, 'prediction/venue.ts');
        expect (out).toContain ('pub fn fetchBestOdds(&self, marketHashes: Vec<String>');
        expect (out).toContain ('let mut chunk: crate::value::List = self.arraySlice(');
        expect (out).toContain ('self.fetchBestOdds(chunk.iter().map(Value::to_string).collect(),');
        expect (out).not.toContain ('.to_str_vec()');
        expect (out).not.toContain ('let mut chunk: Value');
    });

    test ('negative: reassigned or non-slice local does not become a lent List for Vec<String>', () => {
        const venue =
            "import Exchange from '../base/Exchange.js';\n" +
            "import type { Dict } from '../base/Exchange.js';\n" +
            'export default class venue extends Exchange {\n' +
            '    async fetchBestOdds (marketHashes: string[], params: Dict = {}) {\n' +
            '        const request: Dict = { "marketHashes": marketHashes.join (",") };\n' +
            '        return request;\n' +
            '    }\n' +
            '    async fetchReassigned (hashesOrder: string[], params: Dict = {}) {\n' +
            '        let chunk = this.arraySlice (hashesOrder, 0, 100);\n' +
            '        chunk = this.hold (chunk);\n' +
            '        return await this.fetchBestOdds (chunk, params);\n' +
            '    }\n' +
            '    async fetchBoxed (hashesOrder: string[], params: Dict = {}) {\n' +
            '        const raw = this.hold (hashesOrder);\n' +
            '        return await this.fetchBestOdds (raw, params);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({
            'base/Exchange.ts': baseWithSlice,
            'prediction/venue.ts': venue,
        }, 'prediction/venue.ts');
        expect (out).toContain ('let mut chunk: Value = self.arraySlice(');
        expect (out).toContain ('let mut raw: Value = self.hold(');
        expect (out).not.toContain ('chunk.iter().map(');
        expect (out).not.toContain ('raw.iter().map(');
    });

    test ('negative: slice local escaping to an unknown function stays boxed', () => {
        const venue =
            "import Exchange from '../base/Exchange.js';\n" +
            "import type { Dict } from '../base/Exchange.js';\n" +
            'export default class venue extends Exchange {\n' +
            '    async fetchBestOdds (marketHashes: string[], params: Dict = {}) {\n' +
            '        const request: Dict = { "marketHashes": marketHashes.join (",") };\n' +
            '        return request;\n' +
            '    }\n' +
            '    async fetchEscaped (hashesOrder: string[], other: any, params: Dict = {}) {\n' +
            '        const chunk = this.arraySlice (hashesOrder, 0, 100);\n' +
            '        other.capture (chunk);\n' +
            '        return await this.fetchBestOdds (chunk, params);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({
            'base/Exchange.ts': baseWithSlice,
            'prediction/venue.ts': venue,
        }, 'prediction/venue.ts');
        expect (out).toContain ('let mut chunk: Value = self.arraySlice(');
        expect (out).not.toContain ('chunk.iter().map(');
    });
});
