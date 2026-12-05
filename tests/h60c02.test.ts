import { Transpiler } from '../src/transpiler';
import { describe, test, expect } from '@jest/globals';

const config = { 'verbose': false, 'csharp': { 'parser': { 'NUM_LINES_END_FILE': 0, 'ELEMENT_ACCESS_WRAPPER_OPEN': 'getValue(', 'ELEMENT_ACCESS_WRAPPER_CLOSE': ')' } } };
const head =
    "class ex {\n" +
    "    safeValue (o: any, k: any, d: any = undefined): any { return d; }\n" +
    "    resolve (x: any) { }\n";

function cs (body: string): string {
    const t = new Transpiler (config);
    return t.transpileCSharp (head + body + "}\n").content;
}

describe ('h60c02 length reads under an Array.isArray test', () => {
    test ('a local tested as a list is measured through the bound list', () => {
        const out = cs (
            "    walk (query: any, key: string) {\n" +
            "        const value = query[key];\n" +
            "        if (Array.isArray (value)) {\n" +
            "            for (let j = 0; j < value.length; j++) {\n" +
            "                this.resolve (value[j]);\n" +
            "            }\n" +
            "        }\n" +
            "    }\n");
        expect (out).toMatch (/value\.GetType\(\)\.IsGenericType/);
        expect (out).toMatch (/&& value is System\.Collections\.IList hxLen\d+\)/);
        expect (out).toMatch (/j < hxLen\d+\.Count/);
        expect (out).not.toContain ('getArrayLength(value)');
    });
    test ('a parameter tested in an else-if arm', () => {
        const out = cs (
            "    sortKeys (value: any) {\n" +
            "        if (typeof value === 'string') {\n" +
            "            return 0;\n" +
            "        } else if (Array.isArray (value)) {\n" +
            "            const n = value.length;\n" +
            "            return n;\n" +
            "        }\n" +
            "        return 1;\n" +
            "    }\n");
        expect (out).toMatch (/int n = hxLen\d+\.Count;/);
        expect (out).not.toContain ('getArrayLength(value)');
    });
    test ('an exiting negated test binds the list for the statements after it', () => {
        const out = cs (
            "    tiers (info: any) {\n" +
            "        if (!Array.isArray (info)) {\n" +
            "            return 0;\n" +
            "        }\n" +
            "        for (let i = 0; i < info.length; i++) {\n" +
            "            this.resolve (i);\n" +
            "        }\n" +
            "        return 1;\n" +
            "    }\n");
        expect (out).toMatch (/if \(!\(\(.*&& info is System\.Collections\.IList hxLen\d+\)\)/);
        expect (out).toMatch (/hxLen\d+\.Count/);
        expect (out).not.toContain ('getArrayLength(info)');
    });
    test ('a name rebound inside the guarded branch keeps the helper', () => {
        const out = cs (
            "    walk (query: any) {\n" +
            "        let value = query['k'];\n" +
            "        if (Array.isArray (value)) {\n" +
            "            value = this.safeValue (query, 'j');\n" +
            "            this.resolve (value.length);\n" +
            "        }\n" +
            "    }\n");
        expect (out).not.toMatch (/hxLen/);
        expect (out).toContain ('getArrayLength(value)');
    });
    test ('a read outside the guarded branch, in a closure, or after a non-exiting negated test keeps the helper', () => {
        const outside = cs (
            "    walk (query: any) {\n" +
            "        const value = query['k'];\n" +
            "        if (Array.isArray (value)) {\n" +
            "            this.resolve (1);\n" +
            "        }\n" +
            "        this.resolve (value.length);\n" +
            "    }\n");
        expect (outside).not.toMatch (/hxLen/);
        expect (outside).toContain ('getArrayLength(value)');
        const fallsThrough = cs (
            "    walk (info: any) {\n" +
            "        if (!Array.isArray (info)) {\n" +
            "            this.resolve (1);\n" +
            "        }\n" +
            "        this.resolve (info.length);\n" +
            "    }\n");
        expect (fallsThrough).not.toMatch (/hxLen/);
        expect (fallsThrough).toContain ('getArrayLength(info)');
        const other = cs (
            "    walk (info: any, rows: any) {\n" +
            "        if (Array.isArray (info)) {\n" +
            "            this.resolve (rows.length);\n" +
            "        }\n" +
            "    }\n");
        expect (other).not.toMatch (/hxLen/);
        expect (other).toContain ('getArrayLength(rows)');
    });
    test ('a test with no length read prints unchanged', () => {
        const out = cs (
            "    walk (info: any) {\n" +
            "        if (Array.isArray (info)) {\n" +
            "            this.resolve (info);\n" +
            "        }\n" +
            "    }\n");
        expect (out).not.toMatch (/hxLen/);
    });
});

