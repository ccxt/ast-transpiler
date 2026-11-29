import { Transpiler } from '../src/transpiler';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const config = { 'verbose': false, 'csharp': { 'parser': { 'NUM_LINES_END_FILE': 0, 'ELEMENT_ACCESS_WRAPPER_OPEN': 'getValue(', 'ELEMENT_ACCESS_WRAPPER_CLOSE': ')' } } };
const head =
    "class ex {\n" +
    "    safeValue (o: any, k: any, d: any = undefined): any { return d; }\n" +
    "    safeString (o: any, k: any, d: any = undefined): any { return d; }\n" +
    "    use (x: any): any { return x; }\n";

function cs (body: string): string {
    const t = new Transpiler (config);
    // the ccxt build types loop counters `int`; the in-memory program has no such resolver
    (t.csharpTranspiler as any).csharpExpressionTypeResolver = (node) => ((node?.text === 'i') || (node?.text === 'j')) ? 'int' : undefined;
    return t.transpileCSharp (head + body + "}\n").content;
}

describe ('h60c01 element reads inside an Array.isArray branch', () => {
    test ('a counted loop over the tested value reads the bound list', () => {
        const out = cs (
            "    f (query: any, key: string) {\n" +
            "        const value = this.safeValue (query, key);\n" +
            "        if (Array.isArray (value)) {\n" +
            "            for (let j = 0; j < value.length; j++) {\n" +
            "                this.use (value[j]);\n" +
            "            }\n" +
            "        }\n" +
            "    }\n");
        expect (out).toMatch (/\(value is System\.Collections\.IList hxList\d+ && \(\(value is IList<object>\) \|\| \(value\.GetType\(\)\.IsGenericType/);
        expect (out).toMatch (/j < hxList\d+\.Count/);
        expect (out).toMatch (/this\.use\(hxList\d+\[j\]\)/);
        expect (out).not.toContain ('getValue(value, j)');
        expect (out).not.toContain ('getArrayLength(value)');
    });
    test ('an else-if test on an untyped parameter binds too', () => {
        const out = cs (
            "    g (value: any) {\n" +
            "        if (typeof value === 'string') {\n" +
            "            return value;\n" +
            "        } else if (Array.isArray (value)) {\n" +
            "            for (let i = 0; i < value.length; i++) {\n" +
            "                this.use (value[i]);\n" +
            "            }\n" +
            "        }\n" +
            "        return undefined;\n" +
            "    }\n");
        expect (out).toMatch (/this\.use\(hxList\d+\[i\]\)/);
    });
    test ('a read whose loop does not prove the range keeps the past-the-end null answer', () => {
        const out = cs (
            "    f (query: any, key: string) {\n" +
            "        const value = this.safeValue (query, key);\n" +
            "        if (Array.isArray (value)) {\n" +
            "            for (let j = 0; j < value.length; j++) {\n" +
            "                const item = value[j];\n" +
            "                this.use (this.safeString (value, j));\n" +
            "                this.use (item);\n" +
            "            }\n" +
            "            this.use (value[0]);\n" +
            "        }\n" +
            "    }\n");
        expect (out).toMatch (/item = \(j < hxList\d+\.Count \? hxList\d+\[j\] : null\)/);
        expect (out).toMatch (/this\.use\(\(0 < hxList\d+\.Count \? hxList\d+\[0\] : null\)\)/);
    });
    test ('a value written inside the branch keeps the helper', () => {
        const out = cs (
            "    f (query: any, key: string) {\n" +
            "        let value = this.safeValue (query, key);\n" +
            "        if (Array.isArray (value)) {\n" +
            "            value = this.use (value);\n" +
            "            for (let j = 0; j < value.length; j++) {\n" +
            "                this.use (value[j]);\n" +
            "            }\n" +
            "        }\n" +
            "    }\n");
        expect (out).not.toMatch (/hxList/);
        expect (out).toContain ('getValue(value, j)');
    });
    test ('a string key, a non-counter index, a closure read or a negated test keep the helper', () => {
        const out = cs (
            "    f (query: any, key: string, n: any) {\n" +
            "        const value = this.safeValue (query, key);\n" +
            "        if (Array.isArray (value)) {\n" +
            "            this.use (value['a']);\n" +
            "            this.use (value[n]);\n" +
            "            this.use (() => value[0]);\n" +
            "        }\n" +
            "        if (!Array.isArray (value)) {\n" +
            "            this.use (value[0]);\n" +
            "        }\n" +
            "    }\n");
        expect (out).not.toMatch (/hxList/);
        expect (out).toContain ('getValue(value, "a")');
        expect (out).toContain ('getValue(value, n)');
        expect (out).toContain ('getValue(value, 0)');
    });
    test ('reads after the branch and element writes keep their form', () => {
        const out = cs (
            "    f (query: any, key: string) {\n" +
            "        const value = this.safeValue (query, key);\n" +
            "        if (Array.isArray (value)) {\n" +
            "            for (let i = 0; i < value.length; i++) {\n" +
            "                this.use (value[i]);\n" +
            "                value[i] = 1;\n" +
            "            }\n" +
            "        }\n" +
            "        this.use (value[0]);\n" +
            "    }\n");
        expect (out).toMatch (/this\.use\(\(i < hxList\d+\.Count \? hxList\d+\[i\] : null\)\)/);
        expect (out).toContain ('this.use(getValue(value, 0))');
        expect (out).not.toMatch (/hxList\d+\[i\] = 1/);
    });
    test ('a final rebinding of the value after every read keeps the bound reads', () => {
        const out = cs (
            "    f (query: any, key: string) {\n" +
            "        let value = this.safeValue (query, key);\n" +
            "        if (Array.isArray (value)) {\n" +
            "            for (let j = 0; j < value.length; j++) {\n" +
            "                this.use (value[j]);\n" +
            "            }\n" +
            "            value = 'done';\n" +
            "            this.use (key);\n" +
            "        }\n" +
            "        this.use (value);\n" +
            "    }\n");
        expect (out).toMatch (/this\.use\(hxList\d+\[j\]\)/);
        expect (out).toContain ('value = "done";');
    });
    test ('a rebinding followed by another read, or inside a nested block, keeps the helper', () => {
        const after = cs (
            "    f (query: any, key: string) {\n" +
            "        let value = this.safeValue (query, key);\n" +
            "        if (Array.isArray (value)) {\n" +
            "            this.use (value[0]);\n" +
            "            value = this.use (key);\n" +
            "            this.use (value[0]);\n" +
            "        }\n" +
            "    }\n");
        expect (after).not.toMatch (/hxList/);
        const nested = cs (
            "    f (query: any, key: string) {\n" +
            "        let value = this.safeValue (query, key);\n" +
            "        if (Array.isArray (value)) {\n" +
            "            for (let j = 0; j < 3; j++) {\n" +
            "                this.use (value[0]);\n" +
            "                value = this.use (key);\n" +
            "            }\n" +
            "        }\n" +
            "    }\n");
        expect (nested).not.toMatch (/hxList/);
    });
});

describe ('h60c01 a const alias of a typed entry view passed as a dictionary argument', () => {
    const emit = (body: string): string => {
        const dir = fs.mkdtempSync (path.join (os.tmpdir (), 'h60c01-'));
        const file = path.join (dir, 'ts', 'src', 'venue.ts');
        fs.mkdirSync (path.dirname (file), { 'recursive': true });
        fs.mkdirSync (path.join (dir, 'cs', 'ccxt', 'base'), { 'recursive': true });
        fs.writeFileSync (file, 'class Exchange {\n    exceptions: any;\n    t (broad, s, m) { }\n' + body + '}\n');
        fs.writeFileSync (path.join (dir, 'cs', 'ccxt', 'base', 'Exchange.Options.cs'), [
            'public partial class BaseExchange',
            '{',
            '    public IDictionary<string, object> exceptions { get; set; } = new dict();',
            '    public IDictionary<string, object> exceptionsWs',
            '    {',
            '        get { var d = this.exceptions; return (d != null && d.ContainsKey("ws")) ? d["ws"] as IDictionary<string, object> : null; }',
            '    }',
            '    public IDictionary<string, object> exceptionsWsBroad',
            '    {',
            '        get { var d = this.exceptionsWs; return (d != null && d.ContainsKey("broad")) ? d["broad"] as IDictionary<string, object> : null; }',
            '    }',
            '}',
        ].join ('\n'));
        const typed = { 'verbose': false, 'csharp': { 'callSiteArgTypes': { 't': { '0': 'IDictionary<string, object>' } }, 'parser': config['csharp']['parser'] } };
        return new Transpiler (typed as any).transpileCSharpByPath (file).content;
    };
    test ('the alias passes the view', () => {
        const out = emit ('    f (s) { const broad = this.exceptions["ws"]["broad"]; this.t (broad, s, s); }\n');
        expect (out).toContain ('this.t(this.exceptionsWsBroad, s, s);');
    });
    test ('a let alias, or an entry with no declared view, is not rewritten to a view', () => {
        const out = emit ('    f (s) { let broad = this.exceptions["ws"]["broad"]; this.t (broad, s, s); const other = this.exceptions["ws"]["exact"]; this.t (other, s, s); }\n');
        expect (out).not.toContain ('this.t(this.exceptionsWsBroad');
        expect (out).not.toContain ('this.t(this.exceptionsWsExact');
    });
});
