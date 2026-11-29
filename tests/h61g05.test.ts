import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('h61g05: Array.isArray on merged frames, venue-only parse overrides and handleErrors with a map-only ws caller', () => {
    const base = (extra: string) => [
        'export default class BaseExchange {',
        '    safeValue (a, b, c?): any { return undefined; }',
        '    safeValue2 (a, b, c, d?): any { return undefined; }',
        '    safeDict (a, b, c?): any { return undefined; }',
        '    safeString (a, b, c?): string { return \'\'; }',
        '    extend (a, b?): any { return a; }',
        '    other (a): any { return a; }',
        '    parseBalance (response: Dict): any { return response; }',
        extra,
        '}',
        'type Dict = {[key: string]: any};',
        '',
    ].join ('\n');
    const ABSTRACT = 'import _Exchange from \'../base/Exchange.js\';\ninterface Exchange {\n    publicGetA (params?: {}): Promise<any>;\n}\n'
        + 'abstract class Exchange extends _Exchange {}\nexport default Exchange;\n';
    const print = (body: string, pro = '', baseExtra = '', target = 'ex.ts'): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h61g05-'));
        try {
            const src = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (path.join (src, 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (src, 'abstract'), { 'recursive': true });
            fs.mkdirSync (path.join (src, 'pro'), { 'recursive': true });
            fs.writeFileSync (path.join (src, 'base', 'Exchange.ts'), base (baseExtra));
            fs.writeFileSync (path.join (src, 'abstract', 'ex.ts'), ABSTRACT);
            if (pro !== '') {
                fs.writeFileSync (path.join (src, 'pro', 'ex.ts'), 'import exRest from \'../ex.js\';\ntype Dict = {[key: string]: any};\nexport default class ex extends exRest {\n' + pro + '}\n');
            }
            fs.writeFileSync (path.join (src, 'ex.ts'), 'import Exchange from \'./abstract/ex.js\';\ntype Dict = {[key: string]: any};\nexport default class ex extends Exchange {\n' + body + '}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': {} });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (path.join (src, target)).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    const merged = (source: string) => '    m (line: string, a: any) {\n        const frame: Dict = this.extend ({}, ' + source + ');\n        const data = this.safeValue (frame, \'data\');\n        if (Array.isArray (data)) {\n            return 1;\n        }\n        return 2;\n    }\n';
    test ('a slot of a shallow merge of decoded JSON is decoded', () => {
        const out = print (merged ('JSON.parse (line)'));
        expect (out).toContain ('if _, isArr := data.([]any); isArr {');
        expect (out).not.toContain ('IsArray(');
    });
    test ('a merge of an unproven value keeps the helper', () => {
        expect (print (merged ('a'))).toContain ('IsArray(data)');
        expect (print (merged ('this.other (line)'))).toContain ('IsArray(data)');
    });
    const fetchAndParse = (arg: string) => '    async fetchIt (a: any) {\n        const response = await this.publicGetA (a);\n        return this.parseBalance (' + arg + ');\n    }\n';
    const PARSE = '    override parseBalance (response: Dict): any {\n        const rows = this.safeValue2 (response, \'balance\', \'balances\');\n        if (Array.isArray (rows)) {\n            return 1;\n        }\n        return 2;\n    }\n';
    test ('a parse override the base never calls is proven by its own callers', () => {
        const out = print (PARSE + fetchAndParse ('response'));
        expect (out).toContain ('if _, isArr := rows.([]any); isArr {');
        expect (out).not.toContain ('IsArray(');
    });
    test ('a missing key or a map fails the assertion: the operand stays the reader result', () => {
        const out = print (PARSE.replace ('Array.isArray', '!Array.isArray') + fetchAndParse ('response'));
        expect (out).toContain ('if _, isArr := rows.([]any); !isArr {');
    });
    test ('an unproven caller, a base caller or a derived-file caller keeps the helper', () => {
        expect (print (PARSE + fetchAndParse ('a'))).toContain ('IsArray(rows)');
        expect (print (PARSE + fetchAndParse ('response'), '', '    run (a) { return this.parseBalance (a); }')).toContain ('IsArray(rows)');
        expect (print (PARSE + fetchAndParse ('response'), '    run (a) {\n        return this.parseBalance (a);\n    }\n')).toContain ('IsArray(rows)');
    });
    const ERRORS = '    handleErrors (code: number, reason: string, url: string, method: string, headers: Dict, body: string, response: any, requestHeaders: any, requestBody: any) {\n        if (Array.isArray (response)) {\n            return 1;\n        }\n        return undefined;\n    }\n';
    const wsCaller = (bind: string) => '    handleWsError (client: any, message: Dict) {\n' + bind + '        this.handleErrors (0, \'\', \'\', \'\', {}, \'\', error, {}, \'\');\n    }\n';
    test ('handleErrors stays decoded when the ws caller hands a safeDict local', () => {
        const out = print (ERRORS, wsCaller ('        const error = this.safeDict (message, \'error\', {});\n'));
        expect (out).toContain ('if _, isArr := response.([]any); isArr {');
        expect (out).not.toContain ('IsArray(');
    });
    test ('a ws caller handing any other value, or a rebound local, keeps the helper', () => {
        expect (print (ERRORS, wsCaller ('        const error = this.other (message);\n'))).toContain ('IsArray(response)');
        expect (print (ERRORS, wsCaller ('        let error = this.safeDict (message, \'error\', {});\n        error = this.other (message);\n'))).toContain ('IsArray(response)');
        expect (print (ERRORS, '    handleWsError (client: any, error: Dict) {\n        this.handleErrors (0, \'\', \'\', \'\', {}, \'\', error, {}, \'\');\n    }\n')).toContain ('IsArray(response)');
    });
    const TABLE = (dispatch: string, extra = '') => '    handleRows (client: any, message: any) {\n        if (Array.isArray (message)) {\n            return 1;\n        }\n        return 2;\n    }\n'
        + '    dispatch (client: any, line: string) {\n        const message = JSON.parse (line);\n        const event = this.safeString (message, \'e\');\n        const methods: Dict = {\n            \'rows\': this.handleRows,\n        };\n        const method = this.safeValue (methods, event);\n' + extra + '        if (method !== undefined) {\n            ' + dispatch + '\n        }\n    }\n';
    const table = (pro: string) => print ('', pro, '', path.join ('pro', 'ex.ts'));
    test ('a handler held only in a dispatch table that is called with the decoded frame is decoded', () => {
        const out = table (TABLE ('method.call (this, client, message);'));
        expect (out).toContain ('if _, isArr := message.([]any); isArr {');
        expect (out).not.toContain ('IsArray(');
    });
    test ('a table dispatched with another value, handed away or applied keeps the helper', () => {
        expect (table (TABLE ('method.call (this, client, this.other (message));'))).toContain ('IsArray(message)');
        expect (table (TABLE ('method.call (this, client, message);', '        this.other (methods);\n'))).toContain ('IsArray(message)');
        expect (table (TABLE ('method.apply (this, [ client, message ]);'))).toContain ('IsArray(message)');
        expect (table (TABLE ('method.call (this, client, message);') + '    run (a) {\n        const t = this.handleRows;\n        return t;\n    }\n')).toContain ('IsArray(message)');
    });
});
