import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

const transpilePrediction = (src: string, rel = 'ts/src/prediction/demo.ts'): string => {
    const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h103g07-'));
    try {
        const file = path.join (tmp, rel);
        fs.mkdirSync (path.dirname (file), { recursive: true });
        fs.writeFileSync (file, src);
        const t = new Transpiler ({ verbose: false, go: {} });
        installCcxtGoHooks (t.goTranspiler);
        return t.transpileGoByPath (file).content;
    } finally {
        fs.rmSync (tmp, { recursive: true, force: true });
    }
};

const PRELUDE =
    'export type Dict = { [key: string]: any };\n' +
    'export type NullableDict = Dict | undefined;\n' +
    'export type List = any[];\n' +
    'export type Str = string | undefined;\n' +
    'export type Int = number | undefined;\n' +
    'export class Base {\n' +
    '    safeList (o: any, k: any, d: any[]): any[];\n' +
    '    safeList (o: any, k: any, d?: any[]): any[] | undefined;\n' +
    '    safeList (o: any, k: any, d: any = undefined): any[] | undefined { return o; }\n' +
    '    safeDict (o: any, k: any, d: any = undefined): any { return o; }\n' +
    '    safeString (o: any, k: any, d: any = undefined): Str { return o; }\n' +
    '    safeNumber (o: any, k: any, d: any = undefined): any { return o; }\n' +
    '    arraySlice (a: any, i: any, j?: any): any[] { return a; }\n' +
    '    parseJson (s: any): any { return s; }\n' +
    '    sortBy (a: any, k: any, d?: any): any[] { return a; }\n' +
    '}\n';

