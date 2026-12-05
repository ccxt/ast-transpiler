import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks, installCcxtGoLocalTypes, installCcxtGoDictParams } from '../src/transpiler';

function transpileGoFixture (relPath: string, body: string, opts: any = {}): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h105g04-'));
    const file = path.join(dir, relPath);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const cwd = process.cwd();
    try {
        process.chdir(dir);
        fs.writeFileSync(file, body);
        const t = new Transpiler({ verbose: false, go: opts });
        installCcxtGoHooks(t.goTranspiler);
        installCcxtGoLocalTypes(t.goTranspiler);
        installCcxtGoDictParams(t.goTranspiler);
        return t.transpileGoByPath(file).content;
    } finally {
        process.chdir(cwd);
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

describe('H105-G04: SafeDictMap non-decl native lowering and SelectNetworkKeyFromNetworks *string return', () => {
    test('SelectNetworkKeyFromNetworks returns *string without SafeStringPtr and types callers as *string', () => {
        const src = 'type Dict = Record<string, any>;\n'
            + 'type Str = string | undefined;\n'
            + 'export class Exchange {\n'
            + '    options: Dict = {};\n'
            + '    networkCodeToId (networkCode: Str, currencyCode: Str = undefined): Str { return networkCode; }\n'
            + '    selectNetworkKeyFromNetworks (currencyCode: string, networkCode: Str, indexedNetworkEntries: Dict, isIndexedByUnifiedNetworkCode = false): Str {\n'
            + '        let chosenNetworkId: Str = undefined;\n'
            + '        if (networkCode !== undefined) {\n'
            + '            const networkIdOrCode = isIndexedByUnifiedNetworkCode ? networkCode : this.networkCodeToId (networkCode, currencyCode);\n'
            + '            if (networkIdOrCode !== undefined) {\n'
            + '                chosenNetworkId = networkIdOrCode;\n'
            + '            }\n'
            + '        } else {\n'
            + '            const defaultNetworkId = isIndexedByUnifiedNetworkCode ? networkCode : this.networkCodeToId (networkCode, currencyCode);\n'
            + '            if (defaultNetworkId !== undefined) {\n'
            + '                return defaultNetworkId;\n'
            + '            }\n'
            + '        }\n'
            + '        return chosenNetworkId;\n'
            + '    }\n'
            + '    caller (code: string, net: Str, m: Dict): any {\n'
            + '        const selected = this.selectNetworkKeyFromNetworks (code, net, m, true);\n'
            + '        return selected;\n'
            + '    }\n'
            + '}\n';
        const out = transpileGoFixture('ts/src/base/Exchange.ts', src);
        expect(out).toContain('func (this *Exchange) SelectNetworkKeyFromNetworks(');
        expect(out).toMatch(/SelectNetworkKeyFromNetworks\([^)]*\) \*string \{/);
        expect(out).toContain('var chosenNetworkId *string = nil');
        expect(out).toContain('var selected *string = this.SelectNetworkKeyFromNetworks(');
        expect(out).not.toContain('SafeStringPtr(');
    });

    test('nested call arg this.safeDict(this.options, lit, {}) hoists native comma-ok map lookup', () => {
        const src = 'type Dict = Record<string, any>;\n'
            + 'export class Exchange {\n'
            + '    options: Dict = {};\n'
            + '    invertFlatStringDictionary (dict: Dict): Dict { return dict; }\n'
            + '    afterConstruct () {\n'
            + '        const networkIdsToCodesGenerated = this.invertFlatStringDictionary (this.safeDict (this.options, "networks", {}));\n'
            + '        return networkIdsToCodesGenerated;\n'
            + '    }\n'
            + '}\n';
        const out = transpileGoFixture('ts/src/base/Exchange.ts', src);
        expect(out).toMatch(/(optionsDict\d+), _ := this\.Options\["networks"\]\.\(map\[string\]any\)\n\s*if \1 == nil \{\n\s*\1 = map\[string\]any\{\}\n\s*\}\n\s*var networkIdsToCodesGenerated any = this\.InvertFlatStringDictionary\(\1\)/);
        expect(out).not.toContain('SafeDictMap');
    });

    test('bool var decl with safeDict nil checks on typed map hoists comma-ok lookups', () => {
        const src = 'type Dict = Record<string, any>;\n'
            + 'class Exchange {\n'
            + '    options: Dict = {};\n'
            + '    omit (a: any, b: any): Dict { return {}; }\n'
            + '    safeDict (a: any, b: any, c?: any): any { return undefined; }\n'
            + '}\n'
            + 'export default class Venue extends Exchange {\n'
            + '    check (params: Dict) {\n'
            + '        const paramsOmitted = this.omit (params, "test");\n'
            + '        const single = this.safeDict (paramsOmitted, "stopLoss") !== undefined;\n'
            + '        const pair = (this.safeDict (paramsOmitted, "stopLoss") !== undefined) || (this.safeDict (paramsOmitted, "takeProfit") !== undefined);\n'
            + '        return single || pair;\n'
            + '    }\n'
            + '}\n';
        const out = transpileGoFixture('ts/src/venue.ts', src);
        expect(out).toMatch(/(paramsOmittedDict\d+), _ := paramsOmitted\["stopLoss"\]\.\(map\[string\]any\)\n\s*var single bool = \(\1 != nil\)/);
        expect(out).toMatch(/(paramsOmittedDict\d+_0), _ := paramsOmitted\["stopLoss"\]\.\(map\[string\]any\)\n\s*(paramsOmittedDict\d+_1), _ := paramsOmitted\["takeProfit"\]\.\(map\[string\]any\)\n\s*var pair bool = \(\1 != nil\) \|\| \(\2 != nil\)/);
        expect(out).not.toContain('SafeDictMap');
    });

    test('negative: untyped any container or non-literal key or side-effecting short-circuit keeps wrap', () => {
        const src = 'type Dict = Record<string, any>;\n'
            + 'class Exchange {\n'
            + '    options: Dict = {};\n'
            + '    safeDict (a: any, b: any, c?: any): any { return undefined; }\n'
            + '    sideEffect (): boolean { return true; }\n'
            + '}\n'
            + 'export default class Venue extends Exchange {\n'
            + '    check (raw: any, params: Dict, k: any) {\n'
            + '        const a = this.safeDict (raw, "x") !== undefined;\n'
            + '        const b = this.safeDict (params, k) !== undefined;\n'
            + '        const c = this.sideEffect () && (this.safeDict (params, "x") !== undefined);\n'
            + '        return a || b || c;\n'
            + '    }\n'
            + '}\n';
        const out = transpileGoFixture('ts/src/venue.ts', src);
        expect(out).not.toMatch(/rawDict\d+/);
        expect(out).not.toMatch(/paramsDict\d+/);
    });

    test('negative: bool var decl on still-untyped ternary local keeps SafeDictMap for build-layer typing', () => {
        const src = 'type Dict = Record<string, any>;\n'
            + 'class Exchange {\n'
            + '    safeDict (a: any, b: any, c?: any): any { return undefined; }\n'
            + '    safeDict2 (a: any, b: any, c: any, d?: any): any { return undefined; }\n'
            + '}\n'
            + 'export default class Venue extends Exchange {\n'
            + '    parseOrder (order: Dict) {\n'
            + '        const newOrder = this.safeDict2 (order, "a", "b");\n'
            + '        const orderData = (newOrder !== undefined) ? newOrder : order;\n'
            + '        const stopLossIsDict = this.safeDict (orderData, "stopLoss") !== undefined;\n'
            + '        return stopLossIsDict;\n'
            + '    }\n'
            + '}\n';
        const out = transpileGoFixture('ts/src/venue.ts', src);
        expect(out).toContain('var orderData any = func() any');
        expect(out).toContain('this.SafeDictMap(orderData, "stopLoss") != nil');
        expect(out).not.toMatch(/orderDataDict\d+/);
    });
});
