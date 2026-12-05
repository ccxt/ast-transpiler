import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoLocalTypes } from '../src/transpiler.js';

describe('H114 Go SafeListNStrings elimination', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'h114slns-'));
    let seq = 0;
    afterAll(() => { fs.rmSync(root, { recursive: true, force: true }); });

    const compile = (body: string): string => {
        const transpiler = new Transpiler({ 'go': { 'verbose': false } });
        installCcxtGoLocalTypes(transpiler.goTranspiler);
        const full = path.join(root, 'ts/src/ex' + (seq++) + '.ts');
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, body);
        return transpiler.transpileGoByPath(full).content;
    };

    test('safeListN on optional Dict params lowers to native map lookup without SafeListNStrings', () => {
        const ts = `
            type Dict = { [key: string]: any };
            type Strings = string[] | undefined;
            export class Demo {
                safeListN (a: any, ks: any[], d: any = undefined): any[] { return a; }
                cancelOrders (ids: string[], params: Dict = {}): Dict {
                    const clientOrderIds: Strings = this.safeListN (params, [ 'clOrdIDs', 'clientOrderIds', 'client_order_ids' ]);
                    const request: Dict = {};
                    if (clientOrderIds !== undefined) {
                        request['client_order_ids'] = clientOrderIds.join (',');
                    }
                    return request;
                }
            }
        `;
        const out = compile(ts);
        expect(out).toContain('var clientOrderIds []string');
        expect(out).toContain('for _, k := range []string{"clOrdIDs", "clientOrderIds", "client_order_ids"}');
        expect(out).toContain('if v, ok := params[k]; ok && v != nil && v != ""');
        expect(out).toContain('if s, ok := v.([]string); ok');
        expect(out).toContain('else if raw, ok := v.([]any); ok');
        expect(out).toContain('strings.Join(clientOrderIds, ",")');
        expect(out).not.toContain('SafeListNStrings');
    });

    test('safeListN on untyped any container never emits SafeListNStrings or indexes any', () => {
        const ts = `
            type Dict = { [key: string]: any };
            type Strings = string[] | undefined;
            export class Demo {
                safeListN (a: any, ks: any[], d: any = undefined): any[] { return a; }
                parse (raw: any): Dict {
                    const clientOrderIds: Strings = this.safeListN (raw, [ 'a', 'b' ]);
                    const request: Dict = {};
                    if (clientOrderIds !== undefined) {
                        request['ids'] = clientOrderIds.join (',');
                    }
                    return request;
                }
            }
        `;
        const out = compile(ts);
        expect(out).not.toContain('SafeListNStrings');
        expect(out).not.toContain('raw[k]');
    });
});