describe ('go: H103-G07 prediction list typing rules', () => {
    test ('bucket map + parse* bounded Dict[] param clears GetArrayLength and GetValue', () => {
        const src = PRELUDE + `
export class SxDemo extends Base {
    fetchEvents (rawMarkets: Dict[]) {
        const grouped: Dict = {};
        const order: string[] = [];
        for (let i = 0; i < rawMarkets.length; i++) {
            const raw = rawMarkets[i];
            const id = this.safeString (raw, 'id');
            if (id === undefined) {
                continue;
            }
            if (!(id in grouped)) {
                grouped[id] = [];
                order.push (id);
            }
            grouped[id].push (raw);
        }
        const out: any[] = [];
        for (let i = 0; i < order.length; i++) {
            const fid = order[i];
            out.push (this.parseEvent (fid, grouped[fid]));
        }
        return out;
    }
    parseEvent (fixtureId: string, rawMarkets: Dict[]): Dict {
        const n = rawMarkets.length;
        const list: any[] = [];
        for (let i = 0; i < n; i++) {
            const raw = rawMarkets[i];
            list.push (this.safeString (raw, 'name'));
        }
        return { 'id': fixtureId, 'list': list };
    }
}
`;
        const out = transpilePrediction (src);
        expect (out).toContain ('var grouped map[string][]any = map[string][]any{}');
        expect (out).toContain ('grouped[*id] = append(grouped[*id], raw)');
        expect (out).toContain ('ParseEvent(fixtureId string, rawMarkets []any)');
        expect (out).toContain ('var n int = len(rawMarkets)');
        expect (out).toContain ('var raw any = rawMarkets[i]');
        expect (out).not.toContain ('GetArrayLength(');
        expect (out).not.toContain ('GetValue(');
    });

    test ('negative: bucket map escaping whole stays map[string]any', () => {
        const src = PRELUDE + `
export class SxEsc extends Base {
    f (raw: Dict): Dict {
        const grouped: Dict = {};
        const id = 'a';
        grouped[id] = [];
        grouped[id].push (raw);
        return grouped;
    }
}
`;
        const out = transpilePrediction (src);
        expect (out).toContain ('var grouped map[string]any = map[string]any{}');
    });

    test ('defaulted map safeList reassigned by arraySlice clears GetArrayLength without wrap', () => {
        const src = PRELUDE + `
export class ObDemo extends Base {
    makeSides (): Dict {
        return { 'bids': [], 'asks': [] };
    }
    fetchOb (limit: Int): Dict {
        const sides = this.makeSides ();
        let sortedBids = this.safeList (sides, 'bids', []);
        if (limit !== undefined) {
            const n = sortedBids.length;
            if (limit < n) {
                sortedBids = this.arraySlice (sortedBids, 0, limit);
            }
        }
        return { 'bids': sortedBids };
    }
}
`;
        const out = transpilePrediction (src);
        expect (out).toContain ('var sortedBids []any');
        expect (out).toContain ('sortedBids, _ = sides["bids"].([]any)');
        expect (out).toContain ('var n int = len(sortedBids)');
        expect (out).not.toContain ('GetArrayLength(');
        expect (out).not.toContain ('SafeListTyped(');
        expect (out).not.toContain ('SafeListSlice(');
    });

    test ('ternary safeList on Dict param types param and both arms natively', () => {
        const src = PRELUDE + `
export class TernDemo extends Base {
    async fetchSnap (): Promise<Dict> {
        return {};
    }
    async seed (): Promise<void> {
        const snapshot = await this.fetchSnap ();
        this.applySnap (snapshot);
    }
    handleRows (rows: Dict[]) {
        const n = rows.length;
        for (let i = 0; i < n; i++) {
            this.applySnap (rows[i]);
        }
    }
    applySnap (snapshot: Dict): any[] {
        const sides = this.parseSides (snapshot, true);
        return this.safeList (sides, 'bids', []);
    }
    parseSides (snapshot: Dict, isOne: boolean): Dict {
        const own = (isOne) ? this.safeList (snapshot, 'outcomeOne', []) : this.safeList (snapshot, 'outcomeTwo', []);
        const n = own.length;
        return { 'n': n };
    }
}
`;
        const out = transpilePrediction (src);
        expect (out).toContain ('ParseSides(snapshot map[string]any, isOne bool)');
        expect (out).toContain ('ApplySnap(snapshot map[string]any)');
        expect (out).toContain ('var own []any');
        expect (out).toContain ('own, _ = snapshot["outcomeOne"].([]any)');
        expect (out).toContain ('own, _ = snapshot["outcomeTwo"].([]any)');
        expect (out).toContain ('var n int = len(own)');
        expect (out).not.toContain ('GetArrayLength(');
        expect (out).not.toContain ('SafeListTyped(');
    });

    test ('parseJson guarded array local clears GetArrayLength', () => {
        const src = PRELUDE + `
export class PolyDemo extends Base {
    parse (market: Dict): any[] {
        let labels: any[] = [];
        const parsed = this.parseJson (this.safeString (market, 'outcomes', '[]'));
        if (parsed !== undefined) {
            labels = parsed as any[];
        }
        const n = labels.length;
        const out: any[] = [];
        for (let i = 0; i < labels.length; i++) {
            out.push (this.safeString (labels, i));
        }
        return out;
    }
}
`;
        const out = transpilePrediction (src);
        expect (out).toContain ('var labels []any = []any{}');
        expect (out).toContain ('if parsedList, isArr := parsed.([]any); isArr {');
        expect (out).toContain ('var n int = len(labels)');
        expect (out).toContain ('i < len(labels)');
        expect (out).not.toContain ('GetArrayLength(');
    });

    test ('negative: parseJson local assigned from non-parseJson stays boxed', () => {
        const src = PRELUDE + `
export class PolyNeg extends Base {
    parse (other: any): number {
        let labels: any[] = [];
        if (other !== undefined) {
            labels = other as any[];
        }
        return labels.length;
    }
}
`;
        const out = transpilePrediction (src);
        expect (out).toContain ('var labels any = []any{}');
    });

    test ('nested safeList on map and NullableDict clears GetArrayLength and GetValue', () => {
        const src = PRELUDE + `
export class MyriadDemo extends Base {
    run (response: Dict): any[] {
        const outcomeId = this.safeString (response, 'outcomeId');
        let chart: NullableDict = undefined;
        const bucket: Dict = this.safeDict (response, 'b', {});
        let points: Dict[] = this.safeList (chart, 'prices', this.safeList (chart, 'data', []));
        const pointsLength = points.length;
        if (pointsLength === 0) {
            points = this.safeList (bucket, outcomeId, this.safeList (bucket, 'data', [])) as any[];
        }
        const out: any[] = [];
        for (let i = 0; i < points.length; i++) {
            const point = points[i];
            out.push (point);
        }
        return out;
    }
}
`;
        const out = transpilePrediction (src);
        expect (out).toContain ('var points []any');
        expect (out).toContain ('var pointsLength int = len(points)');
        expect (out).toContain ('i < len(points)');
        expect (out).toContain ('var point any = points[i]');
        expect (out).not.toContain ('GetArrayLength(');
        expect (out).not.toContain ('GetValue(');
    });

    test ('limitless nested safeList + aliased map/list rebind clears GetArrayLength', () => {
        const src = PRELUDE + `
export interface LimitlessDemo {
    publicGetHistorical (params?: Dict): Promise<any>;
}
export class LimitlessDemo extends Base {
    async fetchOhlcv (outcomeLabel: Str): Promise<any[]> {
        const response = await this.publicGetHistorical ({});
        let responseRows: List = [];
        if (Array.isArray (response)) {
            responseRows = response;
        }
        const rawHistory = this.safeList (response, 'data', this.safeList (response, 'prices', responseRows));
        let history: any[] = rawHistory;
        const rawHistoryLength = rawHistory.length;
        if (rawHistoryLength > 0) {
            const first = this.safeDict (rawHistory, 0, {});
            const firstPrices = this.safeList (first, 'prices');
            if (firstPrices !== undefined) {
                let selectedSeries: Dict = first;
                for (let i = 0; i < rawHistoryLength; i++) {
                    const series = this.safeDict (rawHistory, i, {});
                    if (outcomeLabel !== undefined) {
                        selectedSeries = series;
                        break;
                    }
                }
                history = this.safeList (selectedSeries, 'prices', []);
            }
        }
        const out: any[] = [];
        for (let i = 0; i < history.length; i++) {
            out.push (this.safeDict (history, i));
        }
        return out;
    }
}
`;
        const out = transpilePrediction (src);
        expect (out).toContain ('var rawHistory []any');
        expect (out).toContain ('var history []any = rawHistory');
        expect (out).toContain ('var rawHistoryLength int = len(rawHistory)');
        expect (out).toContain ('var selectedSeries map[string]any = first');
        expect (out).toContain ('history, _ = selectedSeries["prices"].([]any)');
        expect (out).toContain ('i < len(history)');
        expect (out).not.toContain ('GetArrayLength(');
    });

    test ('defaulted safeList on typed params lowers to comma-ok slice read', () => {
        const src = PRELUDE + `
export class ParamNeg extends Base {
    f (params: Dict = {}): Dict {
        let xs = this.safeList (params, 'bids', []);
        xs = this.arraySlice (xs, 0, 1);
        return { 'n': xs.length };
    }
}
`;
        const out = transpilePrediction (src);
        expect (out).toContain ('var xs, _ = params["bids"].([]any)');
        expect (out).toContain ('"n": len(xs)');
        expect (out).not.toContain ('SafeListTyped(');
    });

    test ('negative: ternary safeList with non-bool condition stays boxed', () => {
        const src = PRELUDE + `
export class TernNeg extends Base {
    f (cond: any): number {
        const snap: Dict = {};
        const xs = cond ? this.safeList (snap, 'a', []) : this.safeList (snap, 'b', []);
        return xs.length;
    }
}
`;
        const out = transpilePrediction (src);
        expect (out).toContain ('var xs any');
    });

    test ('negative: nested safeList on untyped param stays boxed', () => {
        const src = PRELUDE + `
export class NestNeg extends Base {
    f (resp: any): number {
        const pts = this.safeList (resp, 'prices', this.safeList (resp, 'data', []));
        return pts.length;
    }
}
`;
        const out = transpilePrediction (src);
        expect (out).not.toContain ('respMap, isMap :=');
    });
});