describe ('h60c02 leaves the safeValue-local shape to the bound-list rule', () => {
    test ('a literal-key safeValue local keeps the helper', () => {
        const out = cs (
            "    walk (payload: any) {\n" +
            "        const data = this.safeValue (payload, 'data');\n" +
            "        if (Array.isArray (data)) {\n" +
            "            this.resolve (data.length);\n" +
            "        }\n" +
            "    }\n");
        expect (out).not.toMatch (/hxLen/);
        expect (out).toContain ('getArrayLength(data)');
    });
});

describe ('h60c02 flag tests and trailing rebinds', () => {
    test ('a const flag holding the test binds the list at the if', () => {
        const out = cs (
            "    parse (trade: any) {\n" +
            "        const tradeIsList = Array.isArray (trade);\n" +
            "        if (tradeIsList) {\n" +
            "            const n = trade.length;\n" +
            "            return n;\n" +
            "        }\n" +
            "        return 0;\n" +
            "    }\n");
        expect (out).toMatch (/if \(\(tradeIsList && trade is System\.Collections\.IList hxLen\d+\)\)/);
        expect (out).toMatch (/int n = hxLen\d+\.Count;/);
        expect (out).not.toContain ('getArrayLength(trade)');
    });
    test ('a flag whose tested name is rebound, or a let flag, keeps the helper', () => {
        const rebound = cs (
            "    parse (trade: any) {\n" +
            "        const tradeIsList = Array.isArray (trade);\n" +
            "        trade = this.safeValue (trade, 'k');\n" +
            "        if (tradeIsList) {\n" +
            "            this.resolve (trade.length);\n" +
            "        }\n" +
            "    }\n");
        expect (rebound).not.toMatch (/hxLen/);
        expect (rebound).toContain ('getArrayLength(trade)');
        const letFlag = cs (
            "    parse (trade: any) {\n" +
            "        let tradeIsList = Array.isArray (trade);\n" +
            "        tradeIsList = true;\n" +
            "        if (tradeIsList) {\n" +
            "            this.resolve (trade.length);\n" +
            "        }\n" +
            "    }\n");
        expect (letFlag).not.toMatch (/hxLen/);
        expect (letFlag).toContain ('getArrayLength(trade)');
    });
    test ('a rebind after the last read keeps the binding; a rebind before a read does not', () => {
        const after = cs (
            "    walk (query: any) {\n" +
            "        let value = query['k'];\n" +
            "        if (Array.isArray (value)) {\n" +
            "            for (let j = 0; j < value.length; j++) {\n" +
            "                this.resolve (j);\n" +
            "            }\n" +
            "            value = 'done';\n" +
            "        }\n" +
            "        return value;\n" +
            "    }\n");
        expect (after).toMatch (/hxLen\d+\.Count/);
        expect (after).not.toContain ('getArrayLength(value)');
        const inLoop = cs (
            "    walk (query: any) {\n" +
            "        let value = query['k'];\n" +
            "        if (Array.isArray (value)) {\n" +
            "            for (let j = 0; j < value.length; j++) {\n" +
            "                value = query['j'];\n" +
            "            }\n" +
            "        }\n" +
            "    }\n");
        expect (inLoop).not.toMatch (/hxLen/);
        expect (inLoop).toContain ('getArrayLength(value)');
    });
});
