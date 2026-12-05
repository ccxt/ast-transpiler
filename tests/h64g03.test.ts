import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('h64g03: chainIdToNetworkCode joins the *string method family, a nil-guarded key from it indexes the map natively', () => {
    const BASE = 'export type Str = string | undefined;\nexport type Dict = { [key: string]: any };\n'
        + 'export class BaseExchange {\n    id: string = \'\';\n    options: Dict = {};\n    safeString (o: any, k: any, d: Str = undefined): Str { return d; }\n'
        + '    extend (a: any, b: any = undefined): any { return a; }\n    safeDict (o: any, k: any, d: any = undefined): Dict { return d; }\n    networkIdToCode (a: Str = undefined, b: Str = undefined): Str { return a; }\n}\nexport class Exchange extends BaseExchange {}\n';
    const print = (body: string): string => {
        const root = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h64g03-'));
        const src = path.join (root, 'ts', 'src');
        fs.mkdirSync (path.join (src, 'base'), { 'recursive': true });
        fs.writeFileSync (path.join (src, 'base', 'Exchange.ts'), BASE);
        fs.writeFileSync (path.join (src, 'ex.ts'), 'import { Exchange, Str, Dict } from \'./base/Exchange\';\nexport class ex extends Exchange {\n' + body + '}\n');
        const cwd = process.cwd ();
        try {
            process.chdir (root);
            const t: any = new Transpiler ({ 'verbose': false, 'go': {} });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath ('ts/src/ex.ts').content;
        } finally {
            process.chdir (cwd);
            fs.rmSync (root, { 'recursive': true, 'force': true });
        }
    };
    const producer = (name: string, tail = 'this.networkIdToCode (chainId.trim ())') => '    ' + name + ' (chainId: Str): Str {\n'
        + '        if (chainId === undefined) {\n            return undefined;\n        }\n'
        + '        const suffix = this.safeString (this.options, chainId);\n        if (suffix !== undefined) {\n            return suffix;\n        }\n'
        + '        return ' + tail + ';\n    }\n';
    const caller = (name: string, guard = true, value = '{ \'id\': networkId }') => '    parseIt (chain: Dict) {\n        const networks: Dict = {};\n'
        + '        const networkId = this.safeString (chain, \'chain\');\n'
        + '        const networkCode = this.' + name + ' (networkId);\n'
        + (guard ? '        if (networkCode === undefined) {\n            return networks;\n        }\n' : '')
        + '        networks[networkCode] = ' + value + ';\n        return networks;\n    }\n';
    test ('the method prints a *string return and a nil-guarded key indexes the map natively', () => {
        const out = print (producer ('chainIdToNetworkCode') + caller ('chainIdToNetworkCode'));
        expect (out).toContain ('ChainIdToNetworkCode(chainId *string) *string {');
        expect (out).toContain ('var networkCode *string = this.ChainIdToNetworkCode(networkId)');
        expect (out).toContain ('networks[*networkCode] = map[string]any{');
        expect (out).not.toContain ('AddElementToObject(');
    });
    test ('a method outside the family with an unproven return keeps its boxed return and the helper', () => {
        const out = print (producer ('chainIdToLabel', 'this.extend (chainId)') + caller ('chainIdToLabel'));
        expect (out).toContain ('ChainIdToLabel(chainId *string) any {');
        expect (out).toContain ('var networkCode any = this.ChainIdToLabel(networkId)');
        expect (out).toContain ('AddElementToObject(networks, networkCode, map[string]any{');
    });
    test ('a key with no nil guard is never dereferenced bare (nil key stays a no-op)', () => {
        const out = print (producer ('chainIdToNetworkCode') + caller ('chainIdToNetworkCode', false));
        expect (out).toContain ('var networkCode *string = this.ChainIdToNetworkCode(networkId)');
        expect (out).toContain ('if networkCode != nil {\n\t\tnetworks[*networkCode] = map[string]any{');
        expect (out).not.toMatch (/^\tnetworks\[\*networkCode\] = /m);
    });
    // the venue body: a suffix read off an options slot, a membership-proven suffix and the base resolver
    const venueProducer = '    chainIdToNetworkCode (chainId: Str): Str {\n'
        + '        if (chainId === undefined) {\n            return undefined;\n        }\n'
        + '        if (chainId.indexOf (\'(\') > -1) {\n'
        + '            const parts = chainId.split (\'(\');\n'
        + '            const tail = this.safeString (parts, 1, \'\');\n'
        + '            const tailParts = tail.split (\')\');\n'
        + '            const suffix = this.safeString (tailParts, 0);\n'
        + '            const suffixCode = this.safeString (this.options[\'networkCodesBySuffix\'], suffix);\n'
        + '            if (suffixCode !== undefined) {\n                return suffixCode;\n            }\n'
        + '            const prefixes = this.safeDict (this.options, \'networkPrefixes\', {});\n'
        + '            if ((suffix !== undefined) && (suffix in prefixes)) {\n                return suffix;\n            }\n'
        + '            const head = this.safeString (parts, 0, \'\');\n'
        + '            return this.networkIdToCode (head.trim ());\n        }\n'
        + '        return this.networkIdToCode (chainId);\n    }\n';
    test ('the venue-shaped body prints a *string return and the guarded key store is native', () => {
        const out = print (venueProducer + caller ('chainIdToNetworkCode'));
        expect (out).toContain ('ChainIdToNetworkCode(chainId *string) *string {');
        expect (out).toContain ('networks[*networkCode] = map[string]any{');
        expect (out).not.toContain ('AddElementToObject(');
    });
    // a second caller that stores the result in a row literal: outside the family this boxes the return
    const rowCaller = '    parseAddr (chain: Dict) {\n        const networkId = this.safeString (chain, \'chain\');\n'
        + '        return { \'network\': this.chainIdToNetworkCode (networkId) };\n    }\n';
    test ('with a row-literal caller the family return stays *string and the guarded key store stays native', () => {
        const out = print (venueProducer + caller ('chainIdToNetworkCode') + rowCaller);
        expect (out).toContain ('ChainIdToNetworkCode(chainId *string) *string {');
        expect (out).toContain ('var networkCode *string = this.ChainIdToNetworkCode(networkId)');
        expect (out).toContain ('networks[*networkCode] = map[string]any{');
        expect (out).not.toContain ('AddElementToObject(');
    });
    test ('the nil return of the method stays nil and the missing-key exit stays', () => {
        const out = print (producer ('chainIdToNetworkCode') + caller ('chainIdToNetworkCode'));
        expect (out).toContain ('if chainId == nil {\n\t\treturn nil\n\t}');
        expect (out).toContain ('if networkCode == nil {\n\t\treturn networks\n\t}');
    });
    test ('a pointer value under the guarded key is not stored as a raw pointer', () => {
        const out = print (producer ('chainIdToNetworkCode') + caller ('chainIdToNetworkCode', true, 'networkId'));
        expect (out).not.toContain ('networks[*networkCode] = networkId\n');
    });
});
