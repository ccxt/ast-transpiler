import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler } from '../src/transpiler';

describe ('H141-R03: rust base describe-only exchange parameters', () => {
    const baseSrc = 'export interface Dict { [key: string]: any }\n'
        + 'export class BaseExchange {\n'
        + '    deepExtend (...args: any[]): any { return args[0]; }\n'
        + '    describe (): Dict { return {}; }\n'
        + '    getDescribeForExtendedWsExchange (currentRestInstance: any, parentRestInstance: any, wsBaseDescribe: Dict) {\n'
        + '        const extendedRestDescribe = this.deepExtend (parentRestInstance.describe (), currentRestInstance.describe ());\n'
        + '        const superWithRestDescribe = this.deepExtend (extendedRestDescribe, wsBaseDescribe);\n'
        + '        return superWithRestDescribe;\n'
        + '    }\n'
        + '    keepMixedUse (inst: any) {\n'
        + '        const d = inst.describe ();\n'
        + '        return inst.other (d);\n'
        + '    }\n'
        + '    keepWithArg (inst: any) {\n'
        + '        return inst.describe (1);\n'
        + '    }\n'
        + '    keepUnused (inst: any) {\n'
        + '        return {};\n'
        + '    }\n'
        + '}\n';
    const printFile = (relDir: string, fileName: string) => {
        const root = fs.mkdtempSync (path.join (os.tmpdir (), 'h141r03-'));
        try {
            const dir = path.join (root, ...relDir.split ('/'));
            fs.mkdirSync (dir, { 'recursive': true });
            const filePath = path.join (dir, fileName);
            fs.writeFileSync (filePath, baseSrc);
            const t = new Transpiler ({ 'verbose': false, 'rust': { 'parser': { 'NUM_LINES_END_FILE': 0 } } } as any);
            return t.transpileRustByPath (filePath);
        } finally {
            fs.rmSync (root, { 'recursive': true, 'force': true });
        }
    };
    test ('positive: describe-only base params print &impl ExchangeBase (fails on base printer)', () => {
        const res = printFile ('ts/src/base', 'Exchange.ts');
        expect (res.content).toMatch (/getDescribeForExtendedWsExchange\(&self, currentRestInstance: &impl crate::exchange_generated::ExchangeBase, parentRestInstance: &impl crate::exchange_generated::ExchangeBase, wsBaseDescribe: Value\)/);
        const sig = (res.rustSignatures || []).find ((s: any) => s.name === 'get_describe_for_extended_ws_exchange');
        expect (sig).toBeDefined ();
        expect (sig.params[0].kind).toBe ('other');
        expect (sig.params[1].kind).toBe ('other');
    });
    test ('positive: overload-free base copy applies the same typing', () => {
        const res = printFile ('ts/src/base', '.__ExchangeNoOverloads.ts');
        expect (res.content).toMatch (/getDescribeForExtendedWsExchange\(&self, currentRestInstance: &impl crate::exchange_generated::ExchangeBase, parentRestInstance: &impl crate::exchange_generated::ExchangeBase, wsBaseDescribe: Value\)/);
    });
    test ('negative: mixed-use, describe-with-arg, and unused params stay Value', () => {
        const res = printFile ('ts/src/base', 'Exchange.ts');
        expect (res.content).toContain ('keepMixedUse(&self, inst: Value)');
        expect (res.content).toContain ('keepWithArg(&self, inst: Value)');
        expect (res.content).toContain ('keepUnused(&self, inst: Value)');
    });
    test ('negative: non-base exchange file keeps Value', () => {
        const res = printFile ('ts/src', 'Exchange.ts');
        expect (res.content).not.toContain ('&impl crate::exchange_generated::ExchangeBase');
    });
});
