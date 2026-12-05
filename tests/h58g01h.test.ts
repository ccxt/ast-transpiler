import fs from 'fs';
import path from 'path';
import {
    Transpiler,
    installCcxtGoHooks,
    installCcxtGoLocalTypes,
    installCcxtGoIndexableTypes,
    installCcxtGoParamTypes,
    installCcxtGoDictParams,
    installFmGo5OG02,
} from '../src/transpiler';

const tmp = path.join (__dirname, 'files', 'tmp-h58g01h-' + (process.env.JEST_WORKER_ID || '0'));

function makeTranspiler (extraGo: Record<string, any> = {}) {
    const t = new Transpiler ({
        go: {
            useTypeScriptChecker: true,
            ...extraGo,
        },
    });
    installCcxtGoLocalTypes (t.goTranspiler);
    installCcxtGoIndexableTypes (t.goTranspiler);
    installCcxtGoParamTypes (t.goTranspiler, extraGo);
    installCcxtGoDictParams (t.goTranspiler);
    installCcxtGoHooks (t.goTranspiler);
    installFmGo5OG02 (t.goTranspiler);
    return t;
}

const REAL_METHOD = `
    buildOutcomeParentSymbol (desc: Dict, outcomeId: string, name: string = '', question: Dict = {}): string {
        const underlying = this.safeString (desc, 'underlying', '');
        if (underlying !== '') {
            const targetPrice = this.safeString (desc, 'targetPrice', '');
            const expiry = this.safeString (desc, 'expiry', '');
            let expiryDate = '';
            if (expiry !== '') {
                const expiryParts = expiry.split ('-');
                expiryDate = expiryParts[0];
            }
            let targetPart = '';
            if (targetPrice !== '') {
                targetPart = '_ABOVE_' + targetPrice;
            }
            let expiryPart = '';
            if (expiryDate !== '') {
                expiryPart = '_' + expiryDate;
            }
            return underlying.toUpperCase () + targetPart + expiryPart;
        }
        const questionDescription = this.safeString (question, 'description');
        if ((questionDescription !== undefined) && (questionDescription !== '')) {
            const questionDesc = this.parseOutcomeDescription (questionDescription);
            const questionClass = this.safeStringLower (questionDesc, 'class');
            if (questionClass === 'pricebucket') {
                const questionUnderlying = this.safeString (questionDesc, 'underlying');
                const questionExpiry = this.safeString (questionDesc, 'expiry', '');
                let questionExpiryDate = '';
                if (questionExpiry !== '') {
                    const questionExpiryParts = questionExpiry.split ('-');
                    questionExpiryDate = questionExpiryParts[0];
                }
                let questionExpiryPart = '';
                if (questionExpiryDate !== '') {
                    questionExpiryPart = '_' + questionExpiryDate;
                }
                const thresholdsRaw = this.safeString (questionDesc, 'priceThresholds', '');
                const indexStr = this.safeString (desc, 'index');
                const rawDescription = this.safeStringLower (desc, 'description', '');
                const nameLower = name.toLowerCase ();
                if ((questionUnderlying !== undefined && questionUnderlying !== '') && (thresholdsRaw !== '') && indexStr !== undefined) {
                    const thresholdParts = thresholdsRaw.split (',');
                    const thresholds: string[] = [];
                    for (let i = 0; i < thresholdParts.length; i++) {
                        const trimmed = thresholdParts[i].trim ();
                        if (trimmed.length > 0) {
                            thresholds.push (trimmed);
                        }
                    }
                    const thresholdsLength = thresholds.length;
                    const index = this.parseToInt (indexStr);
                    if (thresholdsLength > 0) {
                        let bucketLabel: string = '';
                        if (index <= 0) {
                            bucketLabel = 'BELOW_' + thresholds[0];
                        } else if (index >= thresholdsLength) {
                            const lastIdx = thresholdsLength - 1;
                            bucketLabel = 'ABOVE_' + thresholds[lastIdx];
                        } else {
                            bucketLabel = 'BETWEEN_' + thresholds[index - 1] + '_' + thresholds[index];
                        }
                        const upperUnderlying: string = questionUnderlying.toUpperCase ();
                        return upperUnderlying + '_' + bucketLabel + questionExpiryPart;
                    }
                }
                const isFallbackLike = (rawDescription === 'other') || (nameLower.indexOf ('fallback') >= 0) || (nameLower.indexOf ('other') >= 0);
                if ((questionUnderlying !== undefined && questionUnderlying !== '') && isFallbackLike) {
                    return questionUnderlying.toUpperCase () + '_OTHER' + questionExpiryPart;
                }
            }
        }
        const questionName = this.safeString (question, 'name');
        if ((questionName !== undefined) && (questionName !== '')) {
            const questionSlug = this.shortenSlug (questionName);
            if ((questionSlug !== undefined) && (questionSlug !== '')) {
                let outcomeSlug = this.shortenSlug (name);
                const genericOutcomeNames = {
                    'RECURRING': true,
                    'RECURRING_FALLBACK': true,
                    'RECURRING_NAMED_OUTCOME': true,
                };
                if (outcomeSlug in genericOutcomeNames) {
                    if (outcomeSlug.indexOf ('FALLBACK') >= 0) {
                        outcomeSlug = 'OTHER';
                    } else {
                        outcomeSlug = '';
                    }
                }
                if ((outcomeSlug !== undefined) && (outcomeSlug !== '')) {
                    return questionSlug + '_' + outcomeSlug + '_' + outcomeId;
                }
                return questionSlug + '_' + outcomeId;
            }
        }
        // Fallback: use name slugified, or OUTCOME-<id>
        if (name !== '') {
            return this.shortenSlug (name) + '_' + outcomeId;
        }
        return 'OUTCOME_' + outcomeId;
    }
    run (info: Dict, question: Dict = {}) {
        const name = this.safeString (info, 'name', '');
        const key = this.safeString (info, 'key', '');
        const desc = this.parseOutcomeDescription (this.safeString (info, 'description', ''));
        const parentSymbol = this.buildOutcomeParentSymbol (desc, key, name, question);
        return this.safeString (parentSymbol.split ('/'), 0);
    }
`;

