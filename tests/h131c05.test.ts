import { Transpiler } from '../src/transpiler';

const config = { 'verbose': false, 'csharp': { 'parser': { 'NUM_LINES_END_FILE': 0 } } };

describe ('h131c05 C# native JsonHelper.Deserialize lowering', () => {
    test ('this.parseJson on a declared string/string? local lowers to JsonHelper.Deserialize without cast', () => {
        const ts =
            'class ex {\n' +
            '    parseJson (x: any): any { return x; }\n' +
            '    f () {\n' +
            '        const s = "{}";\n' +
            '        const parsed = this.parseJson (s);\n' +
            '        return parsed;\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        (t.csharpTranspiler as any).csharpExpressionTypeResolver = (node) => (node?.text === 's') ? 'string?' : undefined;
        const out = t.transpileCSharp (ts).content;
        expect (out).toContain ('JsonHelper.Deserialize(s)');
        expect (out).not.toContain ('this.parseJson(');
        expect (out).not.toContain ('(string)s');
    });

    test ('this.parseJson on a tuple-destructured string slot lowers to JsonHelper.Deserialize', () => {
        const ts =
            'class ex {\n' +
            '    parseJson (x: any): any { return x; }\n' +
            '    signTx (): any[] { return []; }\n' +
            '    f () {\n' +
            '        const [ txType, txInfo ] = this.signTx ();\n' +
            '        const parsed = this.parseJson (txInfo);\n' +
            '        return parsed;\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        (t.csharpTranspiler as any).csharpDestructuringTempType = () => '(byte, string)';
        (t.csharpTranspiler as any).csharpDestructuringTempNeedsCast = () => false;
        const out = t.transpileCSharp (ts).content;
        expect (out).toContain ('string txInfo = txTypetxInfoVariable.Item2;');
        expect (out).toContain ('JsonHelper.Deserialize(txInfo)');
        expect (out).not.toContain ('this.parseJson(');
    });

    test ('this.parseJson on trim() and native string Substring slice() lowers without cast', () => {
        const ts =
            'class ex {\n' +
            '    parseJson (x: any): any { return x; }\n' +
            '    f (content: any) {\n' +
            '        const msg = "abc{}";\n' +
            '        const a = this.parseJson (content.trim ());\n' +
            '        const b = this.parseJson (msg.slice (3));\n' +
            '        return [ a, b ];\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        (t.csharpTranspiler as any).csharpExpressionTypeResolver = (node) => (node?.text === 'msg') ? 'string?' : undefined;
        const out = t.transpileCSharp (ts).content;
        expect (out).toContain ('JsonHelper.Deserialize(((string)content).Trim())');
        expect (out).toContain ('JsonHelper.Deserialize(((msg == null) ? null : ((string)msg).Substring(');
        expect (out).not.toContain ('this.parseJson(');
    });

    test ('JSON.parse inside typeof x === string guard binds pattern variable', () => {
        const ts =
            'class ex {\n' +
            '    f (response: any, uta: any) {\n' +
            '        if ((uta !== true) && (typeof response === "string")) {\n' +
            '            response = JSON.parse (response);\n' +
            '        }\n' +
            '        if (typeof response === "string") {\n' +
            '            response = JSON.parse (response);\n' +
            '        }\n' +
            '        return response;\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        const out = t.transpileCSharp (ts).content;
        expect (out).toMatch (/response is string hxStr\d+/);
        expect (out).toMatch (/response = JsonHelper\.Deserialize\(hxStr\d+\);/);
        expect (out).not.toContain ('parseJson(');
    });

    test ('typeof x === string guard with fixStringifiedJsonMembers + parseJson binds pattern variable', () => {
        const ts =
            'class ex {\n' +
            '    fixStringifiedJsonMembers (x: any): any { return x; }\n' +
            '    parseJson (x: any): any { return x; }\n' +
            '    f (response: any) {\n' +
            '        if (typeof response === "string") {\n' +
            '            response = this.fixStringifiedJsonMembers (response);\n' +
            '            const parsedResponse = this.parseJson (response);\n' +
            '            response = parsedResponse;\n' +
            '        }\n' +
            '        return response;\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        const out = t.transpileCSharp (ts).content;
        expect (out).toMatch (/if \(\(response is string hxStr\d+\)\)/);
        expect (out).toMatch (/hxStr\d+ = this\.fixStringifiedJsonMembers\(hxStr\d+\);/);
        expect (out).toMatch (/object parsedResponse = JsonHelper\.Deserialize\(hxStr\d+\);/);
        expect (out).toContain ('response = parsedResponse;');
        expect (out).not.toContain ('this.parseJson(');
    });

    test ('negative: untyped object argument or fallback slice keeps parseJson', () => {
        const ts =
            'class ex {\n' +
            '    parseJson (x: any): any { return x; }\n' +
            '    f (raw: any, objMsg: any) {\n' +
            '        const a = this.parseJson (raw);\n' +
            '        const b = JSON.parse (raw);\n' +
            '        const c = this.parseJson (raw.slice (1));\n' +
            '        const d = this.parseJson (objMsg.slice (1));\n' +
            '        return [ a, b, c, d ];\n' +
            '    }\n' +
            '}\n';
        const t = new Transpiler (config);
        (t.csharpTranspiler as any).csharpExpressionTypeResolver = (node) => (node?.text === 'objMsg') ? 'string?' : undefined;
        const out = t.transpileCSharp (ts).content;
        expect (out).toContain ('this.parseJson(raw)');
        expect (out).toContain ('parseJson(raw)');
        expect (out).toContain ('this.parseJson(slice(raw, 1, null))');
        expect (out).toContain ('this.parseJson(slice(objMsg, 1, null))');
        expect (out).not.toContain ('JsonHelper.Deserialize');
    });
});
