import { Transpiler } from '../src/transpiler';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

// list lengths of a list-defaulted option read and of a paginator page read natively
const base = 'export interface Dict { [key: string]: any }\nexport type Int = number | undefined;\nexport type Str = string | undefined;\n' +
    'export default class Exchange {\n    options: Dict = {};\n' +
    '    safeString (o: any, k: any, d: any = undefined): string { return o; }\n' +
    '    safeDict (o: any, k: any, d: any = undefined): Dict { return o; }\n' +
    '    arrayConcat (a: any[], b: any[]): any[] { return a; }\n' +
    '    hold (x: any): any { return x; }\n' +
    '    handleOption (methodName: string, optionName: string, defaultValue: any = undefined) { return defaultValue; }\n' +
    '    async pageMoved (method: string, symbol: Str = undefined): Promise<any[]> {\n        let result: any[] = [];\n        for (let i = 0; i < 3; i++) {\n' +
    '            const response = await this[method] (symbol);\n            const responseLength: number = response.length;\n            if (responseLength === 0) {\n                break;\n            }\n' +
    '            result = this.arrayConcat (result, response);\n        }\n        return result;\n    }\n' +
    '    async pageRead (method: string, symbol: Str = undefined): Promise<any[]> {\n        let result: any[] = [];\n        for (let i = 0; i < 3; i++) {\n' +
    '            const response = await this[method] (symbol);\n            const responseLength: number = response.length;\n' +
    '            result = this.arrayConcat (result, response);\n            const last = this.safeDict (response, responseLength - 1);\n            this.hold (last);\n        }\n        return result;\n    }\n' +
    '    async pageNotConcat (method: string, symbol: Str = undefined): Promise<any> {\n' +
    '        const response = await this[method] (symbol);\n        const responseLength: number = response.length;\n        this.hold (responseLength);\n        return response;\n    }\n' +
    '    async pageLet (method: string, symbol: Str = undefined): Promise<any[]> {\n        let result: any[] = [];\n' +
    '        let response = await this[method] (symbol);\n        const responseLength: number = response.length;\n        this.hold (responseLength);\n        response = this.hold (response);\n' +
    '        result = this.arrayConcat (result, response);\n        return result;\n    }\n}\n';
const venue = "import Exchange from './base/Exchange.js';\nimport type { Dict, Int } from './base/Exchange.js';\n" +
    'export default class venue extends Exchange {\n' +
    "    optionList (id: string) {\n        const quotes = this.handleOption ('fetchMarkets', 'quotes', []);\n" +
    "        for (let i = 0; i < quotes.length; i++) {\n            const quote = this.safeString (quotes, i, '');\n            this.hold (quote);\n        }\n    }\n" +
    "    optionNoDefault (id: string) {\n        const quotes = this.handleOption ('fetchMarkets', 'quotes');\n" +
    "        for (let i = 0; i < quotes.length; i++) {\n            const quote = this.safeString (quotes, i, '');\n            this.hold (quote);\n        }\n    }\n" +
    "    optionDictDefault (id: string) {\n        const quotes = this.handleOption ('fetchMarkets', 'quotes', {});\n" +
    "        for (let i = 0; i < quotes.length; i++) {\n            const quote = this.safeString (quotes, i, '');\n            this.hold (quote);\n        }\n    }\n" +
    "    optionEscapes (id: string) {\n        const quotes = this.handleOption ('fetchMarkets', 'quotes', []);\n" +
    "        for (let i = 0; i < quotes.length; i++) {\n            quotes[i] = this.hold (quotes[i]);\n        }\n        return quotes;\n    }\n}\n";

describe ('rust native length of option lists and paginator pages', () => {
    let out = '';
    let baseOut = '';
    let root = '';
    const method = (text: string, name: string) => { const at = text.indexOf ('fn ' + name + '('); const next = text.indexOf ('\n    pub ', at + 1); return text.slice (at, next < 0 ? undefined : next); };
    beforeAll (() => {
        root = fs.mkdtempSync (path.join (os.tmpdir (), 'h63r01-'));
        fs.mkdirSync (path.join (root, 'ts', 'src', 'base'), { recursive: true });
        fs.writeFileSync (path.join (root, 'ts', 'src', 'base', 'Exchange.ts'), base);
        fs.writeFileSync (path.join (root, 'ts', 'src', 'venue.ts'), venue);
        const transpiler = new Transpiler ({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } } as any);
        out = transpiler.transpileRustByPath (path.join (root, 'ts', 'src', 'venue.ts')).content;
        baseOut = transpiler.transpileRustByPath (path.join (root, 'ts', 'src', 'base', 'Exchange.ts')).content;
    });
    afterAll (() => fs.rmSync (root, { recursive: true, force: true }));
    test ('positive: a list-defaulted option read is a Vec and its length is native', () => {
        const text = method (out, 'optionList');
        expect (text).toContain ('quotes: Vec<Value> = ');
        expect (text).toContain ('quotes.len() as i64');
        expect (text).not.toContain ('get_array_length');
    });
    test ('positive: a page moved into arrayConcat is a Vec', () => {
        const text = method (baseOut, 'pageMoved');
        expect (text).toContain ('response: Vec<Value> = ');
        expect (text).toContain ('response.len() as i64');
        expect (text).not.toContain ('get_array_length');
        expect (text).not.toContain ('response.clone()');
        expect (text).toContain ('Value::from(response)');
    });
    test ('positive: a page read after the hand-off is cloned into it', () => {
        const text = method (baseOut, 'pageRead');
        expect (text).toContain ('response: Vec<Value> = ');
        expect (text).toContain ('response.len() as i64');
        expect (text).toContain ('Value::from(response.clone())');
        expect (text).not.toContain ('get_array_length');
    });
    test ('negative: an option read without a list default keeps the box', () => {
        expect (method (out, 'optionNoDefault')).toContain ('quotes: Value = ');
        expect (method (out, 'optionDictDefault')).toContain ('quotes: Value = ');
    });
    test ('negative: a written and returned option list keeps the box', () => {
        expect (method (out, 'optionEscapes')).toContain ('quotes: Value = ');
    });
    test ('negative: a dynamic result not handed to arrayConcat keeps the box', () => {
        const text = method (baseOut, 'pageNotConcat');
        expect (text).toContain ('response: Value = ');
        expect (text).toContain ('get_array_length(&response)');
    });
    test ('negative: a reassigned dynamic result keeps the box', () => {
        expect (method (baseOut, 'pageLet')).toContain ('response: Value = ');
    });
});