function emit (name: string, body: string): string {
    const root = path.join (tmp, name, 'ts', 'src');
    fs.mkdirSync (root, { recursive: true });
    const file = path.join (root, 'demo.ts');
    fs.writeFileSync (file, `
type Str = string | undefined;
interface Dictionary<T> { [key: string]: T }
type Dict = Dictionary<any>;
class Base {
    safeString (d: any, k: any, def?: string): Str { return undefined; }
    safeStringLower (d: any, k: any, def?: string): Str { return undefined; }
    parseToInt (s: any): number { return 0; }
    shortenSlug (s: Str): string { return ''; }
    parseOutcomeDescription (s: string): Dict { return {}; }
}
export class Demo extends Base {
${body}
}
`);
    const out = makeTranspiler ().transpileGoByPath (file).content;
    return out;
}

function method (out: string, goName: string): string {
    const start = out.indexOf (') ' + goName + '(');
    const end = out.indexOf ('\nfunc ', start);
    return out.slice (start, (end < 0) ? undefined : end);
}

// a caller keeps the method typed; `tail` is the statement under test
const listMethod = (tail: string, extra = '') => `
    pick (raw: string, indexStr: string): string {
        const parts = raw.split (',');
        const xs: string[] = [];
        for (let i = 0; i < parts.length; i++) {
            const trimmed = parts[i].trim ();
            if (trimmed.length > 0) {
                xs.push (trimmed);
            }
        }
        ${extra}
        const n = xs.length;
        const index = this.parseToInt (indexStr);
        let label: string = '';
        ${tail}
        return 'L_' + label;
    }
    run (raw: string, indexStr: string) {
        const picked = this.pick (raw, indexStr);
        return this.safeString (picked.split ('/'), 0);
    }
`;

const splitMethod = (split: string) => `
    head (d: Dict, sep: string): string {
        const expiry = this.safeString (d, 'expiry', '');
        let date = '';
        if (expiry !== '') {
            const parts = ${split};
            date = parts[0];
        }
        return 'D_' + date;
    }
    run (d: Dict, sep: string) {
        const got = this.head (d, sep);
        return this.safeString (got.split ('/'), 0);
    }
`;

// the real method needs its venue layout (base class in base/Exchange.ts) for its parameters to be typed
function emitVenue (name: string, body: string): string {
    const root = path.join (tmp, name, 'ts', 'src');
    fs.mkdirSync (path.join (root, 'base'), { recursive: true });
    fs.mkdirSync (path.join (root, 'prediction'), { recursive: true });
    fs.writeFileSync (path.join (root, 'base', 'Exchange.ts'), `
export type Str = string | undefined;
export type Dict = { [key: string]: any };
export default class Exchange {
    safeString (d: any, k: any, def?: string): Str { return undefined; }
    safeStringLower (d: any, k: any, def?: string): Str { return undefined; }
    parseToInt (s: any): number { return 0; }
    shortenSlug (s: Str): string { return ''; }
    parseOutcomeDescription (s: string): Dict { return {}; }
}
`);
    const file = path.join (root, 'prediction', 'hyperliquid.ts');
    fs.writeFileSync (file, `
import Exchange, { Dict, Str } from '../base/Exchange.js';
export default class hyperliquid extends Exchange {
${body}
}
`);
    const out = makeTranspiler ().transpileGoByPath (file).content;
    return out;
}

