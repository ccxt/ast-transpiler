import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('h64g05: Array.isArray on a value read out of a decoded protobuf frame', () => {
    const BASE = [
        'export default class BaseExchange {',
        '    safeValue (a, b, c?): any { return undefined; }',
        '    safeDict (a, b, c?): any { return undefined; }',
        '    safeList (a, b, c?): any { return undefined; }',
        '    other (a, b?): any { return a; }',
        '    decodeProtoMsg (data: any, b?: any): Dict { return {}; }',
        '}',
        'type Dict = {[key: string]: any};',
        '',
    ].join ('\n');
    const ABSTRACT = 'import _Exchange from \'../base/Exchange.js\';\ninterface Exchange {\n    publicGetA (params?: {}): Promise<any>;\n}\n'
        + 'abstract class Exchange extends _Exchange {}\nexport default Exchange;\n';
    const print = (body: string): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h64g05-'));
        try {
            const src = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (path.join (src, 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (src, 'abstract'), { 'recursive': true });
            fs.mkdirSync (path.join (src, 'pro'), { 'recursive': true });
            fs.writeFileSync (path.join (src, 'base', 'Exchange.ts'), BASE);
            fs.writeFileSync (path.join (src, 'abstract', 'ex.ts'), ABSTRACT);
            fs.writeFileSync (path.join (src, 'ex.ts'), 'import Exchange from \'./abstract/ex.js\';\nexport default class ex extends Exchange {\n}\n');
            fs.writeFileSync (path.join (src, 'pro', 'ex.ts'), 'import exRest from \'../ex.js\';\ntype Dict = {[key: string]: any};\nexport default class ex extends exRest {\n' + body + '}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': {} });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (path.join (src, 'pro', 'ex.ts')).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    const frame = (test: string) => '    handleFrame (client: any, message: any) {\n        const rows = this.safeValue (message, \'rows\');\n        if (' + test + ') {\n            return 1;\n        }\n        return 2;\n    }\n';
    const feed = (decode: string, extra = '') => '    handleBinary (client: any, raw: any, a: any) {\n        const decoded = ' + decode + ';\n' + extra + '        return this.handleFrame (client, decoded);\n    }\n';
    const NATIVE = 'if _, isArr := rows.([]any); isArr {';
    const HELPER = 'IsArray(rows)';
    test ('a slot of the decoded protobuf frame takes the comma-ok assertion', () => {
        const out = print (feed ('this.decodeProtoMsg (raw)') + frame ('Array.isArray (rows)'));
        expect (out).toContain (NATIVE);
        expect (out).not.toContain ('IsArray(');
    });
    test ('nil, a missing key and a map slot fail the assertion as the helper does: the negated test keeps the same operand', () => {
        const out = print (feed ('this.decodeProtoMsg (raw)') + frame ('!Array.isArray (rows)'));
        expect (out).toContain ('if _, isArr := rows.([]any); !isArr {');
    });
    test ('another producer, or the decoder called with more than the frame, keeps the helper', () => {
        expect (print (feed ('this.other (raw)') + frame ('Array.isArray (rows)'))).toContain (HELPER);
        expect (print (feed ('this.decodeProtoMsg (raw, a)') + frame ('Array.isArray (rows)'))).toContain (HELPER);
        expect (print (feed ('a') + frame ('Array.isArray (rows)'))).toContain (HELPER);
    });
    test ('a frame written to or rebound after decoding, or a second unproven caller, keeps the helper', () => {
        expect (print (feed ('this.decodeProtoMsg (raw)', '        decoded[\'rows\'] = a;\n') + frame ('Array.isArray (rows)'))).toContain (HELPER);
        expect (print (feed ('this.decodeProtoMsg (raw)').replace ('const decoded', 'let decoded').replace ('        return this', '        decoded = a;\n        return this') + frame ('Array.isArray (rows)'))).toContain (HELPER);
        expect (print (feed ('this.decodeProtoMsg (raw)') + '    again (client: any, a: any) {\n        return this.handleFrame (client, a);\n    }\n' + frame ('Array.isArray (rows)'))).toContain (HELPER);
    });
});
