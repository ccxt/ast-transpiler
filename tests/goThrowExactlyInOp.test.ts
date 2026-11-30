import { Transpiler } from '../src/transpiler';

describe('Go exceptions exact views and proven SafeDict return', () => {
    test('rewrites this.exceptions[exact] and this.exceptions[ws][exact] to typed fields', () => {
        const t = new Transpiler({ verbose: false });
        const src = `
            type Dict = Record<string, any>;
            class Ex {
                exceptions: Record<string, Dict> = {};
                throwExactlyMatchedException(d: any, k: any, f: any) { return d; }
                throwBroadlyMatchedException(d: any, k: any, f: any) { return d; }
                f(a: any) {
                    this.throwExactlyMatchedException(this.exceptions['exact'], a, a);
                    this.throwExactlyMatchedException(this.exceptions['ws']['exact'], a, a);
                    this.throwBroadlyMatchedException(this.exceptions['ws']['broad'], a, a);
                }
            }
        `;
        const go = t.transpileGo(src).content;
        expect(go).toContain('this.ThrowExactlyMatchedException(this.ExceptionsExact, a, a)');
        expect(go).toContain('this.ThrowExactlyMatchedException(this.ExceptionsWsExact, a, a)');
        expect(go).toContain('this.ThrowBroadlyMatchedException(this.ExceptionsWs["broad"], a, a)');
    });

    test('provenReturnFamilies lowers return this.SafeDict(mapLocal, stringParam, {}) natively', () => {
        const t = new Transpiler({
            verbose: false,
            go: {
                unifiedStringParams: { getExceptionsByUrl: [ 0, 1 ] },
                provenReturnFamilies: [ { names: [ 'GetExceptionsByUrl' ], type: 'map[string]any', paramWrap: 'MapTyped', calls: [] } ],
            },
        });
        const src = `
            type Dict = Record<string, any>;
            class Ex {
                exceptions: Record<string, Dict> = {};
                safeDict(d: any, k: any, def?: any): any { return def; }
                getExceptionsByUrl(url: string, exactOrBroad: string): Dict {
                    const m = this.safeDict(this.exceptions, 'spot', {});
                    return this.safeDict(m, exactOrBroad, {});
                }
            }
        `;
        const go = t.transpileGo(src).content;
        expect(go).toContain('func (this *Ex) GetExceptionsByUrl(url string, exactOrBroad string) map[string]any {');
        expect(go).toContain('if res, ok := m[exactOrBroad].(map[string]any); ok {');
        expect(go).not.toMatch(/(?<!Safe)MapTyped\(/);
    });
});
