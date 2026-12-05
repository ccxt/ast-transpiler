import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
    Transpiler,
    installCcxtGoHooks,
    installCcxtGoLocalTypes,
    installCcxtGoIndexableTypes,
    installCcxtGoParamTypes,
    installCcxtGoDictParams,
} from '../src/transpiler';

describe ('h64g06: Array.isArray on a slot of the row a rest parseTicker override is handed by the base loops', () => {
    const TYPES = 'type Dict = { [key: string]: any };\ntype Client = any;\n';
    const base = (extra: string) => [
        TYPES,
        'export default class BaseExchange {',
        '    safeValue (a, b, c?): any { return undefined; }',
        '    safeDict (a, b, c?): Dict { return undefined; }',
        '    safeList (a, b, c?): any[] { return undefined; }',
        '    safeList2 (a, b, c, d?): any[] { return undefined; }',
        '    parseTicker (ticker: Dict, market: any = undefined): any { return ticker; }',
        '    parseTickers (tickers: any): any {',
        '        if (tickers.length > 0) {',
        '            return this.parseTickersList (tickers);',
        '        }',
        '        return this.parseTickersDict (tickers);',
        '    }',
        '    parseTickersList (tickers: any): any { return this.parseTicker (this.safeDict (tickers, 0, {})); }',
        '    parseTickersDict (tickers: any): any { return this.parseTicker (this.safeDict (tickers, \'a\', {})); }',
        extra,
        '}',
        '',
    ].join ('\n');
    const ABSTRACT = 'import _Exchange from \'../base/Exchange.js\';\ninterface Exchange {\n    publicGetA (params?: {}): Promise<any>;\n}\n'
        + 'abstract class Exchange extends _Exchange {}\nexport default Exchange;\n';
    const print = (body: string, pro = '', baseExtra = ''): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h64g06-'));
        try {
            const src = path.join (tmp, 'ts', 'src');
            fs.mkdirSync (path.join (src, 'base'), { 'recursive': true });
            fs.mkdirSync (path.join (src, 'abstract'), { 'recursive': true });
            fs.mkdirSync (path.join (src, 'pro'), { 'recursive': true });
            fs.writeFileSync (path.join (src, 'base', 'Exchange.ts'), base (baseExtra));
            fs.writeFileSync (path.join (src, 'abstract', 'ex.ts'), ABSTRACT);
            if (pro !== '') {
                fs.writeFileSync (path.join (src, 'pro', 'ex.ts'), 'import exRest from \'../ex.js\';\n' + TYPES + 'export default class ex extends exRest {\n' + pro + '}\n');
            }
            fs.writeFileSync (path.join (src, 'ex.ts'), 'import Exchange from \'./abstract/ex.js\';\n' + TYPES + 'export default class ex extends Exchange {\n' + body + '}\n');
            const t: any = new Transpiler ({ 'verbose': false, 'go': { 'useTypeScriptChecker': true } });
            installCcxtGoLocalTypes (t.goTranspiler);
            installCcxtGoIndexableTypes (t.goTranspiler);
            installCcxtGoParamTypes (t.goTranspiler, {});
            installCcxtGoDictParams (t.goTranspiler);
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (path.join (src, 'ex.ts')).content;
        } finally {
            fs.rmSync (tmp, { 'recursive': true, 'force': true });
        }
    };
    const ROW = '    override parseTicker (ticker: Dict, market: any = undefined): any {\n        if (Array.isArray (ticker[\'bid\'])) {\n            return 1;\n        }\n        return 2;\n    }\n';
    const feed = (call: string, extra = '') => '    run (line: string, a: any) {\n        const response = JSON.parse (line);\n        const tick = this.safeDict (response, \'tick\', {});\n'
        + '        const rows = this.safeList2 (response, \'data\', \'ticks\', []);\n' + extra + '        this.parseTickers (rows);\n        return ' + call + ';\n    }\n';
    const NATIVE = 'if _, isArr := ticker["bid"].([]any); isArr {';
    const HELPER = 'IsArray(ticker["bid"])';
    const HANDLER = '    handleTicker (client: Client, message: Dict) {\n        const tick = this.safeDict (message, \'tick\', {});\n        const ticker = this.parseTicker (tick);\n        return ticker;\n    }\n';
    const dispatch = (arg = 'message') => '    override handleMessage (client: Client, message: Dict) {\n        const methods: Dict = {\n            \'ticker\': this.handleTicker,\n        };\n'
        + '        const method = this.safeValue (methods, \'ticker\');\n        method.call (this, client, ' + arg + ');\n    }\n';
    test ('decoded rows from the venue alone make the slot a decoded value', () => {
        const out = print (feed ('this.parseTicker (tick)') + ROW);
        expect (out).toContain (NATIVE);
        expect (out).not.toContain ('IsArray(');
    });
    test ('nil, a missing key and a scalar slot fail the assertion as the helper does: the negated test keeps the operand', () => {
        expect (print (feed ('this.parseTicker (tick)') + ROW.replace ('Array.isArray', '!Array.isArray'))).toContain ('if _, isArr := ticker["bid"].([]any); !isArr {');
    });
    test ('an unproven row, a row built in place, an unproven list or a row written into keeps the helper', () => {
        expect (print (feed ('this.parseTicker (unproven)', '        const unproven = this.safeDict (a, \'k\', {});\n') + ROW)).toContain (HELPER);
        expect (print (feed ('this.parseTicker (built)', '        const built: Dict = { \'bid\': [ line ] };\n') + ROW)).toContain (HELPER);
        expect (print (feed ('this.parseTickers (a)') + ROW)).toContain (HELPER);
        expect (print (feed ('this.parseTicker (tick)', '        rows.push (a);\n') + ROW)).toContain (HELPER);
        // Writing a []any literal preserves decoded container shape, so native comma-ok stays valid
        expect (print (feed ('this.parseTicker (tick)') + ROW.replace ('        if (', '        ticker[\'bid\'] = [ \'1\' ];\n        if ('))).toContain (NATIVE);
    });
    test ('a method that is no override, one more base caller or another feeder keeps the helper', () => {
        expect (print (feed ('this.parseTicker (tick)') + ROW.replace ('override ', ''))).toContain (HELPER);
        expect (print (feed ('this.parseTicker (tick)') + ROW, '', '    replay (a) { return this.parseTicker (a); }\n')).toContain (HELPER);
        expect (print (feed ('this.parseTicker (tick)') + ROW, '', '    replay (a) { return this.parseTickersList (a); }\n')).toContain (HELPER);
        expect (print (feed ('this.parseTickersList (rows)') + ROW)).toContain (HELPER);
    });
    test ('a derived ws file may pass a dict cut from its table-dispatched frame, and nothing else', () => {
        expect (print (feed ('this.parseTicker (tick)') + ROW, HANDLER + dispatch ())).toContain (NATIVE);
        expect (print (feed ('this.parseTicker (tick)') + ROW, HANDLER.replace ('(tick)', '(message)') + dispatch ())).toContain (HELPER);
        expect (print (feed ('this.parseTicker (tick)') + ROW, HANDLER + dispatch ('{ \'tick\': { \'bid\': [ 1 ] } }'))).toContain (HELPER);
        expect (print (feed ('this.parseTicker (tick)') + ROW, HANDLER + dispatch ().replace ('        const method =', '        message[\'tick\'] = { \'bid\': \'1\' };\n        const method ='))).toContain (HELPER);
        expect (print (feed ('this.parseTicker (tick)') + ROW, HANDLER + dispatch () + '    again (client: Client, other: Dict) {\n        this.handleTicker (client, other);\n    }\n')).toContain (HELPER);
        expect (print (feed ('this.parseTicker (tick)') + ROW, HANDLER.replace ('        const ticker', '        tick[\'bid\'] = [ \'1\' ];\n        const ticker') + dispatch ())).toContain (HELPER);
        expect (print (feed ('this.parseTicker (tick)') + ROW, HANDLER + dispatch () + '    other (a: any) {\n        return this.parseTickers (a);\n    }\n')).toContain (HELPER);
    });
});
