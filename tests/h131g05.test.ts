import fs from 'fs';
import path from 'path';
import { Transpiler, installCcxtGoLocalTypes } from '../src/transpiler';

describe ('h131g05: Go JsonParse elimination (this.ParseJson, exchange.ParseJson, encoding/json)', () => {
    const tmp = path.join (__dirname, 'files', 'tmp-h131g05-' + (process.env.JEST_WORKER_ID || '0'));
    afterAll (() => fs.rmSync (tmp, { recursive: true, force: true }));

    test ('positive: JSON.parse inside class methods emits this.ParseJson (plain, map unbox, list unbox, try/catch)', () => {
        const srcDir = path.join (tmp, 'venue', 'ts', 'src');
        fs.mkdirSync (srcDir, { recursive: true });
        const file = path.join (srcDir, 'demo.ts');
        fs.writeFileSync (file, [
            'type Dict = { [key: string]: any };',
            'type List = Array<any>;',
            'class Exchange {',
            '    safeString (o: any, k: any, d: any = undefined): any { return o[k]; }',
            '    parseJson (s: any): any { return s; }',
            '}',
            'export class Demo extends Exchange {',
            '    parseAll (raw: string, feeDetail: any, depositStr: string): any {',
            '        const parsedFeeDetail = JSON.parse (feeDetail);',
            '        const feeValues = Object.values (parsedFeeDetail);',
            '        const info: List = JSON.parse (depositStr);',
            '        const infoLen = info.length;',
            '        let res: any = raw;',
            '        try {',
            '            res = JSON.parse (raw);',
            '        } catch (e) {',
            '            res = raw;',
            '        }',
            '        return [ feeValues, infoLen, this.safeString (info, 0, ""), res ];',
            '    }',
            '}',
        ].join ('\n') + '\n');
        const t = new Transpiler ({ go: { useTypeScriptChecker: true } });
        installCcxtGoLocalTypes (t.goTranspiler);
        const out = t.transpileGoByPath (file).content;
        expect (out).not.toContain ('JsonParse(');
        expect (out).toContain ('var parsedFeeDetail, _ = this.ParseJson(feeDetail).(map[string]any)');
        expect (out).toContain ('var info, _ = this.ParseJson(depositStr).([]any)');
        expect (out).toContain ('res = this.ParseJson(raw)');
    });

    test ('positive: JSON.parse outside a class emits ParseJSON instead of JsonParse', () => {
        const t = new Transpiler ({ go: { useTypeScriptChecker: true } });
        const out = t.transpileGo ('function decode (s: string): any { return JSON.parse (s); }').content;
        expect (out).not.toContain ('JsonParse(');
        expect (out).toContain ('ParseJSON(s)');
    });

    test ('positive: jsonParse in test harness uses encoding/json or exchange.ParseJson', () => {
        const src = [
            'class testMainClass {',
            '    initOfflineExchange (id: string): any { return {}; }',
            '    urlencodedToDict (url: any): any {',
            '        const result: any = {};',
            '        const parts = url.split ("&");',
            '        for (let i = 0; i < parts.length; i++) {',
            '            const part = parts[i];',
            '            const keyValue = part.split ("=");',
            '            const keysLength = keyValue.length;',
            '            if (keysLength !== 2) { continue; }',
            '            const key = keyValue[0];',
            '            let value = keyValue[1];',
            '            if ((value !== undefined) && ((value.startsWith ("[")) || (value.startsWith ("{")))) {',
            '                value = jsonParse (value);',
            '            }',
            '            result[key] = value;',
            '        }',
            '        return result;',
            '    }',
            '    compareOutputs (exchange: any, a: any, b: any): any {',
            '        if (typeof a === "string") { a = jsonParse (a); }',
            '        const roundtrip = jsonParse (jsonStringify (b));',
            '        return [ a, roundtrip ];',
            '    }',
            '    async testBroker (): Promise<any> {',
            '        const exchange = this.initOfflineExchange ("bit2me");',
            '        let request: any = {};',
            '        try {',
            '            await exchange.loadMarkets ();',
            '        } catch (e) {',
            '            request = jsonParse (exchange.last_request_body);',
            '        }',
            '        return request;',
            '    }',
            '}',
        ].join ('\n') + '\n';
        const t = new Transpiler ({ go: { useTypeScriptChecker: true } });
        installCcxtGoLocalTypes (t.goTranspiler);
        const out = t.transpileGo (src).content;
        expect (out).not.toContain ('JsonParse(');
        expect (out).toContain ('import "encoding/json"');
        expect (out).toContain ('value = nil\n');
        expect (out).toContain ('_ = json.Unmarshal([]byte(keyValue[1]), &value)');
        expect (out).toContain ('var roundtrip any\n');
        // H141-G05 eliminates JsonStringify in favor of direct json.Marshal bytes
        expect (out).toContain ('roundtripBytes, _ := json.Marshal(b)');
        expect (out).toContain ('_ = json.Unmarshal(roundtripBytes, &roundtrip)');
        expect (out).not.toContain ('JsonStringify(');
        expect (out).toContain ('a = exchange.ParseJson(a)');
        expect (out).toContain ('request = exchange.ParseJson(exchange.Last_request_body)');
    });

    test ('negative: jsonParse keeps fallback when local is written elsewhere, json is shadowed, or no exchange binding exists', () => {
        const src = [
            'class Helper {',
            '    rebound (parts: string): any {',
            '        const keyValue = parts.split ("=");',
            '        if (keyValue.length !== 2) { return undefined; }',
            '        let value = keyValue[1];',
            '        value = "override";',
            '        value = jsonParse (value);',
            '        return value;',
            '    }',
            '    shadowed (x: any): any {',
            '        const json = "busy";',
            '        const out = jsonParse (jsonStringify (x));',
            '        return [ json, out ];',
            '    }',
            '}',
        ].join ('\n') + '\n';
        const t = new Transpiler ({ go: { useTypeScriptChecker: true } });
        installCcxtGoLocalTypes (t.goTranspiler);
        const out = t.transpileGo (src).content;
        expect (out).not.toContain ('json.Unmarshal');
        expect (out).not.toContain ('exchange.ParseJson');
        expect (out).toContain ('value = JsonParse(value)');
        expect (out).toContain ('var out any = JsonParse(JsonStringify(x))');
    });
});
