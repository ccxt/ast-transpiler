import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('H105-G03: Go native SafeDictMap lowering (var-decl & assign)', () => {
    const PRELUDE =
        'export type Dict = { [key: string]: any };\n'
        + 'export type Str = string | undefined;\n'
        + 'export type Int = number | undefined;\n'
        + 'export type int = number;\n'
        + 'export type List = any[];\n'
        + 'export class Ex {\n'
        + '    options: Dict = {};\n'
        + '    balance: Dict = {};\n'
        + '    fees: Dict = {};\n'
        + '    outcomes: any = {};\n'
        + '    account (): Dict { return {}; }\n'
        + '    extend (...args: any[]): Dict { return {}; }\n'
        + '    safeDict (o: any, k: any, d: any = undefined): Dict { return o[k]; }\n'
        + '    safeList (o: any, k: any, d: any = undefined): List { return o[k]; }\n'
        + '    safeString (o: any, k: any, d: any = undefined): Str { return undefined; }\n'
        + '    safeInteger (o: any, k: any, d: any = undefined): Int { return undefined; }\n';

    const run = (members: string, dir = 'ts/src'): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h105g03-'));
        try {
            const file = path.join (tmp, dir, 'ex.ts');
            fs.mkdirSync (path.dirname (file), { recursive: true });
            fs.writeFileSync (file, PRELUDE + members + '}\n');
            const t = new Transpiler ({ verbose: false, go: { parser: { NUM_LINES_END_FILE: 0 } } });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (file).content;
        } finally {
            fs.rmSync (tmp, { recursive: true, force: true });
        }
    };

    test ('positive: var-decl on this.options and this.balance with *string key and empty default', () => {
        const out = run (
            '    f (raw: any): any {\n'
            + '        const code = this.safeString (raw, "code");\n'
            + '        const acct = this.safeDict (this.balance, code, {});\n'
            + '        acct["free"] = 1;\n'
            + '        const opts = this.safeDict (this.options, "ws", {});\n'
            + '        opts["x"] = 2;\n'
            + '        return [ acct, opts ];\n'
            + '    }\n'
        );
        expect (out).not.toContain ('SafeDictMap');
        expect (out).toContain ('if code != nil {');
        expect (out).toContain ('acct, _ = this.Balance[*code].(map[string]any)');
        expect (out).toContain ('opts, _ = this.Options["ws"].(map[string]any)');
        expect (out).toContain ('opts["x"] = 2');
    });

    test ('positive: rebind assign on this.fees and self-narrowing on map local', () => {
        const out = run (
            '    f (raw: any, cond: boolean): any {\n'
            + '        let data = this.safeDict (this.fees, "a", {});\n'
            + '        if (cond) {\n'
            + '            data = this.safeDict (this.fees, "b", {});\n'
            + '        }\n'
            + '        return this.safeString (data, "k");\n'
            + '    }\n'
        );
        expect (out).not.toContain ('SafeDictMap');
        expect (out).toContain ('data, _ = this.Fees["a"].(map[string]any)');
        expect (out).toContain ('data, _ = this.Fees["b"].(map[string]any)');
    });

    test ('positive: []any slice container with literal, int64, and *int64 indices', () => {
        const out = run (
            '    f (raw: any): any {\n'
            + '        const rows: List = this.safeList (raw, "rows", []);\n'
            + '        const idx = this.safeInteger (raw, "idx");\n'
            + '        const first = this.safeDict (rows, 0, {});\n'
            + '        const byPtr = this.safeDict (rows, idx, {});\n'
            + '        const total = rows.length;\n'
            + '        const lastIndex: int = total - 1;\n'
            + '        const last = this.safeDict (rows, lastIndex, {});\n'
            + '        return [ first, byPtr, last ];\n'
            + '    }\n'
        );
        expect (out).not.toContain ('SafeDictMap');
        expect (out).toContain ('if 0 < len(rows) {');
        expect (out).toContain ('if (idx != nil) && (*idx >= 0) && (*idx < int64(len(rows))) {');
        expect (out).toContain ('if (lastIndex >= 0) && (lastIndex < int64(len(rows))) {');
    });

    test ('positive: nested safeDict fallback and numeric literal key on map', () => {
        const out = run (
            '    f (raw: any): any {\n'
            + '        const resp: Dict = this.extend ({}, raw);\n'
            + '        const rows: List = this.safeList (resp, "rows", []);\n'
            + '        const data = this.safeDict (resp, "data", this.safeDict (rows, 0, {}));\n'
            + '        const zero = this.safeDict (resp, 0, {});\n'
            + '        return [ data, zero ];\n'
            + '    }\n'
        );
        expect (out).not.toContain ('SafeDictMap');
        expect (out).toContain ('data, _ = resp["data"].(map[string]any)');
        expect (out).toContain ('if 0 < len(rows) {');
        expect (out).toContain ('zero, _ = resp["0"].(map[string]any)');
    });

    test ('positive: *string key with no default on map local', () => {
        const out = run (
            '    f (raw: any): any {\n'
            + '        const m = this.safeDict (this.options, "m", {});\n'
            + '        const k = this.safeString (raw, "k");\n'
            + '        const d = this.safeDict (m, k);\n'
            + '        if (d !== undefined) {\n'
            + '            d["a"] = 1;\n'
            + '            return this.safeString (d, "x");\n'
            + '        }\n'
            + '        return undefined;\n'
            + '    }\n'
        );
        expect (out).not.toContain ('SafeDictMap');
        expect (out).toContain ('if k != nil {');
        expect (out).toContain ('d, _ = m[*k].(map[string]any)');
    });

    test ('negative: boxed any container, any key, and any field keep helper', () => {
        const out = run (
            '    f (box: any, anyKey: any): any {\n'
            + '        const a = this.safeDict (box, "data", {});\n'
            + '        const b = this.safeDict (this.options, anyKey, {});\n'
            + '        const c = this.safeDict (this.outcomes, "k", {});\n'
            + '        return [ a, b, c ];\n'
            + '    }\n'
        );
        expect (out).not.toContain ('box["data"].(map[string]any)');
        expect (out).toContain ('this.SafeDictMap(this.Options, anyKey, map[string]any{})');
        expect (out).toContain ('c, _ = this.Outcomes["k"].(map[string]any)');
    });

    test ('positive: two-line lowered const map local keeps comma-ok row reads without MapTyped', () => {
        const out = run (
            '    handleLadder (message: Dict): any {\n'
            + '        // ladder comment\n'
            + '        const ladder = this.safeDict (this.options, "ladder", {});\n'
            + '        const rowIds = Object.keys (ladder);\n'
            + '        const out = [];\n'
            + '        for (let i = 0; i < rowIds.length; i++) {\n'
            + '            const row = ladder[rowIds[i]];\n'
            + '            out.push (this.safeString (row, "price"));\n'
            + '        }\n'
            + '        return out;\n'
            + '    }\n'
        );
        expect (out).toContain ('var ladder map[string]any\n');
        expect (out).toContain ('var row, _ = ladder[rowIds[i]].(map[string]any)');
        expect (out).not.toContain ('MapTyped(');
    });
});