describe ('Go in-range []string reads type string locals and returns', () => {
    afterAll (() => fs.rmSync (tmp, { recursive: true, force: true }));

    test ('buildOutcomeParentSymbol returns a Go string and its caller splits natively', () => {
        const out = emitVenue ('real', REAL_METHOD);
        const body = method (out, 'BuildOutcomeParentSymbol');
        expect (body).toMatch (/^\) BuildOutcomeParentSymbol\([^\n]*\) string \{/);
        expect (body).toContain ('thresholds[lastIdx]');
        expect (body).toMatch (/thresholds\[index ?- ?1\]/);
        expect (body).toContain ('thresholds[index]');
        expect (body).toContain ('expiryParts[0]');
        expect (body).toContain ('questionExpiryParts[0]');
        expect (body).not.toContain ('GetValue(thresholds');
        expect (body).not.toContain ('GetValue(expiryParts');
        expect (body).not.toMatch (/func\(\)|\.\(string\)|ToString\(/);
        expect (out).toContain ('strings.Split(parentSymbol, "/")');
    });

    test ('the last else of `k <= 0` / `k >= n` reads both neighbours natively', () => {
        const out = emit ('between', listMethod (`if (n > 0) {
            if (index <= 0) {
                label = 'A_' + xs[0];
            } else if (index >= n) {
                const last = n - 1;
                label = 'B_' + xs[last];
            } else {
                label = 'C_' + xs[index - 1] + '_' + xs[index];
            }
        }`));
        const body = method (out, 'Pick');
        expect (body).toMatch (/^\) Pick\([^\n]*\) string \{/);
        expect (body).toContain ('xs[last]');
        expect (body).toMatch (/xs\[index ?- ?1\]/);
        expect (body).not.toContain ('GetValue(xs');
        expect (out).toContain ('strings.Split(picked, "/")');
    });

    test ('an unproven index keeps the helper', () => {
        const out = emit ('unproven', listMethod (`if (n > 0) {
            if (index <= 0) {
                label = 'A_' + xs[0];
            } else {
                label = 'C_' + xs[index - 1] + '_' + xs[index];
            }
        }`));
        const body = method (out, 'Pick');
        expect (body).toContain ('GetValue(xs, index)');
        expect (body).not.toMatch (/xs\[index/);
    });

    test ('an index compared with another length keeps the helper', () => {
        const out = emit ('otherlength', listMethod (`if (n > 0) {
            if (index <= 0) {
                label = 'A_' + xs[0];
            } else if (index >= parts.length) {
                label = 'B_';
            } else {
                label = 'C_' + xs[index];
            }
        }`));
        expect (method (out, 'Pick')).not.toMatch (/xs\[index/);
    });

    test ('a last index outside the `n > 0` guard keeps the helper', () => {
        const out = emit ('unguarded', listMethod (`const last = n - 1;
        label = 'B_' + xs[last];`));
        const body = method (out, 'Pick');
        expect (body).toContain ('GetValue(xs, last)');
        expect (body).not.toContain ('xs[last]');
    });

    test ('a list that shrinks keeps the helper', () => {
        const out = emit ('shrunk', listMethod (`if (n > 0) {
            if (index <= 0) {
                label = 'A_';
            } else if (index >= n) {
                const last = n - 1;
                xs.pop ();
                label = 'B_' + xs[last];
            } else {
                label = 'C_' + xs[index - 1] + '_' + xs[index];
            }
        }`));
        const body = method (out, 'Pick');
        expect (body).not.toContain ('xs[last]');
        expect (body).not.toMatch (/xs\[index/);
    });

    test ('a reassigned list keeps the helper', () => {
        const out = emit ('rebound', `
    pick (raw: string, indexStr: string): string {
        let xs: string[] = [];
        xs.push (raw);
        const n = xs.length;
        const index = this.parseToInt (indexStr);
        let label: string = '';
        if (n > 0) {
            if (index <= 0) {
                label = 'A_';
            } else if (index >= n) {
                const last = n - 1;
                xs = [];
                label = 'B_' + xs[last];
            } else {
                label = 'C_' + xs[index];
            }
        }
        return 'L_' + label;
    }
    run (raw: string, indexStr: string) {
        const picked = this.pick (raw, indexStr);
        return this.safeString (picked.split ('/'), 0);
    }
`);
        const body = method (out, 'Pick');
        expect (body).not.toContain ('xs[last]');
        expect (body).not.toMatch (/xs\[index/);
    });

    test ('element 0 of a literal split types the local, other separators keep the helper', () => {
        const proven = method (emit ('split-lit', splitMethod ("expiry.split ('-')")), 'Head');
        expect (proven).toMatch (/^\) Head\([^\n]*\) string \{/);
        expect (proven).toContain ('date = parts[0]');
        for (const [ name, split ] of [ [ 'split-var', 'expiry.split (sep)' ], [ 'split-empty', "expiry.split ('')" ] ]) {
            const body = method (emit (name, splitMethod (split)), 'Head');
            expect (body).not.toContain ('date = parts[0]');
            expect (body).toMatch (/^\) Head\([^\n]*\) any \{/);
        }
    });

    test ('element 1 of a literal split keeps the helper', () => {
        const body = method (emit ('split-one', splitMethod ("expiry.split ('-')").replace ('parts[0]', 'parts[1]')), 'Head');
        expect (body).not.toContain ('date = parts[1]');
        expect (body).toMatch (/^\) Head\([^\n]*\) any \{/);
    });
});
