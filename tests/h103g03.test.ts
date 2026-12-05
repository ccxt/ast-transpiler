import fs from 'fs';
import os from 'os';
import path from 'path';
import { Transpiler, installCcxtGoHooks } from '../src/transpiler';

describe ('go: BaseExchange native dict/key reads without GetValue', () => {
    const transpile = (src: string, rel = 'ts/src/base/Exchange.ts', extraCfg: any = {}): string => {
        const tmp = fs.mkdtempSync (path.join (process.env.TMPDIR || os.tmpdir (), 'h103g03-'));
        try {
            const file = path.join (tmp, rel);
            fs.mkdirSync (path.dirname (file), { recursive: true });
            fs.writeFileSync (file, src);
            const t = new Transpiler ({ verbose: false, go: extraCfg });
            installCcxtGoHooks (t.goTranspiler);
            return t.transpileGoByPath (file).content;
        } finally {
            fs.rmSync (tmp, { recursive: true, force: true });
        }
    };

    test ('positive: featuresMapper reads featuresObj[key] natively and keeps nil compare native', () => {
        const src = 'export type Dict = { [key: string]: any };\n' +
            'export type Str = string | undefined;\n' +
            'export class BaseExchange {\n' +
            '    safeDict (o: any, k: any, d: any = undefined): any { return o; }\n' +
            '    inArray (x: any, a: any): boolean { return false; }\n' +
            '    featuresMapper (initialFeatures: Dict, marketType: string, subType: Str = undefined): any {\n' +
            '        let featuresObj = this.safeDict (initialFeatures, marketType);\n' +
            '        if (featuresObj === undefined) { return undefined; }\n' +
            '        const keys = Object.keys (featuresObj);\n' +
            '        for (let i = 0; i < keys.length; i++) {\n' +
            '            const key = keys[i];\n' +
            '            const featureBlock = featuresObj[key];\n' +
            '            if (!this.inArray (key, [ \'sandbox\' ]) && featureBlock !== undefined) {\n' +
            '                if (!(\'symbolRequired\' in featureBlock)) {\n' +
            '                    featureBlock[\'symbolRequired\'] = false;\n' +
            '                }\n' +
            '            }\n' +
            '        }\n' +
            '        return featuresObj;\n' +
            '    }\n' +
            '}\n';
        const out = transpile (src, 'ts/src/base/Exchange.ts', { 'unifiedStringParams': { 'featuresMapper': [ 1 ] } });
        expect (out).toContain ('var featureBlock any = featuresObj[key]');
        expect (out).not.toContain ('GetValue(featuresObj, key)');
        expect (out).not.toContain ('IsEqual(featureBlock, nil)');
    });

    test ('negative: featuresMapper in another class does not fire BaseExchange rule', () => {
        const src = 'export type Dict = { [key: string]: any };\n' +
            'export class SomeVenue {\n' +
            '    featuresMapper (featuresObj: any, key: string): any {\n' +
            '        const featureBlock = featuresObj[key];\n' +
            '        return featureBlock;\n' +
            '    }\n' +
            '}\n';
        const out = transpile (src, 'ts/src/somevenue.ts', { 'unifiedStringParams': { 'featuresMapper': [ 1 ] } });
        expect (out).toContain ('GetValue(featuresObj, key)');
    });

    test ('positive: addKeyInArrayItems reads objDict[key] natively with native nil compare', () => {
        const src = 'export type Dict = { [key: string]: any };\n' +
            'export class BaseExchange {\n' +
            '    extend (...args: any[]): Dict { return {}; }\n' +
            '    addKeyInArrayItems (obj: Dict, keyName: string): Dict[] {\n' +
            '        const result: Dict[] = [];\n' +
            '        const objDict: Dict = this.extend ({}, obj);\n' +
            '        const keys = Object.keys (objDict);\n' +
            '        for (let i = 0; i < keys.length; i++) {\n' +
            '            const key = keys[i];\n' +
            '            const item = obj[key];\n' +
            '            if (item === undefined) { continue; }\n' +
            '            const itemWithKey = this.extend ({}, item);\n' +
            '            itemWithKey[keyName] = key;\n' +
            '            result.push (itemWithKey);\n' +
            '        }\n' +
            '        return result;\n' +
            '    }\n' +
            '}\n';
        const out = transpile (src, 'ts/src/base/Exchange.ts', { 'unifiedStringParams': { 'addKeyInArrayItems': [ 1 ] } });
        expect (out).toContain ('var item any = objDict[key]');
        expect (out).toContain ('if item == nil');
        expect (out).not.toContain ('GetValue(obj, key)');
        expect (out).not.toContain ('IsEqual(item, nil)');
    });

    test ('negative: addKeyInArrayItems mutated objDict keeps GetValue', () => {
        const src = 'export type Dict = { [key: string]: any };\n' +
            'export class BaseExchange {\n' +
            '    extend (...args: any[]): Dict { return {}; }\n' +
            '    addKeyInArrayItems (obj: Dict, keyName: string): Dict[] {\n' +
            '        const objDict: Dict = this.extend ({}, obj);\n' +
            '        objDict[\'extra\'] = 1;\n' +
            '        const keys = Object.keys (objDict);\n' +
            '        const key = keys[0];\n' +
            '        const item = obj[key];\n' +
            '        return [ item ];\n' +
            '    }\n' +
            '}\n';
        const out = transpile (src, 'ts/src/base/Exchange.ts', { 'unifiedStringParams': { 'addKeyInArrayItems': [ 1 ] } });
        expect (out).toContain ('GetValue(obj, key)');
    });

    test ('positive: calculateFeeWithRate types market via comma-ok and reads spot/key natively', () => {
        const src = 'export type Dict = { [key: string]: any };\n' +
            'export type Str = string | undefined;\n' +
            'export class BaseExchange {\n' +
            '    markets: Dict = {};\n' +
            '    safeDict (o: any, k: any, d: any = undefined): Dict { return o; }\n' +
            '    calculateFeeWithRate (symbol: string, type: string, side: string, amount: number, price: number): any {\n' +
            '        const markets = this.markets;\n' +
            '        const market = this.safeDict (markets, symbol, {});\n' +
            '        let key: Str = undefined;\n' +
            '        if (side === \'buy\') {\n' +
            '            key = \'quote\';\n' +
            '        } else {\n' +
            '            key = \'base\';\n' +
            '        }\n' +
            '        if (market[\'spot\'] !== true) {\n' +
            '            key = \'settle\';\n' +
            '        }\n' +
            '        return { \'currency\': market[key as string] };\n' +
            '    }\n' +
            '}\n';
        const out = transpile (src, 'ts/src/base/Exchange.ts', {
            'unifiedStringParams': { 'calculateFeeWithRate': [ 0, 1, 2 ] },
            'unifiedFloat64Params': { 'calculateFeeWithRate': [ 3, 4 ] },
        });
        expect (out).toContain ('market, _ = markets[symbol].(map[string]any)');
        expect (out).toContain ('if market["spot"] != true');
        expect (out).toContain ('"currency": market[key]');
        expect (out).not.toContain ('GetValue(market');
        expect (out).not.toContain ('SafeDictMap(');
        expect (out).not.toContain ('IsEqual(market');
    });

    test ('calculateFeeWithRate mutated market lowers SafeDictMap to comma-ok with nil fallback', () => {
        const src = 'export type Dict = { [key: string]: any };\n' +
            'export class BaseExchange {\n' +
            '    markets: Dict = {};\n' +
            '    safeDict (o: any, k: any, d: any = undefined): any { return o; }\n' +
            '    calculateFeeWithRate (symbol: string, type: string, side: string, amount: number, price: number): any {\n' +
            '        const markets = this.markets;\n' +
            '        const market = this.safeDict (markets, symbol, {});\n' +
            '        market[\'spot\'] = false;\n' +
            '        return market[\'spot\'];\n' +
            '    }\n' +
            '}\n';
        const out = transpile (src, 'ts/src/base/Exchange.ts', {
            'unifiedStringParams': { 'calculateFeeWithRate': [ 0, 1, 2 ] },
            'unifiedFloat64Params': { 'calculateFeeWithRate': [ 3, 4 ] },
        });
        expect (out).toContain ('market, _ = markets[symbol].(map[string]any)');
        expect (out).toContain ('market = map[string]any{}');
        expect (out).toContain ('market["spot"] = false');
        expect (out).not.toContain ('SafeDictMap(');
    });

    test ('positive: throwBroadlyMatchedException / findBroadlyMatchedKey and ExceptionsBroad views', () => {
        const src = 'export type Dict = { [key: string]: any };\n' +
            'export type Str = string | undefined;\n' +
            'export class BaseExchange {\n' +
            '    exceptions: Dict = {};\n' +
            '    extend (...args: any[]): Dict { return {}; }\n' +
            '    throwBroadlyMatchedException (broad: Dict, string: Str, message: Str) {\n' +
            '        const broadKey = this.findBroadlyMatchedKey (broad, string);\n' +
            '        if (broadKey !== undefined) {\n' +
            '            throw new broad[broadKey] (message);\n' +
            '        }\n' +
            '    }\n' +
            '    findBroadlyMatchedKey (broad: Dict, errorString: Str): Str {\n' +
            '        const broadDict: Dict = this.extend ({}, broad);\n' +
            '        const keys = Object.keys (broadDict);\n' +
            '        for (let i = 0; i < keys.length; i++) {\n' +
            '            const key = keys[i];\n' +
            '            if (errorString !== undefined) {\n' +
            '                if (errorString.indexOf (key) >= 0) { return key; }\n' +
            '            }\n' +
            '        }\n' +
            '        return undefined;\n' +
            '    }\n' +
            '    useBroad (msg: Str) {\n' +
            '        const b = this.exceptions[\'ws\'][\'broad\'];\n' +
            '        this.throwBroadlyMatchedException (this.exceptions[\'broad\'], msg, msg);\n' +
            '        this.throwBroadlyMatchedException (b, msg, msg);\n' +
            '    }\n' +
            '}\n';
        const out = transpile (src, 'ts/src/base/Exchange.ts', {
            'unifiedNullableStringParams': { 'throwBroadlyMatchedException': [ 1 ], 'findBroadlyMatchedKey': [ 1 ] },
        });
        expect (out).toContain ('ThrowBroadlyMatchedException(broad map[string]func(...any) error, string *string');
        expect (out).toContain ('FindBroadlyMatchedKey(broad map[string]func(...any) error, errorString *string) *string');
        expect (out).toContain ('broadKey := this.FindBroadlyMatchedKey(broad, string)');
        expect (out).toContain ('panic(broad[*broadKey](message))');
        expect (out).toContain ('var b map[string]func(...any) error = this.ExceptionsWsBroad');
        expect (out).toContain ('this.ThrowBroadlyMatchedException(this.ExceptionsBroad,');
        expect (out).not.toContain ('GetValue(broad, broadKey)');
    });

    test ('negative: writing to this.exceptions["broad"] does not rewrite to ExceptionsBroad', () => {
        const src = 'export type Dict = { [key: string]: any };\n' +
            'export class BaseExchange {\n' +
            '    exceptions: Dict = {};\n' +
            '    setBroad (m: Dict) {\n' +
            '        this.exceptions[\'broad\'] = m;\n' +
            '    }\n' +
            '}\n';
        const out = transpile (src, 'ts/src/base/Exchange.ts');
        expect (out).not.toContain ('this.ExceptionsBroad =');
    });

    test ('positive: getListFromObjectValues, filterByArray, filterOutByArray hoist typed row read', () => {
        const src = 'export type Dict = { [key: string]: any };\n' +
            'export class BaseExchange {\n' +
            '    toArray (a: any): any[] { return []; }\n' +
            '    inArray (a: any, b: any): boolean { return false; }\n' +
            '    indexBy (a: any, k: any): Dict { return {}; }\n' +
            '    getListFromObjectValues (objects: any, key: string): string[] {\n' +
            '        const newArray: Dict[] = this.toArray (objects);\n' +
            '        const results: string[] = [];\n' +
            '        for (let i = 0; i < newArray.length; i++) {\n' +
            '            results.push (newArray[i][key]);\n' +
            '        }\n' +
            '        return results;\n' +
            '    }\n' +
            '    filterByArray (objects: any, key: string, values: any = undefined, indexed = true): any {\n' +
            '        const objectsValue: Dict[] = this.toArray (objects);\n' +
            '        const results: Dict[] = [];\n' +
            '        for (let i = 0; i < objectsValue.length; i++) {\n' +
            '            if (this.inArray (objectsValue[i][key], values)) {\n' +
            '                results.push (objectsValue[i]);\n' +
            '            }\n' +
            '        }\n' +
            '        return indexed ? this.indexBy (results, key) : results;\n' +
            '    }\n' +
            '    filterOutByArray (objects: any, key: string, values: any = undefined, indexed = true): any {\n' +
            '        const objectsValue: Dict[] = this.toArray (objects);\n' +
            '        const results: Dict[] = [];\n' +
            '        for (let i = 0; i < objectsValue.length; i++) {\n' +
            '            if (!this.inArray (objectsValue[i][key], values)) {\n' +
            '                results.push (objectsValue[i]);\n' +
            '            }\n' +
            '        }\n' +
            '        return indexed ? this.indexBy (results, key) : results;\n' +
            '    }\n' +
            '}\n';
        const out = transpile (src, 'ts/src/base/Exchange.ts', {
            'unifiedStringParams': { 'getListFromObjectValues': [ 1 ], 'filterByArray': [ 1 ], 'filterOutByArray': [ 1 ] },
        });
        expect (out).toContain ('var item, _ = newArray[i].(map[string]any)');
        expect (out).toContain ('results = append(results, item[key])');
        expect (out).toContain ('var item, _ = objectsValue[i].(map[string]any)');
        expect (out).toContain ('if this.InArray(item[key], values)');
        expect (out).toContain ('if !this.InArray(item[key], values)');
        expect (out).not.toContain ('GetValue(');
    });

    test ('negative: non-string key or other method keeps GetValue on toArray loop', () => {
        const src = 'export type Dict = { [key: string]: any };\n' +
            'export class BaseExchange {\n' +
            '    toArray (a: any): any[] { return []; }\n' +
            '    otherMethod (objects: any, key: string): any[] {\n' +
            '        const newArray: Dict[] = this.toArray (objects);\n' +
            '        const results: any[] = [];\n' +
            '        for (let i = 0; i < newArray.length; i++) {\n' +
            '            results.push (newArray[i][key]);\n' +
            '        }\n' +
            '        return results;\n' +
            '    }\n' +
            '}\n';
        const out = transpile (src, 'ts/src/base/Exchange.ts', {
            'unifiedStringParams': { 'otherMethod': [ 1 ] },
        });
        expect (out).toContain ('GetValue(');
        expect (out).not.toContain ('var item, _ =');
    });

    test ('positive: handWrittenBaseMethods omits checkRequiredCredentials from BaseExchange', () => {
        const src = 'export type Dict = { [key: string]: any };\n' +
            'export class BaseExchange {\n' +
            '    requiredCredentials: Dict = {};\n' +
            '    checkRequiredCredentials (error = true): boolean {\n' +
            '        return true;\n' +
            '    }\n' +
            '    keepMe (): boolean {\n' +
            '        return true;\n' +
            '    }\n' +
            '}\n';
        const out = transpile (src, 'ts/src/base/Exchange.ts', {
            'handWrittenBaseMethods': [ 'loadOrderBook', 'checkRequiredCredentials' ],
        });
        expect (out).not.toContain ('func (this *BaseExchange) CheckRequiredCredentials');
        expect (out).toContain ('func (this *BaseExchange) KeepMe');
    });

    test ('negative: handWrittenBaseMethods does not omit methods from non-BaseExchange classes', () => {
        const src = 'export class SomeVenue {\n' +
            '    checkRequiredCredentials (error = true): boolean { return true; }\n' +
            '}\n';
        const out = transpile (src, 'ts/src/somevenue.ts', {
            'handWrittenBaseMethods': [ 'loadOrderBook', 'checkRequiredCredentials' ],
        });
        expect (out).toContain ('func (this *SomeVenue) CheckRequiredCredentials');
    });

    test ('positive: inferred string ternary default copy passes string to filterByArray without StringArg', () => {
        const src = 'export type Str = string | undefined;\n' +
            'export class Venue {\n' +
            '    filterByArray (a: any, k: string, v: any, idx: boolean): any { return a; }\n' +
            '    parseLeverageTiers (response: any, symbols: any = undefined, marketIdKey: Str = undefined): any {\n' +
            '        const idKey = (marketIdKey === undefined) ? \'symbol\' : marketIdKey;\n' +
            '        return this.filterByArray (response, idKey, symbols, false);\n' +
            '    }\n' +
            '}\n';
        const out = transpile (src, 'ts/src/bybit.ts', {
            'unifiedStringParams': { 'filterByArray': [ 1 ] },
        });
        expect (out).toContain ('var marketIdKey *string = GetArgStringPtr(optionalArgs, 1, nil)');
        expect (out).toContain ('var idKey string');
        expect (out).toContain ('idKey = *marketIdKey');
        expect (out).toContain ('this.FilterByArray(response, idKey, symbols, false)');
        expect (out).not.toContain ('StringArg(idKey)');
    });
});
