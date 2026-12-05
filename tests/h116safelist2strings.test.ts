import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoLocalTypes } from '../src/transpiler.js';

describe('H116 Go SafeList2Strings elimination', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'h116sl2s-'));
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

    test('safeList2 on optional Dict params lowers to native map lookup without SafeList2Strings', () => {
        const ts = `
            type Dict = { [key: string]: any };
            type Strings = string[] | undefined;
            export class Demo {
                safeList2 (a: any, k1: any, k2: any, d: any = undefined): any[] { return a; }
                fetchOpenOrders (trigger: boolean, params: Dict = {}): Dict {
                    const request: Dict = {};
                    const orderStates: Strings = this.safeList2 (params, 'orderStates', 'order_states');
                    if (orderStates !== undefined) {
                        request['order_states'] = orderStates.join (',');
                    }
                    let orderTypes: Strings = this.safeList2 (params, 'orderTypes', 'order_types');
                    if ((orderTypes === undefined) && trigger) {
                        orderTypes = [ 'conditional', 'tpsl' ];
                    }
                    if (orderTypes !== undefined) {
                        request['order_types'] = orderTypes.join (',');
                    }
                    return request;
                }
            }
        `;
        const out = compile(ts);
        expect(out).toContain('var orderStates []string');
        expect(out).toContain('for _, k := range []string{"orderStates", "order_states"}');
        expect(out).toContain('var orderTypes []string');
        expect(out).toContain('for _, k := range []string{"orderTypes", "order_types"}');
        expect(out).toContain('if v, ok := params[k]; ok && v != nil');
        expect(out).toContain('if s, ok := v.([]string); ok');
        expect(out).toContain('else if raw, ok := v.([]any); ok');
        expect(out).toContain('orderTypes = []string{"conditional", "tpsl"}');
        expect(out).toContain('strings.Join(orderStates, ",")');
        expect(out).toContain('strings.Join(orderTypes, ",")');
        expect(out).not.toContain('SafeList2Strings');
    });

    test('safeList2 on untyped any container never emits SafeList2Strings or indexes any', () => {
        const ts = `
            type Dict = { [key: string]: any };
            type Strings = string[] | undefined;
            export class Demo {
                safeList2 (a: any, k1: any, k2: any, d: any = undefined): any[] { return a; }
                parse (raw: any): Dict {
                    const orderStates: Strings = this.safeList2 (raw, 'a', 'b');
                    const request: Dict = {};
                    if (orderStates !== undefined) {
                        request['states'] = orderStates.join (',');
                    }
                    return request;
                }
            }
        `;
        const out = compile(ts);
        expect(out).not.toContain('SafeList2Strings');
        expect(out).not.toContain('raw[k]');
    });
});
