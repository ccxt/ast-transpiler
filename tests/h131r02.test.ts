import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';
import { rustDispatch } from '../src/rustTranspiler';

describe ('rust: native strvecvec dispatch and Vec<Vec<String>> lowering without to_str_vec / to_str_vec_vec', () => {
    const transpileFiles = (files: Record<string, string>, targetRel: string, typedUnified: string[] = []): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h131r02-'));
        try {
            const root = path.join (tmp, 'ts', 'src');
            for (const [ rel, content ] of Object.entries (files)) {
                const full = path.join (root, rel);
                fs.mkdirSync (path.dirname (full), { recursive: true });
                fs.writeFileSync (full, content);
            }
            const t = new Transpiler ({ verbose: false, rust: { typedUnified, parser: { NUM_LINES_END_FILE: 0 } } });
            return t.transpileRustByPath (path.join (root, targetRel)).content;
        } finally {
            fs.rmSync (tmp, { recursive: true, force: true });
        }
    };

    const baseExchange =
        'export type Dict = { [key: string]: any };\n' +
        'export type Int = number | undefined;\n' +
        'export type Str = string | undefined;\n' +
        'export default class Exchange {\n' +
        '    symbol (s: string): string { return s; }\n' +
        '    hold (x: any): any { return x; }\n' +
        '    // METHODS BELOW THIS LINE ARE TRANSPILED FROM TYPESCRIPT\n' +
        '    async watchOHLCVForSymbols (symbolsAndTimeframes: string[][], since: Int = undefined, limit: Int = undefined, params: Dict = {}): Promise<any> {\n' +
        '        return {};\n' +
        '    }\n' +
        '    async unWatchOHLCVForSymbols (symbolsAndTimeframes: string[][], params: Dict = {}): Promise<any> {\n' +
        '        return {};\n' +
        '    }\n' +
        '    async watchOrdersForSymbols (symbols: string[], since: Int = undefined, limit: Int = undefined, params: Dict = {}): Promise<any> {\n' +
        '        return [];\n' +
        '    }\n' +
        '}\n';

    test ('positive: rustDispatch.arg and wsArg lower strvecvec natively without to_str_vec_vec or cloned', () => {
        const expected = 'args.get(0).and_then(crate::Value::as_array).into_iter().flatten().map(|r| r.as_array().into_iter().flatten().map(ToString::to_string).collect()).collect()';
        expect (rustDispatch.arg ('strvecvec', 0)).toBe (expected);
        expect (rustDispatch.wsArg ('strvecvec', 0)).toBe (expected);
        expect (rustDispatch.arg ('strvecvec', 0)).not.toContain ('.to_str_vec_vec()');
        expect (rustDispatch.arg ('strvecvec', 0)).not.toContain ('.to_str_vec()');
        expect (rustDispatch.arg ('strvecvec', 0)).not.toContain ('.cloned()');
        // Verify watch_ohlcv_for_symbols dispatch arm stays within the 400-char line budget.
        const arm = `                "watch_ohlcv_for_symbols" => crate::types::IntoRaw::into_raw(self.watch_ohlcv_for_symbols(${expected}, args.get(1).and_then(crate::Value::as_i64), args.get(2).and_then(crate::Value::as_i64), args.get(3).cloned().unwrap_or_default()).await),`;
        expect (arm.length).toBeLessThanOrEqual (400);
    });

    test ('positive: 2D array literal with typed String and Value locals prints vec![vec![...]] natively', () => {
        const venue =
            "import Exchange from '../base/Exchange.js';\n" +
            "import type { Dict, Int } from '../base/Exchange.js';\n" +
            'export default class venue extends Exchange {\n' +
            '    async watchOHLCV (symbol: string, timeframe: string = "1m", since: Int = undefined, limit: Int = undefined, params: Dict = {}) {\n' +
            '        const symbolValue = this.symbol (symbol);\n' +
            '        const result = await this.watchOHLCVForSymbols ([ [ symbolValue, timeframe ] ], since, limit, params);\n' +
            '        return result[symbolValue][timeframe];\n' +
            '    }\n' +
            '    async unWatchOHLCV (symbol: string, timeframe: string = "1m", params: Dict = {}) {\n' +
            '        return await this.unWatchOHLCVForSymbols ([ [ symbol, timeframe ] ], params);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({
            'base/Exchange.ts': baseExchange,
            'pro/venue.ts': venue,
        }, 'pro/venue.ts', [ 'watchOHLCVForSymbols', 'unWatchOHLCVForSymbols' ]);
        expect (out).toContain ('self.watch_ohlcv_for_symbols(vec![vec![symbolValue.to_string(), timeframe.to_string()]],');
        expect (out).toContain ('self.un_watch_ohlcv_for_symbols(vec![vec![symbol.to_string(), timeframe.to_string()]],');
        expect (out).not.toContain ('.to_str_vec_vec()');
        expect (out).not.toContain ('.to_str_vec()');
    });

    test ('negative: non-literal Value in Vec<Vec<String>> and Vec<String> slots uses as_array lowering, not vec! literal or to_str_vec*', () => {
        const venue =
            "import Exchange from '../base/Exchange.js';\n" +
            "import type { Dict, Int } from '../base/Exchange.js';\n" +
            'export default class venue extends Exchange {\n' +
            '    async watchCustom (raw: any, since: Int = undefined, limit: Int = undefined, params: Dict = {}) {\n' +
            '        const pairs = this.hold (raw);\n' +
            '        await this.watchOHLCVForSymbols (pairs, since, limit, params);\n' +
            '        return await this.watchOrdersForSymbols (pairs, since, limit, params);\n' +
            '    }\n' +
            '}\n';
        const out = transpileFiles ({
            'base/Exchange.ts': baseExchange,
            'pro/venue.ts': venue,
        }, 'pro/venue.ts', [ 'watchOHLCVForSymbols', 'watchOrdersForSymbols' ]);
        expect (out).toContain ('pairs.as_array().into_iter().flatten().map(|r| r.as_array().into_iter().flatten().map(ToString::to_string).collect()).collect()');
        expect (out).toContain ('pairs.as_array().into_iter().flatten().map(ToString::to_string).collect()');
        expect (out).not.toContain ('watch_ohlcv_for_symbols(vec![');
        expect (out).not.toContain ('watch_orders_for_symbols(vec![');
        expect (out).not.toContain ('.to_str_vec_vec()');
        expect (out).not.toContain ('.to_str_vec()');
    });
});
