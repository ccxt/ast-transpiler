import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';
import { installCcxtGoHooks, installCcxtGoLocalTypes, installCcxtGoDictParams } from '../src/goTranspiler';

describe('hx12 H118: trailing Bool = undefined params print *bool directly without GetArgBoolPtr', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'h118-getargboolptr-'));
    afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

    const transpile = (src: string): string => {
        const root = fs.mkdtempSync(path.join(tmp, 'case-'));
        const file = path.join(root, 'ex.ts');
        fs.writeFileSync(file, src);
        const t: any = new Transpiler({ verbose: false, go: { parser: { NUM_LINES_END_FILE: 0 } } });
        installCcxtGoHooks(t.goTranspiler);
        installCcxtGoLocalTypes(t.goTranspiler);
        installCcxtGoDictParams(t.goTranspiler);
        return t.transpileGoByPath(file).content;
    };

    test('handleParamBool / handleParamBool2 / handleTriggerOptionAndParams emit *bool param and zero GetArgBoolPtr', () => {
        const out = transpile(`
            type Dict = { [key: string]: any };
            type Bool = boolean | undefined;
            type Str = string | undefined;
            class BaseExchange {
                safeBool (p: any, k: any, d: Bool = undefined): Bool { return d; }
                safeBool2 (p: any, k1: any, k2: any, d: Bool = undefined): Bool { return d; }
                omit (p: any, k: any): Dict { return p; }
                handleOptionBoolAndParams (p: Dict, m: Str, o: string, d: Bool = undefined): [Bool, Dict] { return [ d, p ]; }
                handleOptionBoolAndParams2 (p: Dict, m: Str, o1: string, o2: string, d: Bool = undefined): [Bool, Dict] { return [ d, p ]; }
                handleParamBool (params: Dict, paramName: string, defaultValue: Bool = undefined): [Bool, Dict] {
                    const value = this.safeBool (params, paramName, defaultValue);
                    let paramsOmitted = params;
                    if (value !== undefined) {
                        paramsOmitted = this.omit (params, paramName);
                    }
                    return [ value, paramsOmitted ];
                }
                handleParamBool2 (params: Dict, paramName1: string, paramName2: string, defaultValue: Bool = undefined): [Bool, Dict] {
                    const value = this.safeBool2 (params, paramName1, paramName2, defaultValue);
                    let paramsOmitted = params;
                    if (value !== undefined) {
                        paramsOmitted = this.omit (params, [ paramName1, paramName2 ]);
                    }
                    return [ value, paramsOmitted ];
                }
                handleTriggerOptionAndParams (params: Dict, methodName: string, defaultValue: Bool = undefined): [Bool, Dict] {
                    const [ isTriggerStop, paramsStop ] = this.handleOptionBoolAndParams2 (params, methodName, 'stop', 'trigger', defaultValue);
                    return [ isTriggerStop, paramsStop ];
                }
                callers (params: Dict = {}, market: Dict = {}): Dict {
                    const [ a, p1 ] = this.handleParamBool (params, 'hedged', false);
                    const [ b, p2 ] = this.handleParamBool (p1, 'oneWayMode');
                    const trigger = false;
                    const [ c, p3 ] = this.handleParamBool (p2, 'trigger', trigger);
                    const [ d, p4 ] = this.handleParamBool2 (p3, 'trigger', 'stop', false);
                    const [ e, p5 ] = this.handleParamBool2 (p4, 'trigger', 'stop');
                    const uta = false;
                    const [ f, p6 ] = this.handleOptionBoolAndParams (p5, 'fetchStatus', 'uta', uta);
                    const [ g, p7 ] = this.handleOptionBoolAndParams (p6, 'createOrder', 'hedged');
                    let stockDefault: Bool = undefined;
                    if (market !== undefined) {
                        stockDefault = this.safeBool (market, 'stock', false);
                    }
                    const [ h, p8 ] = this.handleOptionBoolAndParams (p7, 'fetchTickers', 'stock', stockDefault);
                    return p8;
                }
                withDefaultBoolParam (params: Dict = {}, removeRepeated = true): Dict {
                    const [ rr, p1 ] = this.handleOptionBoolAndParams (params, 'fetchOrders', 'removeRepeated', removeRepeated);
                    return p1;
                }
            }
        `);
        expect(out).not.toContain('GetArgBoolPtr');
        expect(out).toContain('HandleParamBool(params any, paramName any, defaultValue *bool)');
        expect(out).toContain('HandleParamBool2(params any, paramName1 any, paramName2 any, defaultValue *bool)');
        expect(out).toContain('HandleTriggerOptionAndParams(params any, methodName any, defaultValue *bool)');
        expect(out).toContain('argBool := false');
        expect(out).toContain('this.HandleParamBool(params, "hedged", &argBool)');
        expect(out).toContain('this.HandleParamBool(p1, "oneWayMode", nil)');
        expect(out).toContain('this.HandleParamBool(p2, "trigger", &trigger)');
        expect(out).toContain('argBool2 := false');
        expect(out).toContain('this.HandleParamBool2(p3, "trigger", "stop", &argBool2)');
        expect(out).toContain('this.HandleParamBool2(p4, "trigger", "stop", nil)');
        expect(out).toContain('this.HandleOptionBoolAndParamsNullable(p5, "fetchStatus", "uta", &uta)');
        expect(out).toContain('this.HandleOptionBoolAndParamsNullable(p6, "createOrder", "hedged", nil)');
        expect(out).toContain('var stockDefault *bool = nil');
        expect(out).toContain('this.HandleOptionBoolAndParamsNullable(p7, "fetchTickers", "stock", stockDefault)');
        expect(out).toContain('this.HandleOptionBoolAndParamsNullable(params, "fetchOrders", "removeRepeated", &removeRepeated)');
    });
});
