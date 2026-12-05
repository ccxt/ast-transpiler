import { Transpiler, installCcxtGoLocalTypes } from '../src/transpiler';

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

describe('H72 Go groupBy slot read', () => {
    const transpiler = new Transpiler({ 'verbose': false, 'go': { 'parser': { 'NUM_LINES_END_FILE': 0 } } });
    installCcxtGoLocalTypes(transpiler.goTranspiler);

    test('groupBy slot read used with safeDict, depositWithdrawFee, and object literal property stays []any', () => {
        const input = `
type Dict = { [key: string]: any };
class Exchange {
    groupBy (list: any, key: string): any { return {}; }
    safeDict (obj: any, key: any, defaultValue: any = undefined): any { return defaultValue; }
    depositWithdrawFee (info: any): any { return { info }; }
    parse (data: any[]): Dict {
        const grouped = this.groupBy (data, 'currency');
        const keys = Object.keys (grouped);
        const out: Dict = {};
        for (let i = 0; i < keys.length; i++) {
            const key = keys[i];
            const chains = grouped[key];
            const first = this.safeDict (chains, 0, {});
            const n = chains.length;
            const fee = this.depositWithdrawFee (chains);
            out[key] = { 'info': chains, 'first': first, 'n': n, 'fee': fee };
        }
        return out;
    }
}
`;
        const output = squash(transpiler.transpileGo(input).content);
        expect(output).toContain('var chains, _ = grouped[key].([]any)');
        expect(output).toContain('var n int = len(chains)');
    });
});
