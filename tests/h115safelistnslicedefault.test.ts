import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler.js';

describe ('H115 Go SafeListNSliceDefault elimination', () => {
    const compile = (body: string, rel = 'ts/src/ex.ts', baseBody?: string): string => {
        const dir = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h115slnsd-'));
        const cwd = process.cwd ();
        try {
            const full = path.join (dir, rel);
            fs.mkdirSync (path.dirname (full), { recursive: true });
            if (baseBody !== undefined) {
                const basePath = path.join (dir, 'ts/src/base/Exchange.ts');
                fs.mkdirSync (path.dirname (basePath), { recursive: true });
                fs.writeFileSync (basePath, baseBody);
            }
            fs.writeFileSync (full, body);
            process.chdir (dir);
            const transpiler = new Transpiler ({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
            installCcxtGoHooks (transpiler.goTranspiler);
            return transpiler.transpileGoByPath (rel).content;
        } finally {
            process.chdir (cwd);
            fs.rmSync (dir, { recursive: true, force: true });
        }
    };

    test ('paged list producer lowers safeListN on typed map local natively without SafeListNSliceDefault', () => {
        const ts = `
            type Dict = { [key: string]: any };
            class Base {
                safeDict (a: any, k: any, d: any = undefined): Dict { return d; }
                safeListN (a: any, ks: any[], d: any = undefined): any[] { return d; }
                extend (...args: any[]): any { return {}; }
            }
            export class Demo extends Base {
                addPaginationCursorToResult (response: Dict): any[] {
                    const result = this.safeDict (response, 'result', {});
                    const data: Dict[] = this.safeListN (result, [ 'list', 'rows', 'data', 'dataList' ], []);
                    const dataLength = data.length;
                    if (dataLength > 0) {
                        data[0] = this.extend (data[0], { 'nextPageCursor': 'x' });
                    }
                    return data;
                }
            }
        `;
        const out = compile (ts);
        expect (out).toContain (') AddPaginationCursorToResult(');
        expect (out).toContain (') []any {');
        expect (out).toContain ('var data []any = []any{}');
        expect (out).toContain ('for _, k := range []string{"list", "rows", "data", "dataList"} {');
        expect (out).toContain ('if v, ok := result[k]; ok && v != nil && v != "" {');
        expect (out).toContain ('if list, ok := v.([]any); ok && list != nil {');
        expect (out).toContain ('var dataLength int = len(data)');
        expect (out).not.toContain ('SafeListNSliceDefault');
    });

    test ('ws handleMessage lowers safeListN on typed map frame natively without SafeListNSliceDefault', () => {
        const baseTs = `
            export type Dict = { [key: string]: any };
            export class Exchange {
                safeListN (a: any, ks: any[], d: any = undefined): any[] { return d; }
                safeString (a: any, k: any, d: any = undefined): string { return d; }
                handleMessage (client: any, message: any) {}
            }
        `;
        const ts = `
            import { Exchange, Dict } from '../base/Exchange';
            export class DemoWs extends Exchange {
                handleRows (rows: any[], type: string) {
                    let last = type;
                    for (let i = 0; i < rows.length; i++) {
                        last = this.safeString (rows, i, '');
                    }
                    return last;
                }
                override handleMessage (client: any, message: Dict) {
                    const accounts = this.safeListN (message, [ 'accounts', 'accounts_p', 'wallets' ], []);
                    this.handleRows (accounts, 'spot');
                }
            }
        `;
        const out = compile (ts, 'ts/src/pro/demo_ws.ts', baseTs);
        expect (out).toContain ('var accounts []any = []any{}');
        expect (out).toContain ('for _, k := range []string{"accounts", "accounts_p", "wallets"} {');
        expect (out).toContain ('if v, ok := message[k]; ok && v != nil && v != "" {');
        expect (out).toContain ('HandleRows(rows []any, typeVar string)');
        expect (out).not.toContain ('SafeListNSliceDefault');
    });

    test ('negative: paged list producer on untyped any container never emits SafeListNSliceDefault or indexes any', () => {
        const ts = `
            type Dict = { [key: string]: any };
            class Base {
                safeListN (a: any, ks: any[], d: any = undefined): any[] { return d; }
            }
            export class Demo extends Base {
                addPaginationCursorToResult (raw: any): any[] {
                    const data = this.safeListN (raw, [ 'list', 'rows' ], []);
                    return data;
                }
            }
        `;
        const out = compile (ts);
        expect (out).not.toContain ('SafeListNSliceDefault');
        expect (out).not.toContain ('raw[k]');
    });
});
