import { BaseTranspiler } from "./baseTranspiler.js";
import { SyntaxKind, NodeFlags, type Node, type ParameterDeclaration } from 'typescript/ast';
import { IndexKind, TypeFlags, type Checker, type Program, type Symbol as TsSymbol, type UnionType } from 'typescript/sync';
import {
    isArrayLiteralExpression, isAsExpression, isBinaryExpression, isBlock, isBooleanLiteral, isBreakStatement, isCallExpression, isClassDeclaration, isClassExpression,
    isClassLikeDeclaration, isConditionalExpression, isContinueStatement, isDeleteExpression, isElementAccessExpression, isExpressionStatement, isForStatement, isFunctionExpression,
    isIdentifier, isIfStatement, isMethodDeclaration, isNumericLiteral, isObjectLiteralExpression, isParameterDeclaration, isParenthesizedExpression, isPostfixUnaryExpression,
    isPrefixUnaryExpression, isPropertyAccessExpression, isPropertyDeclaration, isPropertySignatureDeclaration, isReturnStatement, isSourceFile, isSpreadAssignment, isSpreadElement,
    isStringLiteral, isStringLiteralLikeNode, isThrowStatement, isTypeAssertion, isVariableDeclaration, isWhileStatement
} from 'typescript/ast/is';
import { findAncestor, getAllSuperTypeNodes, isFunctionLike } from './tsUtils.js';
import * as csharpTsSync from 'typescript/sync';
import fs from 'fs';
import path from 'path';
const parserConfig = {
    'ELSEIF_TOKEN': 'else if',
    'OBJECT_OPENING': 'new Dictionary<string, object>() {',
    'ARRAY_OPENING_TOKEN': 'new List<object>() {',
    'ARRAY_CLOSING_TOKEN': '}',
    'PROPERTY_ASSIGNMENT_TOKEN': ',',
    'VAR_TOKEN': 'object', // object
    'METHOD_TOKEN': '',
    'PROPERTY_ASSIGNMENT_OPEN': '{',
    'PROPERTY_ASSIGNMENT_CLOSE': '}',
    'SUPER_TOKEN': 'base',
    'SUPER_CALL_TOKEN': 'base',
    'FALSY_WRAPPER_OPEN': 'isTrue(',
    'FALSY_WRAPPER_CLOSE': ')',
    'COMPARISON_WRAPPER_OPEN' : "isEqual(",
    'COMPARISON_WRAPPER_CLOSE' : ")",
    'UKNOWN_PROP_WRAPPER_OPEN': 'this.call(',
    'UNKOWN_PROP_WRAPPER_CLOSE': ')',
    'UKNOWN_PROP_ASYNC_WRAPPER_OPEN': 'this.callAsync(',
    'UNKOWN_PROP_ASYNC_WRAPPER_CLOSE': ')',
    'DYNAMIC_CALL_OPEN': 'callDynamically(',
    'EQUALS_EQUALS_WRAPPER_OPEN': 'isEqual(',
    'EQUALS_EQUALS_WRAPPER_CLOSE': ')',
    'DIFFERENT_WRAPPER_OPEN': '!isEqual(',
    'DIFFERENT_WRAPPER_CLOSE': ')',
    'GREATER_THAN_WRAPPER_OPEN': 'isGreaterThan(',
    'GREATER_THAN_WRAPPER_CLOSE': ')',
    'GREATER_THAN_EQUALS_WRAPPER_OPEN': 'isGreaterThanOrEqual(',
    'GREATER_THAN_EQUALS_WRAPPER_CLOSE': ')',
    'LESS_THAN_WRAPPER_OPEN': 'isLessThan(',
    'LESS_THAN_WRAPPER_CLOSE': ')',
    'LESS_THAN_EQUALS_WRAPPER_OPEN': 'isLessThanOrEqual(',
    'LESS_THAN_EQUALS_WRAPPER_CLOSE': ')',
    'PLUS_WRAPPER_OPEN':'add(',
    'PLUS_WRAPPER_CLOSE':')',
    'MINUS_WRAPPER_OPEN':'subtract(',
    'MINUS_WRAPPER_CLOSE':')',
    'ARRAY_LENGTH_WRAPPER_OPEN': 'getArrayLength(',
    'ARRAY_LENGTH_WRAPPER_CLOSE': ')',
    'DIVIDE_WRAPPER_OPEN': 'divide(',
    'DIVIDE_WRAPPER_CLOSE': ')',
    'MULTIPLY_WRAPPER_OPEN': 'multiply(',
    'MULTIPLY_WRAPPER_CLOSE': ')',
    'INDEXOF_WRAPPER_OPEN': 'getIndexOf(',
    'INDEXOF_WRAPPER_CLOSE': ')',
    'MOD_WRAPPER_OPEN': 'mod(',
    'MOD_WRAPPER_CLOSE': ')',
    'FUNCTION_TOKEN': '',
    'INFER_VAR_TYPE': false,
    'INFER_ARG_TYPE': false,
};
// C# static type of the value each printed helper returns. A local initialised by one of these already holds that concrete type inside its `object` box, so naming the type at the ...
// instance-style calls the printer rewrites unconditionally by method name (`x.toUpperCase()` always prints `((string)x).ToUpper()`, whatever `x` is)
const CSHARP_METHOD_RETURN_TYPES: { [name: string]: string } = {
    'toUpperCase': 'string', 'toLowerCase': 'string', 'toString': 'string', 'trim': 'string', 'toFixed': 'string', 'join': 'string', 'replace': 'string', 'replaceAll': 'string', 'split': 'List<object>',
    'startsWith': 'bool', 'endsWith': 'bool', 'indexOf': 'int', 'search': 'int',
};
// `Object.keys(x)`, `Math.floor(x)`, ... — matched on the full callee text
const CSHARP_STATIC_RETURN_TYPES: { [name: string]: string } = {
    'Object.keys': 'List<object>', 'Object.values': 'List<object>', 'Object.entries': 'List<object>', 'JSON.stringify': 'string', 'Math.floor': 'double', 'Math.ceil': 'double', 'Math.round': 'double',
    'Array.isArray': 'bool', 'Number.isInteger': 'bool',
};
// delegate-valued members of the hand-written C# base (cs/ccxt/base/Exchange.Options.cs): `Func<...>` with this many parameters, so `this.<name>(args)` with that arity is a direct...
const CSHARP_NATIVE_THIS_DELEGATE_ARITY: { [name: string]: number } = { 'proxyUrlCallback': 4, 'proxy_url_callback': 4, 'httpProxyCallback': 4, 'http_proxy_callback': 4, 'httpsProxyCallback': 4, 'https_proxy_callback': 4, 'socksProxyCallback': 4, 'socks_proxy_callback': 4, };
// members the hand-written C# base declares `string` (cs/ccxt/base/Exchange.Options.cs): never a delegate, so a `typeof this.<name> === 'function'` test is constant false
const CSHARP_STRING_DECLARED_FIELDS = [ 'proxy' ];
// base-class helpers whose C# signature is already concrete
const CSHARP_THIS_RETURN_TYPES: { [name: string]: string } = {
    'extend': 'Dictionary<string, object>',
    'deepExtend': 'Dictionary<string, object>',
    'indexBy': 'Dictionary<string, object>',
    'groupBy': 'Dictionary<string, object>',
    'milliseconds': 'Int64',
    'seconds': 'Int64',
    'microseconds': 'Int64',
    'uuid': 'string',
    'hmac': 'string',
    'capitalize': 'string',
    'ymdhms': 'string',
    'yyyymmdd': 'string',
    'json': 'string',
    'inArray': 'bool',
    'valueIsDefined': 'bool',
    // the safe* accessor family: cs/ccxt/base already declares these with a concrete return type (`string? safeString(...)`, `Int64? safeInteger(...)`, `bool? safeBool(...)`, `IDictio...
    'safeString': 'string?',
    'safeString2': 'string?',
    'safeStringN': 'string?',
    'safeStringLower': 'string?',
    'safeStringLower2': 'string?',
    'safeStringLowerN': 'string?',
    'safeStringUpper': 'string?',
    'safeStringUpper2': 'string?',
    'safeStringUpperN': 'string?',
    'safeCurrencyCode': 'string?',
    'safeInteger': 'Int64?',
    'safeInteger2': 'Int64?',
    'safeIntegerN': 'Int64?',
    'safeIntegerProduct': 'Int64?',
    'safeFloat': 'double?',
    'safeFloat2': 'double?',
    'safeFloatN': 'double?',
    // BaseMethods.cs declares these `double?` too (safeNumber 6174, safeNumber2 3857, safeNumberOmitZero 1542); they were the only double-returning accessors left out
    'safeNumber': 'double?',
    'safeNumber2': 'double?',
    'safeNumberOmitZero': 'double?',
    'safeNumberN': 'double?',
    'safeBool': 'bool?',
    'safeBool2': 'bool?',
    'safeBoolN': 'bool?',
    'safeDict': 'IDictionary<string, object>',
    'safeDict2': 'IDictionary<string, object>',
    'safeDictN': 'IDictionary<string, object>',
    'safeList': 'List<object>',
    'safeList2': 'List<object>',
    'safeListN': 'List<object>',
};
// helpers whose C# signature is `object` (safeValue, getValue, parseInt, add, slice, safeTimestamp, ...) are deliberately absent above: their box holds a value the printer cannot ...
// this.<name>(...) base methods whose printed C# signature is a concrete numeric value the tables above do not carry: `int precisionFromString(object)` (Exchange.Number.cs) and `I...
const CSHARP_NATIVE_NUMERIC_THIS_KINDS: { [name: string]: string } = { 'precisionFromString': 'int', 'parseToInt': 'Int64?', };
// the safe* accessor names of the table above: a local initialised by one of them gets the extra sink guards of csharpLocalIsSafeToType (list-only methods, hard `(string)` casts, ...
const CSHARP_SAFE_ACCESSOR_NAMES = Object.keys(CSHARP_THIS_RETURN_TYPES).filter((name) => name.startsWith('safe'));
// hand-written `cs/ccxt/base` producers whose C# signature is a string box (verified against the declarations: decimalToPrecision/numberToString/implodeParams/totp/intToBase16/bin...
const CSHARP_PRINTED_STRING_HELPERS = new Set([ 'decimalToPrecision', 'numberToString', 'implodeParams', 'totp', 'intToBase16', 'binaryToBase16', 'stringToBase64', 'uuid22', 'amountToPrecision', 'priceToPrecision', 'costToPrecision', ]);
// calls whose C# signature is a hand-written `bool` (isTrue, isEqual, isGreaterThan, ..., inOp in cs/ccxt/base/Exchange.TranspileHelpers.cs; emitted for the comparison operators, ...
// method -> index of the parameter the request / response pipeline hands parsed JSON or a JSON-shaped request body
const CSHARP_JSON_BOX_PARAMS: { [name: string]: number } = { 'handleErrors': 6, 'sign': 3, 'calculateRateLimiterCost': 3 };
const CSHARP_BOOLEAN_PRINTED_CALLS = [ 'isTrue', 'isEqual', 'isGreaterThan', 'isGreaterThanOrEqual', 'isLessThan', 'isLessThanOrEqual', 'inOp', ];
// a transpiled parameter or local can literally be named `bool`, which would turn `bool x = ...` into a reference to that value instead of the type. `string` and `object` are alre...
const CSHARP_TYPE_NAMES = [ 'string', 'bool', 'int', 'long', 'Int64', 'double', 'object', 'List', 'IList', 'Dictionary', 'IDictionary', 'var' ];
// joins a receiver's printed text with a literal key in the `key in recv` guard index
const GUARD_KEY_SEPARATOR = "\u0000";
// C# kinds a comparison can be printed natively on: the runtime isLessThan family compares two boxes of one kind with the conversions the C# operator applies too. `double` keeps o...
const CSHARP_NUMERIC_KINDS = [ 'int', 'Int64', 'double' ];
// numeric kinds a printed call result can carry (with the nullable spellings the safe* accessors and parseToInt use), for the equality path only
const CSHARP_NUMERIC_VALUE_KINDS = [ 'int', 'Int64', 'Int64?', 'double', 'double?' ];
// the printed types a later write of a nullable scalar local may store without changing the runtime box: the non-null twin converts implicitly and a `Nullable<T>` boxes as its `T`
const CSHARP_NULLABLE_WIDENING: { [name: string]: string[] } = { 'string?': [ 'string' ], 'bool?': [ 'bool' ], 'Int64?': [ 'Int64', 'int' ], 'double?': [ 'double', 'Int64', 'int' ], };
// option keys documented as booleans, each written only as a bool (the venue's `options` entry or the parameter default): a read on them answers a bool whenever its default argume...
const CSHARP_BOOL_OPTION_KEYS = [ 'useDepthEndpoint', 'warnOnCancelAllOrdersWithOutcome', 'paginate', 'removeRepeated' ];
// integer kinds the helper normalises to Int64 (normalizeIntIfNeeded), the same widening the C# operator applies to an int next to a long, so a mixed pair prints the identical com...
const CSHARP_INTEGER_KINDS = [ 'int', 'Int64' ];
const CSHARP_NATIVE_COMPARISON_TOKENS = { [SyntaxKind.LessThanToken]: '<', [SyntaxKind.GreaterThanToken]: '>', [SyntaxKind.LessThanEqualsToken]: '<=', [SyntaxKind.GreaterThanEqualsToken]: '>=', };
// C# kinds where Math.Min/Max may replace mathMin/mathMax: the helper reads both boxes via Convert.ToDouble and returns an ORIGINAL box, so only integer kinds give the same value ...
const CSHARP_MINMAX_NATIVE_KINDS = [ 'int', 'Int64' ];
// the `this.safe*` readers whose key (argument 1) a for-counter may feed: they normalise the box
const CSHARP_COUNTER_KEYED_CALLS = [ 'safeDict', 'safeList', 'safeValue', 'safeString', 'safeInteger', 'safeNumber' ];
const CSHARP_EQUALITY_TOKENS = [ SyntaxKind.EqualsEqualsToken, SyntaxKind.EqualsEqualsEqualsToken, SyntaxKind.ExclamationEqualsToken, SyntaxKind.ExclamationEqualsEqualsToken ];
const CSHARP_COUNTER_COMPARISONS = [
    SyntaxKind.LessThanToken, SyntaxKind.LessThanEqualsToken, SyntaxKind.GreaterThanToken, SyntaxKind.GreaterThanEqualsToken,
    SyntaxKind.EqualsEqualsToken, SyntaxKind.EqualsEqualsEqualsToken, SyntaxKind.ExclamationEqualsToken, SyntaxKind.ExclamationEqualsEqualsToken,
];
// kinds a native slice clamp can reproduce: the integer ones, and the nullable spellings whose null the helper truncates to 0
const CSHARP_SLICE_BOUND_KINDS = [ 'int', 'Int64', 'int?', 'Int64?' ];
// every binary operator that writes its left operand (typescript6 has no First/LastAssignmentOperator range to test against), used by the element-access loop guards below
const CSHARP_ASSIGNMENT_OPERATOR_KINDS = [
    SyntaxKind.EqualsToken, SyntaxKind.PlusEqualsToken, SyntaxKind.MinusEqualsToken, SyntaxKind.AsteriskEqualsToken, SyntaxKind.AsteriskAsteriskEqualsToken, SyntaxKind.SlashEqualsToken,
    SyntaxKind.PercentEqualsToken, SyntaxKind.LessThanLessThanEqualsToken, SyntaxKind.GreaterThanGreaterThanEqualsToken, SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken, SyntaxKind.AmpersandEqualsToken,
    SyntaxKind.BarEqualsToken, SyntaxKind.CaretEqualsToken, SyntaxKind.BarBarEqualsToken, SyntaxKind.AmpersandAmpersandEqualsToken, SyntaxKind.QuestionQuestionEqualsToken,
];
// a member of the hand-written runtime as the embedding build layer reads it from the C# declaration. `type` is the declared type text and `initializer` its initializer; `routed` ...
export interface CsharpDeclaredMember {
    type: string;
    initializer?: string;
    routed?: boolean;
    refresh?: string;
    views?: { [key: string]: { view: string, sections?: string } };
    dictView?: string;
}
// the printer reads the hand-written runtime's member declarations from a ccxt checkout (`<root>/cs/ccxt/base/Exchange.Options.cs` for `this.<name>`, `<root>/cs/ccxt/ws/Client.cs`...
const CSHARP_DECLARED_MEMBER_FILES = { 'this': [ 'cs', 'ccxt', 'base', 'Exchange.Options.cs' ], 'client': [ 'cs', 'ccxt', 'ws', 'Client.cs' ], };
const CSHARP_DECLARED_MEMBER_CLASS = { 'this': undefined, 'client': 'class WebSocketClient' };
const CSHARP_DECLARED_TYPE = '[A-Za-z_][\\w.]*(?:<[^(){}=;]*?>)?(?:\\[\\])?\\??';
const CSHARP_DECLARED_LINE = new RegExp('^[ \\t]*public[ \\t]+(?:(?:static|readonly|virtual|override|new|unsafe)[ \\t]+)*(' + CSHARP_DECLARED_TYPE + ')[ \\t]+([A-Za-z_]\\w*)[ \\t]*(.*)$');
const csharpDeclaredMemberTables = new Map<string, Map<string, CsharpDeclaredMember>>();
const csharpDeclaredMethodTables = new Map<string, Map<string, Set<string>>>();
// the ccxt checkout root of a source file under `<root>/ts/src/` (a relative name resolves from the cwd)
function csharpRuntimeRoot(node): string | undefined {
    const fileName = String(node?.getSourceFile?.()?.fileName ?? '').replace(/\\/g, '/');
    const marker = 'ts/src/';
    const at = fileName.lastIndexOf(marker);
    if (at < 0 || (at > 0 && fileName[at - 1] !== '/')) { return undefined; }
    return path.resolve(fileName.substring(0, at) || '.');
}
function csharpBraceBlock(lines: string[], from: number): string {
    let depth = 0;
    let seen = false;
    let text = '';
    for (let i = from; i < lines.length; i++) { text += lines[i] + '\n'; for (const ch of lines[i]) { if (ch === '{') { depth++; seen = true; } else if (ch === '}') { depth--; } } if (seen && depth <= 0) { break; } }
    return text;
}
function csharpReadDeclaredMembers(root: string, owner: 'this' | 'client'): Map<string, CsharpDeclaredMember> {
    const file = path.join(root, ...CSHARP_DECLARED_MEMBER_FILES[owner]);
    const cached = csharpDeclaredMemberTables.get(file);
    if (cached !== undefined) { return cached; }
    const table = new Map<string, CsharpDeclaredMember>();
    csharpDeclaredMemberTables.set(file, table);
    let content: string;
    try {
        content = fs.readFileSync(file, 'utf8');
    } catch (e) {
        return table; // no hand-written declaration to read: every member keeps the helpers
    }
    const whole = content;
    const marker = CSHARP_DECLARED_MEMBER_CLASS[owner];
    if (marker !== undefined) { const at = content.indexOf(marker); content = (at < 0) ? '' : content.slice(at); }
    const lines = content.split('\n');
    const members = new Map<string, { type: string, initializer?: string, routed: boolean, body?: string }>();
    for (let i = 0; i < lines.length; i++) {
        const match = CSHARP_DECLARED_LINE.exec(lines[i]);
        if (match === null || /^(?:class|enum|interface|struct|delegate|event|const)$/.test(match[1])) { continue; }
        const [ , type, name, rest ] = match;
        if (rest.startsWith('(')) {
            continue; // a method
        }
        let initializer: string | undefined;
        let routed = false;
        let body: string | undefined;
        if (rest.startsWith('=')) {
            initializer = rest.slice(1).replace(/;.*$/, '').trim();
        } else if (rest.startsWith('{')) {
            const block = csharpBraceBlock(lines, i);
            body = block;
            routed = block.includes('wrapWsCache');
            const after = /\}\s*=\s*([^;]*);/.exec(block.split('\n')[0]);
            initializer = (after === null) ? undefined : after[1].trim();
        } else if (rest === '') { body = csharpBraceBlock(lines, i + 1); routed = body.includes('wrapWsCache'); }
        if (!members.has(name)) { members.set(name, { type: type.replace(/\s+/g, ' ').trim(), initializer, routed, body }); }
    }
    const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
    for (const [ name, declared ] of members) {
        const entry: CsharpDeclaredMember = { type: declared.type, initializer: declared.initializer, routed: declared.routed };
        const views: { [key: string]: { view: string, sections?: string } } = {};
        for (const [ view, other ] of members) {
            const match = new RegExp('^' + name + '([A-Z]\\w*)Sections$').exec(view);
            if (match !== null && /^Dictionary<string,\s*IDictionary<string,\s*object>>$/.test(other.type)) { views[match[1].charAt(0).toLowerCase() + match[1].slice(1)] = { view: name + match[1], sections: view }; }
        }
        // a getter-only `<name><Key>` dictionary property reading `this.<name>`'s literal entry (exceptionsWs -> exceptions['ws'])
        for (const [ view, other ] of members) {
            const match = new RegExp('^' + name + '([A-Z]\\w*)$').exec(view);
            const key = (match === null) ? '' : match[1].charAt(0).toLowerCase() + match[1].slice(1);
            if (match !== null && views[key] === undefined && /^IDictionary<string,\s*object>$/.test(other.type) && other.body !== undefined
                && !/\bset\b/.test(other.body) && other.body.includes('this.' + name) && other.body.includes('ContainsKey("' + key + '")')) {
                views[key] = { view };
            }
        }
        if (Object.keys(views).length > 0) { entry.views = views; }
        // an `object` member with a declared `<name>Dict` property typed as the string-keyed dictionary
        const dictView = members.get(name + 'Dict');
        if (declared.type === 'object' && dictView !== undefined && /^IDictionary<string,\s*object>$/.test(dictView.type)) { entry.dictView = name + 'Dict'; }
        if (new RegExp('public\\s+void\\s+Refresh' + capital(name) + 'Views\\s*\\(\\s*\\)').test(whole)) { entry.refresh = 'Refresh' + capital(name) + 'Views'; }
        table.set(name, entry);
    }
    return table;
}
// the return types the NON-generated files of <root>/cs/ccxt/base declare per method name
function csharpReadDeclaredMethodReturns(root: string): Map<string, Set<string>> {
    const folder = path.join(root, 'cs', 'ccxt', 'base');
    const cached = csharpDeclaredMethodTables.get(folder);
    if (cached !== undefined) { return cached; }
    const table = new Map<string, Set<string>>();
    csharpDeclaredMethodTables.set(folder, table);
    let names: string[] = [];
    try { names = fs.readdirSync(folder).filter((file) => file.endsWith('.cs')); } catch (e) { return table; }
    for (const file of names) {
        let content: string;
        try { content = fs.readFileSync(path.join(folder, file), 'utf8'); } catch (e) { continue; }
        if (content.includes('PLEASE DO NOT EDIT THIS FILE, IT IS GENERATED')) {
            continue; // generated: the TS annotation drives these signatures
        }
        for (const line of content.split('\n')) {
            const match = CSHARP_DECLARED_LINE.exec(line);
            if (match !== null && match[3].startsWith('(')) { const seen = table.get(match[2]) ?? new Set<string>(); seen.add(match[1].replace(/\s+/g, ' ').trim()); table.set(match[2], seen); }
        }
    }
    return table;
}
// hand-written BaseExchange fields whose C# declaration already is a concrete dictionary/list (cs/ccxt/base/Exchange.Options.cs): a read of the field carries that static type, so ...
const CSHARP_NATIVE_FIELDS: { [name: string]: string } = {
    'options': 'ConcurrentDictionary<string, object>', 'has': 'Dictionary<string, object>', 'features': 'Dictionary<string, object>', 'httpExceptions': 'Dictionary<string, object>',
    'markets_by_id': 'IDictionary<string, object>', 'symbols': 'List<object>', 'codes': 'List<object>', 'ids': 'List<object>',
};
// hand-written BaseExchange fields declared `object` that always box a dictionary (dict / CustomConcurrentDictionary<string, object>): the member needs the same `(IDictionary<stri...
const CSHARP_OBJECT_DICT_FIELDS = [ 'urls', 'tickers', 'bidsasks', 'orderbooks', 'ohlcvs', 'trades', 'markets', 'currencies', 'currencies_by_id', 'exceptions' ];
// Hand-written BaseExchange fields whose reads print natively although the key may be absent: `has`/`options` are concrete dictionaries; `urls`, `markets`, `exceptions` are `objec...
const CSHARP_MISSING_KEY_FIELDS_NATIVE = [ 'has', 'options', 'urls', 'markets', 'exceptions' ];
// the collection kind of a declared C# type: the string-keyed dictionaries and the object lists the helpers (getValue / inOp / getArrayLength) have native member twins for
const CSHARP_DICT_DECLARATION = /^(?:ccxt\.pro\.)?(?:(?:I|Concurrent)?Dictionary<string,\s*object>|OwnedTable<object>|dict)$/;
const CSHARP_LIST_DECLARATION = /^I?List<object>$/;
// hand-written BaseExchange members declared `IDictionary<string, object>` (cs/ccxt/base/Exchange.Options.cs): the `(IDictionary<string, object>)` cast on a read is an identity co...
const CSHARP_DECLARED_DICT_FIELDS = [ 'requiredCredentials' ];
// typed dictionary views the hand-written base declares over a member that stays `object` (Exchange.Options.cs): `currencies` -> `currenciesDict` (every writer stores a string-key...
const CSHARP_DICT_FIELD_VIEWS: { [field: string]: string } = { 'currencies': 'currenciesDict' };
const CSHARP_DICT_ENTRY_VIEWS: { [field: string]: { [key: string]: string } } = { 'urls': { 'api': 'urlsApi' } };
// hand-written members declared `IDictionary<string, object>` whose copy into a local names the declared type
const CSHARP_DECLARED_DICT_COPY_FIELDS = [ 'currencies_by_id' ];
// Hand-written BaseExchange / PredictionExchange fields declared as C# reference types: the field holds a reference box, so a null comparison is exactly the isEqual(field, null) b...
const CSHARP_REFERENCE_FIELDS_NATIVE = [
    'id', 'hostname', 'apiKey', 'secret', 'password', 'uid', 'accountId', 'login', 'privateKey', 'walletAddress', 'twofa', 'proxy', 'proxyUrl', 'proxy_url', 'proxyUrlCallback', 'proxy_url_callback',
    'last_http_response', 'markets', 'markets_by_id', 'features', 'tickers', 'bidsasks', 'ohlcvs', 'trades', 'orders', 'myTrades', 'positions', 'liquidations', 'balance', 'accounts', 'currencies',
    'currencies_by_id', 'outcomes', 'outcomes_by_id', 'events', 'events_by_slug', 'clients', 'ids', 'tokenBucket',
];
// hand-written BaseExchange fields declared `bool` (cs/ccxt/base/Exchange.Options.cs, e.g. `public bool newUpdates;` / `public bool verbose { get; set; }`): a `this.<name>` read i...
const CSHARP_NATIVE_BOOL_FIELDS = [ 'alias', 'certified', 'enableRateLimit', 'isSandboxModeEnabled', 'newUpdates', 'pro', 'reduceFees', 'reloadingMarkets', 'returnResponseHeaders', 'substituteCommonCurrencyCodes', 'verbose', ];
// hand-written BaseExchange fields declared a non-nullable C# number (Exchange.Options.cs): `public double rateLimit = 2000;` / `public double rollingWindowSize = 0.0;`. A read of...
const CSHARP_SCALAR_FIELD_KINDS: { [name: string]: string } = { 'rateLimit': 'double', 'rollingWindowSize': 'double', 'fetchHistoryCacheSize': 'int', 'minFundingAddressLength': 'int', };
// arithmetic prints that still call a runtime helper: such an operand is not native arithmetic, so an isEqual around it keeps its own helper too
const CSHARP_HELPER_ARITHMETIC_OPENERS = [ 'mod(', 'add(', 'subtract(', 'multiply(', 'divide(', 'callDynamically(' ];
// a printed expression with the parentheses that wrap the WHOLE text removed (`((a % b))` -> `a % b`)
function csharpStripOuterParens(text: string): string {
    let stripped = text.trim();
    while (stripped.startsWith('(') && stripped.endsWith(')')) {
        let depth = 0;
        let whole = true;
        for (let i = 0; i < stripped.length; i++) { if (stripped[i] === '(') { depth++; } else if (stripped[i] === ')') { depth--; if ((depth === 0) && (i < stripped.length - 1)) { whole = false; break; } } }
        if (!whole) { break; }
        stripped = stripped.substring(1, stripped.length - 1).trim();
    }
    return stripped;
}
// C# collection types this printer can name whose members replace the helpers
const CSHARP_NATIVE_COLLECTION_TYPES = [ 'List<object>', 'IList<object>', 'IReadOnlyList<object>', 'List<Dictionary<string, object>>', 'List<List<ccxt.MarketInterface>>', 'Dictionary<string, object>', 'IDictionary<string, object>' ];
// C# types isEqual's own branches can compare an element with: the box an element read yields is unboxed with `as`, which answers null for every other box
const CSHARP_SCALAR_ELEMENT_BOOL = 1;
const CSHARP_SCALAR_ELEMENT_STRING = 2;
// C# dictionary types this printer can name on a local
const CSHARP_NATIVE_DICTIONARY_TYPES = [ 'Dictionary<string, object>', 'IDictionary<string, object>' ];
// Callees hand-written in cs/ccxt/base returning non-nullable `bool` with no TS declaration to read an annotation from: `isEmpty`, `isJsonEncodedObject`, `isBinaryMessage` and Pre...
const CSHARP_BOOL_CALLEES_NATIVE: { [name: string]: boolean } = {
    'this.isEmpty': true, 'this.isJsonEncodedObject': true, 'this.isBinaryMessage': true, 'Precise.stringGt': true, 'Precise.stringGe': true, 'Precise.stringLt': true, 'Precise.stringLe': true,
    'Precise.stringEq': true, 'Precise.stringEquals': true,
};
// Declared C# types whose `Count` counts exactly what getArrayLength's IList / ICollection branches count. A prefix test: these are named with element types (`List<Order>`, `Dicti...
const CSHARP_COUNT_TYPES = [ 'List<', 'IList<', 'IReadOnlyList<', 'Dictionary<', 'IDictionary<', 'ConcurrentDictionary<' ];
// These helpers' answers depend on the runtime type of their boxes. Each emission below replaces the call only where the printer can name the exact value the helper returns; else ...
// the numeric literal spellings this printer re-reads: decimal digits with an optional fraction (a hex or separator literal prints characters the C# compiler would read differently)
const CSHARP_DECIMAL_LITERAL = /^[0-9]+(\.[0-9]+)?$/;
// the C# source of a double literal holding exactly `value`: String() is the shortest round-trip spelling, and a whole number needs a fraction or an exponent to stay a double
function csharpDoubleLiteral(value) { if (!Number.isFinite(value)) { return undefined; } const text = String(value); return (text.indexOf('.') >= 0 || text.indexOf('e') >= 0) ? text : text + '.0'; }
// the numeric value of a literal operand: a plain literal or one under a unary minus
function csharpLiteralNumericValue(node) {
    if (isNumericLiteral(node)) { return CSHARP_DECIMAL_LITERAL.test(node.text) ? Number(node.text) : undefined; }
    if (isPrefixUnaryExpression(node) && (node.operator === SyntaxKind.MinusToken) && isNumericLiteral(node.operand) && CSHARP_DECIMAL_LITERAL.test(node.operand.text)) { return -Number(node.operand.text); }
    return undefined;
}
// `parseInt(<literal>)` boxes Convert.ToInt64(Math.Floor(Convert.ToDouble(a))): a digits-only string reads as the same number in every culture, so both readings fold into one Int6...
function csharpParseIntLiteralArgument(arg) {
    if (isStringLiteral(arg)) {
        if (!/^[0-9]+$/.test(arg.text)) {
            return undefined; // a sign, a point or an exponent is read with the CURRENT culture
        }
        const value = Number(arg.text);
        return Number.isSafeInteger(value) ? `${value}L` : undefined;
    }
    const numeric = csharpLiteralNumericValue(arg);
    if (numeric === undefined) { return undefined; }
    const floored = Math.floor(numeric);
    if (!Number.isSafeInteger(floored)) { return undefined; }
    return (floored < 0) ? `(${floored}L)` : `${floored}L`;
}
// `parseFloat(<literal>)` boxes Convert.ToDouble(a, InvariantCulture): a plain decimal string and a numeric literal both read as the nearest double, the value the literal spells
function csharpParseFloatLiteralArgument(arg) {
    if (isStringLiteral(arg)) { return CSHARP_DECIMAL_LITERAL.test(arg.text) ? csharpDoubleLiteral(Number(arg.text)) : undefined; }
    const numeric = csharpLiteralNumericValue(arg);
    return (numeric === undefined) ? undefined : csharpDoubleLiteral(numeric);
}
// the value a non-literal slice bound contributes: a nullable one reads 0 when null, the number the helper's truncation answers for a null bound
function csharpSliceBoundValue(bound) { if (bound.kind === 'int?') { return `(${bound.text} ?? 0)`; } if (bound.kind === 'Int64?') { return `(${bound.text} ?? 0L)`; } return bound.text; }
// market/currency row locals: their literal-key reads print natively when the declared table proves a dictionary; the generic declared-collection read rule leaves them alone
const CSHARP_MARKET_RECEIVER_NAMES = [ 'market', 'currency' ];
// base readers that take a dictionary row as their first argument; function kinds that bind their own names
const CSHARP_ELEMENT_ROW_READERS = [ 'safeString', 'safeInteger', 'safeNumber', 'safeFloat', 'safeBool', 'safeDict', 'safeList', 'safeValue', 'safeStringLower', 'safeStringUpper', 'safeIntegerProduct' ];
// the generated implicit-API abstract classes: ts/src/abstract/<ex>.ts and ts/src/abstract/prediction/<ex>.ts
const CSHARP_IMPLICIT_API_FILE = /(^|[\\/])ts[\\/]src[\\/]abstract[\\/]([a-z0-9_]+[\\/])?[a-z0-9_]+\.ts$/;
const CSHARP_FUNCTION_SCOPES = [ SyntaxKind.MethodDeclaration, SyntaxKind.FunctionDeclaration, SyntaxKind.FunctionExpression, SyntaxKind.ArrowFunction, SyntaxKind.Constructor, SyntaxKind.GetAccessor, SyntaxKind.SetAccessor ];
// Parameters of a method whose override chain the ts/src census cleared: every declaration (base member + every override) maps to the same spelling AND every call site in the gene...
const CSHARP_OVERRIDE_PARAM_TYPES: { [name: string]: { [index: number]: string } } = { ethRpc: { 2: 'IList<object>' }, parsePredictionOpenInterest: { 0: 'IDictionary<string, object>' }, signEvmTransaction: { 0: 'IDictionary<string, object>' }, handleMyTrades: { 2: 'IDictionary<string, object>' }, };
// a parameter whose ts/src annotation is an array of JSON cells (`Dict[]`, `Market[]`, `any[]`) prints `IList<object>` -- the very value the generated C# tree passes for a TS arra...
const csharpListParamCensuses = new WeakMap<object, Map<string, boolean>>();
const csharpListParamBaseKeys = new WeakMap<object, Set<string>>();
const csharpListParamBaseMethodNames = new WeakMap<object, Set<string>>();
const csharpProgramIndexCache = new WeakMap<object, { methods: any[]; propCallsByName: Map<string, any[]>; callsByName: Map<string, any[]>; propAccessesByName: Map<string, any[]>; thisSpawnCalls: any[]; }>();
const csharpFileDelimiterCache = new WeakMap<object, { isBase: boolean, delimiter: number }>();
const csharpIsExchangeSourceCache = new WeakMap<object, boolean>();
const csharpProFileIndexCache = new Map<string, { mtimeMs: number; size: number; overrides: Set<string>; mentions: Map<string, number>; calls: Map<string, any[]>; }>();
function csharpGetProgramIndex(program): {
    methods: any[];
    propCallsByName: Map<string, any[]>;
    callsByName: Map<string, any[]>;
    propAccessesByName: Map<string, any[]>;
    thisSpawnCalls: any[];
} {
    let idx = csharpProgramIndexCache.get(program);
    if (idx !== undefined) { return idx; }
    const methods: any[] = [];
    const propCallsByName = new Map<string, any[]>();
    const callsByName = new Map<string, any[]>();
    const propAccessesByName = new Map<string, any[]>();
    const thisSpawnCalls: any[] = [];
    const walk = (node: any) => {
        const k = node.kind;
        if (k === SyntaxKind.MethodDeclaration) {
            methods.push(node);
        } else if (k === SyntaxKind.PropertyAccessExpression && node.name?.kind === SyntaxKind.Identifier) {
            csharpMultiMapAdd(propAccessesByName, node.name.text, node);
        } else if (k === SyntaxKind.CallExpression) {
            const callee = node.expression;
            if (callee?.kind === SyntaxKind.PropertyAccessExpression && callee.name?.kind === SyntaxKind.Identifier) {
                const cname = callee.name.text;
                csharpMultiMapAdd(propCallsByName, cname, node);
                csharpMultiMapAdd(callsByName, cname, node);
                if (callee.expression?.kind === SyntaxKind.ThisKeyword && cname === 'spawn') { thisSpawnCalls.push(node); }
            } else if (callee?.kind === SyntaxKind.Identifier) { csharpMultiMapAdd(callsByName, callee.text, node); }
        }
        node.forEachChild(walk);
    };
    for (const file of csharpCensusSourceFiles(program)) { file.forEachChild(walk); }
    idx = { methods, propCallsByName, callsByName, propAccessesByName, thisSpawnCalls };
    csharpProgramIndexCache.set(program, idx);
    return idx;
}
function csharpIsExchangeSourceFile(file: any): boolean {
    if (file === undefined) { return false; }
    let hit = csharpIsExchangeSourceCache.get(file);
    if (hit === undefined) {
        const fileName = String(file.fileName ?? '').replace(/\\/g, '/');
        hit = fileName.includes('ts/src/') && !/\/test\//.test(fileName) && !fileName.includes('examples/');
        csharpIsExchangeSourceCache.set(file, hit);
    }
    return hit;
}
// the source files the whole-program censuses walk: declaration files and node_modules declare no generated method
// (keep the in-memory __dummy-file.ts even when ast-transpiler itself is installed under node_modules)
function csharpCensusSourceFiles(program): any[] {
    return program.getSourceFileNames().map((name) => program.getSourceFile(name)).filter((file) => {
        if ((file === undefined) || file.isDeclarationFile) { return false; }
        const fileName = String(file.fileName).replace(/\\/g, '/');
        return fileName.endsWith('/__dummy-file.ts') || !fileName.includes('node_modules');
    });
}
function csharpMultiMapAdd(table: Map<string, any[]>, key: string, value: any) { const row = table.get(key); if (row === undefined) { table.set(key, [ value ]); } else { row.push(value); } }
// Base-tier members whose declared array is a dictionary at run time in an override the base program cannot see (btcturk.parseOHLCVs reads its `any` parameter with string keys): t...
const H30_T01_BOUND_LIST_CALLEES = [ 'parseTickersList', 'parseLastPricesList', 'parseTrades' ];
const CSHARP_BASE_LIST_PARAM_DICT_OVERRIDES: { [name: string]: number[] } = { parseOHLCVs: [ 0 ], };
// the unified trading tier (`class Exchange extends BaseExchange`): public typed wrappers whose callers, generated tests and user code included, pass `object`, so its parameters k...
function csharpListParamInTradingTier (node): boolean {
    const owner: any = findAncestor(node, (n) => isClassDeclaration(n));
    return (owner !== undefined) && (owner.name?.text === 'Exchange') && (owner.heritageClauses !== undefined);
}
// the base tier is printed by the driver one source file at a time (`transpileCSharpByPath`), so a program rooted in `ts/src/base/*.ts` holds no caller of the methods it declares:...
function csharpListParamFileIsPrintedAlone (node): boolean {
    const file: any = (typeof node.getSourceFile === 'function') ? node.getSourceFile() : undefined;
    if (file === undefined) { return false; }
    let info = csharpFileDelimiterCache.get(file);
    if (info === undefined) {
        const isBase = String(file.fileName ?? '').replace(/\\/g, '/').includes('ts/src/base/');
        info = { isBase, delimiter: isBase ? String(file.text ?? '').indexOf('METHODS BELOW THIS LINE ARE TRANSPILED FROM TYPESCRIPT') : -1 };
        csharpFileDelimiterCache.set(file, info);
    }
    return info.isBase && ((info.delimiter < 0) || (node.pos > info.delimiter));
}
// the annotation an ARRAY type node spells, without asking the checker (cheap pre-filter): `X[]`, `(X)[]`, `X[] | undefined` -- whether the element is a JSON cell is the checker's...
function csharpSyntacticArrayType (node): boolean {
    if (node === undefined) { return false; }
    if (node.kind === SyntaxKind.ArrayType) { return true; }
    if (node.kind === SyntaxKind.TypeReference) {
        return String((node as any).typeName?.text ?? '') === 'Strings'; // the checker decides the rest
    }
    if (node.kind === SyntaxKind.UnionType || node.kind === SyntaxKind.ParenthesizedType) {
        const parts = (node.types !== undefined) ? Array.from (node.types as any) : [ (node as any).type ];
        return parts.some ((part: any) => part !== undefined && csharpSyntacticArrayType (part));
    }
    return false;
}
// the parameter declaration behind a receiver, when this printer typed it as a list (csharpArrayListParamType): such a read keeps the helper's own null branches
function csharpListParamDeclaration (transpiler, expression): any {
    if (expression === undefined) { return undefined; }
    const declarations = transpiler.csharpListParamDeclarations;
    const declaration = transpiler.csharpReceiverBinding (expression);
    return ((declarations !== undefined) && (declaration !== undefined) && declarations.has (declaration)) ? declaration : undefined;
}
const CSHARP_LENGTH_CAST = /^\(([A-Za-z_][\w.]*(?:<[^<>]*(?:<[^<>]*>)?[^<>]*>)?)\)/;
// declaration types where `isEqual (x, null)` -> `x == null` is the same test: `T?` (`== null` is `!x.HasValue`, the helper's `a == null` guard) and named reference types (referen...
const CSHARP_WS_CACHE_CLASS_NAMES = [ 'ArrayCache', 'ArrayCacheByTimestamp', 'ArrayCacheBySymbolById', 'ArrayCacheBySymbolBySide', 'ArrayCacheByOutcomeById' ];
const CSHARP_NULL_COMPARISON_REFERENCE_HEADS = [ 'string', 'IDictionary<', 'Dictionary<', 'IList<', 'List<', 'ConcurrentDictionary<', 'ccxt.pro.', 'ArrayCache', 'IOrderBook', 'Future', 'WebSocketClient', 'Delegates' ];
const CSHARP_ASSIGNMENT_TOKENS = new Set<SyntaxKind>([
    SyntaxKind.EqualsToken, SyntaxKind.PlusEqualsToken, SyntaxKind.MinusEqualsToken, SyntaxKind.AsteriskEqualsToken, SyntaxKind.SlashEqualsToken, SyntaxKind.PercentEqualsToken,
    SyntaxKind.AsteriskAsteriskEqualsToken, SyntaxKind.QuestionQuestionEqualsToken, SyntaxKind.BarBarEqualsToken, SyntaxKind.AmpersandAmpersandEqualsToken, SyntaxKind.AmpersandEqualsToken,
    SyntaxKind.BarEqualsToken, SyntaxKind.CaretEqualsToken, SyntaxKind.LessThanLessThanEqualsToken, SyntaxKind.GreaterThanGreaterThanEqualsToken, SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken,
]);
// `this.parseNumber ('0.0025')` in a `tiers` row: parseNumber is Convert.ToDouble(text, Invariant), the correctly rounded double the same C# literal denotes, boxed as double eithe...
function csharpFeeTierLiteral (node: any): string | undefined {
    const arg = node?.arguments?.[0];
    if ((node?.kind !== SyntaxKind.CallExpression) || (node.arguments.length !== 1) || (arg.kind !== SyntaxKind.StringLiteral)
        || (node.expression?.kind !== SyntaxKind.PropertyAccessExpression) || (node.expression.expression?.kind !== SyntaxKind.ThisKeyword)
        || (node.expression.name?.text !== 'parseNumber') || !/^-?\d+(\.\d+)?$/.test (arg.text)) { return undefined; }
    let n = node.parent;
    if (n?.kind !== SyntaxKind.ArrayLiteralExpression) { return undefined; }
    while ((n !== undefined) && (n.kind === SyntaxKind.ArrayLiteralExpression || n.kind === SyntaxKind.PropertyAssignment || n.kind === SyntaxKind.ObjectLiteralExpression)) {
        if ((n.kind === SyntaxKind.PropertyAssignment) && (n.name?.text === 'tiers')) { return arg.text.includes ('.') ? arg.text : arg.text + '.0'; }
        n = n.parent;
    }
    return undefined;
}
export class CSharpTranspiler extends BaseTranspiler {
    binaryExpressionsWrappers;
    // method node -> 'bool' | 'bool?' | undefined (see csharpBooleanReturnType)
    csharpBooleanReturnTypes = new WeakMap<Node, string | undefined>();
    // method node -> 'string' | 'string?' | undefined (see csharpStringReturnType)
    csharpStringReturnTypes = new WeakMap<Node, string | undefined>();
    // method node -> the type the composed printer writes into its signature
    csharpPrintedReturnTypes = new WeakMap<Node, string | undefined>();
    // method names declared once tree-wide (config.csharp.uniqueMethodNames); absent = the inferred collection return is off
    csharpUniqueMethods: Set<string> | undefined = undefined;
    // the embedding layer renames every async `Promise<int>` / `Promise<Int>` declaration to its PascalCase `Task<Int64>` typed core (ccxt: pascalizeTypedCores); on, the awaited `this...
    csharpPascalInt64TaskCalls = false;
    // method name -> parameter position -> the C# type the embedding build layer narrows that parameter to (config.csharp.numericArgTypes); with the callee allowlist it lets the print...
    csharpNumericArgTypes: Record<string, Record<number, string>> = {};
    csharpShadowCallees: Set<string> = new Set<string>();
    csharpShadowedParamTypes = new WeakMap<Node, string>();
    // method position key -> 'List<object>' | 'IDictionary<string, object>' | undefined (csharpCollectionReturnType)
    csharpCollectionReturnTypes = new Map<string, string | undefined>();
    csharpCollectionReturnProofs = new Set<string>();
    // variable declaration -> getCSharpLocalType result, shared by the condition checks
    csharpLocalTypes = new WeakMap<Node, string>();
    // method node -> `key in recv` guards of that method, keyed by receiver text + key
    csharpGuardIndex = new WeakMap<Node, Map<string, any[]>>();
    // optional proof of the concrete C# type of an expression, installed by the embedding build layer for the locals it retypes itself (ccxt: build/csharp-local-types.js); it must des...
    csharpExpressionTypeResolver?: (node) => string | undefined;
    // optional proof of the C# type a LOCAL's declaration was emitted with, installed by the embedding build layer for declarations it retyped itself; the member-access rules read it ...
    csharpDeclaredLocalTypeResolver?: (declaration) => string | undefined;
    // the declared C# type of a member of the hand-written runtime (cs/ccxt/base/ Exchange.Options.cs for `this.<name>`, cs/ccxt/ws/Client.cs for `client.<name>`), installed by the em...
    csharpDeclaredMemberType?: (owner: 'this' | 'client', name: string) => CsharpDeclaredMember | undefined;
    // the return type the hand-written runtime declares for `this.<name>(...)` (cs/ccxt/base/Exchange.Generic.cs)
    csharpDeclaredMethodReturnType?: (name: string) => string | undefined;
    // `const row = list[i]` whose every use reads a string-keyed dictionary prints `IDictionary<string, object> row = ((IDictionary<string, object>)<read>)`. Native rule: it fires for...
    csharpElementRowLocalSource?: (fileName: string) => boolean;
    // variable declaration -> the concrete C# type this printer named for it (getCSharpLocalType): 'List<object>' / 'Dictionary<string, object>' / 'string' / ... Only declarations the...
    csharpTypedLocals = new WeakMap<Node, string>();
    csharpTupleSlotTypes = new WeakMap<Node, string>();
    csharpNativeForIncrementors = new WeakSet<Node>();
    // for-counter declaration -> true when csharpInt64ForCounter proved it Int64 (undefined = not asked yet)
    csharpInt64ForCounters = new WeakMap<Node, boolean>();
    // parameter declarations this printer typed as `IList<object>` (csharpArrayListParamType), so their reads keep the helper's null branches (`(x?.Count ?? 0)`, the guarded indexer)
    csharpListParamDeclarations = new WeakSet<Node>();
    // source file -> member name -> whether every `this.<name> = ...` there stores a dictionary (csharpMemberWritesOnlyDictionaries)
    csharpMemberWriteCache = new WeakMap<object, Map<string, boolean>>();
    // source file -> next pattern variable number of csharpMemberKeyVariable
    csharpMemberKeyCounters = new WeakMap<object, number>();
    // source file -> next `inOpDict<N>` pattern variable of csharpDictOrNullInExpression
    csharpInOpDictCounters = new WeakMap<object, number>();
    // source file -> next `__parsedInt<N>` / `__parsedFloat<N>` out variable of csharpNativeParseCall
    csharpParseIntCounters = new WeakMap<object, number>();
    csharpParseFloatCounters = new WeakMap<object, number>();
    // set while csharpIsJsonBox walks a local's writes: the request pipeline's own parameters count there
    csharpJsonBoxProof = false;
    // the subset fixed by a base-tier declaration: printed `IList<object> x = null`, the spelling every override shares
    csharpBaseListParamDeclarations = new WeakSet<Node>();
    // variable statements whose `await Promise.all ([...])` prints as typed task locals + `Task.WhenAll`, and the promise-holding declarations that plan prints as `var`
    csharpPromiseAllSites = new WeakMap<Node, any>();
    csharpPromiseAllTaskDeclarations = new WeakSet<Node>();
    csharpPromiseAllSkippedStatements = new WeakSet<Node>();
    csharpPromiseAllPushToTaskLocal = new WeakMap<Node, { taskVar: string, listName: string, callExpr: any, declare: boolean }>();
    csharpPromiseAllListAfterDecls = new WeakMap<Node, string[]>();
    // `await Promise.all (list)` over tasks of ONE concrete T -> List<Task<T>> + Task.WhenAll. Keyed by position (csharpPromiseAllKey).
    csharpPromiseAllTypedAwaits = new Map<string, string>();
    csharpPromiseAllDiscardedAwaits = new Set<string>();
    csharpPromiseAllTypedLists = new Map<string, string>();
    csharpPromiseAllTypedLocals = new Map<string, string>();
    // optional host resolver returning the concrete C# T of a `Task<T>` call safe for native Task.WhenAll
    csharpPromiseAllTaskTypeResolver: ((call: any) => string | undefined) | undefined = undefined;
    // typed slots of a destructured WhenAll: an endpoint may answer null, so only null-safe reads use them
    csharpPromiseAllSlotTypes = new WeakMap<Node, string>();
    csharpPromiseAllTypedPlanned = new Set<string>();
    // ws handler `message` parameter -> the typed signature this printer prints for it
    csharpHandlerMessageTypes = new WeakMap<Node, string | undefined>();
    // method declaration -> a static call reference exists (a call binds its arguments)
    csharpHandlerCalled = new WeakMap<Node, boolean>();
    // class declaration -> the class routes the raw message through a list test
    csharpListRouteClasses = new WeakMap<Node, boolean>();
    // source file -> method symbol -> a static call reference exists (built once per file: a sticky batch program is shared by every file of the stage, so a program-keyed index would ...
    csharpHandlerCallIndex = new WeakMap<Node, Map<TsSymbol, boolean>>();
    // parameter node -> the type the printed signature gives it (printParameterType, e.g. `Dict` -> Dictionary<string, object>), recorded as the signature is printed. Read-only: no pr...
    csharpParamTypes = new WeakMap<Node, string>();
    // methods (camel or Pascal name) whose trailing `params` the embedding layer proved a Dictionary on every path (config.csharp.dictParamsMethods)
    csharpDictParamsMethods = new Set<string>();
    // method name -> parameter position -> the C# type that position prints on every declaration of the name (config.csharp.coreArgTypes; C# overrides are invariant). A body that writ...
    csharpCoreArgTypes: Record<string, Record<number, string>> = {};
    // same, for positions retyped without a shadow (config.csharp.signatureArgTypes: sign / handleErrors / ...)
    csharpSignatureArgTypes: Record<string, Record<number, string>> = {};
    // method name -> argument position -> the C# type the callee's parameter prints (config.csharp.callSiteArgTypes): a `this.` / `base.` (exchange tests: `exchange.`) call converts a...
    csharpCallSiteArgTypes: Record<string, Record<number, string>> = {};
    // typed cores (config.csharp.typedCores): method name -> the C# type its Task returns, per tier (`base`, `prediction`, `snapshot` {type, predictionType}, per-venue `venue`). A typ...
    csharpTypedCoreInMemoryReceiver: string | undefined = undefined;
    csharpTypedCores: { base: Record<string, string>, prediction: Record<string, string>, snapshot: Record<string, { type: string, predictionType?: string }>, venue: Record<string, Record<string, string>> } | undefined = undefined;
    // the identifiers whose declared `string` makes a string-target argument print bare
    csharpCallSiteTypedIdentifiers = new Set<string>();
    // VariableStatement -> the C# type its printed declaration names (csharpCallSiteDeclaredType)
    csharpPrintedDeclarationTypes = new WeakMap<Node, string>();
    // parameter declaration -> its shadow name while the owning method body prints
    csharpActiveShadows = new Map<Node, string>();
    csharpCoreArgShadowParams = new WeakMap<Node, any[]>();
    // declaration node -> C# type of the local ('' = the printer prints `object`); see csharpStringReceiverType -- the ccxt classifier asks once per string-method receiver
    stringReceiverTypes = new WeakMap<Node, string>();
    // declaration node -> 'bool' | 'bool?' | '' (the printer cannot name it); see csharpConditionOperandType — asked once per condition operand
    conditionOperandTypes = new WeakMap<Node, string>();
    boolSlotBindings = new WeakMap<Node, boolean>();
    // declaration node -> the C# type its printed `<type> <name> =` prefix carries ('' = the printer printed `var`); see csharpDeclaredLocalValueType — asked once per arithmetic read
    csharpDeclaredLocalTypes = new WeakMap<Node, string>();
    // method node -> base-class method it overrides (null: none); see getMethodOverride
    csharpMethodOverrides = new WeakMap<Node, Node | null>();
    // class declaration -> member name -> its LAST method of that name (base scan order)
    csharpClassMethodsByName = new WeakMap<Node, Map<string, Node>>();
    csharpClassLineages = new WeakMap<Node, string>();
    csharpSuperClasses = new WeakMap<Node, any>();
    csharpReboundNamesCache = new WeakMap<Node, Set<string>>();
    csharpDictParamsReboundCache = new WeakMap<Node, boolean>();
    // reads of a hand-written class's string-keyed dictionary member. The C# class that backs a TS class (ccxt: WebSocketClient for ws `Client`) declares members such as `futures` / `...
    csharpDeclaredDictMemberReads = new WeakSet<Node>();
    // declared dictionary base fields, and `mod` equality against a literal: A hand-written BaseExchange field the printer's tables above do not name is declared in the embedding buil...
    csharpDeclaredBaseFields: { [name: string]: string } = {};
    csharpBaseFieldKeyNames = new WeakMap<object, number>();
    // method node -> the parameter indexes this printer emits as `bool?`; keyed by the ts.Program the census walked, so a sticky batch program and an in-memory snippet never answer fo...
    csharpBooleanParamProofs = new WeakMap<Program, Map<Node, Set<number>>>();
    csharpVenueNumberParamProofs = new WeakMap<Program, Map<Node, string>>();
    csharpVenueOverriddenMethods = new Set<any>();
    static csharpProParseApi: any;
    // ==== configuration, class/method-override lookup and identifiers ====
    constructor(config = {}) {
        config['parser'] = Object.assign ({}, parserConfig, config['parser'] ?? {});
        super(config);
        this.requiresParameterType = true;
        this.requiresReturnType = true;
        this.asyncTranspiling = true;
        this.implicitAsyncTranspiling = true;
        this.supportsFalsyOrTruthyValues = false;
        this.requiresCallExpressionCast = true;
        this.id = "C#";
        this.initConfig();
        // user overrides
        this.applyUserOverrides(config);
        // the embedding build layer's table of hand-written base member -> declared C# type
        this.csharpDeclaredBaseFields = Object.assign ({}, config['declaredBaseFieldTypes'] ?? {});
        this.csharpUniqueMethods = Array.isArray(config['uniqueMethodNames']) ? new Set<string>(config['uniqueMethodNames']) : undefined;
        this.csharpPascalInt64TaskCalls = config['pascalInt64TaskCalls'] === true;
        this.csharpNumericArgTypes = Object.assign({}, config['numericArgTypes'] ?? {});
        this.csharpShadowCallees = new Set<string>(Array.isArray(config['coreArgShadowCallees']) ? config['coreArgShadowCallees'] : []);
        this.csharpDictParamsMethods = new Set<string>(Array.isArray(config['dictParamsMethods']) ? config['dictParamsMethods'] : []);
        this.csharpCoreArgTypes = Object.assign({}, config['coreArgTypes'] ?? {});
        this.csharpSignatureArgTypes = Object.assign({}, config['signatureArgTypes'] ?? {});
        this.csharpCallSiteArgTypes = Object.assign({}, config['callSiteArgTypes'] ?? {});
        this.csharpTypedCores = (config['typedCores'] === undefined) ? undefined : Object.assign({ base: {}, prediction: {}, snapshot: {}, venue: {} }, config['typedCores']);
        this.csharpCallSiteTypedIdentifiers = new Set<string>(Array.isArray(config['callSiteTypedIdentifiers']) ? config['callSiteTypedIdentifiers'] : []);
    }
    initConfig() {
        this.LeftPropertyAccessReplacements = { };
        this.RightPropertyAccessReplacements = {
            'push': 'Add', // list method
            'indexOf': 'IndexOf', // list method
            'toUpperCase': 'ToUpper',
            'toLowerCase': 'ToLower',
            'toString': 'ToString',
        };
        this.FullPropertyAccessReplacements = {
            'JSON.parse': 'parseJson', // custom helper method
            'console.log': 'Console.WriteLine',
            'Number.MAX_SAFE_INTEGER': 'Int32.MaxValue',
            'Math.min': 'Math.Min',
            'Math.max': 'Math.Max',
            'Math.log': 'Math.Log',
            'Math.abs': 'Math.Abs',
            'Math.floor': 'Math.Floor',
            'Math.pow': 'Math.Pow',
        };
        this.CallExpressionReplacements = { };
        this.ReservedKeywordsReplacements = { 'string': 'str', 'object': 'obj', 'params': 'parameters', 'base': 'bs', 'internal': 'intern', 'event': 'eventVar', 'fixed': 'fixedVar', };
        this.VariableTypeReplacements = { 'string': 'string', 'Str': 'string', 'number': 'double', 'Int': 'Int64', 'Num': 'double', 'Dict': 'Dictionary<string, object>', 'Strings': 'List<string>', 'List': 'List<object>', 'boolean': 'bool', };
        this.ArgTypeReplacements = { ...this.VariableTypeReplacements };
        this.binaryExpressionsWrappers = {
            [SyntaxKind.EqualsEqualsToken]: [this.EQUALS_EQUALS_WRAPPER_OPEN, this.EQUALS_EQUALS_WRAPPER_CLOSE],
            [SyntaxKind.EqualsEqualsEqualsToken]: [this.EQUALS_EQUALS_WRAPPER_OPEN, this.EQUALS_EQUALS_WRAPPER_CLOSE],
            [SyntaxKind.ExclamationEqualsToken]: [this.DIFFERENT_WRAPPER_OPEN, this.DIFFERENT_WRAPPER_CLOSE],
            [SyntaxKind.ExclamationEqualsEqualsToken]: [this.DIFFERENT_WRAPPER_OPEN, this.DIFFERENT_WRAPPER_CLOSE],
            [SyntaxKind.GreaterThanToken]: [this.GREATER_THAN_WRAPPER_OPEN, this.GREATER_THAN_WRAPPER_CLOSE],
            [SyntaxKind.GreaterThanEqualsToken]: [this.GREATER_THAN_EQUALS_WRAPPER_OPEN, this.GREATER_THAN_EQUALS_WRAPPER_CLOSE],
            [SyntaxKind.LessThanToken]: [this.LESS_THAN_WRAPPER_OPEN, this.LESS_THAN_WRAPPER_CLOSE],
            [SyntaxKind.LessThanEqualsToken]: [this.LESS_THAN_EQUALS_WRAPPER_OPEN, this.LESS_THAN_EQUALS_WRAPPER_CLOSE],
            [SyntaxKind.PlusToken]: [this.PLUS_WRAPPER_OPEN, this.PLUS_WRAPPER_CLOSE],
            [SyntaxKind.MinusToken]: [this.MINUS_WRAPPER_OPEN, this.MINUS_WRAPPER_CLOSE],
            [SyntaxKind.AsteriskToken]: [this.MULTIPLY_WRAPPER_OPEN, this.MULTIPLY_WRAPPER_CLOSE],
            [SyntaxKind.PercentToken]: [this.MOD_WRAPPER_OPEN, this.MOD_WRAPPER_CLOSE],
            [SyntaxKind.SlashToken]: [this.DIVIDE_WRAPPER_OPEN, this.DIVIDE_WRAPPER_CLOSE],
        };
    }
    getBlockOpen(identation){ return "\n" + this.getIden(identation)  + this.BLOCK_OPENING_TOKEN + "\n"; }
    printSuperCallInsideConstructor(node, identation) {
        return ""; // csharp does not need super call inside constructor
    }
    csharpMethodsByName(classDecl): Map<string, Node> {
        let byName = this.csharpClassMethodsByName.get(classDecl);
        if (byName === undefined) {
            byName = new Map();
            for (const elem of classDecl.members ?? []) { if (isMethodDeclaration(elem)) { byName.set(elem.name.getText().trim(), elem); } }
            this.csharpClassMethodsByName.set(classDecl, byName);
        }
        return byName;
    }
    // base getMethodOverride rescans every parent member with getText() on each call; the printer asks per method several times, so memoize it (same walk, same result)
    getMethodOverride(node: Node): Node {
        if (node === undefined || !isClassDeclaration(node.parent) || !(node.parent as any).heritageClauses) { return undefined; }
        const cached = this.csharpMethodOverrides.get(node);
        if (cached !== undefined) { return cached ?? undefined; }
        let method = undefined;
        let curClass: any = node.parent;
        while (curClass !== undefined) {
            let parentClassDecl = this.csharpSuperClasses.get(curClass);
            if (parentClassDecl === undefined) {
                const parentClass = getAllSuperTypeNodes(curClass)[0];
                if (parentClass === undefined) { this.csharpSuperClasses.set(curClass, null); break; }
                const resolved = this.getChecker().getTypeAtLocation(parentClass)?.getSymbol()?.valueDeclaration?.resolve();
                if (resolved === undefined) { this.warn(node, "Parent class", "Parent class not found"); method = undefined; break; }
                parentClassDecl = resolved;
                this.csharpSuperClasses.set(curClass, parentClassDecl);
            } else if (parentClassDecl === null) { break; }
            method = this.csharpMethodsByName(parentClassDecl).get((node as any).name.text) ?? method;
            curClass = parentClassDecl;
        }
        this.csharpMethodOverrides.set(node, method ?? null);
        return method;
    }
    printIdentifier(node) {
        const mapRow = this.annotatedMapRowUse(node);
        if (mapRow !== undefined) { return this.printNode(mapRow, 0); }
        const guardAssign = this.csharpArrayGuardAssignedListName(node);
        if (guardAssign !== undefined) { return guardAssign; }
        const strGuardFix = this.csharpStringGuardFixIdentName(node);
        if (strGuardFix !== undefined) { return strGuardFix; }
        if (this.csharpActiveShadows.size > 0) { const shadow = this.csharpShadowNameOf(node); if (shadow !== undefined) { return shadow; } }
        let idValue = node.text;
        if (this.ReservedKeywordsReplacements[idValue]) { idValue = this.ReservedKeywordsReplacements[idValue]; }
        if (idValue === "undefined") { return this.UNDEFINED_TOKEN; }
        // check if it is a class declaration that we need to wrap arounf typeof example: const x = Error -> var x = typeof(Error)
        const parent = node?.parent;
        const parentKind = parent?.kind;
        const skipTypeof = parentKind === SyntaxKind.NewExpression
            || parentKind === SyntaxKind.ThrowStatement
            || parentKind === SyntaxKind.PropertyAccessExpression
            || parentKind === SyntaxKind.ElementAccessExpression
            || parent?.name === node
            || parent?.left === node;
        if (!skipTypeof) {
            const type = this.getChecker().getTypeAtLocation(node);
            const symbol = type?.getSymbol();
            if (symbol !== undefined) {
                const firstDecl = symbol.declarations?.[0]?.resolve();
                if (firstDecl !== undefined && firstDecl.getSourceFile().fileName.indexOf('typescript') === -1) {
                    const idSymbol = this.getChecker().getSymbolAtLocation(node);
                    let isClassDeclaration = false;
                    if (idSymbol) {
                        const first = idSymbol.declarations[0].resolve();
                        if (first.kind === SyntaxKind.ClassDeclaration) { isClassDeclaration = true; }
                        if (first.kind === SyntaxKind.ImportSpecifier) {
                            const importedSymbol = this.getChecker().getAliasedSymbol(idSymbol);
                            if (importedSymbol?.declarations[0]?.resolve()?.kind === SyntaxKind.ClassDeclaration) { isClassDeclaration = true; }
                        }
                    }
                    if (isClassDeclaration) { return `typeof(${idValue})`; }
                }
            }
        }
        return this.transformIdentifier(node, idValue); // check this later
    }
    printConstructorDeclaration (node, identation) {
        const classNode = node.parent;
        const className = this.printNode(classNode.name, 0);
        const args = this.printMethodParameters(node);
        const constructorBody = this.printFunctionBody(node, identation);
        // find super call inside constructor and extract params
        let superClause = '';
        node.body?.statements.forEach(statement => {
            if (isExpressionStatement(statement)) {
                const expression = statement.expression;
                if (isCallExpression(expression)) {
                    const expressionText = expression.expression.getText().trim();
                    if (expressionText === 'super') {
                        const superCallParams = expression.arguments.map((a) => { return this.printNode(a, identation).trim(); }).join(", ");
                        superClause = ` : ${this.SUPER_CALL_TOKEN}(${superCallParams})`;
                    }
                }
            }
        });
        return this.getIden(identation) + className + `(${args})` + superClause + constructorBody;
    }
    printDynamicCall(node, identation) {
        const elementAccess = node.expression;
        if (elementAccess?.kind === SyntaxKind.ElementAccessExpression) {
            const parsedArg = node.arguments.map(n => this.printNode(n, identation).trimStart()).join(", ");
            const target = this.printNode(elementAccess.expression, 0);
            const propName = this.printNode(elementAccess.argumentExpression, 0);
            // always typed as async: the caller cannot tell whether the dynamic target is
            return `((Task<object>)${this.DYNAMIC_CALL_OPEN}${target}, ${propName}, new object[] { ${parsedArg} }))`;
        }
        return undefined;
    }
    csharpIsSameDeclaration(identifier, declaration): boolean { return this.getChecker().getSymbolAtLocation(identifier)?.valueDeclaration?.resolve() === declaration; }
    csharpWalkIdentifiers(node, visit) { if (node === undefined) { return; } if (isIdentifier(node)) { visit(node); } node.forEachChild((child: any) => this.csharpWalkIdentifiers(child, visit)); }
    // `x[i] = v` / `x[i]++` / `delete x[i]` change the receiver in place
    csharpIsWriteTarget(node): boolean {
        let value: any = node;
        while (value.parent !== undefined && isParenthesizedExpression(value.parent)) { value = value.parent; }
        const parent: any = value.parent;
        if (parent === undefined) { return false; }
        if (isBinaryExpression(parent) && parent.left === value) { return CSHARP_ASSIGNMENT_OPERATOR_KINDS.indexOf(parent.operatorToken.kind) >= 0; }
        if ((isPrefixUnaryExpression(parent) || isPostfixUnaryExpression(parent)) && parent.operand === value) return (parent.operator === SyntaxKind.PlusPlusToken) || (parent.operator === SyntaxKind.MinusMinusToken);
        return isDeleteExpression(parent);
    }
    csharpUnparenthesized(node) { let value: any = node; while (value !== undefined && value.kind === SyntaxKind.ParenthesizedExpression) { value = value.expression; } return value; }
    // the type name the checker prints for a node's type, or undefined in an in-memory program (no checker answer: the printer keeps its own)
    csharpCheckerTypeName(node): string | undefined {
        if (node === undefined) { return undefined; }
        try { const checker = this.getChecker(); const type = checker.getTypeAtLocation(node); return (type === undefined) ? undefined : checker.typeToString(type); } catch (e) { return undefined; }
    }
    csharpEnclosingClass(node): any | undefined {
        let current: any = node?.parent;
        while (current !== undefined) { if (isClassDeclaration(current) || isClassExpression(current)) { return current; } current = current.parent; }
        return undefined;
    }
    csharpContains(outer, inner): boolean { if (outer === undefined || inner === undefined) { return false; } return inner.getStart() >= outer.getStart() && inner.getEnd() <= outer.getEnd(); }
    csharpIdentifierSymbol(node): any { if (node?.kind !== SyntaxKind.Identifier) { return undefined; } return this.checkerOrUndefined()?.getSymbolAtLocation(node); }
    // the global `parseInt` / `parseFloat` live in the TS lib chain; a declaration anywhere else means the call prints a different function than the runtime helper
    csharpCalleeIsGlobalFunction(node): boolean {
        const checker: any = this.checkerOrUndefined();
        if (checker === undefined) {
            return true; // in-memory program without a checker: the name is all there is
        }
        const declarations = (checker.getSymbolAtLocation(node)?.declarations ?? []).map((d) => d.resolve());
        return declarations.every((declaration) => declaration.getSourceFile().fileName.indexOf('typescript') > -1);
    }
    // `(x as T)` / `(x)` -> x: the assertion prints no cast on a dictionary read here, so the read underneath is the same box
    csharpUnwrapAssertion(node) { let current = node; while (current?.kind === SyntaxKind.ParenthesizedExpression || current?.kind === SyntaxKind.AsExpression) { current = current.expression; } return current; }
    // mirrors printWrappedUnknownThisProperty: a `this.<name>(...)` call whose callee the checker cannot resolve is printed as `callDynamically(this, "<name>", ...)`, whose C# signatu...
    csharpCalleeResolves(node): boolean { const checker: any = this.checkerOrUndefined(); if (checker === undefined) { return false; } return checker.getResolvedSignature(node)?.declaration !== undefined; }
    csharpEnclosingFunction(node) {
        let current = node?.parent;
        while (current) {
            switch (current.kind) {
            case SyntaxKind.MethodDeclaration:
            case SyntaxKind.FunctionDeclaration:
            case SyntaxKind.FunctionExpression:
            case SyntaxKind.ArrowFunction:
            case SyntaxKind.Constructor:
            case SyntaxKind.SourceFile: return current;
            }
            current = current.parent;
        }
        return undefined;
    }
    // an identifier's spelling in the ts7 ast (`text`; `escapedText` no longer exists)
    csharpNodeText(node) {
        if (node?.kind !== SyntaxKind.Identifier) { return undefined; }
        const text = (node as any).text ?? (node as any).escapedText;
        return (typeof text === 'string' && text.length > 0) ? text : undefined;
    }
    // a declaration resolved through the checker comes back as a fresh handle, so method identity is the source position, never the node object
    csharpNodePositionKey(node) { if (node === undefined) { return undefined; } const source = node.getSourceFile?.(); return (source === undefined) ? undefined : `${source.fileName}:${node.pos}:${node.end}`; }
    // getFunctionType for a call site: TS7's getSignatureFromDeclaration panics on a CallExpression (TS6 returned the resolved call signature there), so resolve the call itself
    csharpCallSiteFunctionType(node) {
        const checker = this.getChecker();
        const type = checker.getReturnTypeOfSignature(checker.getResolvedSignature(node));
        const parsedType = this.getTypeFromRawType(type);
        if (parsedType !== this.PROMISE_TYPE_KEYWORD) { return parsedType; }
        const typeArguments = checker.getTypeArguments(type as any);
        if (typeArguments.length === 0 || (typeArguments.length === 1 && typeArguments[0].flags === TypeFlags.Void)) { return this.PROMISE_TYPE_KEYWORD; }
        const insideTypes = typeArguments.map((t) => this.getTypeFromRawType(t)).join(",");
        return (insideTypes.length > 0) ? `${this.PROMISE_TYPE_KEYWORD}<${insideTypes}>` : undefined;
    }
    isOverrideMethod(node): boolean { const override = this.getMethodOverride(node); return (override !== undefined) && (override !== node); }
    csharpIsFunctionLike(node): boolean {
        switch (node?.kind) {
        case SyntaxKind.MethodDeclaration:
        case SyntaxKind.FunctionDeclaration:
        case SyntaxKind.FunctionExpression:
        case SyntaxKind.ArrowFunction:
        case SyntaxKind.Constructor: return true;
        }
        return false;
    }
    csharpSameBinding(node, symbol): boolean { try { const resolved = this.getChecker().getSymbolAtLocation(node); return (resolved !== undefined) && (resolved === symbol); } catch (e) { return false; } }
    printPropertyAccessModifiers(node) {
        let modifiers = this.printModifiers(node);
        if (modifiers === '') { modifiers = this.defaultPropertyAccess; }
        // add type
        let typeText = 'object';
        if (node.type) { typeText = this.getType(node); if (!typeText && node.type.kind === SyntaxKind.AnyKeyword) { typeText = this.OBJECT_KEYWORD + ' '; } }
        return modifiers + ' ' + typeText + ' ';
    }
    // ==== ws handler `message` parameters ====
    // A ws handler `handleX (client: Client, message: Dict)` is reached at runtime either through a dispatch-table entry (`{ "k", this.handleX }` -> DynamicInvoker) or a direct
    csharpHandlerMessageType(param): string | undefined {
        if (this.csharpHandlerMessageTypes.has(param)) { return this.csharpHandlerMessageTypes.get(param); }
        let result: string | undefined = undefined;
        const method: any = param?.parent;
        if (isMethodDeclaration(method) && (method.parameters.length >= 2) && (method.parameters[1] === param)) {
            if ((this.csharpCheckerTypeName(method.parameters[0]) === 'Client') &&
                (this.csharpCheckerTypeName(param) === 'Dict') &&
                (this.getMethodOverride(method) === undefined) &&
                !this.csharpReceiverIsRewritten(method, param.name) &&
                !this.csharpHandlerIsCalled(method) &&
                !this.csharpClassHasListRoute(method)) {
                result = this.ArgTypeReplacements['Dict'] ?? 'Dictionary<string, object>';
            }
        }
        this.csharpHandlerMessageTypes.set(param, result);
        return result;
    }
    // the identifier is the raw `message` parameter of a handler-shaped method (a `Client` first parameter, so `handleMessage` with its `any` annotation included): the class can route...
    csharpIsHandlerMessageIdentifier(node): boolean {
        if (!isIdentifier(node)) { return false; }
        try {
            const declaration: any = this.getChecker().getSymbolAtLocation(node)?.valueDeclaration?.resolve();
            if ((declaration === undefined) || !isParameterDeclaration(declaration)) { return false; }
            const owner: any = declaration.parent;
            return isMethodDeclaration(owner) && (owner.parameters.length >= 2) && (owner.parameters[1] === declaration) && (this.csharpCheckerTypeName(owner.parameters[0]) === 'Client');
        } catch (e) { return false; }
    }
    // a class that tests the message (or another dict parameter) for a list can hand the array itself to a dispatch-table entry (binance `'x@arr'`), so its handlers keep the box; a cl...
    csharpClassHasListRoute(method): boolean {
        const cls = this.csharpEnclosingClass(method);
        if (cls === undefined) {
            return true; // no class, no proof
        }
        const cached = this.csharpListRouteClasses.get(cls);
        if (cached !== undefined) { return cached; }
        let found = false;
        const walk = (n: any) => {
            if (found) { return; }
            if (isCallExpression(n) && isPropertyAccessExpression(n.expression) &&
                ((n.expression as any).expression?.text === 'Array') && ((n.expression as any).name?.text === 'isArray')) {
                const argument: any = n.arguments[0];
                if (this.csharpIsHandlerMessageIdentifier(argument)) { found = true; return; }
            }
            n.forEachChild(walk);
        };
        walk(cls);
        this.csharpListRouteClasses.set(cls, found);
        return found;
    }
    // a static call reference (`this.handleX (…)`) binds the argument to the printed signature; a method-group value (a dispatch-table entry) does not
    csharpHandlerIsCalled(method): boolean {
        const cached = this.csharpHandlerCalled.get(method);
        if (cached !== undefined) { return cached; }
        let called = true; // no symbol answer: keep the box
        const cls = this.csharpEnclosingClass(method);
        let file: any;
        try { file = method.getSourceFile(); } catch (e) { file = undefined; }
        if ((cls !== undefined) && (file !== undefined)) {
            try { const symbol = this.getChecker().getSymbolAtLocation(method.name); if (symbol !== undefined) { called = this.csharpHandlerCallIndexFor(file).get(symbol) === true; } } catch (e) { called = true; }
        }
        this.csharpHandlerCalled.set(method, called);
        return called;
    }
    // every identifier of the FILE that resolves to one of its classes' own method names, recorded as a call when it is the callee of a call expression; keyed by symbol, so a same-nam...
    csharpHandlerCallIndexFor(file): Map<TsSymbol, boolean> {
        const cached = this.csharpHandlerCallIndex.get(file);
        if (cached !== undefined) { return cached; }
        const names = new Set<string>();
        const collect = (n: any) => {
            if (isClassDeclaration(n) || isClassExpression(n)) {
                for (const member of n.members) { const name: any = (member as any).name?.text; if (isMethodDeclaration(member) && (name !== undefined)) { names.add(name); } }
            }
            n.forEachChild(collect);
        };
        collect(file);
        const index = new Map<TsSymbol, boolean>();
        if (names.size > 0) {
            let checker;
            try { checker = this.getChecker(); } catch (e) { checker = undefined; }
            if (checker !== undefined) {
                const walk = (n: any) => {
                    if (isIdentifier(n) && names.has(n.text as string)) {
                        let symbol;
                        try { symbol = checker.getSymbolAtLocation(n); } catch (e) { symbol = undefined; }
                        if (symbol !== undefined) {
                            const parent: any = n.parent;
                            const isCall = (isPropertyAccessExpression(parent) && (parent.name === n) &&
                                isCallExpression(parent.parent) && (parent.parent.expression === parent)) ||
                                (isCallExpression(parent) && (parent.expression === n));
                            if (isCall) { index.set(symbol, true); } else if (index.get(symbol) === undefined) { index.set(symbol, false); }
                        }
                    }
                    n.forEachChild(walk);
                };
                walk(file);
            }
        }
        this.csharpHandlerCallIndex.set(file, index);
        return index;
    }
    // ==== Promise.all -> Task.WhenAll ====
    csharpPromiseAllPrintList(node) {
        let arrayOpen = this.ARRAY_OPENING_TOKEN;
        const elems = node.elements;
        const elements = node.elements.map((e) => this.printNode(e)).join(", ");
        // take into consideration list of promises
        if (elems.length > 0) {
            const first = elems[0];
            if (first.kind === SyntaxKind.CallExpression) {
                let type = this.csharpCallSiteFunctionType(first);
                // to do check this later
                if (type === undefined || elements.indexOf(this.UKNOWN_PROP_ASYNC_WRAPPER_OPEN) > -1) { arrayOpen = "new List<object> {"; } else { type = 'object'; arrayOpen = `new List<${type}> {`; }
            }
        }
        return arrayOpen + elements + this.ARRAY_CLOSING_TOKEN;
    }
    printPromiseAllCall(node, identation, parsedArg = undefined) { return `promiseAll(${parsedArg})`; }
    // Task<T> whose T the helper hands back unchanged, WhenAll waits for exactly those tasks and `.Result` is the value the helper collected, in list order.
    // the statements of a block are planned before any of them prints: a local feeding the list has to be emitted as `var` (a concrete Task<T>) by the time the site reads its `.Result`
    printBlock(node, identation, chainBlock = false) {
        this.csharpPromiseAllPlanBlock(node);
        if ((node?.parent !== undefined) && (CSHARP_FUNCTION_SCOPES.indexOf(node.parent.kind) >= 0)) { this.csharpPromiseAllTypedPlanFunction(node.parent); }
        return super.printBlock(node, identation, chainBlock);
    }
    printVariableStatement(node, identation) {
        if (this.annotatedMapRowSource(node?.declarationList?.declarations?.[0]) !== undefined) { return ''; }
        if (this.csharpPromiseAllSkippedStatements.has(node)) { return ''; }
        const plan = this.csharpPromiseAllSites.get(node);
        if (plan === undefined) {
            if (this.isCJSRequireStatement(node)) { return ""; }
            const printed = this.printVariableDeclarationList(node.declarationList, identation);
            const declared = /^\s*([\w<>,.?[\] ]+?)\s+[A-Za-z_]\w*\s*(?:=[^=]|$)/.exec(printed);
            if ((declared !== null) && (node.declarationList?.declarations?.length === 1)) { this.csharpPrintedDeclarationTypes.set(node.declarationList.declarations[0], declared[1]); }
            const afterDecls = this.csharpPromiseAllListAfterDecls.get(node);
            const suffix = (afterDecls !== undefined)
                ? afterDecls.map((line) => '\n' + this.getIden(identation) + line + this.LINE_TERMINATOR).join('')
                : '';
            return this.printNodeCommentsIfAny(node, identation, printed + this.LINE_TERMINATOR + suffix);
        }
        return this.printNodeCommentsIfAny(node, identation, this.csharpPromiseAllNativeStatement(plan, identation));
    }
    csharpPromiseAllPlanBlock(block) {
        const statements = block?.statements;
        if (statements === undefined) { return; }
        for (let index = 0; index < statements.length; index++) {
            const plan = this.csharpPromiseAllPlanStatement(statements, index) ?? this.csharpPromiseAllSlotsPlan(statements, index) ?? this.csharpPromiseAllSlot0Plan(statements, index) ?? this.csharpPromiseAllConditionalTasksPlan(statements, index);
            if (plan !== undefined) { this.csharpPromiseAllSites.set(statements[index], plan); for (const declaration of plan.declarations) { this.csharpPromiseAllTaskDeclarations.add(declaration); } }
        }
    }
    // `const r = await Promise.all ([...])` or fixed straight-line local list over 2..8 plain tasks
    csharpPromiseAllPlanStatement(statements, index) {
        const statement = statements[index];
        if (statement?.kind !== SyntaxKind.VariableStatement) { return undefined; }
        const declarations = statement.declarationList?.declarations;
        if ((declarations === undefined) || (declarations.length !== 1)) { return undefined; }
        if ((declarations[0].parent?.flags & NodeFlags.Const) === 0) {
            return undefined; // a `let` may be rewritten with another shape, which the List<object> local would refuse
        }
        let elements = this.csharpPromiseAllList(declarations[0].initializer);
        const skipped: any[] = [];
        let checkIndex = index;
        if (elements === undefined) {
            const localList = this.csharpPromiseAllFixedLocalList(statements, index, declarations[0].initializer);
            if (localList === undefined) { return undefined; }
            elements = localList.elements;
            skipped.push(...localList.skipped);
            checkIndex = localList.firstIndex;
        }
        const parsed = [];
        const taskDeclarations = [];
        const implicitTypes = new Set<string>();
        let allImplicit = true;
        for (const element of elements) {
            const resolved = this.csharpPromiseAllElement(statements, checkIndex, element);
            if (resolved === undefined) { return undefined; }
            parsed.push(resolved);
            if (resolved.declaration !== undefined) { taskDeclarations.push(resolved.declaration); }
            const implicitCall = (element?.kind === SyntaxKind.Identifier) ? this.csharpReceiverBinding(element)?.initializer : element;
            const implicitType = this.csharpImplicitApiTaskType(implicitCall);
            if (implicitType !== undefined) { implicitTypes.add(implicitType); } else { allImplicit = false; }
        }
        // homogeneous implicit-API lists (local list, or inline List<object> literal) belong to the typed List<Task<T>> plan
        if (allImplicit && (implicitTypes.size === 1) && ((skipped.length === 1) || ((skipped.length === 0) && implicitTypes.has('List<object>')))) { return undefined; }
        for (const stmt of skipped) { this.csharpPromiseAllSkippedStatements.add(stmt); }
        const directSafeListTargets = (skipped.length === 0) ? this.h131c02PromiseAllSafeListTargets(statements, index, declarations[0], elements) : undefined;
        return { statement, declaration: declarations[0], elements: parsed, declarations: taskDeclarations, directSafeListTargets };
    }
    // consecutive straight-line `const ps = [...]; ps.push(...); const r = await Promise.all(ps);` with no other uses of ps
    csharpPromiseAllFixedLocalList(statements, index, initializer): { elements: any[], skipped: any[], firstIndex: number } | undefined {
        if (initializer?.kind !== SyntaxKind.AwaitExpression) { return undefined; }
        const call = initializer.expression;
        if ((call?.kind !== SyntaxKind.CallExpression) || (call.expression?.getText() !== 'Promise.all') || (call.arguments?.length !== 1)) { return undefined; }
        const arg = call.arguments[0];
        if (arg?.kind !== SyntaxKind.Identifier) { return undefined; }
        const fn = this.csharpEnclosingFunction(statements[index]);
        if (fn === undefined) { return undefined; }
        const listDecl = this.csharpPromiseAllLocalDeclaration(fn, arg);
        if ((listDecl === undefined) || ((listDecl.parent?.flags & NodeFlags.Const) === 0) || (listDecl.initializer?.kind !== SyntaxKind.ArrayLiteralExpression)) { return undefined; }
        const listStmt = listDecl.parent.parent;
        const listPos = statements.indexOf(listStmt);
        if ((listPos < 0) || (listPos >= index)) { return undefined; }
        const pushed: any[] = [];
        const skipped: any[] = [ listStmt ];
        for (let k = listPos + 1; k < index; k++) {
            const pushArg = this.csharpPromiseAllStatementPushArg(statements[k], listDecl);
            if (pushArg === undefined) { return undefined; }
            pushed.push(pushArg);
            skipped.push(statements[k]);
        }
        if (this.csharpPromiseAllMentions(fn, listDecl) !== (pushed.length + 1)) { return undefined; }
        const elements = [ ...listDecl.initializer.elements, ...pushed ];
        if ((elements.length < 2) || (elements.length > 8)) { return undefined; }
        return { elements, skipped, firstIndex: listPos };
    }
    // top-level `<list>.push(<one arg>);` statement targeting `listDecl`, or undefined
    csharpPromiseAllStatementPushArg(stmt, listDecl): any | undefined {
        if (stmt?.kind !== SyntaxKind.ExpressionStatement) { return undefined; }
        const call = stmt.expression;
        if ((call?.kind !== SyntaxKind.CallExpression) || (call.arguments?.length !== 1)) { return undefined; }
        const callee = call.expression;
        if ((callee?.kind !== SyntaxKind.PropertyAccessExpression) || (callee.name?.text !== 'push') || (callee.expression?.kind !== SyntaxKind.Identifier)) { return undefined; }
        const binding = this.csharpReceiverBinding(callee.expression);
        if ((binding === undefined) || (this.csharpPromiseAllKey(binding) !== this.csharpPromiseAllKey(listDecl))) { return undefined; }
        return call.arguments[0];
    }
    // the element list of `await Promise.all ([...])`, or undefined for every other shape
    csharpPromiseAllList(initializer) {
        if (initializer?.kind !== SyntaxKind.AwaitExpression) { return undefined; }
        const call = initializer.expression;
        if ((call?.kind !== SyntaxKind.CallExpression) || (call.expression?.getText() !== 'Promise.all') || (call.arguments?.length !== 1)) { return undefined; }
        const list = call.arguments[0];
        if ((list?.kind !== SyntaxKind.ArrayLiteralExpression) || (list.elements.length < 2) || (list.elements.length > 8)) { return undefined; }
        return list.elements;
    }
    // one element: a `this.<name> (...)` call the printer resolves (an unresolved callee prints callDynamically, which returns object), or a const local declared earlier in the same block
    csharpPromiseAllElement(statements, index, element) {
        if (element?.kind === SyntaxKind.CallExpression) {
            const expression = element.expression;
            const isThisCall = (expression?.kind === SyntaxKind.PropertyAccessExpression) && (expression.expression?.kind === SyntaxKind.ThisKeyword);
            if (!isThisCall || !this.csharpCalleeResolves(element)) { return undefined; }
            return this.csharpPromiseAllValueIsPlain(element) ? { text: this.printNode(element, 0).trim() } : undefined;
        }
        if (element?.kind !== SyntaxKind.Identifier) { return undefined; }
        const declaration = this.csharpReceiverBinding(element);
        if ((declaration?.kind !== SyntaxKind.VariableDeclaration) || ((declaration.parent?.flags & NodeFlags.Const) === 0)) { return undefined; }
        const statement = declaration.parent.parent;
        const position = statements.indexOf(statement);
        const singleDeclarator = this.csharpIsSingleDeclarator(declaration);
        if (!singleDeclarator || (position < 0) || (position >= index)) { return undefined; }
        return this.csharpPromiseAllValueIsPlain(element) ? { text: this.printNode(element, 0).trim(), declaration } : undefined;
    }
    // the awaited value of the element's Promise survives PromiseAll unchanged: FromTyped's switch covers the struct families and FromDictList reboxes List<Dictionary<...>> only
    csharpPromiseAllValueIsPlain(element) {
        const call = (element?.kind === SyntaxKind.Identifier) ? this.csharpReceiverBinding(element)?.initializer : element;
        if (call?.kind === SyntaxKind.CallExpression) {
            const implicit = this.csharpImplicitApiTaskType(call);
            if ((implicit === 'Dictionary<string, object>') || (implicit === 'List<object>') || (implicit === 'string')) { return true; }
            const hostType = (typeof this.csharpPromiseAllTaskTypeResolver === 'function') ? this.csharpPromiseAllTaskTypeResolver(call) : undefined;
            if ((hostType === 'object') || (hostType === 'Dictionary<string, object>') || (hostType === 'IDictionary<string, object>') || (hostType === 'List<object>') || (hostType === 'IList<object>') || (hostType === 'string')) { return true; }
        }
        const checker: any = this.checkerOrUndefined();
        if (checker === undefined) { return false; }
        let type;
        try { type = checker.getTypeAtLocation(element); } catch (e) { return false; }
        if (this.getTypeFromRawType(type) !== this.PROMISE_TYPE_KEYWORD) { return false; }
        const resolved = checker.getTypeArguments(type);
        if ((resolved === undefined) || (resolved.length !== 1)) { return false; }
        return this.csharpPromiseAllTypeIsPlain(checker, resolved[0], 0);
    }
    csharpPromiseAllTypeIsPlain(checker, type, depth) {
        if ((type === undefined) || (depth > 1)) { return false; }
        const flags = type.flags;
        if ((flags & (TypeFlags.String | TypeFlags.Number | TypeFlags.Boolean)) !== 0) { return true; }
        if ((flags & (TypeFlags.Any | TypeFlags.Unknown | TypeFlags.Void | TypeFlags.Null | TypeFlags.Undefined | TypeFlags.Never)) !== 0) { return false; }
        const name = type.getSymbol()?.escapedName;
        if ((name === '__object') || this.csharpPromiseAllIsIndexOnlyObject(type)) { return true; }
        if (name !== 'Array') { return false; }
        // `T[]` is an ArrayType: this checker panics on getTypeArguments for one, the index type is the element type it holds
        const element = this.csharpPromiseAllIndexType(type);
        return (element !== undefined) && this.csharpPromiseAllTypeIsPlain(checker, element, depth + 1);
    }
    // `Dict` reaches the checker as a named alias whose symbol is the alias, so the shape proves it: a string index signature holding `any` and no declared members. A typed map alias ...
    csharpPromiseAllIsIndexOnlyObject(type) {
        try {
            if ((type.getProperties?.() ?? []).length > 0) { return false; }
            const index = type.getStringIndexType?.();
            return (index !== undefined) && ((index.flags & TypeFlags.Any) !== 0);
        } catch (e) { return false; }
    }
    csharpPromiseAllIndexType(type) { try { return type.getNumberIndexType?.(); } catch (e) { return undefined; } }
    // `await Promise.all ([this.a (), this.b ()]);` as a statement. The result is discarded, so the helper's re-box is unobservable and WhenAll waits for the same tasks whatever their...
    csharpPromiseAllDiscardedTasks(awaited): any[] | undefined {
        const call = awaited?.expression;
        if ((awaited?.parent?.kind !== SyntaxKind.ExpressionStatement) || (call?.kind !== SyntaxKind.CallExpression) || (call.expression?.getText() !== 'Promise.all') || (call.arguments?.length !== 1)) return undefined;
        const list = call.arguments[0];
        if ((list?.kind !== SyntaxKind.ArrayLiteralExpression) || (list.elements.length === 0)) { return undefined; }
        return list.elements.every((element) => this.csharpPromiseAllIsThisTaskCall(element)) ? [ ...list.elements ] : undefined;
    }
    csharpPromiseAllIsThisTaskCall(element): boolean {
        const callee = element?.expression;
        if ((element?.kind !== SyntaxKind.CallExpression) || (callee?.kind !== SyntaxKind.PropertyAccessExpression) || (callee.expression?.kind !== SyntaxKind.ThisKeyword) || !this.csharpCalleeResolves(element)) return false;
        try { return this.getTypeFromRawType(this.getChecker().getTypeAtLocation(element)) === this.PROMISE_TYPE_KEYWORD; } catch (e) { return false; }
    }
    // `const [a, b] = await Promise.all ([p, q])` over const task locals read nowhere else, each holding a resolved `this.<m> (...)` call whose Task<T> has a plain T. The locals print...
    csharpPromiseAllSlotsPlan(statements, index) {
        const statement = statements[index];
        const declaration = statement?.declarationList?.declarations?.[0];
        if ((statement?.kind !== SyntaxKind.VariableStatement) || (statement.declarationList.declarations.length !== 1)
            || ((statement.declarationList.flags & NodeFlags.Const) === 0) || (declaration.name?.kind !== SyntaxKind.ArrayBindingPattern)) {
            return undefined;
        }
        const elements = this.csharpPromiseAllList(declaration.initializer);
        const bindings = declaration.name.elements;
        if ((elements === undefined) || (bindings.length !== elements.length)
            || bindings.some((binding) => (binding.kind !== SyntaxKind.BindingElement) || (binding.name?.kind !== SyntaxKind.Identifier) || (binding.initializer !== undefined) || (binding.dotDotDotToken !== undefined))) {
            return undefined;
        }
        const fn = this.csharpEnclosingFunction(statement);
        // one plain implicit-API T across every slot is the typed List<Task<T>> plan's shape
        const typedElements = elements.map((element) => this.csharpPromiseAllTypedElement(fn, element));
        if (typedElements.every((typed) => typed !== undefined) && (new Set(typedElements.map((typed) => typed!.type)).size === 1)) { return undefined; }
        const slots = [];
        const locals = [];
        for (let i = 0; i < elements.length; i++) {
            const element = elements[i];
            const local: any = (element?.kind === SyntaxKind.Identifier) ? this.csharpReceiverBinding(element) : undefined;
            const position = statements.indexOf(local?.parent?.parent);
            if ((local?.kind !== SyntaxKind.VariableDeclaration) || (local.name?.kind !== SyntaxKind.Identifier) || ((local.parent?.flags & NodeFlags.Const) === 0)
                || (local.parent.declarations.length !== 1) || (position < 0) || (position >= index) || (local.initializer === undefined)
                || !this.csharpPromiseAllIsThisTaskCall(local.initializer) || (this.csharpPromiseAllMentions(fn, local) !== 1)) {
                return undefined;
            }
            const type = this.csharpPromiseAllSlotTaskType(local.initializer);
            if ((type === undefined) || locals.some((other) => other.name.text === local.name.text)) { return undefined; }
            locals.push({ name: local.name, declaration: local, type });
            slots.push({ task: local.name.text, name: this.printNode(bindings[i].name, 0).trim() });
        }
        for (const local of locals) { this.csharpPromiseAllTypedLocals.set(this.csharpPromiseAllKey(local.declaration), local.type); }
        return { statement, declaration, elements: [], declarations: [], slots };
    }
    // the plain T of the Task<T> a `this.<m> (...)` call prints: an implicit-API endpoint's body type, or the object of an un-annotated method returning `any`; undefined for anything ...
    csharpPromiseAllSlotTaskType(call): string | undefined {
        const implicit = this.csharpImplicitApiTaskType(call);
        if (implicit !== undefined) { return implicit; }
        let declaration;
        try { declaration = this.getChecker().getResolvedSignature(call)?.declaration?.resolve(); } catch (e) { return undefined; }
        if ((declaration?.kind !== SyntaxKind.MethodDeclaration) || (declaration.type !== undefined) || (this.csharpPrintedReturnType(declaration) !== 'Task<object>')) { return undefined; }
        return 'object';
    }
    // `const r = await Promise.all (promises)` where slot 0 is unconditionally populated first, every other push is a task, and `r` is only ever read at index 0 via `this.safeDict(r, 0, ...)`
    csharpPromiseAllSlot0Plan(statements, index) {
        const statement = statements[index];
        const declaration = statement?.declarationList?.declarations?.[0];
        if ((statement?.kind !== SyntaxKind.VariableStatement) || (statement.declarationList.declarations.length !== 1)
            || ((statement.declarationList.flags & NodeFlags.Const) === 0) || (declaration.name?.kind !== SyntaxKind.Identifier)) {
            return undefined;
        }
        const awaited = declaration.initializer;
        const call = (awaited?.kind === SyntaxKind.AwaitExpression) ? awaited.expression : undefined;
        if ((call?.kind !== SyntaxKind.CallExpression) || (call.expression?.getText() !== 'Promise.all') || (call.arguments?.length !== 1)) { return undefined; }
        const arg = call.arguments[0];
        if (arg?.kind !== SyntaxKind.Identifier) { return undefined; }
        const fn = this.csharpEnclosingFunction(statement);
        if ((fn === undefined) || !this.csharpPromiseAllOnlyReadsSlot0(fn, declaration)) { return undefined; }
        const listDecl = this.csharpPromiseAllLocalDeclaration(fn, arg);
        if ((listDecl === undefined) || ((listDecl.parent?.flags & NodeFlags.Const) === 0) || (listDecl.initializer?.kind !== SyntaxKind.ArrayLiteralExpression)) { return undefined; }
        const listPos = statements.indexOf(listDecl.parent.parent);
        if ((listPos < 0) || (listPos >= index)) { return undefined; }
        const pushed: any[] = [];
        const extraLiterals: any[] = [];
        if (!this.csharpPromiseAllListUsesAreProvable(fn, listDecl, arg, pushed, extraLiterals) || (extraLiterals.length > 0)) { return undefined; }
        const initElems = listDecl.initializer.elements;
        let taskVar: string | undefined = undefined;
        let taskDecl: any = undefined;
        let pushStmt: { stmt: any, taskVar: string, listName: string, callExpr: any } | undefined = undefined;
        let otherElements: any[] = [];
        if (initElems.length === 1) {
            const resolved0 = this.csharpPromiseAllElement(statements, listPos, initElems[0]);
            if ((resolved0 === undefined) || (resolved0.declaration === undefined)) { return undefined; }
            taskVar = resolved0.text;
            taskDecl = resolved0.declaration;
            otherElements = pushed;
        } else if ((initElems.length === 0) && (listPos + 1 < index)) {
            const firstPushStmt = statements[listPos + 1];
            const firstPushArg = this.csharpPromiseAllStatementPushArg(firstPushStmt, listDecl);
            if ((firstPushArg === undefined) || (pushed.length < 2) || (pushed[0] !== firstPushArg)) { return undefined; }
            const resolved0 = this.csharpPromiseAllElement(statements, listPos + 1, firstPushArg);
            if ((resolved0 === undefined) || (resolved0.declaration !== undefined)) { return undefined; }
            taskVar = 'hxauTask' + firstPushStmt.pos + '_0';
            pushStmt = { stmt: firstPushStmt, taskVar, listName: listDecl.name.text, callExpr: firstPushArg };
            otherElements = pushed.slice(1);
        } else {
            return undefined;
        }
        if (otherElements.length === 0) { return undefined; }
        for (const other of otherElements) {
            const isTask = (other?.kind === SyntaxKind.CallExpression) && ((this.csharpPromiseAllResolvedTaskType(other) !== undefined) || this.csharpPromiseAllIsThisTaskCall(other));
            if (!isTask) { return undefined; }
        }
        this.csharpPromiseAllTypedLists.set(this.csharpPromiseAllKey(listDecl), '__TASK__');
        this.csharpPromiseAllTypedLists.set(this.csharpPromiseAllKey(listDecl.initializer), '__TASK__');
        if (pushStmt !== undefined) { this.csharpPromiseAllPushToTaskLocal.set(pushStmt.stmt, { taskVar: pushStmt.taskVar, listName: pushStmt.listName, callExpr: pushStmt.callExpr, declare: true }); }
        return { statement, declaration, elements: [], declarations: (taskDecl !== undefined) ? [ taskDecl ] : [], slot0Task: { listName: listDecl.name.text, taskVar } };
    }
    // `const r = await Promise.all (list)` where `list` is `const list = []` populated by heterogeneous concrete-typed `.push(call)` statements directly or in top-level `if` blocks
    csharpPromiseAllConditionalTasksPlan(statements, index) {
        const statement = statements[index];
        const declaration = statement?.declarationList?.declarations?.[0];
        if ((statement?.kind !== SyntaxKind.VariableStatement) || (statement.declarationList.declarations.length !== 1)
            || ((statement.declarationList.flags & NodeFlags.Const) === 0) || (declaration.name?.kind !== SyntaxKind.Identifier)) {
            return undefined;
        }
        const awaited = declaration.initializer;
        const call = (awaited?.kind === SyntaxKind.AwaitExpression) ? awaited.expression : undefined;
        if ((call?.kind !== SyntaxKind.CallExpression) || (call.expression?.getText() !== 'Promise.all') || (call.arguments?.length !== 1)) { return undefined; }
        const arg = call.arguments[0];
        if (arg?.kind !== SyntaxKind.Identifier) { return undefined; }
        const fn = this.csharpEnclosingFunction(statement);
        if (fn === undefined) { return undefined; }
        const listDecl = this.csharpPromiseAllLocalDeclaration(fn, arg);
        if ((listDecl === undefined) || ((listDecl.parent?.flags & NodeFlags.Const) === 0)
            || (listDecl.initializer?.kind !== SyntaxKind.ArrayLiteralExpression) || (listDecl.initializer.elements.length !== 0)) {
            return undefined;
        }
        const listStmt = listDecl.parent.parent;
        const listPos = statements.indexOf(listStmt);
        if ((listPos < 0) || (listPos >= index)) { return undefined; }
        const pushed: any[] = [];
        const extraLiterals: any[] = [];
        if (!this.csharpPromiseAllListUsesAreProvable(fn, listDecl, arg, pushed, extraLiterals) || (extraLiterals.length > 0)) { return undefined; }
        if ((pushed.length < 2) || (pushed.length > 8)) { return undefined; }
        const allowed = new Set([ 'object', 'List<object>', 'IList<object>', 'Dictionary<string, object>', 'IDictionary<string, object>', 'string', 'bool', 'List<ccxt.MarketInterface>' ]);
        const items: Array<{ stmt: any, callExpr: any, taskVar: string, type: string, conditional: boolean }> = [];
        const distinctTypes = new Set<string>();
        for (let i = 0; i < pushed.length; i++) {
            const pushArg = pushed[i];
            const pushStmt = pushArg?.parent?.parent;
            if ((pushStmt?.kind !== SyntaxKind.ExpressionStatement) || (this.csharpPromiseAllStatementPushArg(pushStmt, listDecl) !== pushArg)) { return undefined; }
            const taskType = this.csharpPromiseAllResolvedTaskType(pushArg);
            if ((taskType === undefined) || !allowed.has(taskType)) { return undefined; }
            let conditional = false;
            const directPos = statements.indexOf(pushStmt);
            if ((directPos > listPos) && (directPos < index)) {
                conditional = false;
            } else {
                const enclosingIf = (pushStmt.parent?.kind === SyntaxKind.Block) ? pushStmt.parent.parent : pushStmt.parent;
                if ((enclosingIf?.kind !== SyntaxKind.IfStatement) || (enclosingIf.elseStatement !== undefined)) { return undefined; }
                const ifPos = statements.indexOf(enclosingIf);
                if ((ifPos <= listPos) || (ifPos >= index)) { return undefined; }
                conditional = true;
            }
            distinctTypes.add(taskType);
            items.push({ stmt: pushStmt, callExpr: pushArg, taskVar: 'hxauTask' + statement.pos + '_' + i, type: taskType, conditional });
        }
        // homogeneous plain lists belong to the typed List<Task<T>> plan
        if (distinctTypes.size < 2) { return undefined; }
        const listName = listDecl.name.text;
        const afterDecls: string[] = [];
        for (const item of items) {
            if (item.conditional) { afterDecls.push(`Task<${item.type}> ${item.taskVar} = null`); }
            this.csharpPromiseAllPushToTaskLocal.set(item.stmt, { taskVar: item.taskVar, listName, callExpr: item.callExpr, declare: !item.conditional });
        }
        if (afterDecls.length > 0) { this.csharpPromiseAllListAfterDecls.set(listStmt, afterDecls); }
        this.csharpPromiseAllTypedLists.set(this.csharpPromiseAllKey(listDecl), '__TASK__');
        this.csharpPromiseAllTypedLists.set(this.csharpPromiseAllKey(listDecl.initializer), '__TASK__');
        return { statement, declaration, elements: [], declarations: [], conditionalTasks: { listName, items } };
    }
    // true when every mention of `declaration` in `fn` is `this.safeDict(<name>, 0[, ...])`
    csharpPromiseAllOnlyReadsSlot0(fn, declaration): boolean {
        const key = this.csharpPromiseAllKey(declaration);
        let count = 0;
        let ok = true;
        const visit = (n: any) => {
            if (!ok) { return; }
            if ((n.kind === SyntaxKind.Identifier) && (n.text === declaration.name.text) && (n.pos !== declaration.name.pos)
                && !((n.parent?.kind === SyntaxKind.PropertyAccessExpression) && (n.parent.name === n))) {
                const binding = this.csharpReceiverBinding(n);
                if ((binding !== undefined) && (this.csharpPromiseAllKey(binding) === key)) {
                    count++;
                    const call = n.parent;
                    const callee = (call?.kind === SyntaxKind.CallExpression) ? call.expression : undefined;
                    const isSafeDict0 = (callee?.kind === SyntaxKind.PropertyAccessExpression) && (callee.expression?.kind === SyntaxKind.ThisKeyword)
                        && (callee.name?.text === 'safeDict') && (call.arguments?.[0] === n) && (call.arguments?.length >= 2)
                        && (call.arguments[1]?.kind === SyntaxKind.NumericLiteral) && (Number(call.arguments[1].text) === 0);
                    if (!isSafeDict0) { ok = false; }
                }
            }
            n.forEachChild(visit);
        };
        fn.body.forEachChild(visit);
        return ok && (count > 0);
    }
    csharpPromiseAllNativeStatement(plan, identation) {
        const indent = this.getIden(identation);
        const lines = [];
        if (plan.slot0Task !== undefined) {
            lines.push('await Task.WhenAll(' + plan.slot0Task.listName + ')' + this.LINE_TERMINATOR);
            lines.push('List<object> ' + this.printNode(plan.declaration.name, 0).trim() + ' = new List<object> { ' + plan.slot0Task.taskVar + '.Result }' + this.LINE_TERMINATOR);
            return lines.map((line) => indent + line).join('\n');
        }
        if (plan.conditionalTasks !== undefined) {
            const target = this.printNode(plan.declaration.name, 0).trim();
            lines.push('await Task.WhenAll(' + plan.conditionalTasks.listName + ')' + this.LINE_TERMINATOR);
            lines.push('List<object> ' + target + ' = new List<object>() {}' + this.LINE_TERMINATOR);
            for (const item of plan.conditionalTasks.items) {
                const val = (item.type === 'List<ccxt.MarketInterface>') ? `ccxt.BaseExchange.FromMarketInterfaceList(${item.taskVar}.Result)` : `${item.taskVar}.Result`;
                if (item.conditional) {
                    lines.push(`if (${item.taskVar} != null) { ${target}.Add(${val}); }`);
                } else {
                    lines.push(`${target}.Add(${val})` + this.LINE_TERMINATOR);
                }
            }
            return lines.map((line) => indent + line).join('\n');
        }
        if (plan.slots !== undefined) {
            // each slot reads its own task: the helper's re-box is the identity on these plain T
            lines.push('await Task.WhenAll(' + plan.slots.map((slot) => slot.task).join(', ') + ')' + this.LINE_TERMINATOR);
            for (const slot of plan.slots) { lines.push('var ' + slot.name + ' = await ' + slot.task + this.LINE_TERMINATOR); }
            return lines.map((line) => indent + line).join('\n');
        }
        const tasks = [];
        for (const element of plan.elements) {
            if (element.declaration !== undefined) { tasks.push(element.text); continue; }
            // the call runs once, in place: the task local is what the list collects from
            const task = 'hxauTask' + plan.statement.pos + '_' + tasks.length;
            lines.push('var ' + task + ' = ' + element.text + this.LINE_TERMINATOR);
            tasks.push(task);
        }
        lines.push('await Task.WhenAll(' + tasks.join(', ') + ')' + this.LINE_TERMINATOR);
        if (plan.directSafeListTargets !== undefined) {
            for (let i = 0; i < plan.directSafeListTargets.length; i++) {
                lines.push(plan.directSafeListTargets[i] + ' = ' + tasks[i] + '.Result ?? new List<Dictionary<string, object>>() {}' + this.LINE_TERMINATOR);
            }
            return lines.map((line) => indent + line).join('\n');
        }
        const values = tasks.map((task) => task + '.Result');
        const collected = 'new List<object> { ' + values.join(', ') + ' }';
        const binding = plan.declaration.name;
        if (binding.kind !== SyntaxKind.ArrayBindingPattern) {
            lines.push('List<object> ' + this.printNode(binding, 0).trim() + ' = ' + collected + this.LINE_TERMINATOR);
            return lines.map((line) => indent + line).join('\n');
        }
        // `const [a, b] = await Promise.all (...)`: same holder-and-index shape the printer uses for every other destructured result, so the two locals read as they did
        const targets = binding.elements.map((element) => this.printNode(element.name, 0).trim());
        const holder = targets.join('') + 'Variable';
        lines.push('List<object> ' + holder + ' = ' + collected + this.LINE_TERMINATOR);
        targets.forEach((target, index) => { lines.push('var ' + target + ' = ((IList<object>) ' + holder + ')[' + index + ']' + this.LINE_TERMINATOR); });
        return lines.map((line) => indent + line).join('\n');
    }
    // the awaited list is the Task<T> of an implicit-API endpoint (a `this.<m> (...)` call whose resolved signature is declared in the generated ts/src/abstract/<ex>.ts, so the genera...
    csharpPromiseAllKey(node): string { return (node.getSourceFile?.()?.fileName ?? '') + ':' + node.pos + ':' + node.end + ':' + node.kind; }
    // the T of the List<Task<T>> an identifier names when the typed plan declared it so, else undefined
    csharpPromiseAllTypedListRead(receiver): string | undefined {
        if (receiver?.kind !== SyntaxKind.Identifier) { return undefined; }
        const declaration = this.csharpReceiverBinding(receiver);
        return (declaration === undefined) ? undefined : this.csharpPromiseAllTypedLists.get(this.csharpPromiseAllKey(declaration));
    }
    // `const [a, b] = await Promise.all (list)` over one typed Task<T>: Task.WhenAll already returns T[], so the holder keeps T and each slot reads a T; a slot written later keeps the...
    csharpPromiseAllTypedSlotsDeclaration(node, identation): string | undefined {
        const declaration = node.declarations?.[0];
        if ((node.declarations?.length !== 1) || (declaration?.name?.kind !== SyntaxKind.ArrayBindingPattern) || (declaration.initializer === undefined)) { return undefined; }
        const taskType = this.csharpPromiseAllTypedAwaits.get(this.csharpPromiseAllKey(declaration.initializer));
        const elements = declaration.name.elements;
        if ((taskType === undefined) || (taskType === 'object') || elements.some((element) => (element.kind !== SyntaxKind.BindingElement)
            || (element.name?.kind !== SyntaxKind.Identifier) || (element.initializer !== undefined) || (element.dotDotDotToken !== undefined)
            || this.csharpParameterWrittenAnywhere(element.name))) {
            return undefined;
        }
        const names = elements.map((element) => this.printNode(element.name, 0).trim());
        const holder = names.join('') + 'Variable';
        const indent = this.getIden(identation);
        const awaited = 'await Task.WhenAll(' + this.printNode(declaration.initializer.expression.arguments[0], 0) + ')';
        const lines = [ indent + taskType + '[] ' + holder + ' = ' + awaited ];
        const detype = (taskType === 'ccxt.Ticker') ? 'ccxt.BaseExchange.FromTicker'
            : ((taskType === 'List<ccxt.Order>') ? 'ccxt.BaseExchange.FromOrderList' : undefined);
        const slotType = (detype === 'ccxt.BaseExchange.FromTicker') ? 'Dictionary<string, object>'
            : ((detype === 'ccxt.BaseExchange.FromOrderList') ? 'List<object>' : taskType);
        elements.forEach((element, index) => {
            this.csharpPromiseAllSlotTypes.set(element, slotType);
            const rhs = (detype !== undefined) ? (detype + '(' + holder + '[' + index + '])') : (holder + '[' + index + ']');
            lines.push(indent + 'var ' + names[index] + ' = ' + rhs);
        });
        return lines.join(';\n');
    }
    printAwaitExpression(node, identation) {
        const discarded = this.csharpPromiseAllDiscardedTasks(node);
        if (discarded !== undefined) { return `await Task.WhenAll(new Task[] {${discarded.map((element) => this.printNode(element, 0).trim()).join(', ')}})`; }
        const key = this.csharpPromiseAllKey(node);
        if (this.csharpPromiseAllDiscardedAwaits.has(key)) { return `await Task.WhenAll(${this.printNode(node.expression.arguments[0], 0)})`; }
        const typedAwait = this.csharpPromiseAllTypedAwaits.get(key);
        if (typedAwait !== undefined) {
            const wrapper = (typedAwait === 'List<ccxt.MarketInterface>') ? 'List<List<ccxt.MarketInterface>>' : 'List<object>';
            return `new ${wrapper}(await Task.WhenAll(${this.printNode(node.expression.arguments[0], 0)}))`;
        }
        return super.printAwaitExpression(node, identation);
    }
    // plan every `const r = await Promise.all (list)` of one function (nested functions plan themselves)
    csharpPromiseAllTypedPlanFunction(fn) {
        if ((fn?.body === undefined) || (this.checkerOrUndefined() === undefined)) { return; }
        const functionKey = this.csharpPromiseAllKey(fn);
        if (this.csharpPromiseAllTypedPlanned.has(functionKey)) { return; }
        this.csharpPromiseAllTypedPlanned.add(functionKey);
        const visit = (n: any) => { if (CSHARP_FUNCTION_SCOPES.indexOf(n.kind) >= 0) { return; } if (n.kind === SyntaxKind.AwaitExpression) { this.csharpPromiseAllTypedPlanAwait(fn, n); } n.forEachChild(visit); };
        fn.body.forEachChild(visit);
    }
    csharpPromiseAllTypedPlanAwait(fn, awaited) {
        const call = awaited.expression;
        if ((call?.kind !== SyntaxKind.CallExpression) || (call.expression?.getText() !== 'Promise.all') || (call.arguments?.length !== 1)) { return; }
        const discarded = (awaited.parent?.kind === SyntaxKind.ExpressionStatement);
        if (discarded && (this.csharpPromiseAllDiscardedTasks(awaited) !== undefined)) { return; }
        let validSlot = discarded;
        if (!validSlot) {
            const declaration = awaited.parent;
            if ((declaration?.kind === SyntaxKind.VariableDeclaration) && (declaration.initializer === awaited)
                && !((declaration.name?.kind === SyntaxKind.Identifier) && (((declaration.parent as any)?.flags & NodeFlags.Const) === 0))
                && this.csharpIsSingleDeclarator(declaration)
                && (declaration.parent.parent?.kind === SyntaxKind.VariableStatement)
                && !this.csharpPromiseAllSites.has(declaration.parent.parent)) {
                validSlot = true;
            } else if ((declaration?.kind === SyntaxKind.BinaryExpression) && (declaration.operatorToken?.kind === SyntaxKind.EqualsToken)
                && (declaration.right === awaited) && (declaration.parent?.kind === SyntaxKind.ExpressionStatement)
                && (declaration.left?.kind === SyntaxKind.Identifier) && this.csharpPromiseAllListAssignTarget(fn, declaration.left, awaited)) {
                validSlot = true;
            }
        }
        if (!validSlot) { return; }
        const argument = call.arguments[0];
        let list: any = undefined; // the declaration holding the list, when the argument is a local
        let literal: any = undefined; // the array literal that starts the list
        const literals: any[] = [];
        const elements: any[] = [];
        if (argument.kind === SyntaxKind.ArrayLiteralExpression) {
            literal = argument;
            literals.push(literal);
        } else if (argument.kind === SyntaxKind.Identifier) {
            list = this.csharpPromiseAllLocalDeclaration(fn, argument);
            literal = list?.initializer;
            if ((literal?.kind !== SyntaxKind.ArrayLiteralExpression) || !this.csharpPromiseAllListUsesAreProvable(fn, list, argument, elements, literals)) { return; }
            literals.unshift(literal);
        } else {
            return;
        }
        elements.unshift(...literal.elements);
        if (elements.length === 0) {
            return; // an empty list says nothing about the element type
        }
        let taskType: string | undefined = undefined;
        let mixedDiscarded = false;
        const taskLocals: { declaration: any, type: string }[] = [];
        for (const element of elements) {
            const resolved = this.csharpPromiseAllTypedElement(fn, element);
            if (resolved === undefined) { return; }
            if (resolved.type === '__TASK__') {
                if (!discarded) { return; }
                mixedDiscarded = true;
            } else {
                if ((taskType !== undefined) && (taskType !== resolved.type)) {
                    if (!discarded) { return; }
                    mixedDiscarded = true;
                }
                taskType = resolved.type;
            }
            if (resolved.declaration !== undefined) { taskLocals.push({ declaration: resolved.declaration, type: resolved.type }); }
        }
        if ((taskType === undefined) && !mixedDiscarded) { return; }
        const isDestructured = (awaited.parent?.kind === SyntaxKind.VariableDeclaration) && (awaited.parent.name?.kind === SyntaxKind.ArrayBindingPattern);
        if (((taskType === 'ccxt.Ticker') || (taskType === 'List<ccxt.Order>')) && !discarded && !isDestructured) { return; }
        const listTaskType = mixedDiscarded ? '__TASK__' : taskType;
        if (discarded) {
            this.csharpPromiseAllDiscardedAwaits.add(this.csharpPromiseAllKey(awaited));
        } else {
            this.csharpPromiseAllTypedAwaits.set(this.csharpPromiseAllKey(awaited), taskType);
        }
        for (const lit of literals) { this.csharpPromiseAllTypedLists.set(this.csharpPromiseAllKey(lit), listTaskType); }
        if (list !== undefined) { this.csharpPromiseAllTypedLists.set(this.csharpPromiseAllKey(list), listTaskType); }
        for (const local of taskLocals) { this.csharpPromiseAllTypedLocals.set(this.csharpPromiseAllKey(local.declaration), local.type); }
    }
    // true when `target = await Promise.all(...)` assigns to a local initialized to undefined/null/[] whose every other write is an array literal
    csharpPromiseAllListAssignTarget(fn, targetIdent, awaited): boolean {
        const decl = this.csharpPromiseAllLocalDeclaration(fn, targetIdent);
        if (decl === undefined) { return false; }
        const init = decl.initializer;
        const okInit = (init === undefined) || (init.kind === SyntaxKind.NullKeyword) || ((init.kind === SyntaxKind.Identifier) && (init.text === 'undefined'))
            || (init.kind === SyntaxKind.ArrayLiteralExpression);
        if (!okInit) { return false; }
        const key = this.csharpPromiseAllKey(decl);
        let ok = true;
        const visit = (n: any) => {
            if (!ok) { return; }
            if ((n.kind === SyntaxKind.BinaryExpression) && (n.left?.kind === SyntaxKind.Identifier) && (n.left.text === decl.name.text)
                && (n.operatorToken?.kind >= SyntaxKind.FirstAssignment) && (n.operatorToken?.kind <= SyntaxKind.LastAssignment)) {
                const binding = this.csharpReceiverBinding(n.left);
                if ((binding !== undefined) && (this.csharpPromiseAllKey(binding) === key)) {
                    if ((n.operatorToken.kind !== SyntaxKind.EqualsToken) || ((n.right !== awaited) && (n.right?.kind !== SyntaxKind.ArrayLiteralExpression))) { ok = false; }
                }
            }
            n.forEachChild(visit);
        };
        fn.body.forEachChild(visit);
        return ok;
    }
    // the single-declarator `const|let name = [...]` statement of this function an identifier names
    csharpPromiseAllLocalDeclaration(fn, identifier) {
        const declaration: any = this.csharpReceiverBinding(identifier);
        if ((declaration?.kind !== SyntaxKind.VariableDeclaration) || (declaration.name?.kind !== SyntaxKind.Identifier)
            || !this.csharpIsSingleDeclarator(declaration) || (declaration.parent.parent?.kind !== SyntaxKind.VariableStatement)
            || (this.csharpEnclosingFunction(declaration)?.pos !== fn.pos)) {
            return undefined;
        }
        return declaration;
    }
    // every mention of the local other than its declaration is `name.push (x)` as a statement, `name = [...]` as a statement, a `.length` read, or the awaited argument itself
    csharpPromiseAllListUsesAreProvable(fn, list, awaitedArgument, elements, literals: any[] = []): boolean {
        const name = list.name.text;
        const listKey = this.csharpPromiseAllKey(list);
        let provable = true;
        const visit = (n: any) => {
            if (!provable) { return; }
            if ((n.kind === SyntaxKind.Identifier) && (n.text === name) && (n !== list.name) && (n.pos !== list.name.pos)) {
                const memberName = (n.parent?.kind === SyntaxKind.PropertyAccessExpression) && (n.parent.name === n);
                const binding = memberName ? undefined : this.csharpReceiverBinding(n);
                if ((binding !== undefined) && (this.csharpPromiseAllKey(binding) === listKey) && (n.pos !== awaitedArgument.pos)) {
                    const access = n.parent;
                    const call = access?.parent;
                    const sameFunction = this.csharpEnclosingFunction(n)?.pos === fn.pos;
                    if (!sameFunction) {
                        provable = false;
                    } else if ((access?.kind === SyntaxKind.BinaryExpression) && (access.left === n) && (access.operatorToken?.kind === SyntaxKind.EqualsToken)
                        && (access.parent?.kind === SyntaxKind.ExpressionStatement) && (access.right?.kind === SyntaxKind.ArrayLiteralExpression)) {
                        literals.push(access.right);
                        elements.push(...access.right.elements);
                    } else if ((access?.kind !== SyntaxKind.PropertyAccessExpression) || (access.expression !== n)) {
                        provable = false;
                    } else if (access.name?.text === 'push') {
                        if ((call?.kind !== SyntaxKind.CallExpression) || (call.expression !== access) || (call.arguments?.length !== 1)
                            || (call.parent?.kind !== SyntaxKind.ExpressionStatement)) {
                            provable = false;
                        } else {
                            elements.push(call.arguments[0]);
                        }
                    } else if ((access.name?.text !== 'length') || ((call?.kind === SyntaxKind.BinaryExpression) && (call.left === access)
                        && (call.operatorToken?.kind >= SyntaxKind.FirstAssignment) && (call.operatorToken?.kind <= SyntaxKind.LastAssignment))) {
                        provable = false;
                    }
                }
            }
            n.forEachChild(visit);
        };
        fn.body.forEachChild(visit);
        return provable;
    }
    // one list element: a provable task call, or a local read nowhere else whose only initializer is such a call; the T of its Task<T>
    csharpPromiseAllTypedElement(fn, element): { type: string, declaration?: any } | undefined {
        if (element?.kind === SyntaxKind.CallExpression) { const type = this.csharpPromiseAllResolvedTaskType(element); return (type === undefined) ? undefined : { type }; }
        if (element?.kind !== SyntaxKind.Identifier) { return undefined; }
        const declaration = this.csharpPromiseAllLocalDeclaration(fn, element);
        const type = (declaration?.initializer === undefined) ? undefined : this.csharpPromiseAllResolvedTaskType(declaration.initializer);
        if ((type === undefined) || (this.csharpPromiseAllMentions(fn, declaration) !== 1)) {
            return undefined; // a task local is declared, listed once, and read nowhere else
        }
        return { type, declaration };
    }
    // concrete C# T of a Task<T> call: implicit-API endpoint first, then optional host resolver
    csharpPromiseAllResolvedTaskType(call): string | undefined {
        const implicit = this.csharpImplicitApiTaskType(call);
        if (implicit !== undefined) { return implicit; }
        return (typeof this.csharpPromiseAllTaskTypeResolver === 'function') ? this.csharpPromiseAllTaskTypeResolver(call) : undefined;
    }
    csharpPromiseAllMentions(fn, declaration): number {
        const key = this.csharpPromiseAllKey(declaration);
        let count = 0;
        const visit = (n: any) => {
            if ((n.kind === SyntaxKind.Identifier) && (n.text === declaration.name.text) && (n.pos !== declaration.name.pos)
                && !((n.parent?.kind === SyntaxKind.PropertyAccessExpression) && (n.parent.name === n))) {
                const binding = this.csharpReceiverBinding(n);
                if ((binding !== undefined) && (this.csharpPromiseAllKey(binding) === key)) { count++; }
            }
            n.forEachChild(visit);
        };
        fn.body.forEachChild(visit);
        return count;
    }
    // `this.<m> (...)` whose resolved signature is a method of the generated implicit-API abstract class: the generated C# api prints `Task<T>` with T from the declared Promise<...> (...
    csharpImplicitApiTaskType(call): string | undefined {
        const callee = call?.expression;
        if ((call?.kind !== SyntaxKind.CallExpression) || (callee?.kind !== SyntaxKind.PropertyAccessExpression) || (callee.expression?.kind !== SyntaxKind.ThisKeyword)) { return undefined; }
        const checker: any = this.checkerOrUndefined();
        let returned: any = undefined;
        try {
            const signature = checker?.getResolvedSignature(call);
            const declaration = signature?.declaration?.resolve();
            const fileName = declaration?.getSourceFile?.()?.fileName;
            if ((declaration?.kind !== SyntaxKind.MethodDeclaration) || (typeof fileName !== 'string') || !CSHARP_IMPLICIT_API_FILE.test(fileName)) { return undefined; }
            returned = checker.getReturnTypeOfSignature(signature);
            if (this.getTypeFromRawType(returned) !== this.PROMISE_TYPE_KEYWORD) { return undefined; }
            const resolved = checker.getTypeArguments(returned);
            return (resolved?.length === 1) ? this.csharpImplicitApiBodyType(resolved[0]) : undefined;
        } catch (e) { return undefined; }
    }
    csharpImplicitApiBodyType(type): string | undefined {
        const members = ((type.flags & TypeFlags.Union) !== 0) ? (type as UnionType).getTypes() : [ type ];
        const kinds = new Set<string>();
        for (const member of members) {
            if ((member.flags & TypeFlags.String) !== 0) {
                kinds.add('string');
            } else if (member.getSymbol()?.escapedName === 'Array') {
                const element = this.csharpPromiseAllIndexType(member);
                if ((element === undefined) || ((element.flags & TypeFlags.Any) === 0)) { return undefined; }
                kinds.add('List<object>');
            } else if (this.csharpPromiseAllIsIndexOnlyObject(member)) { kinds.add('Dictionary<string, object>'); } else { return undefined; }
        }
        // several members have no honest narrowing: the generated api keeps `Task<object>` for them
        return (kinds.size === 1) ? [ ...kinds ][0] : ((kinds.size > 1) ? 'object' : undefined);
    }
    // ==== parameter types (list, bool, override spellings) ====
    // The C# type the printed SIGNATURE gives a parameter (`Dictionary<string, object>` for `Dict`, `object` when unnamed), recorded while printing so a body use can ask. Read-only: n...
    csharpPrintedParamType(receiver): string | undefined {
        const declaration = this.csharpReceiverBinding(receiver);
        if (declaration?.kind !== SyntaxKind.Parameter) { return undefined; }
        const recorded = this.csharpParamTypes.get(declaration);
        return ((recorded === undefined) || (recorded === '') || (recorded === 'object')) ? undefined : recorded;
    }
    // the identifier is written (assigned, ++/--) anywhere in its enclosing function
    csharpParameterWrittenAnywhere(identifier): boolean {
        const scope = this.csharpEnclosingFunction(identifier);
        if (scope === undefined) { return true; }
        const name = identifier.text as string;
        let written = false;
        const visit = (n) => {
            if (written) { return; }
            if ((n.kind === SyntaxKind.Identifier) && (n.text === name)) {
                const parent = n.parent;
                if (((parent?.kind === SyntaxKind.BinaryExpression) && (parent.left === n) && this.csharpIsAssignmentOperator(parent.operatorToken.kind))
                    || (((parent?.kind === SyntaxKind.PostfixUnaryExpression) || (parent?.kind === SyntaxKind.PrefixUnaryExpression))
                        && ((parent.operator === SyntaxKind.PlusPlusToken) || (parent.operator === SyntaxKind.MinusMinusToken)))) {
                    written = true;
                    return;
                }
            }
            n.forEachChild(visit);
        };
        scope.forEachChild(visit);
        return written;
    }
    // the array-parameter rule -- the type an array-annotated parameter prints with, or undefined when the whole-program census (csharpListParamCensus) has not admitted it
    csharpArrayListParamType(node): string | undefined {
        if (node === undefined || node.kind !== SyntaxKind.Parameter || node.name === undefined || node.dotDotDotToken !== undefined) { return undefined; }
        const method: any = findAncestor(node, (n) => isMethodDeclaration(n));
        if (method === undefined || method.name === undefined || method.parameters === undefined) { return undefined; }
        // cheap pre-filter: an `X[]` / `X[] | undefined` / `Strings` annotation, or a loosely typed override
        const loose = (node.type === undefined) || (node.type.kind === SyntaxKind.AnyKeyword);
        if (!csharpSyntacticArrayType(node.type) && !(loose && method.parent?.heritageClauses !== undefined)) { return undefined; }
        const index = method.parameters.indexOf(node);
        if (index < 0) { return undefined; }
        const census = this.csharpListParamCensus();
        const key = method.name.getText().trim() + ':' + index;
        const admitted = (census.get(key) === true) || (census.get(key + this.csharpListParamLineage(method)) === true);
        if (admitted === true && csharpListParamBaseKeys.get(this.getProgram() as any)?.has(key)) { this.csharpBaseListParamDeclarations.add(node); }
        return (admitted === true) ? 'IList<object>' : undefined;
    }
    // a top-level function's `string[]` / `Strings` parameter holds a list box; the list interface types it unless the body rebinds the name
    csharpFunctionStringListParamType(node): string | undefined {
        const fn: any = node.parent;
        const stringArray = (node.type?.kind === SyntaxKind.ArrayType && node.type.elementType?.kind === SyntaxKind.StringKeyword)
            || (node.type?.kind === SyntaxKind.TypeReference && String(node.type.typeName?.text ?? '') === 'Strings');
        if (fn?.kind !== SyntaxKind.FunctionDeclaration || fn.body === undefined || !isIdentifier(node.name) || !stringArray) { return undefined; }
        let written = false;
        this.csharpWalkIdentifiers(fn.body, (identifier: any) => {
            const parent: any = identifier.parent;
            if (!written && this.csharpIsSameDeclaration(identifier, node) && isBinaryExpression(parent) && parent.left === identifier) written = CSHARP_ASSIGNMENT_OPERATOR_KINDS.indexOf(parent.operatorToken.kind) >= 0;
        });
        return written ? undefined : 'IList<object>';
    }
    // anyCell: the base tier boxes every array cell (`string[]`, `number[][]`) as the list's `object`
    csharpListSpellingOfType(type, unionArms = 1, anyCell = false, stringCell = false): string | undefined {
        if (type === undefined || unionArms !== 1) { return undefined; }
        const checker: any = this.getChecker();
        if (type.isUnionType && type.isUnionType()) {
            const arms = (type.getTypes() ?? []).filter((arm) => (arm.flags & (TypeFlags.Undefined | TypeFlags.Null)) === 0);
            return (arms.length === 1) ? this.csharpListSpellingOfType(arms[0], arms.length, anyCell, stringCell) : undefined;
        }
        if (type.flags & (TypeFlags.TypeParameter | TypeFlags.Any | TypeFlags.Unknown | TypeFlags.EnumLike) || !checker.isArrayType(type) && !checker.isTupleType(type)) return undefined;
        let element = (checker.getTypeArguments(type) || [])[0];
        if (element === undefined) { return undefined; }
        // a nullable cell (`Market` = `MarketInterface | undefined`) is the same box: null is a list element
        if (element.isUnionType && element.isUnionType()) {
            const arms = element.getTypes() ?? [];
            const cells = arms.filter((arm) => (arm.flags & (TypeFlags.Undefined | TypeFlags.Null)) === 0);
            if (cells.length === 1 && arms.length > 1) { element = cells[0]; }
        }
        if (element.flags & (TypeFlags.Any | TypeFlags.Unknown)) { return 'IList<object>'; }
        if (anyCell) { return 'IList<object>'; }
        if (checker.isArrayType(element) || checker.isTupleType(element)) { return undefined; }
        // a venue `string[]` / `Strings` parameter holds the same list box its callers pass
        if (stringCell && this.isStringType(element.flags)) { return 'IList<object>'; }
        if (this.isStringType(element.flags) || (element.flags & (TypeFlags.NumberLike | TypeFlags.BooleanLike))) { return undefined; }
        const declarations = element.getSymbol?.()?.declarations ? element.getSymbol().declarations.map((declaration) => declaration.resolve()) : [];
        if (declarations.some((declaration) => (declaration.kind === SyntaxKind.ClassDeclaration) || (declaration.kind === SyntaxKind.InterfaceDeclaration))) { return 'IList<object>'; }
        if (element.getCallSignatures && element.getCallSignatures().length > 0) { return undefined; }
        return (checker.getIndexTypeOfType(element, IndexKind.String) !== undefined) ? 'IList<object>' : undefined;
    }
    // The (method, position) pairs the program proves, built once: every declaration of the pair spells a JSON-cell array, and every call the program resolves for it passes one (or om...
    csharpListParamCensus(): Map<string, boolean> {
        const program: any = this.getProgram();
        if (program === undefined || typeof program.getSourceFileNames !== 'function') {
            return new Map<string, boolean>(); // no census: every key declines, no base keys
        }
        let census = csharpListParamCensuses.get(program);
        if (census !== undefined) { return census; }
        census = new Map<string, boolean>();
        const baseKeys = new Set<string>();
        const baseMethodNames = new Set<string>();
        csharpListParamBaseKeys.set(program, baseKeys);
        csharpListParamBaseMethodNames.set(program, baseMethodNames);
        const idx = csharpGetProgramIndex(program);
        const declarations = new Map<string, any[]>();
        const calls = idx.propCallsByName;
        for (const node of idx.methods) {
            if (node.name !== undefined && node.parameters !== undefined && node.parameters.length > 0 && node.body !== undefined) {
                const methodName = isIdentifier(node.name) ? node.name.text : node.name.getText().trim();
                const lineage = this.csharpListParamLineage(node);
                const params = node.parameters;
                for (let index = 0; index < params.length; index++) {
                    const parameter = params[index];
                    if (parameter.dotDotDotToken === undefined) {
                        const baseKey = methodName + ':' + index;
                        csharpMultiMapAdd(declarations, baseKey, parameter);
                        if (csharpListParamFileIsPrintedAlone(parameter)) { baseKeys.add(baseKey); baseMethodNames.add(methodName); }
                        if (lineage !== '') { csharpMultiMapAdd(declarations, baseKey + lineage, parameter); }
                    }
                }
            }
        }
        // one decision per key, memoized lazily on lookup
        const visiting = new Set<string>();
        const decide = (key: string): boolean => {
            const cached = Map.prototype.get.call(census, key);
            if (cached !== undefined) { return cached; }
            if (visiting.has(key)) { return false; }
            const rows = declarations.get(key);
            if (rows === undefined) { return false; }
            visiting.add(key);
            const lineageAt = key.indexOf('@');
            const globalKey = (lineageAt < 0) ? key : key.substring(0, lineageAt);
            const lineage = (lineageAt < 0) ? '' : key.substring(lineageAt);
            const separator = globalKey.lastIndexOf(':');
            const methodName = globalKey.substring(0, separator);
            const index = Number(globalKey.substring(separator + 1));
            let admitted = true;
            // a venue lineage decides alone only when every declaration of the name sits in a venue class
            if (lineage !== '' && (declarations.get(globalKey) ?? []).some((parameter) => !this.csharpListParamLineage(parameter).startsWith('@'))) {
                visiting.delete(key);
                const shared = decide(globalKey);
                Map.prototype.set.call(census, key, shared);
                return shared;
            }
            // a base-tier declaration fixes the spelling (declared type alone); overrides must follow it
            const baseTier = baseKeys.has(key);
            if (baseTier) {
                if (rows.some((parameter) => csharpListParamFileIsPrintedAlone(parameter) && csharpListParamInTradingTier(parameter))) { admitted = false; }
                if ((CSHARP_BASE_LIST_PARAM_DICT_OVERRIDES[methodName] ?? []).includes(index)) { admitted = false; }
            }
            for (const parameter of rows) {
                // an override of a base-tier member follows the base spelling whatever it annotates
                const followsBase = baseTier && !csharpListParamFileIsPrintedAlone(parameter) && this.csharpListParamBodyReadsAsList(parameter);
                // the signature printer only types an array annotation: the census must say the same
                if (baseTier && !followsBase && !csharpSyntacticArrayType(parameter.type)) { admitted = false; break; }
                if (!followsBase && this.csharpListSpellingOfType(this.getChecker().getTypeAtLocation(parameter), 1, baseTier, true) !== 'IList<object>') { admitted = false; break; }
                if (this.csharpNameIsRebound(parameter, findAncestor(parameter, (n) => isMethodDeclaration(n)))) {
                    admitted = false; // a body that rebinds the box would assign an object into an IList
                    break;
                }
            }
            // a string cell needs a caller that passes a list: the declaration alone keeps the box
            let stringCellsUnproved = admitted && !baseTier && rows.some((parameter) => this.csharpListSpellingOfType(this.getChecker().getTypeAtLocation(parameter), 1, baseTier) !== 'IList<object>');
            if (admitted && !baseTier) {
                for (const call of calls.get(methodName) ?? []) {
                    // a `this.` call from another venue lineage reaches another method
                    if (lineage !== '' && call.expression.expression?.kind === SyntaxKind.ThisKeyword && this.csharpListParamLineage(call) !== lineage) { continue; }
                    const args = call.arguments ?? [];
                    if (index >= args.length) {
                        continue; // an omitted argument prints the parameter's own default
                    }
                    const argNode: any = args[index];
                    if (argNode !== undefined && (argNode.kind === SyntaxKind.NullKeyword || argNode.kind === SyntaxKind.UndefinedKeyword || (isIdentifier(argNode) && argNode.text === 'undefined'))) {
                        continue; // explicit null/undefined prints `null`, assignable to IList<object>
                    }
                    if (this.csharpListParamArgumentPrintsList(args[index], decide)) {
                        stringCellsUnproved = false;
                        continue; // the argument's own C# declaration already holds a list
                    }
                    admitted = false; // an `object` argument would need a conversion at the call site
                    break;
                }
            }
            if (stringCellsUnproved) { admitted = false; }
            visiting.delete(key);
            Map.prototype.set.call(census, key, admitted);
            return admitted;
        };
        census.get = (key: string) => { const hit = Map.prototype.get.call(census, key); if (hit !== undefined) { return hit; } return declarations.has(key) ? decide(key) : undefined; };
        csharpListParamCensuses.set(program, census);
        return census;
    }
    // '@<file>#<class>' of the topmost venue class above a node (a pro class joins its REST class): C# overrides bind only inside that class chain. '' outside a venue class
    csharpListParamLineage(node): string {
        const firstOwner: any = isClassDeclaration(node) ? node : (isClassDeclaration(node?.parent) ? node.parent : findAncestor(node, (n) => isClassDeclaration(n)));
        if (firstOwner === undefined) { return ''; }
        const cached = this.csharpClassLineages.get(firstOwner);
        if (cached !== undefined) { return cached; }
        let owner: any = firstOwner;
        let lineage = '';
        for (let depth = 0; owner !== undefined && depth < 8; depth++) {
            const fileName = String(owner.getSourceFile?.()?.fileName ?? '').replace(/\\/g, '/');
            if (fileName.includes('ts/src/base/') || fileName.includes('ts/src/abstract/') || !fileName.includes('ts/src/') || owner.name === undefined) { break; }
            lineage = '@' + fileName.replace(/^.*ts\/src\//, '') + '#' + owner.name.text;
            let superClass = this.csharpSuperClasses.get(owner);
            if (superClass === undefined) {
                const parent = getAllSuperTypeNodes(owner)[0];
                superClass = (parent === undefined) ? null : (this.getChecker().getTypeAtLocation(parent)?.getSymbol()?.valueDeclaration?.resolve() ?? null);
                this.csharpSuperClasses.set(owner, superClass);
            }
            owner = superClass ?? undefined;
        }
        this.csharpClassLineages.set(firstOwner, lineage);
        return lineage;
    }
    // whether every read of a parameter in its method body is a list read (`.length`, a non-string index, an argument): a string-keyed read means the value is a dictionary at run time
    csharpListParamBodyReadsAsList(parameter): boolean {
        const name = (parameter.name === undefined || parameter.name.getText === undefined) ? '' : parameter.name.getText().trim();
        const method: any = findAncestor(parameter, (n) => isMethodDeclaration(n));
        if (name === '' || method === undefined || method.body === undefined) { return name !== ''; }
        let list = true;
        const walk = (node: any) => {
            if (!list) { return; }
            if (isElementAccessExpression(node) && isIdentifier(node.expression) && node.expression.text === name) {
                const argumentType = this.getChecker().getTypeAtLocation(node.argumentExpression);
                if (isStringLiteral(node.argumentExpression) || (argumentType !== undefined && this.isStringType(argumentType.flags))) { list = false; return; }
            }
            if (isPropertyAccessExpression(node) && isIdentifier(node.expression) && node.expression.text === name && node.name.text !== 'length') { list = false; return; }
            // `this.safeList (param, 'key')`: a string key into the parameter is a dictionary read
            if (isCallExpression(node) && node.arguments.length >= 2 && isIdentifier(node.arguments[0]) && node.arguments[0].text === name && isStringLiteral(node.arguments[1])) { list = false; return; }
            node.forEachChild(walk);
        };
        method.body.forEachChild(walk);
        return list;
    }
    csharpArgumentMayBeList(type): boolean {
        if (type === undefined) { return false; }
        if (type.isUnionType && type.isUnionType()) {
            const arms = (type.getTypes() ?? []).filter((arm) => (arm.flags & (TypeFlags.Undefined | TypeFlags.Null)) === 0);
            return arms.length > 0 && arms.every((arm) => this.csharpArgumentMayBeList(arm));
        }
        const checker: any = this.getChecker();
        return ((type.flags & (TypeFlags.Any | TypeFlags.Unknown)) !== 0) || checker.isArrayType(type) || checker.isTupleType(type);
    }
    // a class deriving from Array (the ws caches)
    csharpClassExtendsArray(type, depth: number): boolean {
        if ((depth > 6) || (type === undefined) || (typeof type.isClassOrInterface !== 'function') || !type.isClassOrInterface()) { return false; }
        const checker: any = this.getChecker();
        return (type.getBaseTypes() ?? []).some((base) => checker.isArrayType(base) || this.csharpClassExtendsArray(base, depth + 1));
    }
    // A call of a base-tier method whose array parameter this rule typed from its declared type: an argument the printer does not hold as a list is converted at the call (toArray)
    printArgsForCallExpression(node, identation) {
        const printed = this.csharpListParamArgs(node, identation);
        if (node.kind === SyntaxKind.CallExpression && node.arguments?.length > 0 && printed.length > 0) {
            const bound = this.h30t01BoundListArg(node, this.csharpUnwrapAssertion(node.arguments[0]));
            if (bound !== undefined) { printed[0] = bound; }
        }
        return this.csharpCallSiteArgs(node, printed);
    }
    csharpListParamArgs(node, identation): string[] {
        const plain = () => Array.from((node.arguments ?? []) as any).map((a: any) => this.printNode(a, identation).trim());
        const callee: any = node.expression;
        if (node.kind !== SyntaxKind.CallExpression || !isPropertyAccessExpression(callee) || !isIdentifier(callee.name) || node.arguments.length === 0 || !csharpIsExchangeSourceFile(node.getSourceFile?.())) return plain();
        const census = this.csharpListParamCensus();
        const prog = this.getProgram() as any;
        const baseMethodNames = csharpListParamBaseMethodNames.get(prog);
        const name = callee.name.text;
        if (baseMethodNames === undefined || !baseMethodNames.has(name)) { return plain(); }
        const baseKeys = csharpListParamBaseKeys.get(prog);
        const decide = (key: string) => census.get(key) === true || census.get(key.split('@')[0]) === true;
        return Array.from(node.arguments as any).map((argument: any, index: number) => {
            const printed = this.printNode(argument, identation).trim();
            const key = name + ':' + index;
            if (!baseKeys.has(key) || census.get(key) !== true || printed === 'null') { return printed; }
            let inner: any = argument;
            while (isParenthesizedExpression(inner)) { inner = inner.expression; }
            const proven = this.csharpExpressionTypeOf(inner);
            if ((proven === 'List<object>') || (proven === 'IList<object>')) { return printed; }
            if (this.csharpH143C04ToArray(inner) !== undefined) { return printed; }
            if (this.csharpCacheMapSafeValue(inner) !== undefined) { return printed; } // a ws cache is a List<object>
            // a base field the runtime declares `List<object>` (`this.symbols`) already is the list
            if (isPropertyAccessExpression(inner) && inner.expression.kind === SyntaxKind.ThisKeyword && CSHARP_NATIVE_FIELDS[String(inner.name.text)] === 'List<object>') { return printed; }
            const assertedList = this.csharpAnyAssertedListLocal(inner, identation);
            if (assertedList !== undefined) { return assertedList; }
            if (!isAsExpression(inner) && this.csharpListParamArgumentPrintsList(inner, decide)) { return printed; }
            // only an `any` or array argument can be a list at run time; a scalar or dictionary stays as printed. A ws cache local the printer leaves `object` (awaited venue wrapper) converts...
            const argType = this.getChecker().getTypeAtLocation(inner);
            const objectCacheLocal = isIdentifier(inner) && (proven === undefined) && isVariableDeclaration(this.csharpReceiverBinding(inner) as any) && this.csharpClassExtendsArray(argType, 0);
            if (!objectCacheLocal && !this.csharpArgumentMayBeList(argType)) { return printed; }
            const h30t01 = this.h30t01BoundListArg(node, inner); if (h30t01 !== undefined) return h30t01;
            const nativeCollection = this.csharpTypedCollectionToListArg(inner, printed);
            if (nativeCollection !== undefined) { return nativeCollection.text; }
            // toArray keeps a List<object> as is and re-boxes a typed list (a hard cast would throw)
            return `this.toArray(${printed})`;
        });
    }
    // ==== call-site argument conversions (config.csharp.callSiteArgTypes) ====
    // which receivers convert their arguments in this source file: `this.` / `base.` in exchange sources, `exchange.` in the exchange tests (REST tests route awaited calls through the...
    csharpCallSiteReceiverTier(node): 'source' | 'restTest' | 'wsTest' | undefined {
        const fileName = String(node.getSourceFile?.()?.fileName ?? '').replace(/\\/g, '/');
        if (fileName.includes('ts/src/pro/test/Exchange/')) { return 'wsTest'; }
        if (fileName.includes('ts/src/test/Exchange/')) { return 'restTest'; }
        if (!fileName.includes('ts/src/') || /\/test\//.test(fileName) || fileName.includes('examples/')) { return undefined; }
        return 'source';
    }
    // the configured position types of a converting call, or undefined
    csharpCallSiteRow(node): Record<number, string> | undefined {
        const callee: any = node?.expression;
        if ((callee === undefined) || !isPropertyAccessExpression(callee) || !isIdentifier(callee.name)) { return undefined; }
        const name = callee.name.text;
        if (!Object.prototype.hasOwnProperty.call(this.csharpCallSiteArgTypes, name)) { return undefined; }
        const tier = this.csharpCallSiteReceiverTier(node);
        const receiver = callee.expression;
        if (tier === 'source') { return ((receiver.kind === SyntaxKind.ThisKeyword) || (receiver.kind === SyntaxKind.SuperKeyword)) ? this.csharpCallSiteArgTypes[name] : undefined; }
        if ((tier === undefined) || !isIdentifier(receiver) || (receiver.text !== 'exchange') || (tier === 'restTest') && (node.parent?.kind === SyntaxKind.AwaitExpression)) return undefined;
        return this.csharpCallSiteArgTypes[name];
    }
    // the printed argument list with each configured position converted; a converted argument is joined to the previous one by a bare `,` (the conversion replaces the leading space)
    csharpCallSiteArgs(node, printed: string[]): string {
        const row = this.csharpCallSiteRow(node);
        if (row === undefined) { return printed.join(', '); }
        const tier = this.csharpCallSiteReceiverTier(node);
        let out = '';
        printed.forEach((text, index) => {
            const wanted = row[index];
            const converted = (wanted === undefined || text === '') ? undefined : this.csharpCallSiteArg(node.arguments[index], text, wanted, tier !== 'source');
            const separator = (index === 0) ? '' : ((converted !== undefined) && converted.tight ? ',' : ', ');
            out += separator + ((converted === undefined) ? text : converted.text);
        });
        return out;
    }
    // a cast binds tighter than `?:`: a conditional argument is parenthesized before it is cast
    csharpCastOperand(argument, text: string): string { return ((argument !== undefined) && (argument.kind === SyntaxKind.ConditionalExpression)) ? '(' + text + ')' : text; }
    csharpCallSiteArg(argument, text: string, wanted: string, test: boolean): { text: string, tight: boolean } | undefined {
        if (wanted === 'string') {
            if (text.startsWith('(string)') || text.startsWith('((string)') || text.startsWith('"')) { return undefined; }
            if (!test && this.csharpCallSiteTypedIdentifiers.has(text) && (this.csharpCallSiteDeclaredType(this.csharpCallSiteOperand(argument), text) === 'string')) { return undefined; }
            return { text: '((string)' + this.csharpCastOperand(argument, text) + ')', tight: true };
        }
        if (wanted === 'IList<object>') {
            return test ? undefined : this.csharpTypedCollectionToListArg(argument, text);
        }
        if (wanted === 'IReadOnlyList<object>') {
            return test ? undefined : this.h131c02TypedDictToReadOnlyListArg(argument, text);
        }
        if (wanted === 'IList<Int64>') {
            const listNode = this.csharpCallSiteOperand(argument);
            if (isArrayLiteralExpression(listNode) && listNode.elements.every((e) => isNumericLiteral(e) && /^\d+$/.test((e as any).text))) {
                const elements = listNode.elements.map((e) => this.printNode(e, 0).trim()).join(', ');
                return { text: `new List<Int64>() {${elements}}`, tight: false };
            }
            return undefined;
        }
        if (wanted.endsWith('Dictionary<string, object>')) {
            const typed = this.csharpTypedDictionaryArgument(argument, wanted);
            if (typed !== undefined) { return (typed === text) ? undefined : { text: typed, tight: false }; }
            if (text.startsWith('((' + wanted + ')') || text.startsWith('(' + wanted + ')') || text.startsWith('new Dictionary<string, object>') || (text === 'null')) { return undefined; }
            return { text: '((' + wanted + ')' + this.csharpCastOperand(argument, text) + ')', tight: true };
        }
        const helper = (wanted === 'Int64') ? 'ToInt64ArgRequired' : undefined;
        if (helper !== undefined && (text.startsWith(helper + '(') || text.startsWith('ccxt.BaseExchange.' + helper + '('))) { return undefined; }
        const identity = this.csharpCallSiteIdentityOperand(argument, wanted, text);
        if (identity === text) { return undefined; }
        if (identity !== '') { return { text: identity, tight: false }; }
        if ((text === 'null') && ((wanted === 'Int64?') || (wanted === 'double?'))) { return undefined; }
        const literal = /^(-?)(\d+)(\.\d+)?$/.exec(text);
        if (literal !== null) {
            if ((wanted === 'double?') || (wanted === 'double')) { return { text: text + 'd', tight: false }; }
            if (literal[3] === undefined) { return { text: text + 'L', tight: false }; }
        }
        if (helper === undefined) { return undefined; }
        return { text: 'ccxt.BaseExchange.' + helper + '(' + text + ')', tight: true };
    }
    // a dictionary argument whose C# expression is already typed: a declared IDictionary base member, a chain of getter-only entry views (exceptions['ws']['exact'] -> this.exceptionsW...
    csharpTypedDictionaryArgument(argument, wanted = ''): string | undefined {
        const operand = this.csharpUnwrapAssertion(argument);
        const member = (node): string | undefined => {
            node = this.csharpUnwrapAssertion(node);
            if (isPropertyAccessExpression(node) && node.expression.kind === SyntaxKind.ThisKeyword && this.csharpMemberDeclaredIn(node, 'this')) {
                const name = node.name?.text as string;
                return /^I?Dictionary<string,\s*object>$/.test(this.csharpDeclaredMember(node, 'this', name)?.type ?? '') ? name : undefined;
            }
            if (isElementAccessExpression(node) && isStringLiteralLikeNode(node.argumentExpression)) {
                const owner = member(node.expression);
                const view = (owner === undefined) ? undefined : this.csharpDeclaredMember(node, 'this', owner)?.views?.[(node.argumentExpression as any).text];
                return (view === undefined || view.sections !== undefined) ? undefined : view.view;
            }
            // a const bound to `this.safeDict (<member>, 'k', {})` reads the member's 'k' view (null wherever the local holds {})
            const decl: any = isIdentifier(node) ? this.checkerOrUndefined()?.getSymbolAtLocation(node)?.valueDeclaration?.resolve() : undefined;
            const init: any = (decl !== undefined && isVariableDeclaration(decl) && ((decl.parent?.flags ?? 0) & NodeFlags.Const) !== 0) ? decl.initializer : undefined;
            // a const bound to a literal entry of such a member reads that entry's view
            if (init !== undefined && isElementAccessExpression(this.csharpUnwrapAssertion(init))) { return member(init); }
            if (init !== undefined && isCallExpression(init) && isPropertyAccessExpression(init.expression) && init.expression.expression.kind === SyntaxKind.ThisKeyword
                && init.expression.name.text === 'safeDict' && init.arguments.length === 3 && isStringLiteralLikeNode(init.arguments[1])
                && isObjectLiteralExpression(init.arguments[2]) && init.arguments[2].properties.length === 0) {
                const owner = member(init.arguments[0]);
                const view = (owner === undefined) ? undefined : this.csharpDeclaredMember(node, 'this', owner)?.views?.[(init.arguments[1] as any).text];
                return (view === undefined || view.sections !== undefined) ? undefined : view.view;
            }
            return undefined;
        };
        const name = member(operand);
        if (name !== undefined) { return `this.${name}`; }
        if (isIdentifier(operand) && /^I?Dictionary<string,\s*object>$/.test(this.csharpCallSiteDeclaredType(operand, operand.text) ?? '')) { return this.printNode(operand, 0); }
        // a parameter the build layer retyped to exactly the wanted interface is already that type
        if (isIdentifier(operand) && (wanted === 'IDictionary<string, object>') && (this.csharpParameterDeclaration(operand) !== undefined)
            && (this.csharpDeclaredLocalResolverType(operand) === wanted) && (this.printNode(operand, 0) === operand.text)) {
            return operand.text;
        }
        if (!isCallExpression(operand)) { return undefined; }
        // a synchronous method with a body whose declared return is `Dict` prints IDictionary<string, object>
        const callee: any = operand.expression;
        const declaration: any = isPropertyAccessExpression(callee) ? this.checkerOrUndefined()?.getSymbolAtLocation(callee.name)?.valueDeclaration?.resolve() : undefined;
        if (declaration !== undefined && isMethodDeclaration(declaration) && declaration.body !== undefined && (declaration.type as any)?.typeName?.text === 'Dict'
            && !(declaration.modifiers ?? []).some((m) => m.kind === SyntaxKind.AsyncKeyword)) {
            return this.printNode(operand, 0);
        }
        const kind = this.csharpExpressionTypeOf(operand);
        return (kind !== undefined && /^I?Dictionary<string,\s*object>$/.test(kind)) ? this.printNode(operand, 0) : undefined;
    }
    // the expression an argument prints as: `(x)` and `x as T` print the operand itself
    csharpCallSiteOperand(argument) { let operand: any = argument; while (isParenthesizedExpression(operand) || isAsExpression(operand)) { operand = operand.expression; } return operand; }
    // a numeric argument already declared in the target's box passes bare; `double? x` into `double` is `(x ?? 0d)`, a negated `double` passes as printed. '' = convert
    csharpCallSiteIdentityOperand(argument, wanted: string, text: string): string {
        if ((wanted !== 'Int64?') && (wanted !== 'Int64') && (wanted !== 'double?') && (wanted !== 'double')) { return ''; }
        const rawOperand = this.csharpCallSiteOperand(argument);
        if ((wanted === 'double?') && isBinaryExpression(rawOperand) && (rawOperand.operatorToken.kind === SyntaxKind.PercentToken) && /^[(].*%.*[)]$/.test(text) && !text.includes('mod(')) {
            return text; // native integral/double % widens implicitly to double?
        }
        const negated = (wanted === 'double') ? /^\(-([A-Za-z_]\w*)\)$/.exec(text) : null;
        const ident = (negated !== null) ? negated[1] : text;
        if (!/^[A-Za-z_]\w*$/.test(ident)) { return ''; }
        let operand: any = argument;
        while (isParenthesizedExpression(operand) || isAsExpression(operand) || (isPrefixUnaryExpression(operand) && (negated !== null))) {
            operand = isPrefixUnaryExpression(operand) ? operand.operand : operand.expression;
        }
        const declared = this.csharpCallSiteDeclaredType(operand, ident);
        if (negated !== null) { return (declared === 'double') ? text : ''; }
        if ((declared === wanted) || (wanted.endsWith('?') && (declared === wanted.slice(0, -1)))) { return text; }
        const intOperand = (declared === 'int') || ((declared === undefined) && (this.csharpExpressionTypeOf(operand) === 'int'));
        if (intOperand && ((wanted === 'Int64') || (wanted === 'Int64?'))) {
            return text; // an `int` widens implicitly to the same Int64 value
        }
        if ((wanted === 'Int64') && (declared === 'Int64?')) {
            if (this.csharpNeverNullInt64Read(operand)) { return text + '.GetValueOrDefault()'; }
            const nonNull = this.csharpIntegralNonNullText(argument, { kind: 'Int64?', node: operand }, text);
            if (nonNull !== undefined) { return nonNull; }
            return '(' + text + ' ?? 0L)';
        }
        return ((wanted === 'double') && (declared === 'double?')) ? '(' + text + ' ?? 0d)' : '';
    }
    // the C# type the printed declaration of an identifier argument names: a local's printed `<type> <name> =` statement, or the enclosing method's printed parameter; a read printed u...
    csharpCallSiteDeclaredType(argument, printedName: string): string | undefined {
        if (!isIdentifier(argument)) { return undefined; }
        if (argument.text !== printedName) { return 'object'; }
        const declaration: any = this.checkerOrUndefined()?.getSymbolAtLocation(argument)?.valueDeclaration?.resolve();
        if (declaration === undefined) { return undefined; }
        if (isVariableDeclaration(declaration)) { return this.csharpPrintedDeclarationTypes.get(declaration); }
        if (!isParameterDeclaration(declaration) || !isMethodDeclaration(declaration.parent)) { return undefined; }
        const method: any = declaration.parent;
        const index = method.parameters.indexOf(declaration);
        if (this.csharpCoreArgShadows(method).includes(declaration)) { return 'object'; }
        const configured = this.csharpCoreArgRow(method, this.csharpCoreArgTypes)?.[index] ?? this.csharpCoreArgRow(method, this.csharpSignatureArgTypes)?.[index];
        return configured ?? this.csharpParamTypes.get(declaration) ?? ((typeof this.csharpDeclaredLocalTypeResolver === 'function') ? this.csharpDeclaredLocalTypeResolver(declaration) : undefined);
    }
    // whether the binding is rebound (assignment or ++/--) in the scope's body; an unnamed binding counts as written
    csharpNameIsRebound(binding, scope: any): boolean {
        const name = (binding.name === undefined) ? '' : (isIdentifier(binding.name) ? binding.name.text : (binding.name.getText === undefined ? '' : binding.name.getText().trim()));
        if (name === '') { return true; }
        if (scope === undefined || scope.body === undefined) { return false; }
        let rebound = this.csharpReboundNamesCache.get(scope.body);
        if (rebound === undefined) {
            rebound = new Set<string>();
            const walk = (node: any) => {
                if (isBinaryExpression(node) && isIdentifier(node.left) && this.csharpIsAssignmentOperator(node.operatorToken.kind)) {
                    rebound.add(node.left.text);
                } else if ((isPrefixUnaryExpression(node) || isPostfixUnaryExpression(node)) && isIdentifier(node.operand)) { rebound.add(node.operand.text); }
                node.forEachChild(walk);
            };
            scope.body.forEachChild(walk);
            this.csharpReboundNamesCache.set(scope.body, rebound);
        }
        return rebound.has(name);
    }
    // whether the argument's own printed C# declaration holds a list: an array literal, an identifier whose declaration this printer types as a list (or a parameter this rule types fo...
    csharpListParamArgumentPrintsList(argument, decide?: (key: string) => boolean): boolean {
        let node: any = argument;
        while (node !== undefined && (isAsExpression(node) || isParenthesizedExpression(node))) { node = node.expression; }
        if (node === undefined || isArrayLiteralExpression(node)) return true;
        if (isIdentifier(node)) {
            const declaration: any = this.csharpReceiverBinding(node);
            if (declaration === undefined) { return false; }
            if (declaration.kind === SyntaxKind.Parameter) {
                // a parameter of the same rule: only the census decision of ITS OWN key prints a list -- the annotation alone admits a parameter a sibling proof kept boxed
                const method: any = findAncestor(declaration, (n) => isMethodDeclaration(n));
                if (decide === undefined || method === undefined || method.name === undefined || method.parameters === undefined) { return false; }
                const position = (method.parameters as any).indexOf(declaration);
                const own = method.name.getText().trim() + ':' + position;
                return (position < 0) ? false : (decide(own) || decide(own + this.csharpListParamLineage(method)));
            }
            if (!isVariableDeclaration(declaration)) { return false; }
            // the declaration must be the one the printer emits as a list: a single binding, never rebound, and a type this printer's own local table names -- the value oracle answers for loc...
            if (((declaration.parent as any)?.declarations?.length ?? 1) !== 1 || this.csharpNameIsRebound(declaration, findAncestor(declaration, (n) => isFunctionLike(n)))) return false;
            // the final declared type: an embedding build layer may retype the printed `object` local
            const type: string | undefined = this.csharpFinalDeclaredLocalType(declaration);
            return (type === 'List<object>') || (type === 'IList<object>');
        }
        const type: string | undefined = this.csharpTypeOfInitializer(node);
        return (type === 'List<object>') || (type === 'IList<object>');
    }
    // A parameter of a method that participates in an override relation prints the spelling its base member and every sibling override agree on (CSHARP_OVERRIDE_PARAM_TYPES): C# is in...
    printParameterType(node) {
        if (node === undefined || node.kind !== SyntaxKind.Parameter) { return super.printParameterType(node); }
        const listType = this.csharpArrayListParamType(node) ?? this.csharpFunctionStringListParamType(node);
        if (listType !== undefined) { return listType; }
        const cacheType = this.csharpWsCacheParamType(node);
        if (cacheType !== undefined) { return cacheType; }
        const subscriptionType = this.csharpOrderBookSubscriptionParamType(node);
        if (subscriptionType !== undefined) { return subscriptionType; }
        const method: any = findAncestor(node, (n) => isMethodDeclaration(n));
        const name = method === undefined || method.name === undefined ? undefined : method.name.getText().trim();
        const row = name === undefined ? undefined : CSHARP_OVERRIDE_PARAM_TYPES[name as string];
        const wanted = row === undefined ? undefined : row[method.parameters.indexOf(node)];
        if (wanted === undefined) {
            const numberParam = this.csharpVenueNumberParamCensus().get(node);
            if (numberParam !== undefined) { return numberParam; }
            const booleanParam = this.csharpBooleanParamType(node);
            return (booleanParam === undefined) ? super.printParameterType(node) : booleanParam;
        }
        if (this.csharpOverrideParamSpelling(node) !== wanted) { return super.printParameterType(node); }
        return wanted;
    }
    // `handleOrderBookSubscription (client: Client, message, subscription: Dict)` prints the declared dictionary: every dispatcher hands the subscription row that holds the method, or...
    csharpOrderBookSubscriptionParamType(node): string | undefined {
        const method: any = node.parent;
        if (!isMethodDeclaration(method) || !isIdentifier(method.name) || (method.name.text !== 'handleOrderBookSubscription')
            || (method.parameters.length !== 3) || (method.parameters[2] !== node) || (node.initializer !== undefined)
            || (node.questionToken !== undefined) || (node.type === undefined) || (node.type.getText().trim() !== 'Dict')
            || (this.csharpCheckerTypeName(method.parameters[0]) !== 'Client') || (this.getMethodOverride(method) !== undefined)
            || this.csharpNameIsRebound(node, method)) {
            return undefined;
        }
        return 'IDictionary<string, object>';
    }
    // a parameter annotated with a ws cache class prints that class: every caller passes the cache instance, so the body binds the class's own members (append, getLimit)
    csharpWsCacheParamType(node): string | undefined {
        const type = node.type;
        if ((type === undefined) || (type.kind !== SyntaxKind.TypeReference) || !isIdentifier((type as any).typeName)) { return undefined; }
        const name = (type as any).typeName.text;
        return CSHARP_WS_CACHE_CLASS_NAMES.indexOf(name) >= 0 ? 'ccxt.pro.' + name : undefined;
    }
    // checker spelling of a parameter the override table covers: a dictionary-shaped type (string index signature, never a class instance or a callable) or an array of any/dictionary ...
    csharpOverrideParamSpelling(node): string | undefined {
        const type = this.getChecker().getTypeAtLocation(node);
        if (type === undefined || !type.isUnionType()) { return this.csharpOverrideParamSpellingOfType(type, 1); }
        const arms = type.getTypes().filter((m) => !(m.flags & (TypeFlags.Undefined | TypeFlags.Null)));
        return this.csharpOverrideParamSpellingOfType(arms[0], arms.length);
    }
    csharpOverrideParamSpellingOfType(type, unionArms = 1): string | undefined {
        if (type === undefined || unionArms !== 1 || type.flags & (TypeFlags.TypeParameter | TypeFlags.Any | TypeFlags.Unknown | TypeFlags.EnumLike)) return undefined;
        const checker = this.getChecker();
        if (checker.isArrayType(type) || checker.isTupleType(type)) {
            const el = (checker.getTypeArguments(type) || [])[0];
            if (el === undefined) { return undefined; }
            if (el.flags & (TypeFlags.Any | TypeFlags.Unknown)) { return 'IList<object>'; }
            return this.csharpOverrideParamSpellingOfType(el) === 'IDictionary<string, object>' ? 'IList<object>' : undefined;
        }
        if (checker.getIndexTypeOfType(type, IndexKind.String) === undefined) { return undefined; }
        const declarations = type.getSymbol()?.declarations ? type.getSymbol().declarations.map((d) => d.resolve()) : [];
        if (declarations.some((d) => d.kind === SyntaxKind.ClassDeclaration)) {
            return undefined;   // a class instance is not a JSON dictionary
        }
        if (type.getCallSignatures && type.getCallSignatures().length > 0) {
            return undefined;   // a callable is not a JSON dictionary
        }
        return 'IDictionary<string, object>';
    }
    // A `boolean` parameter of a generated method prints `bool?` only when the whole-program call-site census proves every argument at that position is a C# bool (see the census below...
    csharpBooleanParamType(node) {
        if (node?.kind !== SyntaxKind.Parameter || this.checkerOrUndefined() === undefined) return undefined;
        const method: any = findAncestor(node, (n) => isMethodDeclaration(n));
        if (method === undefined) { return undefined; }
        const index = method.parameters.indexOf(node);
        if (index < 0) { return undefined; }
        const accepted = this.csharpBooleanParamCensus().get(method);
        return (accepted?.has(index) === true) ? this.BOOLEAN_KEYWORD + '?' : undefined;
    }
    csharpBooleanParamCensus(): Map<Node, Set<number>> {
        const program = this.getProgram();
        const cached = this.csharpBooleanParamProofs.get(program);
        if (cached !== undefined) { return cached; }
        // installed before the walk: a census that throws leaves the printer on the untyped emission instead of retrying for every parameter
        const accepted = new Map<Node, Set<number>>();
        this.csharpBooleanParamProofs.set(program, accepted);
        if (program === undefined || typeof (program as any).getSourceFileNames !== 'function') { return accepted; }
        const idx = csharpGetProgramIndex(program);
        const candidates = [];
        const byName = new Map<string, any[]>();
        for (const node of idx.methods) {
            if ((node.body === undefined) || (node.name?.kind !== SyntaxKind.Identifier) || !isClassDeclaration(node.parent) || node.parameters.length === 0) { continue; }
            let overrideChecked = false;
            for (let index = 0; index < node.parameters.length; index++) {
                const parameter = node.parameters[index];
                if ((parameter.dotDotDotToken !== undefined) || !this.csharpParamIsBooleanTyped(parameter)) { continue; }
                if (!overrideChecked) { overrideChecked = true; if (this.getMethodOverride(node) !== undefined) { break; } }
                const row = { method: node, key: this.csharpNodePositionKey(node), index, calls: [] };
                candidates.push(row);
                csharpMultiMapAdd(byName, node.name.text, row);
            }
        }
        if (candidates.length > 0) {
            for (const [ name, rows ] of byName) {
                for (const call of idx.callsByName.get(name) ?? []) {
                    const declaration: any = this.getChecker().getResolvedSignature(call)?.declaration?.resolve();
                    const key = this.csharpNodePositionKey(declaration);
                    if (key !== undefined) { for (const row of rows) { if (row.key === key) { row.calls.push({ arguments: call.arguments ?? [] }); } } }
                }
            }
            for (const call of idx.thisSpawnCalls) {
                const spawned = this.csharpSpawnedMethodCall(call);
                if (spawned !== undefined) { const spawnedRows = byName.get(spawned.name); for (const row of spawnedRows ?? []) { if (row.key === spawned.key) { row.calls.push({ arguments: spawned.arguments }); } } }
            }
            const blocked = new Set<Node>();
            for (const row of candidates) {
                for (const call of row.calls) {
                    const args = call.arguments;
                    const spread = args.some((a) => a.kind === SyntaxKind.SpreadElement);
                    if (spread || (args.length > row.method.parameters.length)) { blocked.add(row.method); }
                }
            }
            let changed = true;
            while (changed) {
                changed = false;
                for (const row of candidates) {
                    if (blocked.has(row.method) || (accepted.get(row.method)?.has(row.index) === true)) { continue; }
                    const proven = (row.calls.length > 0) && row.calls.every((call) => this.csharpBooleanArgumentProven(call, row.index, accepted));
                    if (!proven) { continue; }
                    if (accepted.get(row.method) === undefined) { accepted.set(row.method, new Set()); }
                    accepted.get(row.method).add(row.index);
                    changed = true;
                }
            }
        }
        return accepted;
    }
    // `this.spawn (this.method, a, b)`: the method name, its declaration's position key and the arguments it is invoked with (undefined for any other call)
    csharpSpawnedMethodCall(node): { name: string, key: string, arguments: any[] } | undefined {
        const callee = node.expression;
        if ((callee?.kind !== SyntaxKind.PropertyAccessExpression) || (callee.expression?.kind !== SyntaxKind.ThisKeyword) || (this.csharpNodeText(callee.name) !== 'spawn')) { return undefined; }
        const target = node.arguments?.[0];
        if ((target?.kind !== SyntaxKind.PropertyAccessExpression) || (target.expression?.kind !== SyntaxKind.ThisKeyword)) { return undefined; }
        const name = this.csharpNodeText(target.name);
        const declaration: any = (name === undefined) ? undefined : this.getChecker().getSymbolAtLocation(target.name)?.valueDeclaration?.resolve();
        const key = this.csharpNodePositionKey(declaration);
        return (key === undefined) ? undefined : { name: name as string, key, arguments: node.arguments.slice(1) };
    }
    // A required `number` / `int` parameter of a venue-private method (one declaration in its venue class chain, no base member) prints the numeric kind every `this.` caller of that c...
    csharpVenueNumberParamCensus(): Map<Node, string> {
        const program: any = this.getProgram();
        const cached = this.csharpVenueNumberParamProofs.get(program);
        if (cached !== undefined) { return cached; }
        const decided = new Map<Node, string>();
        this.csharpVenueNumberParamProofs.set(program, decided);
        if ((program === undefined) || (this.checkerOrUndefined() === undefined) || typeof program.getSourceFileNames !== 'function') { return decided; }
        const idx = csharpGetProgramIndex(program);
        const declarations = new Map<string, any[]>();
        const references = idx.propAccessesByName;
        for (const node of idx.methods) {
            if (isIdentifier(node.name)) { const lineage = this.csharpListParamLineage(node); csharpMultiMapAdd(declarations, node.name.text + (lineage.startsWith('@') ? lineage : ''), node); }
        }
        // methods a subclass overrides: their signature is bound by the override's own print
        const overridden = new Set<any>();
        for (const methods of declarations.values()) {
            for (const m of methods) { if (m.parent?.heritageClauses !== undefined) { const parent = this.getMethodOverride(m); if (parent !== undefined) { overridden.add(parent); } } }
        }
        this.csharpVenueOverriddenMethods = overridden;
        // pre-filter eligible venue methods and resolve their call sites once before the fixed-point loop
        const eligible: { method: any, calls: any[] }[] = [];
        for (const [ key, methods ] of declarations) {
            const at = key.indexOf('@');
            const name = (at < 0) ? key : key.substring(0, at);
            if ((at < 0) || (methods.length !== 1) || declarations.has(name) || (methods[0].body === undefined) || (methods[0].parameters.length === 0) || (this.getMethodOverride(methods[0]) !== undefined)) { continue; }
            const method = methods[0];
            const lineage = key.substring(at);
            const calls: any[] = [];
            let blocked = false;
            for (const reference of references.get(name) ?? []) {
                const fromThis = reference.expression?.kind === SyntaxKind.ThisKeyword;
                if (fromThis && (this.csharpListParamLineage(reference) !== lineage)) {
                    if ((this.getChecker().getSymbolAtLocation(reference.name)?.valueDeclaration as any)?.resolve?.() !== method) { continue; }
                    if (overridden.has(method)) { blocked = true; break; }
                }
                const call: any = reference.parent;
                if (!fromThis || !isCallExpression(call) || (call.expression !== reference)) { blocked = true; break; }
                calls.push(call);
            }
            const syncUncalled = (calls.length === 0) && !overridden.has(method) && !(method.modifiers ?? []).some((m) => m.kind === SyntaxKind.AsyncKeyword);
            if (!blocked && ((calls.length > 0) || syncUncalled)) { eligible.push({ method, calls }); }
        }
        // repeat until no new decision: a dict row argument may be a parameter decided later in the walk
        for (let before = -1, pass = 0; (before !== decided.size) && (pass < 4); pass++) {
            before = decided.size;
            for (const { method, calls } of eligible) {
                const params = method.parameters;
                for (let index = 0; index < params.length; index++) {
                    const parameter = params[index];
                    if (decided.has(parameter)) { continue; }
                    const kind = (calls.length === 0)
                        ? this.csharpVenueNumberParamKind(method, parameter, index, calls)
                        : (this.csharpVenueNumberParamKind(method, parameter, index, calls) ?? this.csharpVenueStringParamKind(method, parameter, index, calls)
                            ?? this.csharpVenueDictParamsKind(method, parameter, index, calls)
                            ?? this.csharpVenueDictRowParamKind(method, parameter, index, calls));
                    if (kind === 'string') {
                        this.csharpTypedLocals.set(parameter, kind); // body reads see the printed string
                    }
                    if (kind !== undefined) { decided.set(parameter, kind); }
                }
            }
        }
        return decided;
    }
    // the one numeric kind every call passes at `index` (int widens to Int64), or undefined
    csharpVenueNumberParamKind(method, parameter, index: number, calls: any[]): string | undefined {
        const declared = (parameter.type !== undefined) ? this.getChecker().getTypeFromTypeNode(parameter.type) : undefined;
        // `Num` / `Int` (number | undefined) and an `= undefined` default print the nullable kind
        const members = (declared === undefined) ? [] : (declared.isUnionType() ? declared.getTypes() : [ declared ]);
        // an `= undefined` default on sync methods, or async venue-private methods with nullable TS type (`Int`/`Num`) not in host signature tables
        const sync = !(method.modifiers ?? []).some((m) => m.kind === SyntaxKind.AsyncKeyword);
        const methodName = isIdentifier(method.name) ? method.name.text : '';
        const hasHostTable = (this.csharpNumericArgTypes[methodName] !== undefined) || (this.csharpCoreArgTypes[methodName] !== undefined) || (this.csharpSignatureArgTypes[methodName] !== undefined);
        const initializer = parameter.initializer;
        const undefinedDefault = (sync || ((members.length > 1) && !hasHostTable)) && (initializer !== undefined) && isIdentifier(initializer) && (initializer.text === 'undefined');
        // an integer literal default prints `Int64? <name>`; the `<name> ??= <n>;` prologue keeps the default
        const literalDefault = sync && (initializer !== undefined) && isNumericLiteral(initializer) && /^\d{1,9}$/.test(initializer.text);
        if ((parameter.dotDotDotToken !== undefined) || (parameter.questionToken !== undefined) || ((initializer !== undefined) && !undefinedDefault && !literalDefault) || (parameter.type === undefined) || !isIdentifier(parameter.name)) return undefined;
        const numbers = members.filter((m) => m.flags === TypeFlags.Number).length;
        if ((numbers !== 1) || members.some((m) => (m.flags !== TypeFlags.Number) && ((m.flags & (TypeFlags.Undefined | TypeFlags.Null)) === 0)) || this.csharpNameIsRebound(parameter, method)) { return undefined; }
        const nullable = undefinedDefault || literalDefault || (members.length > 1);
        if (nullable && this.csharpVenueOverriddenMethods.has(method)) { return undefined; }
        const proKinds = this.csharpProFileCallKinds(method, index);
        if (proKinds === undefined) { return undefined; }
        if (calls.length === 0) {
            if (nullable || (proKinds.length > 0) || hasHostTable || this.csharpVenueOverriddenMethods.has(method)) { return undefined; }
            const ordered = this.hasNodeWhere(method.body, (n: any) => isBinaryExpression(n)
                && [ SyntaxKind.LessThanToken, SyntaxKind.LessThanEqualsToken, SyntaxKind.GreaterThanToken, SyntaxKind.GreaterThanEqualsToken ].includes(n.operatorToken.kind)
                && ((isIdentifier(n.left) && (n.left.text === parameter.name.text)) || (isIdentifier(n.right) && (n.right.text === parameter.name.text))));
            if (!ordered) { return undefined; }
            return (parameter.type.getText().trim() === 'int') ? 'Int64' : 'double';
        }
        const kinds = new Set<string>(nullable ? [ 'nullable?', ...proKinds ] : proKinds);
        for (const call of calls) {
            const argument = call.arguments?.[index];
            if ((argument === undefined) && (undefinedDefault || literalDefault) && (call.arguments.length <= method.parameters.length)
                && !call.arguments.some((a) => a.kind === SyntaxKind.SpreadElement)) {
                continue; // omitted: the default null
            }
            const type = (argument === undefined) ? undefined : (this.csharpArithmeticOperandType(argument) ?? this.csharpTypedParameterArgument(argument) ?? this.csharpCoreTypedNumberArgument(argument, nullable)
                ?? this.csharpNonNullIntegerSumArgument(argument));
            const kind = this.csharpArithmeticOperandKind(type);
            if ((kind === undefined) || (call.arguments.length > method.parameters.length)) { return undefined; }
            kinds.add(((kind === 'double') ? 'double' : 'Int64') + (type.endsWith('?') ? '?' : ''));
        }
        if (nullable) { kinds.delete('nullable?'); if (kinds.size === 0) { return undefined; } kinds.add([ ...kinds ][0].replace('?', '') + '?'); }
        const all = [ ...kinds ];
        if (all.every((k) => k.startsWith('Int64'))) { return all.some((k) => k.endsWith('?')) ? 'Int64?' : 'Int64'; }
        if (all.every((k) => k.startsWith('double'))) { return all.some((k) => k.endsWith('?')) ? 'double?' : 'double'; }
        return undefined;
    }
    // the `params: Dict = {}` bag of a venue-private method (only defaulted parameters after it) prints `IDictionary<string, object>` when no subclass overrides it, the body never reb...
    csharpVenueDictParamsKind(method, parameter, index: number, calls: any[]): string | undefined {
        const initializer = parameter.initializer;
        const trailing = Array.from(method.parameters as any).slice(index + 1).every((p: any) => p.initializer !== undefined);
        if (!trailing || !isIdentifier(parameter.name) || (parameter.name.text !== 'params')
            || (parameter.dotDotDotToken !== undefined) || (initializer === undefined) || !isObjectLiteralExpression(initializer)
            || ((initializer as any).properties.length !== 0) || this.csharpVenueOverriddenMethods.has(method) || this.csharpIsDictParamsBag(parameter)
            || ((parameter.type !== undefined) && (parameter.type.getText().trim() !== 'Dict')) || this.csharpDictParamsRebound(method)) {
            return undefined;
        }
        const proKinds = this.csharpProFileCallKinds(method, index, true);
        if ((proKinds === undefined) || (proKinds.length !== 0)) { return undefined; }
        for (const call of calls) {
            const args: any[] = Array.from(call.arguments ?? []);
            if ((args.length > method.parameters.length) || args.some((a) => isSpreadElement(a)) || (args[index] !== undefined) && !this.csharpDictArgumentIsTyped(args[index])) return undefined;
        }
        return 'IDictionary<string, object>';
    }
    // a required `x: Dict` parameter of a venue-private method prints IDictionary when no subclass overrides it, the body never rebinds it or uses it as a conditional arm, and every `...
    csharpVenueDictRowParamKind(method, parameter, index: number, calls: any[]): string | undefined {
        if (!isIdentifier(parameter.name) || (parameter.initializer !== undefined) || (parameter.questionToken !== undefined)
            || (parameter.dotDotDotToken !== undefined) || (parameter.type === undefined) || (parameter.type.getText().trim() !== 'Dict')
            || this.csharpVenueOverriddenMethods.has(method) || this.csharpNameIsRebound(parameter, method)) {
            return undefined;
        }
        const name = parameter.name.text;
        let armed = false;
        const walk = (node: any) => {
            if (!armed && (node.kind === SyntaxKind.ConditionalExpression)) armed = [ node.whenTrue, node.whenFalse ].some((arm) => isIdentifier(this.csharpUnparenthesized(arm)) && (this.csharpUnparenthesized(arm).text === name));
            node.forEachChild(walk);
        };
        method.body?.forEachChild(walk);
        const proKinds = this.csharpProFileCallKinds(method, index, true);
        if (armed || (proKinds === undefined) || (proKinds.length !== 0)) { return undefined; }
        for (const call of calls) {
            const args: any[] = Array.from(call.arguments ?? []);
            if ((args.length > method.parameters.length) || args.some((a) => isSpreadElement(a)) || (args[index] === undefined) || !this.csharpDictArgumentIsTyped(args[index])) { return undefined; }
        }
        return 'IDictionary<string, object>';
    }
    // `params` written anywhere in the body, destructuring targets included
    csharpDictParamsRebound(method): boolean {
        if (method.body === undefined) { return false; }
        const cached = this.csharpDictParamsReboundCache.get(method.body);
        if (cached !== undefined) { return cached; }
        let written = false;
        const walk = (node: any) => {
            if (written) { return; }
            if (isIdentifier(node) && (node.text === 'params')) {
                let target: any = node;
                while ((target.parent !== undefined) && (isArrayLiteralExpression(target.parent) || isParenthesizedExpression(target.parent)
                    || isObjectLiteralExpression(target.parent) || (target.parent.kind === SyntaxKind.ShorthandPropertyAssignment)
                    || (target.parent.kind === SyntaxKind.PropertyAssignment) || isSpreadElement(target.parent))) {
                    target = target.parent;
                }
                const parent: any = target.parent;
                if ((parent !== undefined) && (((isBinaryExpression(parent) && (parent.left === target) && this.csharpIsAssignmentOperator(parent.operatorToken.kind)))
                    || isPostfixUnaryExpression(parent) || isPrefixUnaryExpression(parent) && (parent.operator !== SyntaxKind.ExclamationToken))) {
                    written = true;
                    return;
                }
            }
            node.forEachChild(walk);
        };
        method.body.forEachChild(walk);
        this.csharpDictParamsReboundCache.set(method.body, written);
        return written;
    }
    // an argument whose printed C# value is statically a dictionary: `{}` / an object literal, a `this.extend` style call the return table names, or a binding the printer or the host ...
    csharpDictArgumentIsTyped(argument): boolean {
        const value = this.csharpUnparenthesized(argument);
        if (isObjectLiteralExpression(value)) { return true; }
        const dict = (t) => (typeof t === 'string') && /^I?Dictionary<string, object>\??$/.test(t.trim());
        if (isCallExpression(value)) { return dict(this.csharpCallReturnType(value)) || this.csharpDictOmitCall(value); }
        if (!isIdentifier(value)) { return false; }
        const binding: any = this.csharpReceiverBinding(value);
        if ((binding !== undefined) && (binding.kind === SyntaxKind.Parameter) && this.csharpIsDictParamsBag(binding)) { return true; }
        if ((binding !== undefined) && (binding.kind === SyntaxKind.Parameter) && dict(this.csharpVenueNumberParamCensus().get(binding))) { return true; }
        if ((binding !== undefined) && (binding.kind === SyntaxKind.BindingElement) && dict(this.csharpDestructuredDictSlotType(binding))) { return true; }
        return dict(this.csharpResolvedReadType(value)) || ((binding !== undefined) && isVariableDeclaration(binding) && dict(this.csharpDeclaredLocalType(value)));
    }
    // `this.omit (<dictionary local>, '<key>')` binds the hand-written omit(IDictionary, string) overload, which returns a fresh Dictionary<string, object> on every path
    csharpDictOmitCall(call): boolean {
        const callee: any = call.expression;
        if (!isPropertyAccessExpression(callee) || (callee.expression.kind !== SyntaxKind.ThisKeyword) || !isIdentifier(callee.name) || (callee.name.text !== 'omit') || (call.arguments.length !== 2) || !isStringLiteral(call.arguments[1])) return false;
        const receiver = this.csharpUnparenthesized(call.arguments[0]);
        const binding: any = isIdentifier(receiver) ? this.csharpReceiverBinding(receiver) : undefined;
        const type = ((binding !== undefined) && isVariableDeclaration(binding)) ? (this.csharpResolvedReadType(receiver) ?? this.csharpDeclaredLocalType(receiver)) : undefined;
        return (typeof type === 'string') && /^I?Dictionary<string, object>$/.test(type.trim());
    }
    // The C# type the embedding build layer prints for a destructured slot (`const [ x, p ] = ...`), or undefined (the printer itself declares every slot `var`). Undefined by default.
    csharpDestructuredDictSlotType(element): string | undefined { return undefined; }
    // the venue's pro subclass (ts/src/pro/<file>) is transpiled in another batch, so its file is parsed here: a same-named declaration keeps `object` (C# overrides are invariant); ea...
    csharpProFileCallKinds(method, index: number, dict = false): string[] | undefined {
        const fileName = String(method.getSourceFile?.()?.fileName ?? '').replace(/\\/g, '/');
        const at = fileName.lastIndexOf('ts/src/');
        if ((at < 0) || fileName.substring(at + 7).includes('/')) { return []; }
        const pro = fileName.substring(0, at + 7) + 'pro/' + fileName.substring(at + 7);
        let stat: any;
        try { stat = fs.statSync(pro); } catch (e) { return []; }
        let entry = csharpProFileIndexCache.get(pro);
        if (entry === undefined || entry.mtimeMs !== stat.mtimeMs || entry.size !== stat.size) {
            const text = fs.readFileSync(pro, 'utf8');
            let file: any;
            try {
                const res = (CSharpTranspiler.csharpProParseApi ??= new (csharpTsSync as any).API({ cwd: process.cwd() })).createSourceFile(pro, text);
                file = res?.sourceFile ?? res;
                res?.dispose?.();
            } catch (e) { return undefined; }
            const overrides = new Set<string>();
            const mentions = new Map<string, number>();
            const calls = new Map<string, any[]>();
            const visit = (n: any) => {
                if (n === undefined) { return; }
                if (isIdentifier(n)) {
                    mentions.set(n.text, (mentions.get(n.text) ?? 0) + 1);
                } else if (isMethodDeclaration(n) && isIdentifier(n.name)) {
                    overrides.add(n.name.text);
                } else if (isCallExpression(n) && isPropertyAccessExpression(n.expression) && isIdentifier(n.expression.name)) { csharpMultiMapAdd(calls, n.expression.name.text, n); }
                n.forEachChild(visit);
            };
            visit(file);
            entry = { mtimeMs: stat.mtimeMs, size: stat.size, overrides, mentions, calls };
            csharpProFileIndexCache.set(pro, entry);
        }
        const name = method.name.text;
        const mentionCount = entry.mentions.get(name) ?? 0;
        if (mentionCount === 0) { return []; }
        if (entry.overrides.has(name)) { return undefined; }
        const nameCalls = entry.calls.get(name) ?? [];
        if (mentionCount !== nameCalls.length) { return undefined; }
        const kinds: string[] = [];
        for (const n of nameCalls) {
            const kind = (n.expression.expression.kind !== SyntaxKind.ThisKeyword) ? undefined : (dict ? this.csharpProDictArgumentKind(method, n, index) : this.csharpProCallArgumentKind(method, n, index));
            if (kind === undefined) { return undefined; }
            if (kind !== '') { kinds.push(kind); }
        }
        return kinds;
    }
    // `const x = this.<m> ()` once in the pro caller, where <m> resolves on the venue class to a method declared `: int`
    csharpProConstIntCallLocal(method, caller, argument): string | undefined {
        const found: any[] = [];
        const visit = (n) => { if (isVariableDeclaration(n) && isIdentifier(n.name) && (n.name.text === argument.text)) { found.push(n); } n.forEachChild(visit); };
        visit(caller.body);
        const declaration = found[0];
        const init = declaration?.initializer;
        if ((found.length !== 1) || ((declaration.parent?.flags & NodeFlags.Const) === 0) || (init === undefined) || !isCallExpression(init)
            || (init.arguments.length !== 0) || !isPropertyAccessExpression(init.expression) || (init.expression.expression.kind !== SyntaxKind.ThisKeyword)) {
            return undefined;
        }
        const owner: any = findAncestor(method, (n) => isClassDeclaration(n));
        const member: any = (owner === undefined) ? undefined : this.getChecker().getTypeAtLocation(owner)?.getProperty?.(init.expression.name.text);
        const target: any = member?.valueDeclaration?.resolve?.();
        if ((target !== undefined) && isPropertyDeclaration(target) && (CSHARP_THIS_RETURN_TYPES[init.expression.name.text] === 'Int64')
            && String(target.getSourceFile?.()?.fileName ?? '').replace(/\\/g, '/').endsWith('/base/Exchange.ts')) {
            return 'Int64'; // a base field bound to a time function the hand-written C# base declares Int64
        }
        return ((target !== undefined) && isMethodDeclaration(target) && (target.type?.getText?.()?.trim() === 'int')) ? 'Int64' : undefined;
    }
    // a pro `this.` call of a venue dict bag (no checker on the pro parse): '' when it passes nothing, an object literal, a `this.extend` / `this.deepExtend` call, or the caller's own...
    csharpProDictArgumentKind(method, call, index: number): string | undefined {
        const args: any[] = Array.from(call.arguments ?? []);
        if ((args.length > method.parameters.length) || args.some((a) => isSpreadElement(a))) { return undefined; }
        const argument = (args[index] === undefined) ? undefined : this.csharpUnparenthesized(args[index]);
        if ((argument === undefined) || isObjectLiteralExpression(argument)) { return ''; }
        if (isCallExpression(argument) && isPropertyAccessExpression(argument.expression) && (argument.expression.expression.kind === SyntaxKind.ThisKeyword)
            && isIdentifier(argument.expression.name) && [ 'extend', 'deepExtend' ].includes(argument.expression.name.text)) {
            return '';
        }
        const caller: any = findAncestor(call, (n) => isMethodDeclaration(n));
        if (!isIdentifier(argument) || (argument.text !== 'params') || (caller === undefined) || (caller.body === undefined)) { return undefined; }
        const bag: any = caller.parameters[caller.parameters.length - 1];
        return ((bag !== undefined) && this.csharpIsDictParamsBag(bag) && !this.csharpDictParamsRebound(caller)) ? '' : undefined;
    }
    csharpProCallArgumentKind(method, call, index: number): string | undefined {
        // '' for an omitted argument (the null default), else the C# type the argument prints
        const args: any[] = Array.from(call.arguments ?? []);
        if ((args.length > method.parameters.length) || args.some((a) => isSpreadElement(a))) { return undefined; }
        const argument = args[index];
        if (argument === undefined) { return (method.parameters[index]?.initializer !== undefined) ? '' : undefined; }
        const caller: any = findAncestor(call, (n) => isMethodDeclaration(n));
        if (!isIdentifier(argument) || (caller === undefined) || !isIdentifier(caller.name) || (caller.body === undefined)) { return undefined; }
        const position = Array.from(caller.parameters as any).findIndex((p: any) => isIdentifier(p.name) && (p.name.text === argument.text));
        const printed = (position < 0) ? this.csharpProConstIntCallLocal(method, caller, argument) : this.csharpCoreArgTypes[caller.name.text]?.[position];
        if ((printed !== 'double') && (printed !== 'double?') && (printed !== 'Int64')) { return undefined; }
        // a written parameter prints an `object <name>Var` shadow that the call would read
        let written = false;
        const scan = (n) => {
            if (written || (n === undefined)) { return; }
            const parent = n.parent;
            if (isIdentifier(n) && (n.text === argument.text) && parent !== undefined
                && ((isBinaryExpression(parent) && (parent.left === n) && this.csharpIsAssignmentOperator(parent.operatorToken.kind))
                    || isPostfixUnaryExpression(parent) || isPrefixUnaryExpression(parent))) {
                written = true;
                return;
            }
            n.forEachChild(scan);
        };
        scan(caller.body);
        return written ? undefined : printed;
    }
    // a parameter (or its negation) the core table prints numeric (`double`/`Int64`, or nullable when the target slot is nullable)
    csharpCoreTypedNumberArgument(argument, allowNullable = false): string | undefined {
        let value = this.csharpUnparenthesized(argument);
        const negated = isPrefixUnaryExpression(value) && (value.operator === SyntaxKind.MinusToken);
        if (negated) { value = this.csharpUnparenthesized(value.operand); }
        if (!isIdentifier(value) || (this.csharpReceiverBinding(value)?.kind !== SyntaxKind.Parameter)) { return undefined; }
        const printed = this.csharpCallSiteDeclaredType(value, value.text);
        if ((printed === 'double') || (printed === 'Int64')) { return printed; }
        return (allowNullable && !negated && ((printed === 'double?') || (printed === 'Int64?'))) ? printed : undefined;
    }
    // a bare parameter of the calling method whose printed signature the host layer types numeric (the narrowed core arguments, e.g. createOrder's `double amount` / `double? price`)
    csharpTypedParameterArgument(argument): string | undefined {
        const value = this.csharpUnparenthesized(argument);
        if (!isIdentifier(value) || (this.csharpReceiverBinding(value)?.kind !== SyntaxKind.Parameter)) { return undefined; }
        const type = this.csharpParameterOperandType(value);
        return (this.csharpArithmeticOperandKind(type) === undefined) ? undefined : type;
    }
    // a required `string` / `Str` parameter prints `string` when every call passes a proven non-null C# string; a nullable, boxed or omitted argument keeps `object` (a null left of ad...
    csharpVenueStringParamKind(method, parameter, index: number, calls: any[]): string | undefined {
        if ((parameter.dotDotDotToken !== undefined) || (parameter.questionToken !== undefined) || (parameter.initializer !== undefined)
            || (parameter.type === undefined) || !isIdentifier(parameter.name) || this.csharpNameIsRebound(parameter, method)) {
            return undefined;
        }
        const declared = this.getChecker().getTypeFromTypeNode(parameter.type);
        const members = (declared === undefined) ? [] : (declared.isUnionType() ? declared.getTypes() : [ declared ]);
        const strings = members.filter((m) => m.flags === TypeFlags.String).length;
        if ((strings !== 1) || members.some((m) => (m.flags !== TypeFlags.String) && ((m.flags & (TypeFlags.Undefined | TypeFlags.Null)) === 0))) { return undefined; }
        for (const call of calls) {
            const argument = call.arguments?.[index];
            if ((argument === undefined) || (call.arguments.length > method.parameters.length) || (argument.kind === SyntaxKind.SpreadElement)
                || ((this.csharpNonNullStringOperandType(argument) !== 'string') && !this.csharpResolvedStringArgument(argument)
                    && !this.csharpDeclaredStringFieldArgument(argument))) {
                return undefined;
            }
        }
        return 'string';
    }
    // `this.<field>` the hand-written base declares `string` (the C# value is already that type)
    csharpDeclaredStringFieldArgument(argument): boolean {
        const value = this.csharpUnparenthesized(argument);
        return isPropertyAccessExpression(value) && (value.expression?.kind === SyntaxKind.ThisKeyword) && isIdentifier(value.name) && (this.csharpDeclaredBaseFieldType(value.name.text) === 'string');
    }
    // a local the embedding build layer declares a non-null `string` (it retypes after printing)
    csharpResolvedStringArgument(argument): boolean {
        const value = this.csharpUnparenthesized(argument);
        return isIdentifier(value) && (this.csharpReceiverBinding(value)?.kind === SyntaxKind.VariableDeclaration) && (this.csharpResolvedReadType(value) === 'string');
    }
    // `boolean`, `boolean | undefined` / `| null` and the literal-boolean unions; a mixed union or `any` keeps the parameter `object`
    csharpParamIsBooleanTyped(parameter) {
        if (parameter.type === undefined) {
            // an un-annotated `flag = false` parameter is the boolean its literal default says
            const init = parameter.initializer;
            return (init?.kind === SyntaxKind.TrueKeyword) || (init?.kind === SyntaxKind.FalseKeyword);
        }
        const type = this.getChecker().getTypeFromTypeNode(parameter.type);
        if (type === undefined) { return false; }
        if (type.flags & TypeFlags.BooleanLike) { return true; }
        if (!type.isUnionType()) { return false; }
        let booleans = 0;
        for (const member of type.getTypes()) { if (member.flags & (TypeFlags.Undefined | TypeFlags.Null)) { continue; } if ((member.flags & TypeFlags.BooleanLike) === 0) { return false; } booleans += 1; }
        return booleans > 0;
    }
    // One call-site argument of a boolean parameter: a bool literal, `null` / `undefined`, a shape the printer already renders as a C# bool, or the caller's own proven `bool?` paramet...
    csharpBooleanArgumentProven(call, index, accepted) {
        let value = call.arguments[index];
        if (value === undefined) { return true; }
        value = this.csharpUnparenthesized(value);
        if (value.kind === SyntaxKind.TrueKeyword || value.kind === SyntaxKind.FalseKeyword || value.kind === SyntaxKind.NullKeyword) { return true; }
        if (value.kind === SyntaxKind.Identifier) {
            if (this.csharpNodeText(value) === 'undefined') {
                return true; // prints `null`, which a `bool?` accepts
            }
            const declaration: any = this.getChecker().getSymbolAtLocation(value)?.valueDeclaration?.resolve();
            if (declaration?.kind !== SyntaxKind.Parameter) {
                // a local: only a declaration printed `bool` / `bool?` converts (`var` boxes bool into object)
                const local = this.csharpDeclaredLocalType(value);
                return (local === 'bool') || (local === 'bool?');
            }
            const method: any = findAncestor(declaration, (n) => isMethodDeclaration(n));
            const parameterIndex = (method === undefined) ? -1 : method.parameters.indexOf(declaration);
            return (parameterIndex >= 0) && (accepted.get(method)?.has(parameterIndex) === true);
        }
        return this.csharpConditionPrintsBool(value);
    }
    printParameter(node, defaultValue = true) {
        const name = this.printNode(node.name, 0);
        const initializer = node.initializer;
        const handlerType = this.csharpHandlerMessageType(node);
        if (handlerType !== undefined) {
            // the printed declaration is final, so every read of the parameter is that dictionary and the member reads replace getValue/getArrayLength/inOp
            this.csharpTypedLocals.set(node, handlerType);
        }
        const listType = this.csharpArrayListParamType(node);
        if (listType !== undefined) {
            // the printed declaration is final, so the body's .length / element reads of this parameter are that list and print Count / the guarded indexer
            this.csharpTypedLocals.set(node, listType);
            this.csharpListParamDeclarations.add(node);
        }
        let type = handlerType !== undefined ? handlerType : this.printParameterType(node);
        type = type ? type : "";
        if (defaultValue && (type === 'object') && this.csharpIsDictParamsBag(node)) {
            this.csharpParamTypes.set(node, 'IDictionary<string, object>');
            return 'IDictionary<string, object> ' + name + this.SPACE_DEFAULT_PARAM + '=' + this.SPACE_DEFAULT_PARAM + 'null';
        }
        this.csharpParamTypes.set(node, type); // see csharpPrintedParamType
        if (defaultValue) {
            if (initializer) {
                const customDefaultValue = this.printCustomDefaultValueIfNeeded(initializer);
                const defaultValue = customDefaultValue ? customDefaultValue : this.printNode(initializer, 0);
                const baseList = this.csharpBaseListParamDeclarations.has(node);
                const printedType = (defaultValue === "null" && type !== "object" && !baseList && !type.endsWith('?')) ? (type + '?') : type;
                if (printedType !== type) { this.csharpParamTypes.set(node, printedType); }
                return printedType + " " + name + this.SPACE_DEFAULT_PARAM + "=" + this.SPACE_DEFAULT_PARAM + defaultValue;
            }
            return type + " " + name;
        }
        return name;
    }
    // the trailing `params = {}` of a method listed in csharpDictParamsMethods
    csharpIsDictParamsBag(node): boolean {
        const method: any = node.parent;
        if ((this.csharpDictParamsMethods.size === 0) || !isMethodDeclaration(method) || (method.parameters[method.parameters.length - 1] !== node) || !isIdentifier(node.name) || (node.name.text !== 'params') || (node.initializer === undefined)) return false;
        const camel = (method.name as any)?.text ?? '';
        const pascal = camel.charAt(0).toUpperCase() + camel.slice(1);
        return this.csharpDictParamsMethods.has(camel) || this.csharpDictParamsMethods.has(pascal);
    }
    // an override printed from its parent's parameter list (the first own parameter is untyped): a parent `params = {}` of a csharpDictParamsMethods method prints the same Dictionary ...
    printParameteCustomName(node, name, defaultValue = true) {
        if (defaultValue && this.csharpIsDictParamsBag(node) && (this.printParameterType(node) === 'object')) return 'IDictionary<string, object> ' + name + this.SPACE_DEFAULT_PARAM + '=' + this.SPACE_DEFAULT_PARAM + 'null';
        return super.printParameteCustomName(node, name, defaultValue);
    }
    // ==== hand-written runtime members, base fields and their views ====
    // a read of a hand-written BaseExchange dictionary member whose key may be absent: the key test plus the indexer print what the helper computes, so a missing key still reads null ...
    csharpMissingKeyFieldRead(expression, argumentExpression, isStringKey): string | undefined {
        const member = this.csharpMemberReceiver(expression);
        if (member === undefined || member.routed === true) { return undefined; }
        if (member.kind === 'list') {
            // a literal index into a declared list member: the helper's null and past-the-end branches
            const index = isNumericLiteral(argumentExpression) ? Number((argumentExpression as any).text) : NaN;
            if (!Number.isInteger(index) || (index < 0)) { return undefined; }
            return `(${member.text} != null && ${index} < ${member.text}.Count ? ${member.text}[${index}] : null)`;
        }
        if (!isStringKey) { return undefined; }
        const printedKey = this.printNode(argumentExpression, 0);
        const test = (member.nullTest === undefined) ? '' : `${member.nullTest} != null && `;
        return this.csharpGuardedRead(test, member.text, printedKey);
    }
    // The typed C# dictionary a `this.<member>` / `this.<member>[<literal>]` read of the hand-written BaseExchange is: a declared IDictionary member is itself, `object` members with a...
    csharpBaseDictionaryView(node): string | undefined {
        // `(this.urls['api'] as Dict)['ws']`: a parenthesis / type assertion prints as its operand
        while (isParenthesizedExpression(node) || isAsExpression(node)) { node = node.expression; }
        if (isPropertyAccessExpression(node) && node.expression.kind === SyntaxKind.ThisKeyword) {
            const name = node.name?.text as string;
            if (Object.prototype.hasOwnProperty.call(CSHARP_DICT_FIELD_VIEWS, name)) { return `this.${CSHARP_DICT_FIELD_VIEWS[name]}`; }
            return CSHARP_DECLARED_DICT_FIELDS.indexOf(name) >= 0 ? this.printNode(node, 0) : undefined;
        }
        if (isElementAccessExpression(node) && isStringLiteralLikeNode(node.argumentExpression)
            && isPropertyAccessExpression(node.expression) && node.expression.expression.kind === SyntaxKind.ThisKeyword) {
            const views = CSHARP_DICT_ENTRY_VIEWS[node.expression.name?.text as string];
            const key = (node.argumentExpression as any).text as string;
            return (views !== undefined && Object.prototype.hasOwnProperty.call(views, key)) ? `this.${views[key]}` : undefined;
        }
        return undefined;
    }
    // How a key identifier is spelled for a typed-view ContainsKey: 'string' when its emitted declaration is a C# string (the printer's tables, then the build layer's declared-local r...
    csharpBaseDictionaryViewKeyKind(key): 'string' | 'object' | undefined {
        if (!isIdentifier(key)) { return undefined; }
        const declared = this.csharpDeclaredKeyType(key) ?? this.csharpDeclaredLocalResolverType(key) ?? this.csharpParameterOperandType(key);
        if (declared === 'string' || declared === 'string?') { return 'string'; }
        if (declared !== 'object' || this.csharpReceiverBinding(key)?.kind !== SyntaxKind.Parameter) { return undefined; }
        // the `(string)` cast of an object parameter only compiles while the key can be a string box
        const flags = this.getChecker().getTypeAtLocation(key).flags;
        return (this.isStringType(flags) || (flags === TypeFlags.Any)) ? 'object' : undefined;
    }
    // `<view-able>[<key>]` with a literal or string-declared key: the helper's null-receiver, null-key and missing-key tests spelled with the typed view instead of getValue (a bare in...
    csharpBaseDictionaryViewRead(expression, argumentExpression): string | undefined {
        const view = this.csharpBaseDictionaryView(expression);
        if (view === undefined || !this.csharpIsPlainRead(argumentExpression.parent)) { return undefined; }
        const printedKey = this.printNode(argumentExpression, 0);
        if (isStringLiteralLikeNode(argumentExpression)) { return this.csharpGuardedRead(`${view} != null && `, view, printedKey); }
        const kind = this.csharpBaseDictionaryViewKeyKind(argumentExpression);
        if (kind === undefined) { return undefined; }
        // GetValue's dictionary branch casts an object key to string, so a non-string key throws there too
        const key = (kind === 'string') ? printedKey : `(string)${printedKey}`;
        return this.csharpGuardedRead(`${view} != null && ${printedKey} != null && `, view, key);
    }
    // `key in <view-able>` with a literal or string-declared key: InOp's dictionary branch on the typed view (a null receiver or key answers false, as the helper does)
    csharpBaseDictionaryViewIn(key, obj): string | undefined {
        const view = this.csharpBaseDictionaryView(obj);
        if (view === undefined) { return undefined; }
        const printedKey = this.printNode(key, 0);
        if (isStringLiteralLikeNode(key)) { return `(${view} != null && ${view}.ContainsKey(${printedKey}))`; }
        return (this.csharpBaseDictionaryViewKeyKind(key) === 'string') ? `(${view} != null && ${printedKey} != null && ${view}.ContainsKey(${printedKey}))` : undefined;
    }
    printWrappedUnknownThisProperty(node) {
        const type = this.getChecker().getResolvedSignature(node);
        if (type?.declaration === undefined) {
            let parsedArguments = node.arguments?.map((a) => this.printNode(a, 0)).join(", ");
            parsedArguments = parsedArguments ? parsedArguments : "";
            const propName = node.expression?.name.text;
            const nativeDelegateCall = this.csharpNativeDelegateCall(node, propName);
            if (nativeDelegateCall !== undefined) { return nativeDelegateCall; }
            const isAsyncDecl = node?.parent?.kind === SyntaxKind.AwaitExpression;
            const argsArray = `new object[] { ${parsedArguments} }`;
            const open = this.DYNAMIC_CALL_OPEN;
            let statement = `${open}this, "${propName}", ${argsArray})`;
            statement = isAsyncDecl ? `((Task<object>)${statement})` : statement;
            return statement;
        }
        return undefined;
    }
    // A `this.<name>(...)` call the checker cannot resolve on a function-valued property is a delegate in the hand-written C# base, which `ResolveMethod` never finds (the helper throw...
    csharpNativeDelegateCall(node, propName): string | undefined {
        const arity = CSHARP_NATIVE_THIS_DELEGATE_ARITY[propName as string];
        if (arity === undefined) { return undefined; }
        if (node?.parent?.kind === SyntaxKind.AwaitExpression) {
            return undefined; // the delegate returns object, not a Task
        }
        const args = node.arguments ?? [];
        if (args.length !== arity) { return undefined; }
        return `this.${propName as string}(${args.map((a) => this.printNode(a, 0)).join(", ")})`;
    }
    // 'object' for a `this.<field>` read of a hand-written field the table proves a reference box; undefined otherwise. Only printInlineEquality's null branch accepts 'object', so the...
    csharpReferenceFieldType(node): string | undefined {
        if (!isPropertyAccessExpression(node) || (node.expression?.kind !== SyntaxKind.ThisKeyword)) { return undefined; }
        const name = node.name?.text as string;
        if (CSHARP_REFERENCE_FIELDS_NATIVE.indexOf(name) < 0) { return undefined; }
        return this.csharpOperandIsValueTyped(node) ? undefined : 'object';
    }
    // the C# value kind of a `this.<field>` read of a hand-written numeric field (CSHARP_SCALAR_FIELD_KINDS), or undefined for every other read
    csharpScalarFieldKind(node): string | undefined {
        node = this.csharpUnparenthesized(node);
        if (!isPropertyAccessExpression(node) || (node.expression?.kind !== SyntaxKind.ThisKeyword)) { return undefined; }
        const named = CSHARP_SCALAR_FIELD_KINDS[node.name?.text as string];
        return (named === undefined) ? undefined : this.csharpValueEqualityKind(named);
    }
    // `isEqual (this.<number>, N)` -> `==` / `!=`: the field's C# declaration is a non-nullable number, so the operator is isEqual's integer/double branch and a literal it holds conve...
    csharpNativeScalarFieldEquality(left, right, leftText: string, rightText: string, isEquality: boolean): string | undefined {
        const leftKind = this.csharpScalarFieldKind(left);
        const rightKind = this.csharpScalarFieldKind(right);
        if ((leftKind === undefined) === (rightKind === undefined)) { return undefined; }
        const fieldKind = (leftKind === undefined) ? rightKind : leftKind;
        const literalKind = this.csharpIntegerLiteralKind((leftKind === undefined) ? left : right);
        if ((literalKind === undefined) || !this.csharpNumericKindHoldsLiteral(fieldKind, literalKind)) { return undefined; }
        return isEquality ? `(${leftText} == ${rightText})` : `(${leftText} != ${rightText})`;
    }
    csharpDeclaredDictMember(node): { getter?: string } | undefined {
        return undefined; // stub to override
    }
    // true when the printer printed this read as a typed member read (the build layer then drops the `(ValueType)` box cast it would add around a helper read)
    csharpIsDeclaredDictMemberRead(node): boolean { return this.csharpDeclaredDictMemberReads.has(node); }
    // the receiver of the member is a parameter of the enclosing function: its printed type is the hand-written class (ccxt's `object client` -> `WebSocketClient client`), whereas a l...
    csharpDeclaredDictMemberOfParameter(member): { getter?: string } | undefined {
        return (this.csharpReceiverBinding(member.expression)?.kind === SyntaxKind.Parameter) ? this.csharpDeclaredDictMember(member) : undefined;
    }
    csharpDeclaredDictMemberKey(key): string | undefined {
        if (isStringLiteralLikeNode(key)) { return this.printNode(key, 0); }
        if (!isIdentifier(key)) { return undefined; }
        const printedParam = this.csharpPrintedParamType(key); // a parameter whose printed signature is string
        if ((printedParam === 'string') || (printedParam === 'string?')) { return this.printNode(key, 0); }
        return this.csharpNativeStringKey(key) ?? this.csharpDeclaredStringKey(key);
    }
    csharpDeclaredDictMemberElementRead(node): string | undefined {
        if (node?.kind !== SyntaxKind.ElementAccessExpression || !isPropertyAccessExpression(node.expression)) { return undefined; }
        const isWrite = this.csharpIsElementWrite(node);
        const exception: any = this.printElementAccessExpressionExceptionIfAny(node);
        if (isWrite || exception || !this.ELEMENT_ACCESS_WRAPPER_OPEN || !this.ELEMENT_ACCESS_WRAPPER_CLOSE) { return undefined; }
        const member = this.csharpDeclaredDictMemberOfParameter(node.expression);
        const key = this.csharpDeclaredDictMemberKey(node.argumentExpression);
        if (member === undefined || key === undefined) { return undefined; }
        const receiver = this.printNode(node.expression, 0);
        this.csharpDeclaredDictMemberReads.add(node);
        const keyTest = isStringLiteralLikeNode(node.argumentExpression) ? '' : ` && ${key} != null`;
        return this.csharpGuardedRead(`${receiver} != null${keyTest} && `, receiver, key);
    }
    csharpDeclaredDictMemberCall(node): string | undefined {
        if (node?.kind !== SyntaxKind.CallExpression || node.arguments?.length !== 2) { return undefined; }
        const callee = node.expression;
        if (!isPropertyAccessExpression(callee) || callee.expression?.kind !== SyntaxKind.ThisKeyword || callee.name?.text !== 'safeValue') { return undefined; }
        const target = node.arguments[0];
        if (!isPropertyAccessExpression(target)) { return undefined; }
        const member = this.csharpDeclaredDictMemberOfParameter(target);
        const key = this.csharpDeclaredDictMemberKey(node.arguments[1]);
        if (member?.getter === undefined || key === undefined) { return undefined; }
        this.csharpDeclaredDictMemberReads.add(node);
        return `${this.printNode(target.expression, 0)}.${member.getter}(${key})`;
    }
    csharpDeclaredBaseFieldType(name: string): string | undefined { return Object.prototype.hasOwnProperty.call(this.csharpDeclaredBaseFields, name) ? this.csharpDeclaredBaseFields[name] : undefined; }
    // the member is declared a dictionary type in the hand-written base (so `(IDictionary<string, object>)this.<name>` is an identity cast)
    csharpBaseFieldDeclaredDictionary(name: string): boolean { const declared = this.csharpDeclaredBaseFieldType(name); return (declared !== undefined) && (declared.indexOf('Dictionary<') >= 0); }
    // `this.<member>` whose hand-written declaration is a dictionary type (any table: the declaration is the proof)
    csharpBaseFieldIsDeclaredDictionary(node): boolean {
        return isPropertyAccessExpression(node) && (node.expression?.kind === SyntaxKind.ThisKeyword) && this.csharpBaseFieldDeclaredDictionary(node.name?.text as string);
    }
    // `this.<field>` that the table above declares and no printer table names, or undefined
    csharpBaseFieldName(node): string | undefined {
        if (!isPropertyAccessExpression(node) || node.expression?.kind !== SyntaxKind.ThisKeyword) { return undefined; }
        const name = node.name?.text as string;
        if ((CSHARP_NATIVE_FIELDS[name] !== undefined) || (CSHARP_OBJECT_DICT_FIELDS.indexOf(name) >= 0) || (CSHARP_MISSING_KEY_FIELDS_NATIVE.indexOf(name) >= 0)) { return undefined; }
        return (this.csharpDeclaredBaseFieldType(name) !== undefined) ? name : undefined;
    }
    // every write of `this.<name>` in the node's source file stores a dictionary (or null), and there is one
    csharpBaseFieldWritesAreDictionaries(node, name: string): boolean {
        const source: any = node.getSourceFile?.();
        if (source === undefined) { return false; }
        let writes = 0;
        let ok = true;
        const isField = (n) => isPropertyAccessExpression(n) && n.expression?.kind === SyntaxKind.ThisKeyword && n.name?.text === name;
        const visit = (n) => {
            if (!ok) { return; }
            if (isBinaryExpression(n) && this.csharpIsAssignmentOperator(n.operatorToken.kind) && isField(n.left)) {
                writes++;
                const right = n.right;
                const nullish = this.csharpOperandIsNullLiteral(right);
                const type = this.getChecker().getTypeAtLocation(right);
                if ((n.operatorToken.kind !== SyntaxKind.EqualsToken) || !(nullish || isObjectLiteralExpression(right) || this.csharpIsDictionaryType(type) || this.csharpNullableDictionaryType(type))) { ok = false; }
            }
            n.forEachChild(visit);
        };
        source.forEachChild(visit);
        return ok && writes > 0;
    }
    // the receiver text of a declared base-field dictionary, or undefined
    csharpBaseFieldDictionary(node): { text: string, type: string, field: string, name: string } | undefined {
        const name = this.csharpBaseFieldName(node);
        if (name === undefined) { return undefined; }
        const declared = this.csharpDeclaredBaseFieldType(name) as string;
        const field = this.printNode(node, 0);
        if (declared.indexOf('Dictionary<') >= 0) { return { text: field, type: declared, field, name }; }
        if ((declared === 'object') && this.csharpBaseFieldWritesAreDictionaries(node, name)) {
            const cast = `((IDictionary<string,object>)${field})`;
            return { text: cast, type: 'IDictionary<string, object>', field: cast, name };
        }
        return undefined;
    }
    // the key of a declared base-field read: { text, cast } or undefined
    csharpBaseFieldKey(key, allowObject: boolean): { text: string, kind: 'literal' | 'string' | 'string?' | 'object' } | undefined {
        if (isStringLiteralLikeNode(key)) { return { text: this.printNode(key, 0), kind: 'literal' }; }
        if (!isIdentifier(key)) { return undefined; }
        const declared = this.csharpDeclaredKeyType(key) ?? this.csharpPrintedParamType(key) ?? this.csharpParameterOperandType(key);
        if ((declared === 'string') || (declared === 'string?')) { return { text: this.printNode(key, 0), kind: declared }; }
        if ((declared !== undefined) && (declared !== 'object')) { return undefined; }
        if (!allowObject) {
            return undefined; // a dictionary-declared member: only a key the printed declaration proves a string
        }
        // a parameter the body writes gets a shadow local the embedding build layer retypes after printing: a `(string)` cast here would hide the string-typed use from that retype, so the...
        const binding: any = this.csharpReceiverBinding(key);
        if ((binding?.kind === SyntaxKind.Parameter) && ((binding.initializer !== undefined) || this.csharpParameterWrittenAnywhere(key))) {
            return undefined; // a default value prints a `??=` prologue: the same shadow
        }
        const type = this.getChecker().getTypeAtLocation(key);
        const members = ((type.flags & TypeFlags.Union) !== 0) ? ((type as UnionType).getTypes() ?? []) : [ type ];
        const strings = members.filter((t) => this.isStringType(t.flags)).length;
        const nullish = members.filter((t) => (t.flags & (TypeFlags.Undefined | TypeFlags.Null)) !== 0).length;
        return ((strings > 0) && (strings + nullish === members.length)) ? { text: this.printNode(key, 0), kind: 'object' } : undefined;
    }
    // `this.<field>[key]` as a read: the helper's null-receiver, null-key and missing-key answers as tests
    csharpBaseFieldElementRead(node): string | undefined {
        if (node?.kind !== SyntaxKind.ElementAccessExpression || !isPropertyAccessExpression(node.expression)) { return undefined; }
        const isWrite = this.csharpIsElementWrite(node);
        if (isWrite || !this.ELEMENT_ACCESS_WRAPPER_OPEN || !this.ELEMENT_ACCESS_WRAPPER_CLOSE || this.printElementAccessExpressionExceptionIfAny(node)) { return undefined; }
        const receiver = this.csharpBaseFieldDictionary(node.expression);
        const key = (receiver === undefined) ? undefined : this.csharpBaseFieldKey(node.argumentExpression, !this.csharpBaseFieldDeclaredDictionary(receiver.name));
        if (receiver === undefined || key === undefined) { return undefined; }
        const keyText = (key.kind === 'object') ? `(string)${key.text}` : key.text;
        // a non-nullable string key is its own proof on a member declared a dictionary; a string? / object key (and any key through the object member's cast form) may hold null, where Con...
        const keyTest = ((key.kind === 'literal') || ((key.kind === 'string') && this.csharpBaseFieldDeclaredDictionary(receiver.name))) ? '' : ` && ${key.text} != null`;
        return this.csharpGuardedRead(`${receiver.field} != null${keyTest} && `, receiver.text, keyText);
    }
    // `key in this.<field>`: inOp's dictionary branch (a non-string key answers false)
    csharpBaseFieldInExpression(key, obj): string | undefined {
        const receiver = this.csharpBaseFieldDictionary(obj);
        const printedKey = (receiver === undefined) ? undefined : this.csharpBaseFieldKey(key, !this.csharpBaseFieldDeclaredDictionary(receiver.name));
        if (receiver === undefined || printedKey === undefined) { return undefined; }
        if ((printedKey.kind === 'literal') || ((printedKey.kind === 'string') && this.csharpBaseFieldDeclaredDictionary(receiver.name))) {
            return `(${receiver.field} != null && ${receiver.text}.ContainsKey(${printedKey.text}))`; // a non-nullable string is its own key proof
        }
        if (printedKey.kind === 'string?') {
            return undefined; // a nullable string key keeps the existing nullable-key guard
        }
        if (printedKey.kind === 'string') { return `(${receiver.field} != null && ${printedKey.text} != null && ${receiver.text}.ContainsKey(${printedKey.text}))`; }
        // inOp's dictionary branch answers false for a non-string key: a declaration pattern tests and binds it once (a bare `is string` on a key a later pass retypes `string` would be CS...
        const source: any = key.getSourceFile?.();
        const used = this.csharpBaseFieldKeyNames.get(source) ?? 0;
        this.csharpBaseFieldKeyNames.set(source, used + 1);
        const bound = `entryKey${used}`;
        return `(${receiver.field} != null && ${printedKey.text} is string ${bound} && ${receiver.text}.ContainsKey(${bound}))`;
    }
    // `isEqual (a % b, N)` -> `((a % b) == N)` when both operands are Int64 / Int64? locals: the helper takes the double remainder and converts it back, which is the integer remainder...
    csharpNativeModLiteralEquality(left, right, isEquality: boolean): string | undefined {
        const l = this.csharpUnparenthesized(left);
        const r = this.csharpUnparenthesized(right);
        const modIsLeft = isBinaryExpression(l) && (l.operatorToken.kind === SyntaxKind.PercentToken);
        const mod = modIsLeft ? l : r;
        const literal = modIsLeft ? r : l;
        if (!isBinaryExpression(mod) || (mod.operatorToken.kind !== SyntaxKind.PercentToken) || (this.csharpIntegerLiteralKind(literal) === undefined)) { return undefined; }
        const int64 = (n) => [ 'Int64', 'Int64?', 'long', 'long?' ].indexOf(this.csharpArithmeticOperandType(n) as string) >= 0;
        const operand = (n) => isIdentifier(n) && int64(n);
        const divisor = mod.right;
        if (!operand(mod.left) || !operand(divisor)) {
            return undefined; // a literal divisor keeps mod(): the build layer's own mod rules print that one
        }
        const arithmetic = `(${this.printNode(mod.left, 0)} % ${this.printNode(divisor, 0)})`;
        const literalText = this.printNode(literal, 0);
        return isEquality ? `(${arithmetic} == ${literalText})` : `(${arithmetic} != ${literalText})`;
    }
    // `this.<member>['k1'][key]` over a member whose hand-written class declares a typed view of `['k1']` (urls['api'] -> urlsApi): the key read goes through the view's own ContainsKe...
    csharpMemberViewRead(node): string | undefined {
        if (node?.kind !== SyntaxKind.ElementAccessExpression || !this.ELEMENT_ACCESS_WRAPPER_OPEN || !this.ELEMENT_ACCESS_WRAPPER_CLOSE) { return undefined; }
        const entry = this.csharpUnwrapAssertion(node.expression);
        if (entry?.kind !== SyntaxKind.ElementAccessExpression || !isStringLiteralLikeNode(entry.argumentExpression) || !isPropertyAccessExpression(entry.expression) || entry.expression.expression?.kind !== SyntaxKind.ThisKeyword) return undefined;
        const isWrite = this.csharpIsElementWrite(node);
        if (isWrite || this.printElementAccessExpressionExceptionIfAny(node)) { return undefined; }
        const root = entry.expression;
        if (!this.csharpMemberDeclaredIn(root, 'this')) { return undefined; }
        const view = this.csharpDeclaredMember(root, 'this', root.name?.text as string)?.views?.[(entry.argumentExpression as any).text]?.view;
        if (view === undefined || !/^IDictionary<string,\s*object>$/.test(this.csharpDeclaredMember(root, 'this', view)?.type ?? '')) { return undefined; }
        const target = `this.${view}`;
        const key = node.argumentExpression;
        if (isStringLiteralLikeNode(key)) { const printed = this.printNode(key, 0); return this.csharpGuardedRead(`${target} != null && `, target, printed); }
        if (!isIdentifier(key) || !this.csharpIsPlainRead(key)) { return undefined; }
        const kind = this.csharpMemberKeyKind(key);
        const printedKey = this.printNode(key, 0);
        if (kind !== 'string' && kind !== 'string?' && kind !== 'object' && kind !== 'param') { return undefined; }
        const keyText = (kind === 'object' || kind === 'param') ? `(string)${printedKey}` : printedKey;
        return this.csharpGuardedRead(`${target} != null && ${printedKey} != null && `, target, keyText);
    }
    // `const x = this.<member>['k']` (an `as` assertion allowed) where `this.<member>['k']` has a typed IDictionary view (csharpBaseDictionaryView: urls['api'] -> urlsApi): the local ...
    csharpMemberViewSeed(node): string | undefined {
        const entry = this.csharpUnwrapAssertion(node);
        let top = entry;
        while (top?.parent?.kind === SyntaxKind.ParenthesizedExpression || top?.parent?.kind === SyntaxKind.AsExpression) { top = top.parent; }
        const declaration = top?.parent;
        if (entry?.kind !== SyntaxKind.ElementAccessExpression || declaration === undefined || !isVariableDeclaration(declaration)
            || declaration.initializer?.pos !== top.pos || declaration.initializer?.end !== top.end
            || ((declaration.parent?.flags ?? 0) & NodeFlags.Const) === 0) {
            return undefined;
        }
        return this.csharpBaseDictionaryView(entry);
    }
    // `this.<member>['k1']['k2']['k3']` over a member whose hand-written class declares a typed view of `['k1']` entries that are themselves dictionaries (urls['api'] -> urlsApiSectio...
    csharpMemberSectionRead(expression, argumentExpression): string | undefined {
        const literalKey = isStringLiteralLikeNode(argumentExpression);
        if (!literalKey && !(isIdentifier(argumentExpression) && this.csharpIsPlainRead(argumentExpression.parent))) { return undefined; }
        const section = this.csharpUnwrapAssertion(expression);
        if (section?.kind !== SyntaxKind.ElementAccessExpression || !isStringLiteralLikeNode(section.argumentExpression)) { return undefined; }
        const entry = this.csharpUnwrapAssertion(section.expression);
        if (entry?.kind !== SyntaxKind.ElementAccessExpression || !isStringLiteralLikeNode(entry.argumentExpression) || !isPropertyAccessExpression(entry.expression) || entry.expression.expression?.kind !== SyntaxKind.ThisKeyword) return undefined;
        const root = entry.expression;
        if (!this.csharpMemberDeclaredIn(root, 'this')) { return undefined; }
        const view = this.csharpDeclaredMember(root, 'this', root.name?.text as string)?.views?.[(entry.argumentExpression as any).text];
        if (view?.sections === undefined) { return undefined; }
        const sections = `this.${view.sections}`;
        const first = this.printNode(section.argumentExpression, 0);
        const second = this.printNode(argumentExpression, 0);
        if (!literalKey) {
            // an identifier key: the helper's null-key test, and its `(string)` cast for an object key
            const slot = this.csharpDestructuredStringSlotType(argumentExpression);
            const kind = this.csharpMemberKeyKind(argumentExpression) ?? ((slot === 'string' || slot === 'string?') ? slot : undefined);
            if (kind !== 'string' && kind !== 'string?' && kind !== 'object' && kind !== 'param') { return undefined; }
            const key = (kind === 'object' || kind === 'param') ? `(string)${second}` : second;
            return `(${sections}.ContainsKey(${first}) && ${second} != null && ${sections}[${first}].ContainsKey(${key}) ? ${sections}[${first}][${key}] : null)`;
        }
        return `(${sections}.ContainsKey(${first}) && ${sections}[${first}].ContainsKey(${second}) ? ${sections}[${first}][${second}] : null)`;
    }
    // the refresh call a statement writing `this.<member>` (or an element of it) owes the typed views the hand-written class derives from the member
    csharpMemberRefreshStatement(node, identation): string | undefined {
        const expression = node?.expression;
        if (expression?.kind !== SyntaxKind.BinaryExpression || expression.operatorToken.kind !== SyntaxKind.EqualsToken) { return undefined; }
        const parentKind = node.parent?.kind;
        if (parentKind !== SyntaxKind.Block && parentKind !== SyntaxKind.CaseClause && parentKind !== SyntaxKind.DefaultClause) {
            return undefined; // a refresh line after an unbraced body would leave the write's own statement
        }
        // the member itself or one entry of it: a deeper write mutates a section the view already shares
        let target = expression.left;
        if (target?.kind === SyntaxKind.ElementAccessExpression) { target = target.expression; }
        if (!isPropertyAccessExpression(target) || target.expression?.kind !== SyntaxKind.ThisKeyword || !this.csharpMemberDeclaredIn(target, 'this')) { return undefined; }
        const refresh = this.csharpDeclaredMember(target, 'this', target.name?.text as string)?.refresh;
        return (refresh === undefined) ? undefined : this.getIden(identation) + `this.${refresh}();`;
    }
    printExpressionStatement(node, identation) {
        if (this.csharpPromiseAllSkippedStatements.has(node)) { return ''; }
        const pushLocal = this.csharpPromiseAllPushToTaskLocal.get(node);
        if (pushLocal !== undefined) {
            const indent = this.getIden(identation);
            const lhs = pushLocal.declare ? ('var ' + pushLocal.taskVar) : pushLocal.taskVar;
            const text = indent + lhs + ' = ' + this.printNode(pushLocal.callExpr, 0).trim() + this.LINE_TERMINATOR
                + '\n' + indent + pushLocal.listName + '.Add(' + pushLocal.taskVar + ')' + this.LINE_TERMINATOR;
            return this.printNodeCommentsIfAny(node, identation, text);
        }
        const printed = super.printExpressionStatement(node, identation);
        if (printed === '') { return printed; }
        const refresh = this.csharpMemberRefreshStatement(node, identation);
        return (refresh === undefined) ? printed : printed + '\n' + refresh;
    }
    // the receiver `this.<member>` / `<client>.<member>` of a hand-written runtime member whose DECLARED C# type (csharpDeclaredMemberType: Exchange.Options.cs, ws/Client.cs) is a str...
    csharpMemberReceiver(node): { text: string, type: string, kind: 'dict' | 'list', declared: boolean, routed?: boolean, nullTest?: string } | undefined {
        if (!isPropertyAccessExpression(node)) { return undefined; }
        const name = node.name?.text as string;
        let owner: 'this' | 'client' | undefined;
        if (node.expression?.kind === SyntaxKind.ThisKeyword) { owner = 'this'; } else if (isIdentifier(node.expression)) { owner = 'client'; }
        // the checker's own proof that the member IS the hand-written runtime's: its TS declaration lives in the base Exchange class (`this`) or the ws Client class (`client`)
        const declared = (owner === undefined || !this.csharpMemberIsOfOwner(node, owner)) ? undefined : this.csharpDeclaredMember(node, owner, name);
        if (declared === undefined) { return undefined; }
        const printed = this.printNode(node, 0);
        const type = declared.type.replace(/\s+/g, ' ');
        if (declared.routed === true) {
            // an owner-routed ws cache (the accessors hand the value to the ws owner): membership and size go through the interface the property declares; its element reads stay with the ws c...
            return /^IDictionary<string, (?:object|IDictionary<string, object>)>$/.test(type)
                ? { text: printed, type: 'IDictionary<string, object>', kind: 'dict', declared: false, routed: true, nullTest: printed }
                : undefined;
        }
        if (CSHARP_LIST_DECLARATION.test(type)) {
            // a settable list property may be assigned null: every read keeps the helper's null branch
            return { text: printed, type: type.replace(/^List/, 'List'), kind: 'list', declared: true, nullTest: printed };
        }
        if (type === CSHARP_CACHE_MAP_DECLARATION) { return { text: printed, type, kind: 'dict', declared: true, nullTest: printed }; }
        if (CSHARP_DICT_DECLARATION.test(type)) {
            const concurrent = /^(?:ccxt\.pro\.)?(?:OwnedTable<object>|ConcurrentDictionary<string, object>)$/.test(type);
            const canonical = concurrent ? 'ConcurrentDictionary<string, object>' : (type.startsWith('I') ? 'IDictionary<string, object>' : 'Dictionary<string, object>');
            // an interface-typed or initializer-less member may hold null; a concrete class-typed one is created with its declaration and keeps no null test
            const mayBeNull = type.startsWith('I') || (declared.initializer === undefined) || (declared.initializer === 'null');
            const identity = (type === 'Dictionary<string, object>') || (type === 'IDictionary<string, object>');
            return { text: printed, type: canonical, kind: 'dict', declared: identity, nullTest: mayBeNull ? printed : undefined };
        }
        if (type === 'object' && owner === 'this' && declared.dictView !== undefined) {
            // the declared dictionary view of the box (Exchange.Options.cs): its own members replace the helpers
            const view = `this.${declared.dictView}`;
            return { text: view, type: 'IDictionary<string, object>', kind: 'dict', declared: false, nullTest: view };
        }
        if (type === 'object' && owner === 'this' && this.csharpMemberWritesOnlyDictionaries(node, name)) {
            // an `object` box that only ever holds a dictionary: every write in this file stores a dictionary (literal or any-valued dictionary type) or null
            const cast = `((IDictionary<string,object>)${printed})`;
            return { text: cast, type: 'IDictionary<string, object>', kind: 'dict', declared: false, nullTest: cast };
        }
        return undefined;
    }
    // the declared C# type of a hand-written runtime member: the embedding layer's hook when installed, else the declaration read from the ccxt checkout the source file belongs to
    csharpDeclaredMember(node, owner: 'this' | 'client', name: string): CsharpDeclaredMember | undefined {
        if (typeof this.csharpDeclaredMemberType === 'function') { return this.csharpDeclaredMemberType(owner, name); }
        const root = csharpRuntimeRoot(node);
        return (root === undefined) ? undefined : csharpReadDeclaredMembers(root, owner).get(name);
    }
    // the return type the hand-written base declares for `this.<name>(...)` ('overloaded' when its overloads differ)
    csharpDeclaredMethodReturn(node, name: string): string | undefined {
        if (typeof this.csharpDeclaredMethodReturnType === 'function') { return this.csharpDeclaredMethodReturnType(name); }
        const root = csharpRuntimeRoot(node);
        const seen = (root === undefined) ? undefined : csharpReadDeclaredMethodReturns(root).get(name);
        return (seen === undefined) ? undefined : (seen.size === 1 ? [ ...seen ][0] : 'overloaded');
    }
    // the member's TS declaration is a property of the base class the hand-written C# class mirrors: `Exchange` / `BaseExchange` (owner `this`, cs/ccxt/base/Exchange.Options.cs) or th...
    csharpMemberDeclaredIn(node, owner: 'this' | 'client'): boolean {
        try {
            const declaration: any = this.getChecker().getSymbolAtLocation(node.name)?.valueDeclaration?.resolve();
            const parent: any = declaration?.parent;
            const names = (owner === 'this') ? [ 'Exchange', 'BaseExchange' ] : [ 'Client' ];
            return isClassLikeDeclaration(parent) && (names.indexOf(parent.name?.text) >= 0);
        } catch (e) { return false; }
    }
    // the receiver IS the hand-written class instance: the checker resolves the member to the mirrored base class, or (a `client` the TS source types `any`, as `this.safeValue (this.c...
    csharpMemberIsOfOwner(node, owner: 'this' | 'client'): boolean {
        if (this.csharpMemberDeclaredIn(node, owner)) { return true; }
        const receiver = node.expression;
        if (owner !== 'client' || !isIdentifier(receiver)) { return false; }
        const printed = this.csharpPrintedLocalTypeOf(receiver);
        return (this.csharpTypedLocalType(receiver) ?? this.csharpDeclaredLocalResolverType(receiver) ?? printed) === 'WebSocketClient';
    }
    // every write of `this.<name>` in the source file stores a dictionary literal, `undefined` or `null` (and there is at least one): the `object` box then always holds a dictionary o...
    csharpMemberWritesOnlyDictionaries(node, name: string): boolean {
        const file: any = node.getSourceFile?.();
        if (file === undefined) { return false; }
        const cached = this.csharpMemberWriteCache.get(file) ?? new Map<string, boolean>();
        this.csharpMemberWriteCache.set(file, cached);
        if (cached.has(name)) { return cached.get(name) as boolean; }
        let writes = 0;
        let dictionaryOnly = true;
        const visit = (n) => {
            if (!dictionaryOnly) { return; }
            if (n.kind === SyntaxKind.BinaryExpression && n.operatorToken.kind === SyntaxKind.EqualsToken
                && isPropertyAccessExpression(n.left) && n.left.expression?.kind === SyntaxKind.ThisKeyword && n.left.name?.text === name) {
                writes++;
                const right = n.right;
                const nullish = this.csharpOperandIsNullLiteral(right);
                if (!nullish && right.kind !== SyntaxKind.ObjectLiteralExpression && !this.csharpIsAnyValuedDictionaryType(this.getChecker().getTypeAtLocation(right))) { dictionaryOnly = false; }
            }
            n.forEachChild(visit);
        };
        file.forEachChild(visit);
        const result = dictionaryOnly && writes > 0;
        cached.set(name, result);
        return result;
    }
    // `this.<field>` reads of the hand-written BaseExchange bool fields: the field is declared `bool` there, so a checker-typed plain boolean read is a C# bool the condition can use bare
    csharpFieldPrintsBool(node): boolean {
        if (node.expression?.kind !== SyntaxKind.ThisKeyword) { return false; }
        return (CSHARP_NATIVE_BOOL_FIELDS.indexOf(node.name?.text as string) >= 0) && this.csharpIsCheckedBoolean(node);
    }
    // ==== slice -> Substring / GetRange ====
    printSliceCall(node, identation, name = undefined, parsedArg = undefined, parsedArg2 = undefined) {
        const nativeCall = this.csharpNativeSliceCall(node, name);
        if (nativeCall !== undefined) { return nativeCall; }
        if (parsedArg2 === undefined){ parsedArg2 = 'null'; }
        return `slice(${name}, ${parsedArg}, ${parsedArg2})`;
    }
    // `x.slice (a, b)` -> Substring / GetRange when x is a checker-proven string (or a printer-declared `List<object>`) and every bound is an integer literal: JS clamps bounds into [0...
    csharpNativeSliceCall(node, name) {
        const args = node?.arguments ?? [];
        if ((args.length < 1) || (args.length > 2)) { return undefined; }
        const startBound = this.csharpSliceBoundOperand(args[0], false);
        if (startBound === undefined) { return undefined; }
        const hasEnd = args.length === 2;
        const endBound = hasEnd ? this.csharpSliceBoundOperand(args[1], true) : { kind: 'open' };
        if (endBound === undefined) { return undefined; }
        const openEnd = (endBound.kind === 'open');
        const start = (startBound.kind === 'literal') ? startBound.value : undefined;
        const end = (endBound.kind === 'literal') ? endBound.value : undefined;
        // one clamped bound keeps the emitted line compact; two would repeat both reads as four clamped operands and push the line past the generated-code long-line limit
        if ((start === undefined) && (end === undefined) && !openEnd) { return undefined; }
        // x.slice (a, b) prints through this method for the CALL, so the receiver is `.expression.expression`
        const receiver = isPropertyAccessExpression(node?.expression) ? node.expression.expression : undefined;
        if (!this.csharpSliceReceiverIsSideEffectFree(receiver)) { return undefined; }
        const kind = this.csharpSliceReceiverKind(receiver);
        if (kind === undefined) { return undefined; }
        const isString = (kind === 'string');
        // `(id as string)` already prints `((string)id)`: a second cast would only add parens
        const cast = (isString && name.startsWith('((string)')) ? name : `((${isString ? 'string' : 'List<object>'})${name})`;
        const length = `${cast}.${isString ? 'Length' : 'Count'}`;
        const from = (start !== undefined) ? this.csharpSliceBoundExpression(start, length) : this.csharpSliceClampExpression(startBound, length);
        // the null guard reproduces the helper's null -> null result for a null receiver; the whole emission is parenthesised because a ternary binds looser than the `+` / `+` chain the p...
        const guard = `(${this.csharpNullComparison(name, true)} ? null : `;
        const method = isString ? 'Substring' : 'GetRange';
        if (!hasEnd || openEnd) {
            // the open end is the length itself: `Substring (from)` and `GetRange (from, length - from)`
            const open = isString ? `Substring(${from})` : `GetRange(${from}, ${from === '0' ? length : `${length} - ${from}`})`;
            return `${guard}${cast}.${open})`;
        }
        const to = (end !== undefined) ? this.csharpSliceBoundExpression(end, length) : this.csharpSliceClampExpression(endBound, length);
        // from <= to is proven only for two literals: 0 is never above a clamp, and two literals clamp monotonically once they keep their order (non-negative, or both counting from the en...
        const literals = (start !== undefined) && (end !== undefined);
        const ordered = literals && ((start === 0) || ((start >= 0) && (end >= 0) && (start <= end)) || ((start < 0) && (end < 0) && (start <= end)));
        let count = ordered ? `${to} - ${from}` : `Math.Max(${to} - ${from}, 0)`;
        if (literals && (from === to)) {
            count = '0'; // two bounds that clamp to the same index: an empty result
        } else if (from === '0') {
            count = to; // from 0: the clamped end IS the count
        }
        return `${guard}${cast}.${method}(${from}, ${count}))`;
    }
    // Integer value of a slice bound that is an integer literal (`18`, `-64`); anything else (expression, float, exponent, out of int range) keeps the helper — the bounds are clamped ...
    csharpSliceLiteralBound(node) {
        if (node === undefined) { return undefined; }
        if (isNumericLiteral(node)) {
            const text = String(node.text);
            if ((text.indexOf('.') !== -1) || (text.indexOf('e') !== -1) || (text.indexOf('E') !== -1)) { return undefined; }
            const value = Number(text);
            return value <= 2147483647 ? value : undefined;
        }
        if (isPrefixUnaryExpression(node) && (node.operator === SyntaxKind.MinusToken)) { const inner = this.csharpSliceLiteralBound(node.operand); return inner === undefined ? undefined : -inner; }
        return undefined;
    }
    // JS slice clamps a literal bound into [0, length]: a non-negative bound is min (bound, length), a negative one counts from the end (max (length - |bound|, 0)). `0` stays `0` beca...
    csharpSliceBoundExpression(value, length) { if (value === 0) { return '0'; } return value > 0 ? `Math.Min(${value}, ${length})` : `Math.Max(${length} - ${-value}, 0)`; }
    // The bound of a native slice, or undefined when the helper must stay: an integer literal, a read whose printed C# kind is `int` / `Int64`, and (end position only) an explicit nul...
    csharpSliceBoundOperand(node, isEnd = false) {
        const literal = this.csharpSliceLiteralBound(node);
        if (literal !== undefined) { return { kind: 'literal', value: literal }; }
        if (isEnd && this.csharpOperandIsNullLiteral(node)) { return { kind: 'open' }; }
        const arithmetic = this.csharpSliceArithmeticBound(node);
        if (arithmetic !== undefined) { return arithmetic; }
        if (!this.csharpSliceReceiverIsSideEffectFree(node)) { return undefined; }
        const kind = this.csharpExpressionTypeOf(node);
        if (CSHARP_SLICE_BOUND_KINDS.indexOf(kind) < 0) { return undefined; }
        return { kind: kind, text: this.printNode(node, 0).trim() };
    }
    // A bound written as `+` / `-` arithmetic (`n - 1`, `x.length - 3`, `i + 1`) whose operands are reads or integer literals and whose PRINTED form is native int / Int64 arithmetic (...
    csharpSliceArithmeticBound(node) {
        const inner = this.csharpUnparenthesized(node);
        if ((inner?.kind !== SyntaxKind.BinaryExpression) || ((inner.operatorToken?.kind !== SyntaxKind.PlusToken) && (inner.operatorToken?.kind !== SyntaxKind.MinusToken)) || !this.csharpSliceArithmeticOperandsArePure(inner)) return undefined;
        // the operands are printed natively here: the arithmetic helpers (subtract / add) the generic path prints are exactly what the bound must not repeat
        return this.csharpSliceNativeArithmeticText(inner);
    }
    // `(a - b)` / `(a + b)` over operands that are int / Int64 reads or integer literals: the printed operator of two integers never overflows into a helper and never turns into a dou...
    csharpSliceNativeArithmeticText(node): { kind: string, text: string } | undefined {
        node = this.csharpUnparenthesized(node);
        if (node?.kind === SyntaxKind.BinaryExpression) {
            const left = this.csharpSliceNativeArithmeticText(node.left);
            const right = this.csharpSliceNativeArithmeticText(node.right);
            if ((left === undefined) || (right === undefined)) { return undefined; }
            const op = (node.operatorToken.kind === SyntaxKind.PlusToken) ? '+' : '-';
            const kind = ((left.kind === 'int') && (right.kind === 'int')) ? 'int' : 'Int64';
            return { kind: kind, text: `(${left.text} ${op} ${right.text})` };
        }
        const literal = this.csharpSliceLiteralBound(node);
        if (literal !== undefined) { return { kind: 'int', text: literal < 0 ? `(${literal})` : String(literal) }; }
        const kind = this.csharpArithmeticOperandKind(this.csharpArithmeticOperandType(node));
        const raw = this.csharpArithmeticOperandType(node);
        if (((kind !== 'int') && (kind !== 'Int64')) || (raw?.endsWith('?') === true)) { return undefined; }
        return { kind: kind, text: this.printNode(node, 0).trim() };
    }
    csharpSliceArithmeticOperandsArePure(node): boolean {
        node = this.csharpUnparenthesized(node);
        if (node?.kind === SyntaxKind.BinaryExpression) {
            const op = node.operatorToken?.kind;
            return ((op === SyntaxKind.PlusToken) || (op === SyntaxKind.MinusToken)) && this.csharpSliceArithmeticOperandsArePure(node.left) && this.csharpSliceArithmeticOperandsArePure(node.right);
        }
        if (this.csharpSliceLiteralBound(node) !== undefined) { return true; }
        if (!this.csharpSliceReceiverIsSideEffectFree(node)) { return false; }
        const type = this.csharpArithmeticOperandType(node);
        return (type !== undefined) && (type.endsWith('?') === false);
    }
    // JS clamps a bound into [0, length] the same way for any integer value: a non-negative one is min (bound, length), a negative one counts from the end. The length is an `int`, so ...
    csharpSliceClampExpression(bound, length) {
        const wide = (bound.kind === 'Int64') || (bound.kind === 'Int64?');
        const value = csharpSliceBoundValue(bound);
        const total = wide ? `((Int64)${length})` : length;
        const ranged = `(${value} < 0 ? ${total} + (${value}) : ${value})`;
        const clamped = `Math.Max(Math.Min(${ranged}, ${total}), ${wide ? '0L' : '0'})`;
        return wide ? `((int)${clamped})` : clamped;
    }
    // The receiver of a native slice: a `List<object>` the printer / build layer declared (the only receiver with GetRange), or a CHECKER-proven string (`string` or a literal); `any`,...
    csharpSliceReceiverKind(expression) {
        // a declared `List<object>` (printer table or the embedding build layer's retype) is the only receiver carrying a native bounding accessor, GetRange
        const declared = (isIdentifier(expression) ? this.csharpTypedLocalType(expression) : undefined) ?? this.csharpExpressionTypeOf(expression);
        if (declared === 'List<object>') { return 'list'; }
        return this.csharpIndexOfReceiverIsCheckedString(expression) ? 'string' : undefined;
    }
    // True for receivers that read a value without calling anything: `x`, `x.y`, `this.x`, `(x as string)` and parenthesised forms of those. Guards the repeated receiver read — the cl...
    csharpSliceReceiverIsSideEffectFree(expression): boolean {
        if (expression === undefined) { return false; }
        if (isIdentifier(expression) || (expression.kind === SyntaxKind.ThisKeyword)) { return true; }
        if (isParenthesizedExpression(expression) || isAsExpression(expression) || isTypeAssertion(expression) || isPropertyAccessExpression(expression)) return this.csharpSliceReceiverIsSideEffectFree(expression.expression);
        return false;
    }
    // ==== string methods: indexOf / includes and the other receiver calls ====
    // `a + b` prints `add (a, b)`: when the chain's LEFT SPINE starts at a value whose emitted C# type is a NON-NULL string, every enclosing `+` is that same string whatever the remai...
    csharpPlusChainNonNullStringType(node, self = undefined): string | undefined {
        if (node?.kind !== SyntaxKind.BinaryExpression || (node.operatorToken?.kind !== SyntaxKind.PlusToken)) { return undefined; }
        return this.csharpNonNullStringOperandType(node.left, self);
    }
    // the emitted C# static type of a `+` operand proven a NON-NULL string: a literal, a call the printer rebinds to a string-returning member (`x.toUpperCase ()` -> `((string)x).ToUp...
    csharpNonNullStringOperandType(node, self = undefined, guardedConcat = false): string | undefined {
        const value = this.csharpUnparenthesized(node);
        // a local answered through its own declaration initializer can name another local: bound the recursion on the instance (each nested local starts its own operand proof)
        const depth = (this as any).csharpStringChainDepth ?? 0;
        if (value === undefined || depth > 6) { return undefined; }
        (this as any).csharpStringChainDepth = depth + 1;
        try { return this.csharpNonNullStringLeafType(value, self, guardedConcat); } finally { (this as any).csharpStringChainDepth = depth; }
    }
    csharpNonNullStringLeafType(value, self = undefined, guardedConcat = false): string | undefined {
        switch (value.kind) {
        case SyntaxKind.StringLiteral:
        case SyntaxKind.NoSubstitutionTemplateLiteral: return 'string';
        case SyntaxKind.BinaryExpression: return this.csharpPlusChainNonNullStringType(value, self);
        case SyntaxKind.CallExpression: { const type = this.csharpCallReturnType(value); return (type === 'string') ? 'string' : undefined; }
        case SyntaxKind.Identifier: {
            const declaration = this.csharpReceiverBinding(value);
            if ((self !== undefined) && (declaration === self)) {
                return 'string'; // the local being declared: a non-null string by induction
            }
            if ((declaration?.kind === SyntaxKind.Parameter) && (this.csharpTypedLocals.get(declaration) === 'string')
                && (this.csharpVenueNumberParamCensus().get(declaration) === 'string')) {
                return 'string'; // a venue-private parameter every caller passes a non-null string
            }
            if (declaration?.kind !== SyntaxKind.VariableDeclaration || !this.csharpIsSingleDeclarator(declaration)) { return undefined; }
            const type = this.getCSharpLocalType(declaration);
            // a `string?` read a non-null proof dominates, in a concat whose right operand prints a string: the helper's string branch and C# concatenation agree on a non-null left
            if (guardedConcat && (type === 'string?') && this.csharpGuardedStringConcatRead(value)) { return 'string'; }
            return (type === 'string') ? 'string' : undefined;
        }
        }
        return undefined;
    }
    // The static C# type the emitted declaration gives a string-method receiver, or undefined when the printer cannot name it (parameters, call results, ...). Only printer-typed local...
    csharpStringReceiverType(receiver): string | undefined {
        const declaration = this.csharpReceiverBinding(receiver);
        if (declaration?.kind !== SyntaxKind.VariableDeclaration) { return undefined; }
        if (!this.csharpIsSingleDeclarator(declaration)) {
            return undefined; // `object a = ..., b = ...` is printed as one statement
        }
        // memoized: the caller asks per receiver, getCSharpLocalType scans the scope
        const cached = this.stringReceiverTypes.get(declaration);
        if (cached !== undefined) { return (cached === '') ? undefined : cached; }
        const type = this.getCSharpLocalType(declaration);
        this.stringReceiverTypes.set(declaration, type ?? '');
        return type;
    }
    // the receiver of `x.Split/.ToUpper/.ToLower/.Replace/.Trim/.Length`, already printed: bare when its static C# type is a string, wrapped in `((string)...)` otherwise (the untyped ...
    csharpStringMethodReceiver(node, name) {
        const expression = node?.expression;
        const receiver = (node?.kind === SyntaxKind.CallExpression) ? ((expression?.kind === SyntaxKind.PropertyAccessExpression) ? expression.expression : undefined) : expression;
        const type = this.csharpStringReceiverType(receiver);
        return ((type === 'string') || (type === 'string?')) ? name : `((string)${name})`;
    }
    printIncludesCall(node, identation, name = undefined, parsedArg = undefined) { return `${name}.Contains(${parsedArg})`; }
    // `x.indexOf (y)` prints `x`'s own member when the printer proves the receiver holds a string or a list at this read and can name that C# type; every other receiver keeps the runt...
    printIndexOfCall(node, identation, name = undefined, parsedArg = undefined) {
        const native = this.csharpNativeIndexOfCall(node, name, parsedArg);
        if (native !== undefined) { return native; }
        return `${this.INDEXOF_WRAPPER_OPEN}${name}, ${parsedArg}${this.INDEXOF_WRAPPER_CLOSE}`;
    }
    // the helper's `(string)` branch spelled natively: `((string)x).IndexOf(needle, Ordinal)` is the ordinal scan TS indexOf performs (not-found stays -1, an empty needle stays 0); a ...
    csharpNativeIndexOfCall(node, name = undefined, parsedArg = undefined): string | undefined {
        const receiver = node?.expression?.expression;
        if (receiver === undefined || name === undefined) { return undefined; }
        const declared = this.csharpExpressionTypeOf(receiver);
        if (this.csharpIndexOfReceiverHoldsString(node, receiver, declared)) {
            const needle = this.csharpNativeIndexOfNeedle(node.arguments?.[0], parsedArg);
            if (needle === undefined) { return undefined; }
            // the helper's own `((string)str)` cast; a cast the printer already emitted is final
            const casted = name.startsWith('((string)') ? name : `((string)${name})`;
            return `${casted}.IndexOf(${needle}, StringComparison.Ordinal)`;
        }
        if ((declared === 'List<object>') || (declared === 'IList<object>')) { return `((${declared})${name}).IndexOf(${parsedArg})`; }
        // a `string?` local holds a string or null: `?.` answers the helper's -1 for null; the needle is a literal or a local, so skipping its evaluation on null changes nothing
        const key = node.arguments?.[0];
        const plainNeedle = (key !== undefined) && (isStringLiteralLikeNode(key) || isIdentifier(key));
        if ((declared === 'string?') && isIdentifier(receiver) && plainNeedle) {
            const needle = this.csharpNativeIndexOfNeedle(node.arguments?.[0], parsedArg);
            if (needle !== undefined) { return `(${name}?.IndexOf(${needle}, StringComparison.Ordinal) ?? -1)`; }
        }
        return undefined;
    }
    // the receiver is a string the helper would scan and no null can reach the read: a C# `string` declaration, a checker `string`/literal whose own declaration is a plain non-optiona...
    csharpIndexOfReceiverHoldsString(node, receiver, declared): boolean {
        if (declared === 'string') { return true; }
        if ((declared !== undefined) && (declared !== 'string?')) {
            return false; // a named C# type that is not a string
        }
        if (!this.csharpIndexOfReceiverIsCheckedString(receiver)) { return false; }
        return this.csharpNullGuardAdmitsRead(node, receiver) || ((declared === undefined) && this.csharpReceiverDeclaredNonNullString(receiver));
    }
    // the checker's view of the receiver: exactly `string` / a string literal. `any` (could box anything) and `string[]` (boxes a List<string> where the helper casts its target) are not
    csharpIndexOfReceiverIsCheckedString(receiver): boolean {
        const checker: any = this.checkerOrUndefined();
        if (checker === undefined) {
            return false; // in-memory program without a checker
        }
        const type = checker.getTypeAtLocation(receiver);
        return this.isStringType(type?.flags);
    }
    // the receiver's own declaration says non-optional `string` (params, fields, locals), or the source pinned a string itself (a literal, an `as string` assertion). The `Str` alias a...
    csharpReceiverDeclaredNonNullString(receiver): boolean {
        const kind = receiver?.kind;
        if ((kind === SyntaxKind.StringLiteral) || (kind === SyntaxKind.NoSubstitutionTemplateLiteral)) { return true; }
        if (kind === SyntaxKind.ParenthesizedExpression) { return this.csharpReceiverDeclaredNonNullString(receiver.expression); }
        if ((kind === SyntaxKind.AsExpression) && (receiver.type?.kind === SyntaxKind.StringKeyword)) {
            return true; // the source itself pinned a string here
        }
        const checker: any = this.checkerOrUndefined();
        if (checker === undefined) { return false; }
        const symbol = checker.getSymbolAtLocation(receiver);
        const declarations: any[] = (symbol?.declarations ?? []).map((d) => d.resolve());
        return (declarations.length > 0) && declarations.every((declaration) => this.csharpDeclarationIsNonNullString(declaration));
    }
    csharpDeclarationIsNonNullString(declaration): boolean {
        const annotation: any = declaration?.type;
        if (declaration?.kind === SyntaxKind.Parameter) {
            return (declaration.questionToken === undefined) && (declaration.dotDotDotToken === undefined)
                && ((annotation?.kind === SyntaxKind.StringKeyword) || ((annotation === undefined) && isStringLiteralLikeNode(declaration.initializer)));
        }
        const isField = isPropertyDeclaration(declaration) || isPropertySignatureDeclaration(declaration);
        if (isVariableDeclaration(declaration) || isField) {
            if ((declaration as any).questionToken !== undefined) { return false; }
            if (annotation !== undefined) {
                // `apiKey: string = undefined` holds undefined until the credentials are set
                return (annotation.kind === SyntaxKind.StringKeyword) && !this.csharpOperandIsNullLiteral((declaration as any).initializer);
            }
            return isStringLiteralLikeNode((declaration as any).initializer);
        }
        return false;
    }
    // a `x !== undefined` / `x !== null` (or `!= null`) test in a branch that admits the read: inside the right operand of its `&&`, inside the then-branch of its `if`, or after an ea...
    csharpNullGuardAdmitsRead(node, receiver): boolean {
        if (!isIdentifier(receiver)) { return false; }
        const checker: any = this.checkerOrUndefined();
        if (checker === undefined) { return false; }
        const symbol = checker.getSymbolAtLocation(receiver);
        if (symbol === undefined) { return false; }
        const scope = this.csharpEnclosingFunction(node);
        let current: any = node;
        while (current !== undefined) {
            const parent: any = current.parent;
            if (parent === undefined) { return false; }
            if ((parent.kind === SyntaxKind.BinaryExpression) && (parent.operatorToken.kind === SyntaxKind.AmpersandAmpersandToken) && this.csharpContains(parent.right, current) && this.csharpTestIsNonNullCheck(parent.left, symbol, true)) return true;
            if (parent.kind === SyntaxKind.IfStatement) {
                if (this.csharpContains(parent.thenStatement, current) && this.csharpTestIsNonNullCheck(parent.expression, symbol, true)) { return true; }
                if (this.csharpContains(parent.elseStatement, current) && this.csharpTestIsNonNullCheck(parent.expression, symbol, false)) { return true; }
            }
            if (parent.kind === SyntaxKind.ConditionalExpression) {
                // `x === undefined ? undefined : x + y` / `x !== undefined ? x + y : undefined`: the arm that concatenates runs only where the test proved x non-null
                if ((parent.whenTrue === current) && this.csharpTestIsNonNullCheck(parent.condition, symbol, true) || (parent.whenFalse === current) && this.csharpTestIsNonNullCheck(parent.condition, symbol, false)) return true;
            }
            if ((isBlock(parent) || isSourceFile(parent)) && this.csharpEarlyExitNonNullGuarded(parent, current, symbol, scope)) { return true; }
            if (this.csharpIsFunctionLike(parent)) {
                return false; // a guard outside this function cannot dominate a read inside it
            }
            current = parent;
        }
        return false;
    }
    // `if (x === undefined) { return/throw/... }` (or the same test with an exiting else) in the same block, with no write to x in between: every statement after it runs with x bound
    csharpEarlyExitNonNullGuarded(block, statement, symbol, scope): boolean {
        for (const sibling of block.statements) {
            if (sibling.getStart() >= statement.getStart()) { return false; }
            if (!isIfStatement(sibling)) { continue; }
            const exitsOnNull = this.csharpTestIsNonNullCheck(sibling.expression, symbol, false) && this.csharpAlwaysExits(sibling.thenStatement);
            const continuesOnNonNull = this.csharpTestIsNonNullCheck(sibling.expression, symbol, true) && this.csharpAlwaysExits(sibling.elseStatement);
            if ((exitsOnNull || continuesOnNonNull) && !this.csharpReceiverWrittenBetween(scope, sibling.getEnd(), statement.getStart(), symbol)) { return true; }
        }
        return false;
    }
    // the test proves the binding non-null when it evaluates to `truthy`: `x != null`, `x !== undefined` (either operand order), and both sides of an `&&` (a false `||`). Everything e...
    csharpTestIsNonNullCheck(test, symbol, truthy): boolean {
        switch (test?.kind) {
        case SyntaxKind.ParenthesizedExpression: return this.csharpTestIsNonNullCheck(test.expression, symbol, truthy);
        case SyntaxKind.PrefixUnaryExpression: return (test.operator === SyntaxKind.ExclamationToken) && this.csharpTestIsNonNullCheck(test.operand, symbol, !truthy);
        case SyntaxKind.BinaryExpression: {
            const op = test.operatorToken.kind;
            if (op === SyntaxKind.AmpersandAmpersandToken) { return truthy && (this.csharpTestIsNonNullCheck(test.left, symbol, true) || this.csharpTestIsNonNullCheck(test.right, symbol, true)); }
            if (op === SyntaxKind.BarBarToken) { return !truthy && (this.csharpTestIsNonNullCheck(test.left, symbol, false) || this.csharpTestIsNonNullCheck(test.right, symbol, false)); }
            const inequality = (op === SyntaxKind.ExclamationEqualsToken) || (op === SyntaxKind.ExclamationEqualsEqualsToken);
            const isNullTest = (op === SyntaxKind.EqualsEqualsToken) || (op === SyntaxKind.EqualsEqualsEqualsToken) || inequality;
            if (!isNullTest) {
                // lifted `Int64? <= <non-neg lit>` prints `(x == null || x <= lit)`, so its falsy / post-early-exit path proves `x != null`
                return !truthy && ((op === SyntaxKind.LessThanToken) || (op === SyntaxKind.LessThanEqualsToken))
                    && isIdentifier(test.left) && this.csharpSameBinding(test.left, symbol)
                    && this.csharpIsIntegerLiteral(test.right) && (Number(test.right.getText()) >= 0)
                    && (this.csharpIntegralOperand(test.left)?.kind === 'Int64?');
            }
            if (truthy !== inequality) { return false; }
            const tested = isIdentifier(test.left) ? test.left : test.right;
            const literal = isIdentifier(test.left) ? test.right : test.left;
            return isIdentifier(tested) && this.csharpOperandIsNullLiteral(literal) && this.csharpSameBinding(tested, symbol);
        }
        }
        return false;
    }
    // any write to the same binding inside the window voids a dominance proof
    csharpReceiverWrittenBetween(scope, from: number, to: number, symbol): boolean {
        if (scope === undefined) { return true; }
        let written = false;
        const visit = (n: any) => {
            if (written || (n.getStart() >= to) || (n.getEnd() <= from)) { return; }
            if (isIdentifier(n) && this.csharpIsWriteTarget(n) && this.csharpSameBinding(n, symbol)) { written = true; return; }
            n.forEachChild(visit);
        };
        scope.forEachChild(visit);
        return written;
    }
    // the C# string the native `IndexOf` takes as its needle: a value the printer types a C# string prints as-is, an `object`-printed operand takes the helper's own `(string)` cast. A...
    csharpNativeIndexOfNeedle(key, printed = undefined): string | undefined {
        if (key === undefined || printed === undefined) { return undefined; }
        const keyType = this.csharpExpressionTypeOf(key);
        if (keyType === 'string') { return printed; }
        return ((keyType === undefined) || (keyType === 'string?')) ? `((string)${printed})` : undefined;
    }
    printSearchCall(node, identation, name = undefined, parsedArg = undefined) { return `((string)${name}).IndexOf(${parsedArg})`; }
    printStartsWithCall(node, identation, name = undefined, parsedArg = undefined) { return `((string)${name}).StartsWith(((string)${parsedArg}))`; }
    printEndsWithCall(node, identation, name = undefined, parsedArg = undefined) { return `((string)${name}).EndsWith(((string)${parsedArg}))`; }
    printTrimCall(node, identation, name = undefined) { return `${this.csharpStringMethodReceiver(node, name)}.Trim()`; }
    printJoinCall(node, identation, name = undefined, parsedArg = undefined) { return `String.Join(${parsedArg}, ((IList<object>)${name}).ToArray())`; }
    printSplitCall(node, identation, name = undefined, parsedArg = undefined) { return `${this.csharpStringMethodReceiver(node, name)}.Split(new [] {((string)${parsedArg})}, StringSplitOptions.None).ToList<object>()`; }
    printConcatCall(node, identation, name = undefined, parsedArg = undefined) { return `concat(${name}, ${parsedArg})`; }
    printToFixedCall(node, identation, name = undefined, parsedArg = undefined) { return `toFixed(${name}, ${parsedArg})`; }
    printToStringCall(node, identation, name = undefined) { return `((object)${name}).ToString()`; }
    printToUpperCaseCall(node, identation, name = undefined) { return `${this.csharpStringMethodReceiver(node, name)}.ToUpper()`; }
    printToLowerCaseCall(node, identation, name = undefined) { return `${this.csharpStringMethodReceiver(node, name)}.ToLower()`; }
    printShiftCall(node, identation, name = undefined) { return `((IList<object>)${name}).First()`; }
    printReverseCall(node, identation, name = undefined) { return `${name} = (${name} as IList<object>).Reverse().ToList()`; }
    printPopCall(node, identation, name = undefined) { return `((IList<object>)${name}).Last()`; }
    printReplaceCall(node, identation, name = undefined, parsedArg = undefined, parsedArg2 = undefined) { return `${this.csharpStringMethodReceiver(node, name)}.Replace((string)${parsedArg}, (string)${parsedArg2})`; }
    printReplaceAllCall(node, identation, name = undefined, parsedArg = undefined, parsedArg2 = undefined) { return this.printReplaceCall(node, identation, name, parsedArg, parsedArg2); }
    printPadEndCall(node, identation, name, parsedArg, parsedArg2) { return `(${name} as String).PadRight(Convert.ToInt32(${parsedArg}), Convert.ToChar(${parsedArg2}))`; }
    printPadStartCall(node, identation, name, parsedArg, parsedArg2) { return `(${name} as String).PadLeft(Convert.ToInt32(${parsedArg}), Convert.ToChar(${parsedArg2}))`; }
    printDateNowCall(node, identation) { return "(new DateTimeOffset(DateTime.UtcNow)).ToUnixTimeMilliseconds()"; }
    // ==== for counters, increments and loop-bounded list reads ====
    // `recv[i]` where `i` is the counter of an enclosing `for (...; i < recv.length; ...)`: that condition is the range proof, so the helper's out-of-range null branch is unreachable....
    csharpLoopIndexListRead(expression, argumentExpression): string | undefined {
        if (!isIdentifier(expression) || !isIdentifier(argumentExpression)) { return undefined; }
        const receiverType = this.csharpExpressionTypeOf(expression) ?? this.csharpAnnotatedListReceiverType(expression);
        if (receiverType === undefined || !this.csharpTypeIsList(receiverType)) { return undefined; }
        if (this.csharpExpressionTypeOf(argumentExpression) !== 'int') {
            return undefined; // a boxed/Int64/double index does not bind the List indexer
        }
        const loop = this.csharpCounterRangeLoop(argumentExpression, expression);
        if (loop === undefined) { return undefined; }
        if (!this.csharpCounterUnwrittenIn(loop.statement, argumentExpression) ||
            !this.csharpReceiverIntactIn(loop.statement, expression)) {
            return undefined; // the bound the header proved no longer holds at this read
        }
        return `${this.printNode(expression, 0)}[${this.printNode(argumentExpression, 0)}]`;
    }
    // the enclosing `for` whose condition is `<counter> < <recv>.length` and whose header declares that counter: the condition held on entry to this pass and nothing in between moved ...
    csharpCounterRangeLoop(counter, receiver) {
        let node: any = counter;
        while (node.parent !== undefined) {
            const parent: any = node.parent;
            if (isFunctionLike(parent)) {
                return undefined; // a closure runs when the counter may already have moved on
            }
            if (isForStatement(parent) && this.csharpContains(parent.statement, counter) && this.csharpForBoundsCounter(parent, counter, receiver)) { return parent; }
            node = parent;
        }
        return undefined;
    }
    csharpForBoundsCounter(loop, counter, receiver): boolean {
        const condition = this.csharpUnparenthesized(loop.condition);
        if (condition?.kind !== SyntaxKind.BinaryExpression || condition.operatorToken.kind !== SyntaxKind.LessThanToken) { return false; }
        const left = this.csharpUnparenthesized(condition.left);
        const right = this.csharpUnparenthesized(condition.right);
        if (!isIdentifier(left) || !isPropertyAccessExpression(right) || right.name?.text !== 'length') { return false; }
        const receiverExpression = this.csharpUnparenthesized(right.expression);
        if (!isIdentifier(receiverExpression) || !this.csharpCounterStartsAtZero(loop, counter) || !this.csharpCounterAdvances(loop, counter)) { return false; }
        const checker = this.getChecker();
        const declaration = checker.getSymbolAtLocation(counter)?.valueDeclaration?.resolve();
        return declaration !== undefined && this.csharpIsSameDeclaration(left, declaration) && this.csharpIsSameDeclaration(receiverExpression, checker.getSymbolAtLocation(receiver)?.valueDeclaration?.resolve());
    }
    // `for (let i = <literal >= 0>; ...)` — a negative start would index below the list
    csharpCounterStartsAtZero(loop, counter): boolean {
        const initializer: any = loop.initializer;
        if (initializer?.kind !== SyntaxKind.VariableDeclarationList || initializer.declarations.length !== 1) { return false; }
        const declaration: any = initializer.declarations[0];
        if (!isIdentifier(declaration.name) || !isNumericLiteral(declaration.initializer)) { return false; }
        return Number(declaration.initializer.text) >= 0 && this.csharpIsSameDeclaration(counter, declaration);
    }
    // the header moves the counter forward: a decrement could leave a negative index behind
    csharpCounterAdvances(loop, counter): boolean {
        const declaration = this.getChecker().getSymbolAtLocation(counter)?.valueDeclaration?.resolve();
        const incrementor: any = this.csharpUnparenthesized(loop.incrementor);
        if (incrementor === undefined || declaration === undefined) { return false; }
        if (incrementor.kind === SyntaxKind.PostfixUnaryExpression || incrementor.kind === SyntaxKind.PrefixUnaryExpression) return incrementor.operator === SyntaxKind.PlusPlusToken && this.csharpIsSameDeclaration(incrementor.operand, declaration);
        return false;
    }
    // a write to the counter in the body invalidates the bound the condition proved
    csharpCounterUnwrittenIn(range, counter): boolean {
        const declaration = this.getChecker().getSymbolAtLocation(counter)?.valueDeclaration?.resolve();
        if (declaration === undefined) { return false; }
        let written = false;
        this.csharpWalkIdentifiers(range, (identifier: any) => {
            if (written || !this.csharpIsSameDeclaration(identifier, declaration)) { return; }
            const parent: any = identifier.parent;
            if (isBinaryExpression(parent) && parent.left === identifier) {
                written = CSHARP_ASSIGNMENT_OPERATOR_KINDS.indexOf(parent.operatorToken.kind) >= 0;
            } else {
                written = ((isPrefixUnaryExpression(parent) || isPostfixUnaryExpression(parent)) && parent.operand === identifier) || isDeleteExpression(parent);
            }
        });
        return !written;
    }
    // the condition's `<recv>.length` still proves the range only while the list is intact: inside the body the receiver may be read (element reads, its own `.length`) and nothing else
    csharpReceiverIntactIn(range, receiver): boolean {
        const declaration = this.getChecker().getSymbolAtLocation(receiver)?.valueDeclaration?.resolve();
        if (declaration === undefined) { return false; }
        let intact = true;
        this.csharpWalkIdentifiers(range, (identifier: any) => {
            if (!intact || !this.csharpIsSameDeclaration(identifier, declaration)) { return; }
            const parent: any = identifier.parent;
            if (isPropertyAccessExpression(parent) && parent.expression === identifier && parent.name?.text === 'length') { return; }
            if (isElementAccessExpression(parent) && parent.expression === identifier && !this.csharpIsWriteTarget(parent)) { return; }
            intact = false;
        });
        return intact;
    }
    // The C# declared type pair of a list index READ (`x[i]`): receiver (`List<object>` / `IList<object>`) and index (`int`). Consumer-installed (build/csharp-local-types.js); undefin...
    csharpListIndexReadTypes(node): { receiver: string, index: string } | undefined {
        return undefined; // stub to override
    }
    // `x[i]` read on a list receiver: the helper answers null off the end while the C# indexer throws, so the native read is only emitted where the source proves the index in range. T...
    csharpListIndexRead(node): string | undefined {
        if (node?.kind !== SyntaxKind.ElementAccessExpression) { return undefined; }
        const { expression, argumentExpression } = node;
        if (expression?.kind !== SyntaxKind.Identifier || argumentExpression?.kind !== SyntaxKind.Identifier) { return undefined; }
        if (this.csharpIsSetOrAddTarget(node)) {
            return undefined; // element writes print through the cast path
        }
        const types = this.csharpListIndexReadTypes(node);
        if (types?.index !== 'int') {
            return undefined; // only an int index binds the List<object> indexer
        }
        if (((types.receiver !== 'List<object>') && (types.receiver !== 'IList<object>') && (types.receiver !== 'IReadOnlyList<object>') && (types.receiver !== 'List<Dictionary<string, object>>') && (types.receiver !== 'IList<Int64>')) || !this.csharpIndexIsLoopBounded(node, expression, argumentExpression, types.receiver === 'IList<Int64>')) return undefined;
        return this.printNode(expression, 0) + '[' + this.printNode(argumentExpression, 0) + ']';
    }
    // the read sits in the body of a `for` that re-tests `index < receiver.length`, both resolved to the very symbols the read uses, and nothing in the body can move either
    csharpIndexIsLoopBounded(read, receiver, index, allowConstLength = false): boolean {
        const receiverSymbol = this.csharpIdentifierSymbol(receiver);
        const indexSymbol = this.csharpIdentifierSymbol(index);
        if (receiverSymbol === undefined || indexSymbol === undefined) { return false; }
        let node: any = read;
        while (node?.parent !== undefined) {
            const parent: any = node.parent;
            if (isFunctionLike(parent)) {
                return false; // a read under a nested function is not dominated by the condition
            }
            if (isForStatement(parent) && this.csharpForBoundsIndex(parent, read, receiverSymbol, indexSymbol, allowConstLength)) { return true; }
            node = parent;
        }
        return false;
    }
    csharpForBoundsIndex(forStatement, read, receiverSymbol, indexSymbol, allowConstLength = false): boolean {
        if (!this.csharpContains(forStatement.statement, read)) {
            return false; // the read is in the loop header, not the body
        }
        const condition: any = forStatement.condition;
        if (condition?.kind !== SyntaxKind.BinaryExpression || condition.operatorToken?.kind !== SyntaxKind.LessThanToken) { return false; }
        const length: any = condition.right;
        if (this.csharpIdentifierSymbol(condition.left) !== indexSymbol) { return false; }
        let lengthExpr: any = length;
        if (allowConstLength && isIdentifier(length)) {
            const decl: any = this.csharpIdentifierSymbol(length)?.valueDeclaration?.resolve?.();
            if ((decl === undefined) || !isVariableDeclaration(decl) || (((decl.parent?.flags ?? 0) & NodeFlags.Const) === 0)) { return false; }
            lengthExpr = decl.initializer;
        }
        if (lengthExpr?.kind !== SyntaxKind.PropertyAccessExpression || lengthExpr.name?.text !== 'length') return false;
        if (this.csharpIdentifierSymbol(this.csharpLengthReceiverIdentifier(lengthExpr.expression)) !== receiverSymbol) return false;
        return !this.csharpIndexBoundIsVoided(forStatement.statement, receiverSymbol, indexSymbol);
    }
    // The identifier a `.length` receiver reads through wrappers whose C# print is the bare text: parentheses, and `as T` where printAsExpression does not cast (`any`/`string`/`T[]` p...
    csharpLengthReceiverIdentifier(node): any {
        let current: any = node;
        while (current !== undefined) {
            if (current.kind === SyntaxKind.ParenthesizedExpression) { current = current.expression; continue; }
            if (current.kind === SyntaxKind.AsExpression && current.type !== undefined
                && current.type.kind !== SyntaxKind.AnyKeyword
                && current.type.kind !== SyntaxKind.StringKeyword
                && current.type.kind !== SyntaxKind.ArrayType) {
                current = current.expression;
                continue;
            }
            break;
        }
        return current;
    }
    // the condition ran before the body did: a write to the index, or any use of the receiver other than an element access / a property read (a method call, an argument, a bare read —...
    csharpIndexBoundIsVoided(body, receiverSymbol, indexSymbol): boolean {
        let voided = false;
        const visit = (n: any) => {
            if (voided || n === undefined) { return; }
            if (n.kind === SyntaxKind.Identifier) {
                const symbol = this.csharpIdentifierSymbol(n);
                if (symbol === indexSymbol && this.csharpIdentifierIsWritten(n)) { voided = true; return; }
                if (symbol === receiverSymbol && !this.csharpReceiverUseKeepsBound(n)) { voided = true; return; }
            }
            n.forEachChild(visit);
        };
        body.forEachChild(visit);
        return voided;
    }
    // a use that cannot move the value the condition tested: the expression of an element access (`recv[i]`, a read or an element write — neither changes the length)
    csharpReceiverUseKeepsBound(node): boolean { const parent: any = node.parent; return parent?.kind === SyntaxKind.ElementAccessExpression && parent.expression === node; }
    // the identifier is a write target: `x = v`, `x += v`, `x++` / `x--`, a destructuring element, or a property/element write through it (`x.length = 0`)
    csharpIdentifierIsWritten(node): boolean {
        const parent: any = node.parent;
        if (parent === undefined) { return false; }
        if (parent.kind === SyntaxKind.BinaryExpression && parent.left === node && this.csharpIsAssignmentOperator(parent.operatorToken.kind)) { return true; }
        if ((parent.kind === SyntaxKind.PrefixUnaryExpression || parent.kind === SyntaxKind.PostfixUnaryExpression) && (parent.operator === SyntaxKind.PlusPlusToken || parent.operator === SyntaxKind.MinusMinusToken)) return true;
        if (parent.kind === SyntaxKind.ArrayLiteralExpression || parent.kind === SyntaxKind.PropertyAccessExpression) {
            const grand: any = parent.parent;
            return grand?.kind === SyntaxKind.BinaryExpression && grand.left === parent && this.csharpIsAssignmentOperator(grand.operatorToken.kind);
        }
        return false;
    }
    // the node is the left side of `=` or `+=`
    csharpIsSetOrAddTarget(node): boolean {
        const parent: any = node.parent;
        return parent?.kind === SyntaxKind.BinaryExpression && (parent.operatorToken.kind === SyntaxKind.EqualsToken || parent.operatorToken.kind === SyntaxKind.PlusEqualsToken) && parent.left === node;
    }
    csharpIsAssignmentOperator(kind): boolean { return (kind >= SyntaxKind.FirstAssignment) && (kind <= SyntaxKind.LastAssignment); }
    // an element access that is assigned, deleted or incremented/decremented
    csharpIsElementWrite(node): boolean {
        const parent = node.parent;
        if (parent?.kind === SyntaxKind.BinaryExpression && parent.left === node && this.csharpIsAssignmentOperator(parent.operatorToken.kind)) { return true; }
        return parent?.kind === SyntaxKind.DeleteExpression || ((parent?.kind === SyntaxKind.PrefixUnaryExpression || parent?.kind === SyntaxKind.PostfixUnaryExpression)
            && (parent.operator === SyntaxKind.PlusPlusToken || parent.operator === SyntaxKind.MinusMinusToken));
    }
    csharpIsSingleDeclarator(declaration): boolean { return (declaration.parent as any)?.declarations?.length === 1; }
    // the build layer's declared-local record, when installed
    csharpPrintedLocalTypeOf(node): string | undefined { return (typeof (this as any).csharpPrintedLocalType === 'function') ? (this as any).csharpPrintedLocalType(node) : undefined; }
    // `(<guards>recv.ContainsKey(key) ? recv[key] : null)`: the helper's missing-key answer as a test
    csharpGuardedRead(guards: string, receiver: string, key: string): string { return `(${guards}${receiver}.ContainsKey(${key}) ? ${receiver}[${key}] : null)`; }
    // `for (let i = <int literal>; …; i++)` whose every read normalises the box: an ordered / equality comparison operand, an element index, the key of a `this.safe*` read, or `i ± <i...
    csharpInt64ForCounter(declaration): boolean {
        if (!isVariableDeclaration(declaration)) { return false; }
        const cached = this.csharpInt64ForCounters.get(declaration);
        if (cached !== undefined) { return cached; }
        this.csharpInt64ForCounters.set(declaration, false); // a re-entrant question answers no
        const proven = this.csharpInt64ForCounterProof(declaration);
        this.csharpInt64ForCounters.set(declaration, proven);
        return proven;
    }
    csharpInt64ForCounterProof(declaration): boolean {
        const list: any = declaration.parent;
        const loop: any = list?.parent;
        const name = declaration.name;
        if ((name?.kind !== SyntaxKind.Identifier) || (list?.declarations?.length !== 1) || !isForStatement(loop) || (loop.initializer !== list) || (loop.statement?.kind !== SyntaxKind.Block) || (loop.incrementor === undefined)) return false;
        const init: any = declaration.initializer;
        if ((init?.kind !== SyntaxKind.NumericLiteral) || !/^\d{1,9}$/.test(init.text)) { return false; }
        const step: any = loop.incrementor;
        if (!isPostfixUnaryExpression(step) || (step.operator !== SyntaxKind.PlusPlusToken) || !isIdentifier(step.operand) || (step.operand.text !== name.text)) { return false; }
        const file = String(declaration.getSourceFile?.()?.fileName ?? '').replace(/\\/g, '/');
        if ((file.indexOf('ts/src/test/') >= 0) || (file.indexOf('examples/') >= 0)) {
            return false; // generated tests and examples keep the helper form
        }
        if (this.csharpTypeNameIsShadowed(this.csharpEnclosingFunction(declaration), 'Int64')) { return false; }
        const classified = this.csharpFinalDeclaredLocalType(declaration); // re-entry answers no above: this is the build layer's own type
        if ((classified !== undefined) && (classified !== this.VAR_TOKEN) && (classified !== 'var')) { return false; }
        const checker: any = this.checkerOrUndefined();
        if (checker === undefined) { return false; }
        let reads = 0;
        let ok = true;
        const visit = (n: any) => {
            if (!ok) { return; }
            if (isIdentifier(n) && (n.text === name.text) && (n !== name) && (n !== step.operand)) {
                if (checker.getSymbolAtLocation(n)?.valueDeclaration?.resolve() !== declaration) {
                    return; // another binding of the name
                }
                if (!this.csharpCounterReadNormalises(n)) { ok = false; return; }
                reads += 1;
            }
            n.forEachChild(visit);
        };
        visit(loop.condition);
        visit(loop.statement);
        return ok && (reads > 0);
    }
    csharpCounterReadNormalises(read): boolean {
        let current: any = read;
        while (current.parent?.kind === SyntaxKind.ParenthesizedExpression) { current = current.parent; }
        const parent: any = current.parent;
        if (parent === undefined) { return false; }
        if (parent.kind === SyntaxKind.ElementAccessExpression) { return (parent.argumentExpression === current) && !this.csharpIsWriteTarget(parent); }
        if (parent.kind === SyntaxKind.CallExpression) {
            const callee: any = parent.expression;
            return isPropertyAccessExpression(callee) && (callee.expression?.kind === SyntaxKind.ThisKeyword)
                && (CSHARP_COUNTER_KEYED_CALLS.indexOf(callee.name?.text as string) >= 0) && (parent.arguments?.[1] === current);
        }
        if (parent.kind !== SyntaxKind.BinaryExpression) { return false; }
        const op = parent.operatorToken.kind;
        if (CSHARP_COUNTER_COMPARISONS.indexOf(op) >= 0) { return true; }
        if ((op === SyntaxKind.PlusToken) || (op === SyntaxKind.MinusToken)) {
            const right: any = parent.right;
            return (parent.left === current) && (right?.kind === SyntaxKind.NumericLiteral) && /^\d{1,9}$/.test(right.text);
        }
        return false;
    }
    // A for-header incrementor discards the postfix value, so an operand whose printed C# type is `int` takes the native operator: the same unchecked +1 / -1 as the (ref int) helper t...
    csharpNativePostFixIncrement(node): boolean {
        if (node.operand?.kind !== SyntaxKind.Identifier) { return false; }
        const parent = node.parent;
        if (parent?.kind !== SyntaxKind.ForStatement || parent.incrementor !== node) { return false; }
        if (this.csharpExpressionTypeOf(node.operand) === 'int' || this.csharpNativeForIncrementors.has(node)) return true;
        const declaration: any = this.getChecker().getSymbolAtLocation(node.operand)?.valueDeclaration?.resolve();
        return (declaration !== undefined) && this.csharpInt64ForCounter(declaration);
    }
    // `x++` on the loop's own counter is native once its printed declaration names a numeric type
    csharpTypedForCounterIncrement(node, initializer: string): boolean {
        const list: any = node.initializer;
        const step: any = node.incrementor;
        if (!list || list.kind !== SyntaxKind.VariableDeclarationList || list.declarations.length !== 1 || !step || !isPostfixUnaryExpression(step)
            || step.operator !== SyntaxKind.PlusPlusToken || !isIdentifier(step.operand) || !isIdentifier(list.declarations[0].name)) {
            return false;
        }
        const declaration = list.declarations[0];
        if (!this.csharpIsSameDeclaration(step.operand, declaration)) { return false; }
        const printedName = this.printNode(declaration.name, 0);
        return new RegExp('^(?:int|Int64|double) ' + printedName + ' = ').test(initializer);
    }
    printForStatement(node, identation) {
        const initializer = this.printNode(node.initializer, 0);
        const condition = this.printNode(node.condition, 0);
        if (this.csharpTypedForCounterIncrement(node, initializer)) { this.csharpNativeForIncrementors.add(node.incrementor); }
        const incrementor = this.printNode(node.incrementor, 0);
        const forStm = this.getIden(identation) + this.FOR_TOKEN + " " + this.CONDITION_OPENING + initializer + "; " + condition + "; " + incrementor + this.CONDITION_CLOSE + this.printBlock(node.statement, identation);
        return this.printNodeCommentsIfAny(node, identation, forStm);
    }
    printPostFixUnaryExpression(node, identation) {
        const {operand, operator} = node;
        if (operand.kind === SyntaxKind.NumericLiteral) { return super.printPostFixUnaryExpression(node, identation); }
        const leftSide = this.printNode(operand, 0);
        const op = this.PostFixOperators[operator]; // todo: handle --
        if (this.csharpNativePostFixIncrement(node)) { return `${leftSide}${op}`; }
        return (op === '--') ? `postFixDecrement(ref ${leftSide})` : `postFixIncrement(ref ${leftSide})`;
    }
    printPrefixUnaryExpression(node, identation) {
        const {operand, operator} = node;
        if (operand.kind === SyntaxKind.NumericLiteral) { return super.printPrefixUnaryExpression(node, identation); }
        if (operator === SyntaxKind.ExclamationToken) {
            // not branch check falsy/turthy values if needed;
            const nativeNot = this.csharpNegatedConditionOperand(operand);
            if (nativeNot !== undefined) { return nativeNot; }
            return  this.PrefixFixOperators[operator] + this.printCondition(node.operand, 0);
        }
        const leftSide = this.printNode(operand, 0);
        if (operator === SyntaxKind.PlusToken) { return `prefixUnaryPlus(ref ${leftSide})`; }
        const nativeNegation = this.csharpNativeNegatedLocal(operand, leftSide) ?? this.csharpNativeNegatedNullableLocal(node, leftSide);
        if (nativeNegation !== undefined) { return nativeNegation; }
        return `prefixUnaryNeg(ref ${leftSide})`;
    }
    // ==== conditions: isTrue removal and bool proofs ====
    // A `this.<name>(...)` call to a method the enclosing class (or a non-root class it extends) declares with a plain `bool` return (csharpBooleanReturnType prints that `bool`) hands...
    csharpBoolCallTyped(node): boolean {
        if (node?.kind !== SyntaxKind.CallExpression || !this.csharpIsCheckedBoolean(node)) { return false; }
        const expression = node.expression;
        if (expression?.kind !== SyntaxKind.PropertyAccessExpression || expression.expression?.kind !== SyntaxKind.ThisKeyword) { return false; }
        let declaration;
        let checker;
        try { checker = this.getChecker(); declaration = checker.getResolvedSignature(node)?.declaration?.resolve(); } catch (e) { return false; }
        if (!isMethodDeclaration(declaration) || (this.csharpBooleanReturnType(declaration) !== 'bool')) { return false; }
        const owner = findAncestor(declaration, isClassLikeDeclaration);
        if ((owner === undefined) || !this.csharpClassIsOrExtends(findAncestor(node, isClassLikeDeclaration), owner)) { return false; }
        // a root class (no `extends`) is the one the C# port overlays with hand-written members of its own signature (CSHARP_HANDWRITTEN_CALLEES_NATIVE): an inherited call to it keeps the...
        if ((owner !== findAncestor(node, isClassLikeDeclaration)) && (getAllSuperTypeNodes(owner).length === 0)) { return false; }
        return checker.getSymbolAtLocation(declaration.name)?.declarations?.length === 1;
    }
    // `const [ x, p ] = this.handleOptionAndParams (...)`: `x` is the non-null bool slot and every other use of the name keeps a `bool` local legal
    csharpBoolSlotBinding(element): boolean {
        if (element?.kind !== SyntaxKind.BindingElement) { return false; }
        const cached = this.boolSlotBindings.get(element);
        if (cached !== undefined) { return cached; }
        const pattern = element.parent;
        const declaration = pattern?.parent;
        const proven = (pattern?.kind === SyntaxKind.ArrayBindingPattern) && (pattern.elements?.[0] === element)
            && (element.dotDotDotToken === undefined) && (element.initializer === undefined) && (element.name?.kind === SyntaxKind.Identifier)
            && (declaration?.kind === SyntaxKind.VariableDeclaration) && (declaration.name === pattern)
            && this.csharpIsSingleDeclarator(declaration) && this.csharpBoolOptionSlotCall(declaration.initializer)
            && this.csharpLocalIsSafeToType(this.csharpEnclosingFunction(element), element, element.name.text, 'bool');
        this.boolSlotBindings.set(element, proven);
        return proven;
    }
    // The declared C# type of the `<a><b>Variable` holder of a destructuring block, or undefined (keeps a `var` holder read via `((IList<object>)holder)[i]`). The ccxt classifier over...
    csharpDestructuringTempType(initializer): string | undefined { return undefined; }
    // whether the typed holder needs the `(T)` cast on its printed initializer; a consumer that proves the printed call already returns T (or a subtype) answers false
    csharpDestructuringTempNeedsCast(initializer, printedExpression: string): boolean { return true; }
    // `isTrue (x)` is the identity on a C# `bool`, and `x == true` is what it computes for a `bool?` (null -> false), so in a condition the wrapper adds nothing. The hook answers the ...
    csharpConditionOperandType(node) {
        const declaration = this.csharpReceiverBinding(node);
        if (declaration?.kind === SyntaxKind.Parameter) {
            // a `bool?` signature this printer emitted for the parameter (csharpBooleanParamType): the recorded type is the printed one, so the condition is a lifted bool test
            return (this.csharpPrintedParamType(node) === 'bool?') ? 'bool?' : undefined;
        }
        if (declaration?.kind === SyntaxKind.BindingElement) { return this.csharpBoolSlotBinding(declaration) ? 'bool' : undefined; }
        if (declaration?.kind !== SyntaxKind.VariableDeclaration) {
            return undefined; // a member read has no declaration this pass retypes
        }
        if (!this.csharpIsSingleDeclarator(declaration)) {
            return undefined; // `object a = ..., b = ...` is printed as one statement
        }
        // memoized: the caller asks per operand, getCSharpLocalType scans the scope
        const cached = this.conditionOperandTypes.get(declaration);
        if (cached !== undefined) { return (cached === '') ? undefined : cached; }
        const type = this.getCSharpLocalType(declaration);
        const result = ((type === 'bool') || (type === 'bool?')) ? type : undefined;
        this.conditionOperandTypes.set(declaration, result ?? '');
        return result;
    }
    // the native spelling of a condition operand, or undefined when it needs `isTrue`. `!x == true` would parse as `(!x) == true`, so the `bool?` form takes parentheses under the `!` ...
    csharpNativeCondition(node, identation) {
        const type = this.csharpConditionOperandType(node);
        if (type === undefined) { return undefined; }
        const text = this.printNode(node, 0);
        if (type === 'bool') { return this.getIden(identation) + text; }
        const equalsTrue = text + ' == true';
        const parent = node.parent;
        const negated = (parent?.kind === SyntaxKind.PrefixUnaryExpression) && (parent.operator === SyntaxKind.ExclamationToken);
        return this.getIden(identation) + (negated ? `(${equalsTrue})` : equalsTrue);
    }
    // `!x` on the `bool?` the hook names prints `x != true`: exactly `!(x == true)` (null -> true) and the value isTrue computes for the box. A `bool` operand keeps the base `!x`; an ...
    csharpNegatedConditionOperand(operand) { if (operand?.kind !== SyntaxKind.Identifier || this.csharpConditionOperandType(operand) !== 'bool?') return undefined; return `${this.printNode(operand, 0)} != true`; }
    // only the if / while / && / || / ! condition positions print natively through this gate; the ternary condition has its own hook-driven fold (csharpTernaryConditionOperand) becaus...
    csharpConditionPositionAllowsNative(node) {
        const parent = node?.parent;
        switch (parent?.kind) {
        case SyntaxKind.IfStatement:
        case SyntaxKind.WhileStatement: return parent.expression === node;
        case SyntaxKind.PrefixUnaryExpression: return (parent.operator === SyntaxKind.ExclamationToken) && (parent.operand === node);
        case SyntaxKind.BinaryExpression: {
            const op = parent.operatorToken?.kind;
            return ((op === SyntaxKind.AmpersandAmpersandToken) || (op === SyntaxKind.BarBarToken)) && ((parent.left === node) || (parent.right === node));
        }
        }
        return false;
    }
    printInstanceOfExpression(node, identation) { const left = node.left.text; const right = node.right.text; return this.getIden(identation) + `${left} is ${right}`; }
    // A method declared `: boolean` / `: boolean | undefined` (or an alias of either) returns a C# `bool` / `bool?` instead of `object`. Only non-async methods with an explicit annota...
    csharpBooleanReturnType(node): string | undefined {
        return this.csharpAnnotatedReturnType(node, this.csharpBooleanReturnTypes, (n) => this.csharpBooleanReturnType(n), (members) => {
            const nullable = members.some((member) => (member.flags & (TypeFlags.Undefined | TypeFlags.Null)) !== 0);
            const others = members.filter((member) => (member.flags & (TypeFlags.Undefined | TypeFlags.Null)) === 0);
            if ((others.length === 0) || others.some((member) => (member.flags & TypeFlags.BooleanLike) === 0)) { return undefined; }
            return nullable ? this.BOOLEAN_KEYWORD + '?' : this.BOOLEAN_KEYWORD;
        });
    }
    // shared memo + override inheritance for the annotated-return classifiers: a non-async method's annotation members go to `classify`; an un-annotated override inherits the parent's...
    csharpAnnotatedReturnType(node, cache: WeakMap<Node, string | undefined>, self: (n) => string | undefined, classify: (members: readonly any[]) => string | undefined, veto?: (result: string) => boolean): string | undefined {
        if (node?.kind !== SyntaxKind.MethodDeclaration || this.isAsyncFunction(node)) { return undefined; }
        if (cache.has(node)) { return cache.get(node); }
        let result: string | undefined = undefined;
        if (node.type) { const type = this.getChecker().getTypeFromTypeNode(node.type); result = classify(type.isUnionType() ? type.getTypes() : [ type ]); } else { result = self(this.getMethodOverride(node)); }
        if ((result !== undefined) && (veto !== undefined) && veto(result)) { result = undefined; }
        cache.set(node, result);
        return result;
    }
    // `isTrue(x)` is the identity function on a C# bool (`isTrue` returns a bool unchanged), so the wrapper is only needed for values the printer leaves boxed as `object`. Every shape...
    csharpConditionPrintsBool(node): boolean {
        switch (node?.kind) {
        case SyntaxKind.TrueKeyword:
        case SyntaxKind.FalseKeyword: return true; // `true` / `false`
        case SyntaxKind.ParenthesizedExpression: return this.csharpConditionPrintsBool(node.expression);
        case SyntaxKind.PrefixUnaryExpression:
            // `!x` prints `!isTrue(x)`, and printCondition always returns a bool
            return node.operator === SyntaxKind.ExclamationToken;
        case SyntaxKind.BinaryExpression: return this.csharpBinaryExpressionPrintsBool(node);
        case SyntaxKind.Identifier: return this.csharpIdentifierPrintsBool(node);
        case SyntaxKind.PropertyAccessExpression: return this.csharpFieldPrintsBool(node);
        case SyntaxKind.CallExpression: return this.csharpIsCheckedBoolean(node) && ((this.csharpCallReturnType(node) === 'bool') || this.csharpCallHasBoolSignature(node));
        }
        return false;
    }
    // isEqual / !isEqual / isGreaterThan / ... / inOp all have a C# `bool` signature, a `&&` / `||` prints both operands through printCondition, i.e. as bool themselves, and `x instan...
    csharpBinaryExpressionPrintsBool(node): boolean {
        switch (node.operatorToken.kind) {
        case SyntaxKind.EqualsEqualsToken:
        case SyntaxKind.EqualsEqualsEqualsToken:
        case SyntaxKind.ExclamationEqualsToken:
        case SyntaxKind.ExclamationEqualsEqualsToken:
        case SyntaxKind.GreaterThanToken:
        case SyntaxKind.GreaterThanEqualsToken:
        case SyntaxKind.LessThanToken:
        case SyntaxKind.LessThanEqualsToken:
        case SyntaxKind.InKeyword:
        case SyntaxKind.InstanceOfKeyword:
        case SyntaxKind.BarBarToken:
        case SyntaxKind.AmpersandAmpersandToken: return true;
        }
        return false;
    }
    // the checker sees a value that is exactly boolean; `boolean | undefined` is a TypeFlags.Union here and is therefore rejected (`bool?` is no condition in C#)
    csharpIsCheckedBoolean(node): boolean { const type = this.getChecker().getTypeAtLocation(node); return ((type?.flags ?? 0) & TypeFlags.BooleanLike) !== 0; }
    // `bool name = ...` is only declared when getCSharpLocalType resolved that exact declaration to `bool`, so ask the same function: the condition and the declaration cannot disagree...
    csharpIdentifierPrintsBool(node): boolean {
        if (!this.csharpIsCheckedBoolean(node)) { return false; }
        if (this.csharpExpressionTypeOf(node) === 'bool') { return true; }
        const declaration = this.getChecker().getSymbolAtLocation(node)?.valueDeclaration?.resolve();
        if (declaration === undefined || !isVariableDeclaration(declaration) || declaration.name?.kind !== SyntaxKind.Identifier) { return false; }
        if (!this.csharpLocalTypes.has(declaration)) { this.csharpLocalTypes.set(declaration, this.getCSharpLocalType(declaration)); }
        return this.csharpLocalTypes.get(declaration) === 'bool';
    }
    // the printed callee text of a method call the printer can name statically: `this.<name>` and `<Ident>.<name>`. A deeper receiver (`a.b.c(...)`) or a plain function call stays und...
    csharpStaticCalleeName(node): string | undefined {
        const expression = node?.expression;
        if (expression?.kind !== SyntaxKind.PropertyAccessExpression) { return undefined; }
        const receiver = expression.expression;
        const name = expression.name?.text as string;
        if (receiver?.kind === SyntaxKind.ThisKeyword) { return 'this.' + name; }
        if (receiver?.kind === SyntaxKind.Identifier) { return (receiver.text as string) + '.' + name; }
        return undefined;
    }
    // `isTrue(<call>)` goes bare when the call's own C# signature is non-nullable `bool`: (a) hand-written cs/ccxt/base callees (CSHARP_BOOL_CALLEES_NATIVE), (b) `this.<name>(...)` pr...
    csharpCallHasBoolSignature(node): boolean {
        const callee = this.csharpStaticCalleeName(node);
        if (callee !== undefined && CSHARP_BOOL_CALLEES_NATIVE[callee] === true) { return true; }
        return this.csharpGeneratedThisCallBoolType(node, callee) === 'bool';
    }
    // csharpBooleanReturnType of a generator-printed `this.<name>(...)` callee, else undefined
    csharpGeneratedThisCallBoolType(node, callee: string | undefined): string | undefined {
        if (callee === undefined || callee.indexOf('this.') !== 0) { return undefined; }
        // a callee the hand-written C# base declares itself (Exchange.Generic.cs `bool isDictionary`) is bound by that declaration, not by the TS annotation: only a declared `bool` loses ...
        const handWritten = this.csharpDeclaredMethodReturn(node, callee.substring('this.'.length));
        if (handWritten !== undefined && handWritten !== 'bool' || !this.csharpCalleeResolves(node)) return undefined;
        const declaration: any = this.getChecker().getResolvedSignature(node)?.declaration?.resolve();
        // a bodiless overload signature (`safeBool (…, defaultValue: boolean): boolean` next to a `boolean | undefined` implementation) states only that overload's type, while C# binds th...
        if (declaration?.kind !== SyntaxKind.MethodDeclaration || declaration.body === undefined) { return undefined; }
        return this.csharpBooleanReturnType(declaration);
    }
    // The declared type of an identifier read: build layer's proof first, then this printer's table; `var`/`object` mean "no type". `isTrue (x)` answers false for a null box, exactly ...
    csharpNullableBoolCondition(node): string | undefined {
        let value = node;
        while (value?.kind === SyntaxKind.ParenthesizedExpression) { value = value.expression; }
        // the resolver arm: a declaration the embedding build layer retyped itself — the parameter/override signatures the build layer prints for typed parameters: the recorded type IS th...
        const nullable = (value?.kind === SyntaxKind.Identifier)
            ? (this.csharpDeclaredLocalType(value) === 'bool?' || this.csharpDeclaredLocalResolverType(value) === 'bool?')
            : ((value?.kind === SyntaxKind.CallExpression) && this.csharpCallPrintsNullableBool(value));
        return nullable ? `(${this.printNode(value, 0)} == true)` : undefined;
    }
    // a call whose printed C# signature is `bool?`: the `bool? safeBool(...)` family of the hand-written base (CSHARP_THIS_RETURN_TYPES, which names that signature), and a `this.<name...
    csharpCallPrintsNullableBool(node): boolean { if (this.csharpCallReturnType(node) === 'bool?') { return true; } return this.csharpGeneratedThisCallBoolType(node, this.csharpStaticCalleeName(node)) === 'bool?'; }
    // same emission as the base implementation except for the bare-bool branch: the node is printed once and only wrapped in isTrue(...) when the printer did not already render a bool...
    printCondition(node, identation) {
        // can be called from ifs or conditional expressions or binary expressions so might contain the ! operator
        if (node?.kind === SyntaxKind.PrefixUnaryExpression && node.operator === SyntaxKind.ExclamationToken) {
            return this.printPrefixUnaryExpression(node, identation); // avoid infinite recursion
        }
        const flagGuard = (node?.kind === SyntaxKind.Identifier && node.parent !== undefined && isIfStatement(node.parent) && node.parent.expression === node) ? this.csharpIsArrayGuardShape(node.parent) : undefined;
        const flagGuardName = (flagGuard?.flag === undefined) ? undefined : this.csharpIsArrayLengthGuard(node.parent);
        if (flagGuardName !== undefined && !this.csharpFlagGuardPrinting) {
            // only a flag whose own condition prints as the bare C# bool takes the binding
            this.csharpFlagGuardPrinting = true;
            let plain: string;
            try { plain = this.printCondition(node, 0).trim(); } finally { this.csharpFlagGuardPrinting = false; }
            if (plain === flagGuard.flag) { this.csharpFlagGuardBound.add(node.parent); return `${this.getIden(identation)}(${flagGuard.flag} && ${this.printNode(flagGuard.arg, 0).trim()} is System.Collections.IList ${flagGuardName})`; }
        }
        const nullableBool = this.csharpNullableBoolCondition(node);
        if (nullableBool !== undefined) { return `${this.getIden(identation)}${nullableBool}`; }
        const native = this.csharpConditionPositionAllowsNative(node) ? this.csharpNativeCondition(node, identation) : undefined;
        if (native !== undefined) { return native; }
        const printed = this.printNode(node, 0);
        if (this.csharpConditionPrintsBool(node)) { return `${this.getIden(identation)}${this.csharpConditionParensIfNeeded(node, printed)}`; }
        // `isTrue(X)` is the identity on a printed C# bool (Exchange.TranspileHelpers.cs: `isTrue(object)` returns `(bool)value`, and normalizeIntIfNeeded is a no-op on bools), so the wra...
        if (this.csharpPrintedConditionIsBoolean(printed)) { return `${this.getIden(identation)}${printed}`; }
        return `${this.getIden(identation)}${this.FALSY_WRAPPER_OPEN}${printed}${this.FALSY_WRAPPER_CLOSE}`;
    }
    // dropping the wrapper exposes the `&&` / `||` / `is` of the node, so the bare text needs its own parentheses where C# binds tighter than the JS it replaces: under `!` (which bind...
    csharpConditionParensIfNeeded(node, printed: string): string {
        if (node?.kind !== SyntaxKind.BinaryExpression) { return printed; }
        const op = node.operatorToken.kind;
        const parent = node.parent;
        const underNot = parent?.kind === SyntaxKind.PrefixUnaryExpression && parent.operator === SyntaxKind.ExclamationToken;
        if (op === SyntaxKind.InstanceOfKeyword) { const underCast = parent?.kind === SyntaxKind.ConditionalExpression && parent.condition === node; return (underNot || underCast) ? `(${printed})` : printed; }
        if (op !== SyntaxKind.BarBarToken && op !== SyntaxKind.AmpersandAmpersandToken) { return printed; }
        const underAnd = op === SyntaxKind.BarBarToken && parent?.kind === SyntaxKind.BinaryExpression && parent.operatorToken.kind === SyntaxKind.AmpersandAmpersandToken;
        return (underNot || underAnd) ? `(${printed})` : printed;
    }
    printConditionalExpression(node, identation) {
        const arrayGuard = this.csharpArrayGuardTernary(node);
        if (arrayGuard !== undefined) { return arrayGuard; }
        const sortTernary = this.csharpSortListTernary(node);
        if (sortTernary !== undefined) { return sortTernary; }
        const condition = this.printTernaryCondition(node.condition);
        const whenTrue = this.printNode(node.whenTrue, 0);
        const whenFalse = this.printNode(node.whenFalse, 0);
        return condition + " ? " + whenTrue + " : " + whenFalse;
    }
    // The ternary condition is a condition position the native gate above never sees: the same hook answer prints natively there — `bool` bare, `bool?` as `x == true` (null -> false),...
    csharpTernaryConditionOperand(node) {
        let operand = node;
        while (operand?.kind === SyntaxKind.ParenthesizedExpression) { operand = operand.expression; }
        if (operand?.kind !== SyntaxKind.Identifier) { return undefined; }
        const type = this.csharpConditionOperandType(operand);
        if (type === 'bool') { return this.printNode(operand, 0); }
        if (type === 'bool?') { return `${this.printNode(operand, 0)} == true`; }
        return undefined;
    }
    // printCondition already yields a C# `bool` (`isTrue(x)` / `!isTrue(x)`), so a `((bool) <cond>)` wrapper is a cast on a bool. The hook fold above answers the emitted declaration's...
    printTernaryCondition(node) { const native = this.csharpTernaryConditionOperand(node); if (native !== undefined) { return native; } return this.printCondition(node, 0); }
    // index of the closing quote of the string / char literal opening at `start` (text.length if unclosed)
    csharpQuotedLiteralEnd(text: string, start: number): number { let i = start + 1; while (i < text.length) { if (text[i] === '\\') { i += 2; continue; } if (text[i] === text[start]) { break; } i++; } return i; }
    // index of the `)` matching the `(` at `start` inside printed C# text, or -1; string and char literals are skipped so a `(` inside a literal cannot shift the depth
    csharpMatchingParenIndex(text: string, start: number): number {
        let depth = 0;
        for (let i = start; i < text.length; i++) {
            const char = text[i];
            if (char === '"' || char === '\'') { i = this.csharpQuotedLiteralEnd(text, i); } else if (char === '(') { depth++; } else if (char === ')') { depth--; if (depth === 0) { return i; } }
        }
        return -1;
    }
    // a `?` at paren/bracket/brace depth 0 in printed condition text is a C# conditional; its type is the branches' common type (`object`), never `bool`; without this guard the falsy ...
    csharpTextHasTopLevelConditional(text: string): boolean {
        let depth = 0;
        for (let i = 0; i < text.length; i++) {
            const char = text[i];
            if (char === '"' || char === '\'') {
                i = this.csharpQuotedLiteralEnd(text, i);
            } else if ((char === '(') || (char === '[') || (char === '{')) { depth++; } else if ((char === ')') || (char === ']') || (char === '}')) { depth--; } else if ((char === '?') && (depth === 0)) { return true; }
        }
        return false;
    }
    // is this printed condition text already a C# `bool`? Only `isTrue`/`isEqual`/`isGreaterThan (OrEqual)`/`isLessThan(OrEqual)`/`inOp` calls qualify (CSHARP_BOOLEAN_PRINTED_CALLS). ...
    csharpPrintedConditionIsBoolean(text: string): boolean {
        const trimmed = text.trim();
        if (trimmed.length === 0 || this.csharpTextHasTopLevelConditional(trimmed)) return false;
        if (trimmed.startsWith('(') && (this.csharpMatchingParenIndex(trimmed, 0) === trimmed.length - 1)) { return this.csharpPrintedConditionIsBoolean(trimmed.substring(1, trimmed.length - 1)); }
        if (trimmed.startsWith('!')) { return this.csharpPrintedConditionIsBoolean(trimmed.substring(1)); }
        const printedCall = /^([A-Za-z_]\w*)\(/.exec(trimmed);
        return (printedCall !== null) && (CSHARP_BOOLEAN_PRINTED_CALLS.indexOf(printedCall[1]) >= 0);
    }
    // ==== equality, null comparisons, arithmetic and Math.min/max ====
    handleTypeOfInsideBinaryExpression(node, identation) {
        const left = node.left;
        const right = node.right.text;
        const op = node.operatorToken.kind;
        const expression = left.expression;
        const isDifferentOperator = op === SyntaxKind.ExclamationEqualsEqualsToken || op === SyntaxKind.ExclamationEqualsToken;
        const notOperator = isDifferentOperator ? this.NOT_TOKEN : "";
        const target = this.printNode(expression, 0);
        switch (right) {
        case "string": {
            const bound = (!isDifferentOperator && this.csharpStringGuardParseBinding(node)) ? ` hxStr${node.pos}` : '';
            return notOperator + `(${target} is string${bound})`;
        }
        case "number": return notOperator + `(${target} is Int64 || ${target} is int || ${target} is float || ${target} is double)`;
        case "boolean": return notOperator + `(${target} is bool)`;
        case "object": return notOperator + `(${target} is IDictionary<string, object>)`;
        case "function": return notOperator + `(${target} is Delegate)`;
        }
        return undefined;
    }
    // true for `typeof this.<name> === 'function'` on a member of CSHARP_STRING_DECLARED_FIELDS
    csharpIsStringFieldFunctionTest(condition): boolean {
        const test = this.csharpUnparenthesized(condition);
        if ((test?.kind !== SyntaxKind.BinaryExpression) || (test.left?.kind !== SyntaxKind.TypeOfExpression)) { return false; }
        const op = test.operatorToken?.kind;
        if ((op !== SyntaxKind.EqualsEqualsEqualsToken) && (op !== SyntaxKind.EqualsEqualsToken)) { return false; }
        const operand = this.csharpUnparenthesized(test.left.expression);
        if (!isPropertyAccessExpression(operand) || (operand.expression?.kind !== SyntaxKind.ThisKeyword)) { return false; }
        return (test.right?.text === 'function') && (CSHARP_STRING_DECLARED_FIELDS.indexOf(operand.name?.text as string) >= 0);
    }
    // an `if` whose test is constant false prints only its else statements; an else-if link, a non-block else or an else that declares a local keeps the plain form
    printIfStatement(node, identation) {
        const elseStatement = node.elseStatement;
        const foldable = (node.parent?.kind !== SyntaxKind.IfStatement) && ((elseStatement === undefined) || (elseStatement.kind === SyntaxKind.Block));
        const deadTypeOf = (elseStatement === undefined) && this.csharpDeadListStringTypeOfTest(node.expression);
        if (!foldable || (!this.csharpIsStringFieldFunctionTest(node.expression) && !deadTypeOf)) { return super.printIfStatement(node, identation); }
        const statements = elseStatement?.statements ?? [];
        if (statements.some((s) => s.kind !== SyntaxKind.ExpressionStatement)) { return super.printIfStatement(node, identation); }
        return this.printNodeCommentsIfAny(node, identation, statements.map((s) => this.printNode(s, identation)).join("\n"));
    }
    // The C# type of an operand of `==` / `!=` as the printer emits it, or undefined when the printer only knows `object`: an `object` operand takes the reference-comparing `operator ...
    csharpEqualityOperandType(node): string | undefined {
        if (node === undefined) { return undefined; }
        switch (node.kind) {
        case SyntaxKind.NullKeyword: return 'null';
        case SyntaxKind.TrueKeyword:
        case SyntaxKind.FalseKeyword: return 'bool';
        case SyntaxKind.NumericLiteral: return this.csharpNumericLiteralKind(node);
        case SyntaxKind.ParenthesizedExpression: return this.csharpEqualityOperandType(node.expression);
        case SyntaxKind.Identifier:
            // printIdentifier prints the `undefined` identifier as null
            if (node.text === 'undefined') { return 'null'; }
            return this.csharpDeclaredTypeOfBinding(node) ?? this.csharpParameterOperandType(node);
        case SyntaxKind.PropertyAccessExpression: { const fieldType = this.csharpReferenceFieldType(node); return (fieldType === undefined) ? this.csharpTypeOfInitializer(node) : fieldType; }
        case SyntaxKind.ElementAccessExpression:
            // a char read on a declared string prints `....ToString () : null`, a C# `string`
            if (isNumericLiteral(node.argumentExpression)) { return (this.csharpDeclaredStringIndexRead(node, node.expression, node.argumentExpression, true) !== undefined) ? 'string?' : undefined; }
            return (this.csharpDeclaredStringIdentifierIndexRead(node, node.expression, node.argumentExpression) !== undefined) ? 'string?' : undefined;
        }
        if (isStringLiteralLikeNode(node)) { return 'string'; }
        return this.csharpTypeOfInitializer(node);
    }
    // the declaration behind an identifier read that is a plain method parameter; a destructured or rest parameter prints a different declaration shape
    csharpParameterDeclaration(node): ParameterDeclaration | undefined {
        const declaration: any = (this.checkerOrUndefined() as any)?.getSymbolAtLocation(node)?.valueDeclaration?.resolve();
        if ((declaration === undefined) || !isParameterDeclaration(declaration) || !isIdentifier(declaration.name) || (declaration.name.text !== node.text) || (declaration.dotDotDotToken !== undefined)) return undefined;
        return declaration;
    }
    // `object` for a parameter operand a null comparison compiles on, else undefined. An optional parameter prints `object` / `string` / `Int64?` / `double?` / `bool?`; any other keep...
    csharpParameterOperandType(node): string | undefined {
        const declaration = this.csharpParameterDeclaration(node);
        if (declaration === undefined) { return undefined; }
        if (this.csharpDeclarationPrintsNullComparable(declaration)) {
            return 'object'; // reference box or nullable value: only the null branch may use it
        }
        return this.csharpOperandIsValueTyped(node) ? undefined : 'object';
    }
    // Whether this parameter's printed C# type is a reference or nullable value, so `x == null` compiles and is isEqual's null branch. optionalScalarCsharpType gives a nullable scalar...
    csharpDeclarationPrintsNullComparable(declaration): boolean {
        const initializer = declaration.initializer;
        const optional = (declaration.questionToken !== undefined) || (initializer !== undefined);
        if (optional && ((initializer === undefined) || ((initializer.kind === SyntaxKind.Identifier) && (initializer.text === 'undefined')))) { return true; }
        return !this.csharpDeclarationHasValueScalar(declaration);
    }
    csharpDeclarationHasValueScalar(declaration): boolean {
        const checker: any = this.checkerOrUndefined();
        if (checker === undefined) {
            return true; // unknown: keep the helper
        }
        return this.csharpTypeHasValueScalar(checker.getTypeAtLocation(declaration));
    }
    // A numeric literal prints as an untyped C# constant that adapts to the operand on the other side. isEqual's integer branches round-trip through Convert.ToInt64, which an integer ...
    csharpNumericLiteralKind(node): string | undefined { const value = Number(node.text); if (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value))) { return undefined; } return 'number'; }
    // the C# type the declaration behind an identifier was printed with ('object' when the printer named none), or undefined when the identifier is not a printed local
    csharpDeclaredTypeOfBinding(node): string | undefined {
        const declaration: any = (this.checkerOrUndefined() as any)?.getSymbolAtLocation(node)?.valueDeclaration?.resolve();
        if (declaration?.kind === SyntaxKind.VariableDeclaration) { return this.getCSharpLocalType(declaration); }
        if (declaration?.kind === SyntaxKind.BindingElement) {
            return 'var'; // `const [a, b] = ...` prints `var a = ((IList<object>)...)[0]`
        }
        return undefined; // parameters are retyped after printing by the build script
    }
    // the C# operator family an operand belongs to: `==` compares two operands of one family by value, exactly like the isEqual branches those types take
    csharpValueEqualityKind(csharpType): string | undefined {
        switch (csharpType) {
        case 'string':
        case 'string?': return 'string';
        case 'bool':
        case 'bool?': return 'bool';
        case 'double':
        case 'double?': return 'double';
        case 'Int64':
        case 'long':
        case 'Int64?':
        case 'long?': return 'Int64';
        case 'int':
        case 'int?': return 'int';
        case 'number': return 'number'; // numeric literal, adapts to the numeric operand it is compared with
        }
        return undefined;
    }
    // `x == null` compiles — and matches isEqual — for reference types and nullable value types, but not for a non-nullable value type (double / bool / Int64 / int). Lists, dictionari...
    csharpIsNullComparableType(csharpType): boolean {
        if ((csharpType === undefined) || (csharpType === '') || (csharpType === 'null')) { return false; }
        if (csharpType.endsWith('?') || (csharpType === 'object') || (csharpType === 'string')) return true;
        return (this.csharpValueEqualityKind(csharpType) === undefined);
    }
    // `x == null` compiles and matches isEqual's null branch when x's printed type is a reference box or a nullable value type: the operand table's declared types, an optional paramet...
    csharpOperandIsNullComparable(node): boolean {
        const declaration = this.csharpParameterDeclaration(node);
        if ((declaration !== undefined) && this.csharpDeclarationPrintsNullComparable(declaration)) { return true; }
        return !this.csharpOperandIsValueTyped(node);
    }
    // the null-comparison rule's gate, stricter than csharpIsNullComparableType above: only a type the hook names (the emitted declaration's own text) is accepted, `object` / `var` in...
    csharpNullComparisonTypeIsProvable(csharpType): boolean {
        if ((csharpType === undefined) || (csharpType === '') || (csharpType === 'object') || (csharpType === 'var') || (csharpType === 'null')) { return false; }
        if (csharpType.endsWith('?')) { return true; }
        return CSHARP_NULL_COMPARISON_REFERENCE_HEADS.some((head) => csharpType.startsWith(head));
    }
    // TypeScript numbers and booleans are C# value types in this port (double / bool / Int64 / int), and the ccxt build script retypes some `object` declarations to exactly those from...
    csharpOperandIsValueTyped(node): boolean {
        if (node === undefined) { return true; }
        const checker: any = this.checkerOrUndefined();
        if (checker === undefined) { return true; }
        const type = checker.getTypeAtLocation(node);
        return this.csharpTypeHasValueScalar(type);
    }
    csharpTypeHasValueScalar(type): boolean {
        if (type === undefined) { return true; }
        const flags = type.flags;
        if (flags & TypeFlags.Union) { const members = type.getTypes?.() ?? []; return members.some((member) => this.csharpTypeHasValueScalar(member)); }
        return (flags & (TypeFlags.Number | TypeFlags.NumberLiteral | TypeFlags.Boolean | TypeFlags.BooleanLiteral)) !== 0;
    }
    // `x == "lit"` / `x != "lit"` prints natively when x is a read of a local whose printed declaration is a C# string: the printer's declared-local table, then the embedding build la...
    csharpDeclaredStringLiteralComparison(left, right, leftText: string, rightText: string, isEquality: boolean): string | undefined {
        const ident = isIdentifier(left) ? left : (isIdentifier(right) ? right : undefined);
        if ((ident === undefined) || !isStringLiteralLikeNode((ident === left) ? right : left)) { return undefined; }
        const declared = this.csharpDeclaredReadType(ident);
        if ((declared === undefined) || !this.csharpTypeIsStringType(declared)) { return undefined; }
        return isEquality ? `(${leftText} == ${rightText})` : `(${leftText} != ${rightText})`;
    }
    // the C# type the declaration behind a local read was printed with, or undefined: the printer's own declared-local table first, then the embedding build layer's answer for a decla...
    csharpDeclaredReadType(node): string | undefined {
        let named;
        try { named = this.csharpTypedLocalType(node); } catch (e) { named = undefined; }
        return (named !== undefined) ? named : this.csharpResolvedReadType(node);
    }
    // the embedding build layer's string answer for a read, or undefined (no resolver, it threw)
    csharpResolvedReadType(node): string | undefined {
        const resolver = this.csharpExpressionTypeResolver;
        if (typeof resolver !== 'function') { return undefined; }
        let resolved;
        try { resolved = resolver(node); } catch (e) { return undefined; }
        return (typeof resolved === 'string') ? resolved : undefined;
    }
    // the declared type of an identifier read, including this printer's own local table
    csharpDeclaredLocalType(node): string | undefined {
        const provided = this.csharpExpressionTypeResolver ? this.csharpExpressionTypeResolver(node) : undefined;
        if (provided !== undefined) { return provided; }
        const declaration = this.getChecker().getSymbolAtLocation(node)?.valueDeclaration?.resolve();
        if (declaration === undefined || !isVariableDeclaration(declaration) || declaration.name?.kind !== SyntaxKind.Identifier) { return undefined; }
        if (!this.csharpLocalTypes.has(declaration)) { this.csharpLocalTypes.set(declaration, this.getCSharpLocalType(declaration)); }
        const type = this.csharpLocalTypes.get(declaration);
        return (type === undefined || type === this.VAR_TOKEN) ? undefined : type;
    }
    // the C# type the embedding build layer declares for a read the printer can only call `object`: that layer retypes the declaration so its recorded type IS the printed one
    csharpDeclaredReadEqualityType(node, printerType: string | undefined): string | undefined {
        if ((printerType !== undefined) && (printerType !== this.VAR_TOKEN) && (printerType !== 'var')) { return printerType; }
        return this.csharpResolvedReadType(node) ?? printerType;
    }
    // `==` / `!=` in place of the isEqual wrapper when both operands are C# values of one family, or one side is null/undefined against a type `== null` compiles for. Both operands ar...
    printInlineEquality(left, right, leftText: string, rightText: string, isEquality: boolean): string | undefined {
        const stringComparison = this.csharpDeclaredStringLiteralComparison(left, right, leftText, rightText, isEquality);
        if (stringComparison !== undefined) { return stringComparison; }
        let leftType = this.csharpEqualityOperandType(left);
        let rightType = this.csharpEqualityOperandType(right);
        if ([ left, right ].every((n) => (n?.kind === SyntaxKind.Identifier) && (n.text !== 'undefined'))) {
            leftType = this.csharpDeclaredReadEqualityType(left, leftType);
            rightType = this.csharpDeclaredReadEqualityType(right, rightType);
        }
        // an operand the printer could not name (or only named `object`) is not a rejection by itself -- the value branch below re-reads its DECLARED scalar type
        if ((leftType === 'null') || (rightType === 'null')) {
            const [other, otherType, otherText] = (leftType === 'null') ? [right, rightType, rightText] : [left, leftType, leftText];
            if (!this.csharpIsNullComparableType(otherType) || !this.csharpOperandIsNullComparable(other)) {
                // a local whose emitted declaration names a nullable / reference type (sibling blocks may bind the name again: the checker picks this read's own declaration)
                if (!this.csharpNullComparisonTypeIsProvable(this.csharpDeclaredNullTestType(other))) { return undefined; }
                return isEquality ? `(${otherText} == null)` : `!(${otherText} == null)`;
            }
            return this.csharpNullComparison(otherText, isEquality);
        }
        // a read the printer's own tables could only call `object` still has the C# type its emitted DECLARATION carries -- a parameter the build layer's typing pass narrowed, a local ret...
        const leftKind = this.csharpValueEqualityKind(leftType);
        const rightKind = this.csharpValueEqualityKind(rightType);
        const leftReadKind = (leftKind !== undefined) ? leftKind : this.csharpDeclaredReadEqualityKind(left, leftType);
        const rightReadKind = (rightKind !== undefined) ? rightKind : this.csharpDeclaredReadEqualityKind(right, rightType);
        if ((leftReadKind === undefined) || (rightReadKind === undefined)) { return undefined; }
        // mixed numeric kinds are not equal in isEqual: `int` vs `double` takes the `(int)a == (int)b` branch and throws on the boxed double, so only a numeric literal may meet a differen...
        const numericKinds = [ 'double', 'Int64', 'int' ];
        const sameKind = (leftReadKind === rightReadKind);
        const literalVsNumeric = ((leftReadKind === 'number') && (numericKinds.indexOf(rightReadKind) >= 0)) || ((rightReadKind === 'number') && (numericKinds.indexOf(leftReadKind) >= 0));
        if (!sameKind && !literalVsNumeric) { return undefined; }
        return isEquality ? `(${leftText} == ${rightText})` : `(${leftText} != ${rightText})`;
    }
    // the value kind of an operand the printer could only call `object`: the type the read's declaration was PRINTED with (printer table -> build layer's read-type oracle -> the decla...
    csharpDeclaredReadEqualityKind(node, operandType: string | undefined): string | undefined {
        if ((operandType !== undefined) && (operandType !== '') && (operandType !== 'object')) {
            return undefined; // the printer named a non-value C# type: never a value comparison
        }
        if ((node?.kind !== SyntaxKind.Identifier) || (node.text === 'undefined')) {
            return undefined; // parameters of a written body / accesses / calls keep the helper
        }
        const declared = this.csharpDeclaredReadType(node) ?? this.csharpDeclaredLocalResolverType(node);
        return (declared === undefined) ? undefined : this.csharpValueEqualityKind(declared);
    }
    // a parameter the printed signature declares `bool` / `bool?` (csharpPrintedParamType): `==` against another bool / bool? read is the lifted operator, which answers isEqual's null...
    csharpPrintedBoolParamType(node): string | undefined {
        const printed = this.csharpPrintedParamType(node);
        return ((printed === 'bool') || (printed === 'bool?')) && !this.csharpParameterWrittenAnywhere(node) ? printed : undefined;
    }
    // `a === b` / `a !== b` with one side such a parameter and the other a bool / bool? local or parameter
    csharpPrintedBoolParamEquality(left, right, leftText: string, rightText: string, isEquality: boolean): string | undefined {
        if (!isIdentifier(left) || !isIdentifier(right)) { return undefined; }
        const kind = (n) => { const t = this.csharpPrintedBoolParamType(n) ?? this.csharpDeclaredReadType(n) ?? this.csharpDeclaredLocalResolverType(n); return ((t === 'bool') || (t === 'bool?')) ? t : undefined; };
        const [ l, r ] = [ kind(left), kind(right) ];
        if ((l === undefined) || (r === undefined) || ((l !== 'bool?') && (r !== 'bool?')) || ((this.csharpPrintedBoolParamType(left) === undefined) && (this.csharpPrintedBoolParamType(right) === undefined))) return undefined;
        return isEquality ? `(${leftText} == ${rightText})` : `!(${leftText} == ${rightText})`;
    }
    csharpDeclaredNullTestType(node): string | undefined {
        if (!isIdentifier(node) || (node.text === 'undefined')) { return undefined; }
        const declaration: any = this.checkerOrUndefined()?.getSymbolAtLocation(node)?.valueDeclaration?.resolve();
        if ((declaration === undefined) || !isVariableDeclaration(declaration) || !this.csharpIsSingleDeclarator(declaration)) { return undefined; }
        return this.csharpFinalDeclaredLocalType(declaration);
    }
    csharpNullComparison(text: string, isEquality: boolean) { return isEquality ? `(${text} == null)` : `(${text} != null)`; }
    // `isEqual(<numeric call>, N)` / `isEqual(N, <numeric call>)` -> `==` / `!=`: the call prints a concrete numeric kind, the literal adapts to it, and the operator matches isEqual's...
    csharpNativeNumericCallEquality(left, right, leftText: string, rightText: string, isEquality: boolean): string | undefined {
        const leftKind = this.csharpNumericCallKind(left);
        const rightKind = this.csharpNumericCallKind(right);
        const leftLiteral = (leftKind === undefined) ? this.csharpIntegerLiteralKind(left) : undefined;
        const rightLiteral = (rightKind === undefined) ? this.csharpIntegerLiteralKind(right) : undefined;
        const callOnLeft = (leftKind !== undefined) && (rightLiteral !== undefined) && this.csharpNumericKindHoldsLiteral(leftKind, rightLiteral);
        const callOnRight = (rightKind !== undefined) && (leftLiteral !== undefined) && this.csharpNumericKindHoldsLiteral(rightKind, leftLiteral);
        if (!callOnLeft && !callOnRight) { return undefined; }
        // both operands are printed once: the call is not duplicated
        return isEquality ? `(${leftText} == ${rightText})` : `(${leftText} != ${rightText})`;
    }
    // The C# numeric kind of an operand printed as `%` / `*` / `+` / `-` over two operands this printer can name in one family: C# types the result to that family. An operand that sti...
    csharpPrintedArithmeticKind(node, text: string): string | undefined {
        while (node?.kind === SyntaxKind.ParenthesizedExpression) { node = node.expression; }
        if (node?.kind !== SyntaxKind.BinaryExpression) { return undefined; }
        const op = node.operatorToken?.kind;
        if ((op !== SyntaxKind.PercentToken) && (op !== SyntaxKind.AsteriskToken) && (op !== SyntaxKind.PlusToken) && (op !== SyntaxKind.MinusToken)) { return undefined; }
        if (CSHARP_HELPER_ARITHMETIC_OPENERS.some((opener) => csharpStripOuterParens(text).startsWith(opener))) { return undefined; }
        const leftKind = this.csharpArithmeticOperandKind(this.csharpArithmeticOperandType(node.left));
        const rightKind = this.csharpArithmeticOperandKind(this.csharpArithmeticOperandType(node.right));
        if ((leftKind === undefined) || (rightKind === undefined)) { return undefined; }
        if ((leftKind === 'double') || (rightKind === 'double')) { return ((leftKind === 'double') && (rightKind === 'double')) ? 'double' : undefined; }
        return ((leftKind === 'int') && (rightKind === 'int')) ? 'int' : 'Int64';
    }
    // The numeric family of an arithmetic operand: a nullable spelling (`Int64?`) is the same family — the printed operator lifts, and null answers false in both `==` and isEqual. Any...
    csharpArithmeticOperandKind(csharpType: string | undefined): string | undefined {
        switch (csharpType) {
        case 'Int64':
        case 'long':
        case 'Int64?':
        case 'long?': return 'Int64';
        case 'int':
        case 'int?': return 'int';
        case 'double':
        case 'double?': return 'double';
        }
        return undefined;
    }
    // The C# type this printer gave a local's own DECLARATION: getCSharpLocalType is the function that printed the `<type> <name> =` prefix, so its answer IS the declaration type (the...
    csharpDeclaredLocalValueType(node): string | undefined {
        const declaration = this.csharpReceiverBinding(node);
        if (declaration?.kind !== SyntaxKind.VariableDeclaration || !this.csharpIsSingleDeclarator(declaration)) return undefined;
        const cached = this.csharpDeclaredLocalTypes.get(declaration);
        if (cached !== undefined) { return (cached === '') ? undefined : cached; }
        const type = this.getCSharpLocalType(declaration);
        const named = ((type === undefined) || (type === this.VAR_TOKEN)) ? '' : type;
        this.csharpDeclaredLocalTypes.set(declaration, named);
        return (named === '') ? undefined : named;
    }
    // the C# type of an arithmetic operand: the printer's own proof for the expression first, then the declaration type of the local it reads (a chain the embedding build layer typed)
    csharpArithmeticOperandType(node): string | undefined { const named = this.csharpExpressionTypeOf(node); return (named !== undefined) ? named : this.csharpDeclaredLocalValueType(node); }
    // two arithmetic kinds isEqual compares by value: the same family, or the two integer families (isEqual's ToInt64 branch and C#'s implicit int -> long promotion agree; a double ne...
    csharpArithmeticKindsCompare(leftKind: string, rightKind: string): boolean { if (leftKind === rightKind) { return true; } return (leftKind !== 'double') && (rightKind !== 'double'); }
    // `isEqual (<numeric arithmetic>, N)` -> `==` / `!=`: the printed expression is native C# arithmetic of one numeric kind, so an integer literal it holds exactly compares the way i...
    csharpNativeArithmeticEquality(left, right, leftText: string, rightText: string, isEquality: boolean): string | undefined {
        const modEquality = this.csharpNativeModEquality(left, right, isEquality);
        if (modEquality !== undefined) { return modEquality; }
        const leftKind = this.csharpPrintedArithmeticKind(left, leftText);
        const rightKind = this.csharpPrintedArithmeticKind(right, rightText);
        if ((leftKind !== undefined) && (rightKind !== undefined)) { if (leftKind !== rightKind) { return undefined; } return isEquality ? `(${leftText} == ${rightText})` : `(${leftText} != ${rightText})`; }
        if ((leftKind === undefined) && (rightKind === undefined)) { return undefined; }
        const arithmeticKind = (leftKind === undefined) ? rightKind : leftKind;
        const other = (leftKind === undefined) ? left : right;
        const literalKind = this.csharpIntegerLiteralKind(other);
        const literalText = (leftKind === undefined) ? leftText : rightText;
        // the arithmetic operand keeps its own operator (it binds tighter than `==`), so the wrapper's parentheses are the pair the comparison needs
        const arithmeticText = (leftKind === undefined) ? csharpStripOuterParens(rightText) : csharpStripOuterParens(leftText);
        if ((literalKind !== undefined) && this.csharpNumericKindHoldsLiteral(arithmeticKind, literalKind)) { return isEquality ? `(${arithmeticText} == ${literalText})` : `(${arithmeticText} != ${literalText})`; }
        // or a local whose DECLARATION this printer typed as a number of a comparable family: both sides are then C# numbers, where the helper's integer branch and the operator agree
        const operandKind = this.csharpArithmeticOperandKind(this.csharpDeclaredLocalValueType(other));
        if ((operandKind === undefined) || !this.csharpArithmeticKindsCompare(arithmeticKind, operandKind)) { return undefined; }
        return isEquality ? `(${arithmeticText} == ${literalText})` : `(${arithmeticText} != ${literalText})`;
    }
    // `isEqual (x % N, M)` for an Int64 / Int64? identifier `x`, a positive integer literal divisor of at most nine digits and an integer literal `M`: mod's double remainder converted...
    csharpNativeModEquality(left, right, isEquality: boolean): string | undefined {
        const [ modSide, literal ] = (this.csharpUnparenthesized(left)?.kind === SyntaxKind.BinaryExpression) ? [ left, right ] : [ right, left ];
        const mod = this.csharpUnparenthesized(modSide);
        if (mod?.kind !== SyntaxKind.BinaryExpression || mod.operatorToken.kind !== SyntaxKind.PercentToken || !isIdentifier(mod.left)) { return undefined; }
        const divisor = csharpLiteralNumericValue(mod.right);
        const expected = this.csharpIntegerLiteralKind(literal);
        if ((divisor === undefined) || !Number.isInteger(divisor) || (divisor <= 0) || (divisor > 999999999) || (expected === undefined)) { return undefined; }
        const type = this.csharpArithmeticOperandType(mod.left);
        const text = this.printNode(mod.left, 0);
        const remainder = ((type === 'Int64') || (type === 'long')) ? `((Int64)((double)${text} % ${divisor}))` : (((type === 'Int64?') || (type === 'long?')) ? `((Int64?)((double?)${text} % ${divisor}))` : undefined);
        if (remainder === undefined || !this.csharpNumericKindHoldsLiteral('Int64', expected)) { return undefined; }
        const printedLiteral = this.printNode(literal, 0);
        return isEquality ? `(${remainder} == ${printedLiteral})` : `(${remainder} != ${printedLiteral})`;
    }
    // The C# value kind of a call operand (or `x.length`) when its printed signature is numeric: `.indexOf`/`.length` (int) and safe* accessors from the printer's tables, `this.<name>...
    csharpNumericCallKind(node): string | undefined {
        const expression = node?.expression;
        if ((node?.kind === SyntaxKind.CallExpression)
            && (expression?.kind === SyntaxKind.PropertyAccessExpression)
            && (expression.expression?.kind === SyntaxKind.ThisKeyword)) {
            const named = CSHARP_NATIVE_NUMERIC_THIS_KINDS[expression.name?.text as string];
            // an unresolvable callee prints callDynamically(this, ...), which returns object
            if ((named !== undefined) && this.csharpCalleeResolves(node)) { return named; }
        }
        const named = this.csharpCallReturnType(node);
        return ((named === undefined) || (CSHARP_NUMERIC_VALUE_KINDS.indexOf(named) < 0)) ? undefined : named;
    }
    // The C# kind of an integer literal operand (`N` / `-N`), or undefined when the text is not an integer the literal holds exactly. isEqual round-trips through Convert.ToInt64 and t...
    csharpIntegerLiteralKind(node): string | undefined {
        let value;
        if (node?.kind === SyntaxKind.PrefixUnaryExpression) {
            if ((node.operator !== SyntaxKind.MinusToken) || (node.operand?.kind !== SyntaxKind.NumericLiteral)) { return undefined; }
            value = -Number(node.operand.text);
        } else if (node?.kind === SyntaxKind.NumericLiteral) { value = Number(node.text); } else { return undefined; }
        if (!Number.isSafeInteger(value)) { return undefined; }
        return ((value >= -2147483648) && (value <= 2147483647)) ? 'int' : 'long';
    }
    // a `long` literal has no implicit conversion to an `int` operand; every other pair converts the literal exactly, which is what isEqual's Convert.ToInt64 / Convert.ToDouble branch...
    csharpNumericKindHoldsLiteral(callKind: string, literalKind: string): boolean {
        if (callKind === 'int') { return literalKind === 'int'; }
        return (callKind.indexOf('Int64') === 0) || (callKind.indexOf('double') === 0);
    }
    // the concrete C# type of an expression the printer can name, or undefined: the embedding build layer's proof wins (it retypes locals the printer leaves `object`), then the printe...
    csharpExpressionTypeOf(node): string | undefined {
        const provided = this.csharpExpressionTypeResolver ? this.csharpExpressionTypeResolver(node) : undefined;
        if (provided !== undefined) { return provided; }
        if (isNumericLiteral(node)) {
            const value = Number(node.text);
            // wider literals are typed uint/long/ulong by the C# compiler, keep the helper
            return (Number.isInteger(value) && Math.abs(value) <= 2147483647) ? 'int' : undefined;
        }
        if (isPrefixUnaryExpression(node) && (node.operator === SyntaxKind.MinusToken) && isNumericLiteral(node.operand)) {
            const value = Number(node.operand.text);
            return (Number.isInteger(value) && (value <= 2147483647)) ? 'int' : undefined;
        }
        return this.csharpTypeOfInitializer(node);
    }
    // `const n = c ? 1999 : 1000` is typed `1999 | 1000` by the checker: every member is a number literal
    csharpOperandIsNumberLiteralUnion(operand): boolean {
        const checker: any = this.checkerOrUndefined();
        const type = checker?.getTypeAtLocation(operand);
        if (type?.flags !== TypeFlags.Union) { return false; }
        const members = type.getTypes?.() ?? [];
        return (members.length > 0) && members.every((member) => member.flags === TypeFlags.NumberLiteral);
    }
    csharpOperandIsPlainNumber(operand): boolean {
        const checker: any = this.checkerOrUndefined();
        if (checker === undefined) {
            return false; // in-memory program without a checker
        }
        const flags = checker.getTypeAtLocation(operand)?.flags;
        return (flags === TypeFlags.Number) || (flags === TypeFlags.NumberLiteral);
    }
    // `<`, `>`, `<=`, `>=` on two operands whose printed C# kind this printer can name (declaration, literal, known call signature — never the JS type) print natively: the helper appl...
    csharpNativeNumericComparison(node, identation): string | undefined {
        const token = CSHARP_NATIVE_COMPARISON_TOKENS[node.operatorToken.kind];
        if (token === undefined) { return undefined; }
        const nonNullString = (n) => {
            while (n?.kind === SyntaxKind.ParenthesizedExpression) { n = n.expression; }
            if ((n?.kind === SyntaxKind.StringLiteral) || (n?.kind === SyntaxKind.NoSubstitutionTemplateLiteral)) { return true; }
            const paramType = this.csharpPrintedParamType(n);
            if (paramType === 'string') { return true; }
            if (paramType === 'string?') {
                const decl: any = this.csharpReceiverBinding(n);
                if (decl?.kind === SyntaxKind.Parameter && decl.type?.kind === SyntaxKind.StringKeyword && !decl.questionToken && !decl.initializer) { return true; }
            }
            const t = this.csharpExpressionTypeOf(n) ?? this.csharpDeclaredLocalValueType(n);
            return t === 'string';
        };
        if (nonNullString(node.left) && nonNullString(node.right)) {
            return `(string.CompareOrdinal(${this.printNode(node.left, 0).trim()}, ${this.printNode(node.right, 0).trim()}) ${token} 0)`;
        }
        const [ leftKind, rightKind ] = this.csharpComparisonOperandKinds(node.left, node.right);
        if ((leftKind === undefined) || (rightKind === undefined)) { return undefined; }
        const integerPair = (CSHARP_INTEGER_KINDS.indexOf(leftKind) >= 0) && (CSHARP_INTEGER_KINDS.indexOf(rightKind) >= 0);
        if (!integerPair && ((leftKind !== rightKind) || (CSHARP_NUMERIC_KINDS.indexOf(leftKind) < 0))) { return this.csharpNativeNullableComparison(node, token, leftKind, rightKind); }
        if ((leftKind === 'double') && ((token === '<') || (token === '<='))) { return undefined; }
        const leftText = this.printNode(node.left, 0).trim();
        const rightText = this.printNode(node.right, 0).trim();
        if ((this.csharpExpressionTypeOf(node.left) === undefined) || (this.csharpExpressionTypeOf(node.right) === undefined)) {
            return '(' + leftText + ' ' + token + ' ' + rightText + ')'; // a field read: the helper call's own slot
        }
        return leftText + ' ' + token + ' ' + rightText;
    }
    // an ordered comparison with an Int64? / double? side: isGreaterThan answers true for (x, null) and false for (null, x), so the lifted operator (false on null) is exact when only ...
    csharpNativeNullableComparison(node, token: string, leftKind: string, rightKind: string): string | undefined {
        const base = (k: string) => k.replace('?', '');
        let leftNullable = leftKind.endsWith('?');
        let rightNullable = rightKind.endsWith('?');
        const integer = (CSHARP_INTEGER_KINDS.indexOf(base(leftKind)) >= 0) && (CSHARP_INTEGER_KINDS.indexOf(base(rightKind)) >= 0);
        const double = (base(leftKind) === 'double') && (base(rightKind) === 'double');
        if ((!leftNullable && !rightNullable) || (!integer && !double) || (double && ((token === '<') || (token === '<=')))) { return undefined; }
        const typed = (n) => (this.csharpExpressionTypeOf(n) ?? this.csharpNumericParamKind(n) ?? this.csharpDeclaredLocalValueType(n) ?? (isNumericLiteral(n) ? 'double' : undefined)) !== undefined;
        if (!typed(node.left) || !typed(node.right)) { return undefined; }
        let leftText = this.printNode(node.left, 0).trim();
        let rightText = this.printNode(node.right, 0).trim();
        // a side bound by a safeInteger literal default is never null: read it as its value
        if (leftNullable && this.csharpNeverNullInt64Read(node.left)) { [ leftText, leftNullable ] = [ `${leftText}.GetValueOrDefault()`, false ]; }
        if (rightNullable && this.csharpNeverNullInt64Read(node.right)) { [ rightText, rightNullable ] = [ `${rightText}.GetValueOrDefault()`, false ]; }
        if (!leftNullable && !rightNullable) { return leftText + ' ' + token + ' ' + rightText; }
        const liftedExact = (leftNullable !== rightNullable) && (leftNullable ? ((token === '>') || (token === '>=')) : ((token === '<') || (token === '<=')));
        if (!liftedExact) {
            // a second null test of the binding resets the C# flow state (CS8629): a dominating guard then no longer counts
            const proven = (side, text: string) => ((this.csharpNullTestCount(node, side) <= 1) || this.csharpSameExpressionNullTest(node, side)) ? this.csharpIntegralNonNullText(node, { kind: 'Int64?', node: side }, text) : undefined;
            leftText = leftNullable ? proven(node.left, leftText) : leftText;
            rightText = rightNullable ? proven(node.right, rightText) : rightText;
            if ((leftText === undefined) || (rightText === undefined)) { return undefined; }
        }
        return leftText + ' ' + token + ' ' + rightText;
    }
    // how many `x == null` / `x != null` style tests of the identifier's binding its enclosing function holds
    csharpNullTestCount(node, identifier): number {
        const symbol = this.checkerOrUndefined()?.getSymbolAtLocation(identifier);
        const scope = this.csharpEnclosingFunction(node);
        if ((symbol === undefined) || (scope === undefined)) { return Number.MAX_SAFE_INTEGER; }
        let count = 0;
        const visit = (n: any) => {
            if (isBinaryExpression(n) && (CSHARP_EQUALITY_TOKENS.indexOf(n.operatorToken.kind) >= 0)
                && [ [ n.left, n.right ], [ n.right, n.left ] ].some(([ a, b ]) => isIdentifier(a) && this.csharpSameBinding(a, symbol) && ((b.kind === SyntaxKind.NullKeyword) || (isIdentifier(b) && (b.text === 'undefined'))))) {
                count += 1;
            }
            n.forEachChild?.(visit);
        };
        visit(scope);
        return count;
    }
    csharpSameExpressionNullTest(node, identifier): boolean {
        const symbol = this.checkerOrUndefined()?.getSymbolAtLocation(identifier);
        return (symbol !== undefined) && this.csharpIntegralTestedInExpression(node, symbol);
    }
    // the two operand kinds of an ordered comparison; a hand-written numeric field (CSHARP_SCALAR_FIELD_KINDS) names its declared kind, and an integer literal beside a double field co...
    csharpComparisonOperandKinds(left, right): [ string | undefined, string | undefined ] {
        const fieldKind = (n) => {
            while (n?.kind === SyntaxKind.ParenthesizedExpression) { n = n.expression; }
            return (isPropertyAccessExpression(n) && (n.expression?.kind === SyntaxKind.ThisKeyword)
                && Object.prototype.hasOwnProperty.call(CSHARP_SCALAR_FIELD_KINDS, n.name?.text)) ? CSHARP_SCALAR_FIELD_KINDS[n.name.text] : undefined;
        };
        const localNumeric = (n) => {
            const t = this.csharpDeclaredLocalValueType(n);
            return ((t !== undefined) && ([ 'int', 'Int64', 'double', 'Int64?', 'double?' ].indexOf(t) >= 0)) ? t : undefined;
        };
        let leftKind = this.csharpExpressionTypeOf(left) ?? fieldKind(left) ?? this.csharpNumericParamKind(left) ?? localNumeric(left);
        let rightKind = this.csharpExpressionTypeOf(right) ?? fieldKind(right) ?? this.csharpNumericParamKind(right) ?? localNumeric(right);
        // a fractional literal is a C# double constant
        const fraction = (n) => (isNumericLiteral(n) && /^\d*\.\d+$/.test(n.text)) ? 'double' : undefined;
        leftKind = leftKind ?? fraction(left);
        rightKind = rightKind ?? fraction(right);
        if ((fieldKind(left) === 'double') && (rightKind === 'int') && isNumericLiteral(right)) {
            rightKind = 'double';
        } else if ((fieldKind(right) === 'double') && (leftKind === 'int') && isNumericLiteral(left)) { leftKind = 'double'; }
        return [ leftKind, rightKind ];
    }
    // a parameter read whose printed signature names a numeric kind (int / Int64 / double, nullable or not)
    csharpNumericParamKind(node): string | undefined {
        let printed = isIdentifier(node) ? (this.csharpPrintedParamType(node) ?? this.csharpShadowedNumericParamType(node)) : undefined;
        if ((printed === undefined) || (CSHARP_NUMERIC_VALUE_KINDS.indexOf(printed) < 0)) { return undefined; }
        // the recorded kind omits the `?` an optional parameter prints with
        const declaration = this.csharpParameterDeclaration(node);
        if (!printed.endsWith('?') && ((declaration === undefined) || this.csharpDeclarationPrintsNullComparable(declaration))) { printed += '?'; }
        return (CSHARP_NUMERIC_VALUE_KINDS.indexOf(printed) >= 0) ? printed : undefined;
    }
    // `Math.min/max (a, b)`: mathMin/mathMax read both boxes via Convert.ToDouble, return an ORIGINAL one (null if either is null); Math.Min/Max returns one numeric kind. Native only ...
    csharpNativeMathMinMax(node, name: string, parsedArg1: string, parsedArg2: string): string | undefined {
        return this.csharpNativeSameKindMinMax(node, name, parsedArg1, parsedArg2)
            ?? this.csharpNativeIntegralMinMax(node, name, parsedArg1, parsedArg2)
            ?? this.csharpNativeDoubleMinMax(node, name);
    }
    // Non-null double operand text: guarded `double?` local from safeNumber/safeFloat (finite, never NaN), or `(x == null) ? y : x` over such locals
    csharpIsSafeFiniteDoubleLocal(ident): boolean {
        const decl: any = this.csharpReceiverBinding(ident);
        if ((decl?.kind !== SyntaxKind.VariableDeclaration) || (decl.initializer === undefined)) { return false; }
        let init: any = decl.initializer;
        while (init !== undefined && isParenthesizedExpression(init)) { init = init.expression; }
        if (!isCallExpression(init) || !isPropertyAccessExpression(init.expression) || (init.expression.expression?.kind !== SyntaxKind.ThisKeyword)) { return false; }
        const m = init.expression.name?.text;
        return [ 'safeNumber', 'safeNumber2', 'safeNumberN', 'safeFloat', 'safeFloat2', 'safeFloatN' ].includes(m);
    }
    csharpDoubleNonNullText(call, expr): string | undefined {
        let n: any = expr;
        while (n !== undefined && isParenthesizedExpression(n)) { n = n.expression; }
        if (n === undefined) { return undefined; }
        if (isIdentifier(n)) {
            const kind = this.csharpExpressionTypeOf(n) ?? this.csharpDeclaredLocalValueType(n) ?? this.csharpPrintedParamType(n);
            if ((kind === 'double?') && this.csharpIsSafeFiniteDoubleLocal(n) && this.csharpNullGuardAdmitsRead(call, n)) { return `${this.printNode(n, 0).trim()}.Value`; }
            return undefined;
        }
        if (isConditionalExpression(n)) {
            let cond: any = n.condition;
            while (cond !== undefined && isParenthesizedExpression(cond)) { cond = cond.expression; }
            if (!isBinaryExpression(cond)) { return undefined; }
            const op = cond.operatorToken.kind;
            const isEq = (op === SyntaxKind.EqualsEqualsToken) || (op === SyntaxKind.EqualsEqualsEqualsToken);
            const isNe = (op === SyntaxKind.ExclamationEqualsToken) || (op === SyntaxKind.ExclamationEqualsEqualsToken);
            if (!isEq && !isNe) { return undefined; }
            const isNullLit = (e: any) => (e?.kind === SyntaxKind.NullKeyword) || (isIdentifier(e) && (e.text === 'undefined'));
            const tested = isIdentifier(cond.left) && isNullLit(cond.right) ? cond.left : (isIdentifier(cond.right) && isNullLit(cond.left) ? cond.right : undefined);
            if (tested === undefined) { return undefined; }
            const testedKind = this.csharpExpressionTypeOf(tested) ?? this.csharpDeclaredLocalValueType(tested) ?? this.csharpPrintedParamType(tested);
            if ((testedKind !== 'double?') || !this.csharpIsSafeFiniteDoubleLocal(tested)) { return undefined; }
            const sameTested = (e: any) => {
                let u: any = e;
                while (u !== undefined && isParenthesizedExpression(u)) { u = u.expression; }
                if (!isIdentifier(u) || (u.text !== tested.text)) { return false; }
                const sym = this.checkerOrUndefined()?.getSymbolAtLocation(tested);
                return (sym !== undefined) ? this.csharpSameBinding(u, sym) : true;
            };
            const xText = this.printNode(tested, 0).trim();
            if (isEq && sameTested(n.whenFalse)) {
                const fallback = this.csharpDoubleNonNullText(call, n.whenTrue);
                return (fallback !== undefined) ? `((${xText} == null) ? ${fallback} : ${xText}.Value)` : undefined;
            }
            if (isNe && sameTested(n.whenTrue)) {
                const fallback = this.csharpDoubleNonNullText(call, n.whenFalse);
                return (fallback !== undefined) ? `((${xText} != null) ? ${xText}.Value : ${fallback})` : undefined;
            }
        }
        return undefined;
    }
    csharpNativeDoubleMinMax(node, name: string): string | undefined {
        const args = node.arguments;
        if ((args?.length !== 2) || !this.csharpMinMaxResultIsPlainValue(node)) { return undefined; }
        const l = this.csharpDoubleNonNullText(node, args[0]);
        const r = this.csharpDoubleNonNullText(node, args[1]);
        return ((l !== undefined) && (r !== undefined)) ? `Math.${name}(${l}, ${r})` : undefined;
    }
    csharpNativeSameKindMinMax(node, name: string, parsedArg1: string, parsedArg2: string): string | undefined {
        const args = node.arguments;
        if ((args?.length !== 2) || !this.csharpMinMaxResultIsPlainValue(node)) { return undefined; }
        const leftKind = this.csharpExpressionTypeOf(args[0]);
        if ((leftKind === undefined) || (leftKind !== this.csharpExpressionTypeOf(args[1])) || (CSHARP_MINMAX_NATIVE_KINDS.indexOf(leftKind) < 0)) { return undefined; }
        if (!this.csharpOperandIsPlainNumber(args[0]) || !this.csharpOperandIsPlainNumber(args[1])) { return undefined; }
        return 'Math.' + name + '(' + parsedArg1 + ', ' + parsedArg2 + ')';
    }
    // the positions that take the primitive as the helper's box: assignment, argument, dictionary/list value, return and ternary arm all box an int the same way. A receiver, an `as`/`...
    csharpMinMaxResultIsPlainValue(node): boolean {
        if (this.csharpIsClassThrowArgument(node) || this.csharpIsDeleteKey(node)) { return false; }
        let parent = node.parent;
        while (parent !== undefined && isParenthesizedExpression(parent)) { parent = parent.parent; }
        if (parent === undefined || (isPropertyAccessExpression(parent) || isElementAccessExpression(parent) || isCallExpression(parent)) && parent.expression === node) return false;
        return (parent.kind !== SyntaxKind.AsExpression) && (parent.kind !== SyntaxKind.TypeAssertionExpression) && (parent.kind !== SyntaxKind.NonNullExpression);
    }
    // Native `%` and Math.Min/Max over declared integral operands: an integer literal or an identifier whose declared C# kind (local, narrowed core parameter) is int / Int64 / Int64?;...
    csharpIntegralOperand(node): { kind: string, node: any, literal: boolean, zero: boolean, small: boolean, literalKind?: string } | undefined {
        const unwrap = (n) => { while (isParenthesizedExpression(n) || (isAsExpression(n) && (n.type?.kind === SyntaxKind.NumberKeyword))) { n = n.expression; } return n; };
        let inner: any = unwrap(node);
        const signed: any = inner;
        const negative = isPrefixUnaryExpression(inner) && (inner.operator === SyntaxKind.MinusToken);
        if (negative) { inner = unwrap(inner.operand); }
        if (isNumericLiteral(inner)) {
            if (!/^\d{1,15}$/.test(inner.text)) { return undefined; }
            return { kind: 'literal', node: inner, literal: true, zero: !negative && (Number(inner.text) === 0),
                small: !negative && /^[1-9]\d{0,8}$/.test(inner.text), literalKind: this.csharpIntegerLiteralKind(negative ? signed : inner) };
        }
        // `this.parseToInt (<typed number>)` binds the non-null Int64 twin (operand position only)
        if (!negative && isCallExpression(inner) && ((inner.expression as any)?.expression?.kind === SyntaxKind.ThisKeyword)
            && ((inner.expression as any)?.name?.text === 'parseToInt') && this.csharpCalleeResolves(inner)) {
            if (this.csharpParseToIntBindsTypedTwin(inner)) {
                return { kind: 'Int64', node: inner, literal: false, zero: false, small: false };
            }
            if (this.csharpParseToIntDivNeverNull(inner)) {
                return { kind: 'Int64?', node: inner, literal: false, zero: false, small: false, nonNullCall: true };
            }
        }
        // `<Precise>.decimals`: the hand-written field is declared `Int64` (Exchange.Precise.cs)
        if (!negative && this.csharpIsPreciseDecimalsRead(inner) && this.csharpOperandIsPlainNumber(inner)) { return { kind: 'Int64', node: inner, literal: false, zero: false, small: false }; }
        // a nested `Math.min/max` this printer prints native is a non-null int / Int64 of its operands' kind
        const nested = negative ? undefined : this.csharpNativeMinMaxOperandKind(inner);
        if (nested !== undefined) { return { kind: nested, node: inner, literal: false, zero: false, small: false }; }
        if (negative || !isIdentifier(inner)) { return undefined; }
        const declared = this.csharpArithmeticOperandType(inner) ?? this.csharpShadowedNumericParamType(inner) ?? this.csharpParameterOperandType(inner);
        const kind = (declared === 'long') ? 'Int64' : declared;
        if ((kind !== 'int') && (kind !== 'Int64') && (kind !== 'Int64?')) { return undefined; }
        // a non-null kind needs the checker's plain number too; an Int64? read is proven by its null test
        if ((kind !== 'Int64?') && !this.csharpOperandIsPlainNumber(inner) && !this.csharpOperandIsNumberLiteralUnion(inner)) { return undefined; }
        return { kind, node: inner, literal: false, zero: false, small: false };
    }
    // the kind of a `Math.min/max (a, b)` operand that prints native (Math.Min/Max, never null): Int64 when either side is Int64 / Int64? or a long literal, int otherwise
    csharpNativeMinMaxOperandKind(node): string | undefined {
        const callee: any = isCallExpression(node) ? node.expression : undefined;
        if ((callee === undefined) || !isPropertyAccessExpression(callee) || (callee.expression.getText() !== 'Math') || ![ 'min', 'max' ].includes(callee.name.text) || (node.arguments.length !== 2)) return undefined;
        const left = this.csharpIntegralMinMaxOperand(node.arguments[0]);
        const right = this.csharpIntegralMinMaxOperand(node.arguments[1]);
        if ((left === undefined) || (right === undefined) || !/^Math\.M(?:in|ax)\(/.test(this.printNode(node, 0).trim())) { return undefined; }
        const wide = (o) => (o.literal ? (o.literalKind !== 'int') : (o.kind !== 'int'));
        return (wide(left) || wide(right)) ? 'Int64' : 'int';
    }
    csharpIsPreciseDecimalsRead(node): boolean {
        if (!isPropertyAccessExpression(node) || (node.name?.text !== 'decimals')) { return false; }
        const type: any = this.checkerOrUndefined()?.getTypeAtLocation(node.expression);
        return (type?.getSymbol?.()?.escapedName === 'Precise') && ((type.flags & TypeFlags.Union) === 0);
    }
    // `a % b` over Int64 / Int64? / literal operands (not two literals, divisor not 0 or a small positive literal): the lifted `%` is null exactly where mod's null branch is
    csharpNativeIntegralMod(node, leftText: string, rightText: string): string | undefined {
        const left = this.csharpIntegralOperand(node.left);
        const right = this.csharpIntegralOperand(node.right);
        if ((left === undefined) || (right === undefined) || (left.literal && right.literal) || right.zero || right.small) { return undefined; }
        const wide = (o) => o.literal || (o.kind === 'Int64') || (o.kind === 'Int64?');
        if (!wide(left) || !wide(right) || !this.csharpMinMaxResultIsPlainValue(node)) { return undefined; }
        return `(${leftText.trim()} % ${rightText.trim()})`;
    }
    // `Math.min/max (a, b)` over int / Int64 operands (a literal widens) and an Int64? identifier under an unbroken dominating null test (`.Value`); double keeps the helper (NaN, sign...
    csharpNativeIntegralMinMax(node, name: string, parsedArg1: string, parsedArg2: string): string | undefined {
        const args = node.arguments;
        if ((args?.length !== 2) || !this.csharpMinMaxResultIsPlainValue(node)) { return undefined; }
        const left = this.csharpIntegralMinMaxOperand(args[0]);
        const right = this.csharpIntegralMinMaxOperand(args[1]);
        if ((left === undefined) || (right === undefined) || (left.literal && right.literal)) { return undefined; }
        const base = (o) => o.kind.replace('?', '');
        if (left.literal !== right.literal) {
            const [ literal, other ] = left.literal ? [ left, right ] : [ right, left ];
            if ((base(other) === 'int') && (literal.literalKind !== 'int')) {
                return undefined; // a long literal widens an int operand's pair to long
            }
        } else if (base(left) !== base(right)) {
            // Math.Min(int, long) boxes a long where the helper hands back the original box: only an Int64? read (unboxed under its null proof) beside an int keeps the native form, and never ...
            if (((left.kind !== 'Int64?') && (right.kind !== 'Int64?')) || this.csharpMinMaxSinkIsNarrowInt(node)) { return undefined; }
        }
        // a shifted operand prints its own native `x - lit` over the identifier's non-null text
        const text = (o, printed: string) => {
            if (!o.shifted) { return this.csharpIntegralNonNullText(node, o, printed); }
            const id = this.csharpIntegralNonNullText(node, o, this.printNode(o.node, 0).trim());
            return (id === undefined) ? undefined : `(${id} ${o.shiftOp} ${o.shiftText})`;
        };
        const l = text(left, parsedArg1);
        const r = text(right, parsedArg2);
        if ((l !== undefined) && (r !== undefined)) { return `Math.${name}(${l}, ${r})`; }
        // assignment into a declared Int64? local, or single argument of `this.parseToInt(...)`: preserve null natively
        let up: any = node.parent;
        while ((up !== undefined) && isParenthesizedExpression(up)) { up = up.parent; }
        const inParseToInt = isCallExpression(up) && isPropertyAccessExpression(up.expression) && (up.expression.expression.kind === SyntaxKind.ThisKeyword) && (up.expression.name.text === 'parseToInt') && (up.arguments.length === 1);
        if (inParseToInt) {
            up = up.parent;
            while ((up !== undefined) && isParenthesizedExpression(up)) { up = up.parent; }
        }
        if (isConditionalExpression(up) && (up.condition !== node)) {
            up = up.parent;
            while ((up !== undefined) && isParenthesizedExpression(up)) { up = up.parent; }
        }
        const isInt64NullableAssign = isBinaryExpression(up) && (up.operatorToken.kind === SyntaxKind.EqualsToken)
            && isIdentifier(up.left) && ((this.csharpExpressionTypeOf(up.left) ?? this.csharpDeclaredLocalValueType(up.left)) === 'Int64?');
        if (isInt64NullableAssign || inParseToInt) {
            const nullLeft = (l === undefined) && !left.shifted && (left.kind === 'Int64?') && isIdentifier(left.node);
            const nullRight = (r === undefined) && !right.shifted && (right.kind === 'Int64?') && isIdentifier(right.node);
            if ((l !== undefined || nullLeft) && (r !== undefined || nullRight) && (nullLeft || nullRight)) {
                const lp = parsedArg1.trim();
                const rp = parsedArg2.trim();
                const cond = (nullLeft && nullRight) ? `(${lp} != null) && (${rp} != null)` : (nullLeft ? `${lp} != null` : `${rp} != null`);
                const lExpr = nullLeft ? `${lp}.Value` : l;
                const rExpr = nullRight ? `${rp}.Value` : r;
                return `((${cond}) ? (Int64?)Math.${name}(${lExpr}, ${rExpr}) : null)`;
            }
        }
        return undefined;
    }
    // a min/max operand: an integral operand, or `x + lit` / `x - lit` whose identifier is integral (its null proof is the identifier's); the shifted value keeps the identifier's kind
    csharpIntegralMinMaxOperand(node): any {
        const direct = this.csharpIntegralOperand(node);
        let inner: any = node;
        while (isParenthesizedExpression(inner)) { inner = inner.expression; }
        if ((direct !== undefined) || !isBinaryExpression(inner) || ((inner.operatorToken.kind !== SyntaxKind.PlusToken) && (inner.operatorToken.kind !== SyntaxKind.MinusToken))) { return direct; }
        const base = this.csharpIntegralOperand(inner.left);
        const shift = this.csharpIntegralOperand(inner.right);
        if ((base === undefined) || base.literal || (shift === undefined) || !shift.literal || !/^\d{1,9}$/.test(shift.node.text)) { return undefined; }
        return { ...base, shifted: true, shiftOp: (inner.operatorToken.kind === SyntaxKind.PlusToken) ? '+' : '-', shiftText: shift.node.text };
    }
    // `int x = Math.min (a, b)` / `x = Math.min (a, b)`: the sink is printed with a narrow integer type
    csharpMinMaxSinkIsNarrowInt(call): boolean {
        let value: any = call;
        while (value.parent !== undefined && isParenthesizedExpression(value.parent)) { value = value.parent; }
        const parent: any = value.parent;
        const narrow = (type: string | undefined) => [ 'int', 'uint', 'short', 'byte' ].indexOf(type as string) >= 0;
        if (isBinaryExpression(parent) && (parent.operatorToken.kind === SyntaxKind.EqualsToken) && (parent.right === value)) {
            return narrow(this.csharpExpressionTypeOf(parent.left)); // `x = Math.min (a, b)` on an int local
        }
        if (!isVariableDeclaration(parent) || parent.initializer !== value) { return false; }
        return narrow(this.csharpFinalDeclaredLocalType(parent) ?? this.getCSharpLocalType(parent));
    }
    // the operand text, `.Value` appended for a null-tested Int64? identifier; undefined when unproven
    csharpIntegralNonNullText(call, operand, printed: string): string | undefined {
        if (operand.kind !== 'Int64?') { return printed; }
        if (operand.nonNullCall) { return `${printed}.GetValueOrDefault()`; }
        let symbol: any;
        try { symbol = this.getChecker().getSymbolAtLocation(operand.node); } catch (e) { return undefined; }
        const guardedClean = (symbol !== undefined) && (this.csharpIntegralTestedInExpression(call, symbol)
            || this.csharpTernaryNullGuardAdmitsRead(call, symbol)
            || (!this.csharpIntegralBindingIsRewritten(symbol) && this.csharpNullGuardAdmitsRead(call, operand.node))
            || this.csharpRewrittenIntegralGuardAdmitsRead(call, operand.node, symbol));
        if (!guardedClean) {
            // the compiler cannot follow this proof (CS8629 on `.Value`); GetValueOrDefault gives the same value
            return ((symbol !== undefined) && this.csharpInt64BindingNeverNull(symbol)) ? `${printed}.GetValueOrDefault()` : undefined;
        }
        return `${printed}.Value`;
    }
    // `x` is non-null inside the false arm of `(x == null) ? a : b` or the true arm of `(x != null) ? a : b`
    csharpTernaryNullGuardAdmitsRead(node, symbol): boolean {
        let cur: any = node;
        while (cur !== undefined) {
            const p: any = cur.parent;
            if ((p === undefined) || this.csharpIsFunctionLike(p)) { return false; }
            if (isConditionalExpression(p)) {
                if ((cur === p.whenFalse) && this.csharpTestIsNonNullCheck(p.condition, symbol, false)) { return true; }
                if ((cur === p.whenTrue) && this.csharpTestIsNonNullCheck(p.condition, symbol, true)) { return true; }
            }
            cur = p;
        }
        return false;
    }
    // rewritten `Int64?` local read inside an enclosing `if (x != null)` / `else` of `if (x == null)` with no write to `x` between the guard and this statement
    csharpRewrittenIntegralGuardAdmitsRead(call, operandNode, symbol): boolean {
        const scope = this.csharpEnclosingFunction(call);
        if (scope === undefined) { return false; }
        let stmt: any = call;
        while ((stmt.parent !== undefined) && !isBlock(stmt.parent) && !isIfStatement(stmt.parent) && !isSourceFile(stmt.parent)) { stmt = stmt.parent; }
        const stmtStart = stmt.getStart();
        let current: any = call;
        while (current !== undefined) {
            const parent: any = current.parent;
            if ((parent === undefined) || this.csharpIsFunctionLike(parent)) { return false; }
            if (parent.kind === SyntaxKind.IfStatement) {
                const inThen = this.csharpContains(parent.thenStatement, current) && this.csharpTestIsNonNullCheck(parent.expression, symbol, true);
                const inElse = this.csharpContains(parent.elseStatement, current) && this.csharpTestIsNonNullCheck(parent.expression, symbol, false);
                if ((inThen || inElse) && !this.csharpReceiverWrittenBetween(scope, parent.expression.getEnd(), stmtStart, symbol)) {
                    // also ensure no write inside the same statement precedes the operand read (e.g. `x = Math.min(a, x)` writes `x` on the LHS AFTER evaluating the RHS)
                    const lhsAssignOnly = (stmt.kind === SyntaxKind.ExpressionStatement) && isBinaryExpression(stmt.expression)
                        && (stmt.expression.operatorToken.kind === SyntaxKind.EqualsToken) && this.csharpContains(stmt.expression.right, operandNode)
                        && !this.csharpReceiverWrittenBetween(scope, stmt.expression.right.getStart(), operandNode.getStart(), symbol);
                    if (lhsAssignOnly || !this.csharpReceiverWrittenBetween(scope, stmtStart, operandNode.getStart(), symbol)) { return true; }
                }
            }
            current = parent;
        }
        return false;
    }
    // a local never written after `x = this.safeInteger (o, k, <int literal>)` (safeInteger2 / safeIntegerN alike): SafeIntegerN answers the converted default on a missing key, null a...
    csharpInt64BindingNeverNull(symbol): boolean {
        let declaration: any;
        try { declaration = symbol?.valueDeclaration?.resolve(); } catch (e) { return false; }
        let init: any = declaration?.initializer;
        if ((declaration?.kind === SyntaxKind.VariableDeclaration) && (this.csharpIsIntegerLiteral(init) || this.csharpParseToIntLiteral(init)) && this.csharpInt64WritesNeverNull(symbol, declaration)) { return true; }
        // a parameter with an integer literal default prints a `<name> ??= <literal>;` prologue: non-null from there on
        if ((declaration?.kind === SyntaxKind.Parameter) && (declaration.dotDotDotToken === undefined) && (init !== undefined) && isNumericLiteral(init) && this.csharpIsIntegerLiteral(init) && this.csharpInt64WritesNeverNull(symbol, declaration)) return true;
        if ((declaration?.kind !== SyntaxKind.VariableDeclaration) || (init === undefined) || this.csharpIntegralBindingIsRewritten(symbol, true)) { return false; }
        while (isParenthesizedExpression(init)) { init = init.expression; }
        if (this.csharpParseToIntNeverNull(init)) { return true; }
        // `const x = y` initialized directly from a guarded non-null Int64? binding (e.g. `const startTime = since` inside `if (since !== undefined)`)
        if (isIdentifier(init) && (this.csharpIntegralOperand(init)?.kind === 'Int64?') && this.csharpNullGuardAdmitsRead(declaration, init)) { return true; }
        // `const x = cond ? a : b` where each arm is an int literal, a never-null Int64? binding, or a non-null parseToInt (including `y === undefined ? lit : this.parseToInt(y)`)
        if (isConditionalExpression(init)) {
            const armNeverNull = (arm: any, isFalseArm: boolean): boolean => {
                while ((arm !== undefined) && isParenthesizedExpression(arm)) { arm = arm.expression; }
                if (this.csharpIsIntegerLiteral(arm) || this.csharpParseToIntNeverNull(arm)) { return true; }
                if (isIdentifier(arm)) {
                    let armSym: any;
                    try { armSym = this.getChecker().getSymbolAtLocation(arm); } catch (e) { return false; }
                    if ((armSym !== undefined) && (armSym !== symbol) && this.csharpInt64BindingNeverNull(armSym)) { return true; }
                }
                if (isCallExpression(arm) && isPropertyAccessExpression(arm.expression) && (arm.expression.expression.kind === SyntaxKind.ThisKeyword) && (arm.expression.name.text === 'parseToInt') && (arm.arguments.length === 1)) {
                    let a0: any = arm.arguments[0];
                    while ((a0 !== undefined) && isParenthesizedExpression(a0)) { a0 = a0.expression; }
                    if (isIdentifier(a0)) {
                        let aSym: any;
                        try { aSym = this.getChecker().getSymbolAtLocation(a0); } catch (e) { return false; }
                        if ((aSym !== undefined) && this.csharpTestIsNonNullCheck(init.condition, aSym, !isFalseArm)) { return true; }
                    }
                }
                return false;
            };
            if (armNeverNull(init.whenTrue, false) && armNeverNull(init.whenFalse, true)) { return true; }
        }
        const callee: any = isCallExpression(init) ? init.expression : undefined;
        const position = ((callee !== undefined) && isPropertyAccessExpression(callee) && (callee.expression.kind === SyntaxKind.ThisKeyword))
            ? ({ 'safeInteger': 2, 'safeInteger2': 3, 'safeIntegerN': 2 })[callee.name.text] : undefined;
        if ((position === undefined) || (init.arguments.length !== position + 1)) { return false; }
        let fallback: any = init.arguments[position];
        if (isPrefixUnaryExpression(fallback) && (fallback.operator === SyntaxKind.MinusToken)) { fallback = fallback.operand; }
        return isNumericLiteral(fallback) && /^\d{1,15}$/.test(fallback.text);
    }
    csharpParseToIntLiteral(node): boolean {
        while ((node !== undefined) && isParenthesizedExpression(node)) { node = node.expression; }
        if (!isCallExpression(node) || !isPropertyAccessExpression(node.expression) || (node.expression.expression.kind !== SyntaxKind.ThisKeyword) || (node.expression.name.text !== 'parseToInt') || (node.arguments.length !== 1)) { return false; }
        return this.csharpIsIntegerLiteral(node.arguments[0]);
    }
    // `this.parseToInt (a / <non-zero int lit>)` where `a` is non-null integral (e.g. `(months + 11) / 12` after `if (months <= 12) return`)
    csharpParseToIntDivNeverNull(call): boolean {
        const callee: any = isCallExpression(call) ? call.expression : undefined;
        if ((callee === undefined) || !isPropertyAccessExpression(callee) || (callee.expression.kind !== SyntaxKind.ThisKeyword) || (callee.name.text !== 'parseToInt') || (call.arguments.length !== 1) || !this.csharpCalleeResolves(call)) return false;
        let arg: any = call.arguments[0];
        while (isParenthesizedExpression(arg)) { arg = arg.expression; }
        if (!isBinaryExpression(arg) || (arg.operatorToken.kind !== SyntaxKind.SlashToken)) { return false; }
        let rhs: any = arg.right;
        while (isParenthesizedExpression(rhs)) { rhs = rhs.expression; }
        if (!this.csharpIsIntegerLiteral(rhs) || (Number(rhs.getText()) === 0)) { return false; }
        return this.csharpExprIsNonNullIntegral(call, arg.left);
    }
    // true when `expr` evaluates to a non-null integer at `atNode` (literal, int/Int64, guarded/never-null Int64?, or `+ - *` over those)
    csharpExprIsNonNullIntegral(atNode, expr): boolean {
        while ((expr !== undefined) && isParenthesizedExpression(expr)) { expr = expr.expression; }
        if (expr === undefined) { return false; }
        if (this.csharpIsIntegerLiteral(expr)) { return true; }
        if (isBinaryExpression(expr) && [ SyntaxKind.PlusToken, SyntaxKind.MinusToken, SyntaxKind.AsteriskToken ].includes(expr.operatorToken.kind)) {
            return this.csharpExprIsNonNullIntegral(atNode, expr.left) && this.csharpExprIsNonNullIntegral(atNode, expr.right);
        }
        const op = this.csharpIntegralOperand(expr);
        if (op === undefined) { return false; }
        if ((op.kind === 'int') || (op.kind === 'Int64')) { return true; }
        return this.csharpIntegralNonNullText(atNode, op, 'v') !== undefined;
    }
    // `this.parseToInt (x)` that binds the non-null Int64 twin: x a typed number, `this.sum(...)` of non-null integrals, `this.handleOption(..., <int lit>)`, or a ternary of longs
    csharpParseToIntNeverNull(init): boolean {
        const callee: any = isCallExpression(init) ? init.expression : undefined;
        if ((callee === undefined) || !isPropertyAccessExpression(callee) || (callee.expression.kind !== SyntaxKind.ThisKeyword) || (callee.name.text !== 'parseToInt') || (init.arguments.length !== 1) || !this.csharpCalleeResolves(init)) return false;
        if (this.csharpParseToIntBindsTypedTwin(init) || this.csharpParseToIntDivNeverNull(init)) { return true; }
        let arg: any = init.arguments[0];
        while (isParenthesizedExpression(arg)) { arg = arg.expression; }
        if (this.csharpIsIntegerLiteral(arg)) { return true; }
        if (isCallExpression(arg) && isPropertyAccessExpression(arg.expression) && (arg.expression.expression.kind === SyntaxKind.ThisKeyword)) {
            const m = arg.expression.name.text;
            if ((m === 'handleOption') && (arg.arguments.length === 3) && this.csharpIsIntegerLiteral(arg.arguments[2])) { return true; }
            if ((m === 'sum') && (arg.arguments.length >= 2) && arg.arguments.every((a: any) => this.csharpExprIsNonNullIntegral(init, a))) { return true; }
        }
        if (!isConditionalExpression(arg)) { return false; }
        const armIsLong = (arm: any) => {
            while (isParenthesizedExpression(arm)) { arm = arm.expression; }
            if (this.csharpIsIntegerLiteral(arm)) { return true; }
            if (isCallExpression(arm) && isPropertyAccessExpression(arm.expression) && (arm.expression.expression.getText() === 'Math') && [ 'min', 'max' ].includes(arm.expression.name.text)) return /^Math\.M(?:in|ax)\(/.test(this.printNode(arm, 0).trim());
            return false;
        };
        return armIsLong(arg.whenTrue) && armIsLong(arg.whenFalse);
    }
    csharpIsIntegerLiteral(node): boolean {
        while ((node !== undefined) && isParenthesizedExpression(node)) { node = node.expression; }
        if ((node !== undefined) && isPrefixUnaryExpression(node) && (node.operator === SyntaxKind.MinusToken)) { node = node.operand; }
        return (node !== undefined) && isNumericLiteral(node) && /^\d{1,15}$/.test(node.text);
    }
    // `let x = <int literal>` whose every later write is a plain `=` of an integer literal or of an identifier a dominating null test admits: no write can put null into x
    csharpInt64WritesNeverNull(symbol, declaration): boolean {
        const scope = this.csharpEnclosingFunction(declaration);
        if (scope === undefined) { return false; }
        let sound = true;
        const visit = (n: any) => {
            if (!sound) { return; }
            if (isIdentifier(n) && (n !== declaration.name) && this.csharpSameBinding(n, symbol)) {
                let target: any = n;
                while ((target.parent !== undefined) && isParenthesizedExpression(target.parent)) { target = target.parent; }
                if (this.csharpIsWriteTarget(target)) {
                    const write: any = target.parent;
                    let value: any = isBinaryExpression(write) && (write.operatorToken.kind === SyntaxKind.EqualsToken) ? write.right : undefined;
                    while ((value !== undefined) && isParenthesizedExpression(value)) { value = value.expression; }
                    const isNonNullWriteVal = (v: any): boolean => {
                        if (v === undefined) { return false; }
                        if (this.csharpIsIntegerLiteral(v)) { return true; }
                        if (isIdentifier(v) && (this.csharpIntegralOperand(v)?.kind === 'Int64?') && this.csharpNullGuardAdmitsRead(write, v)) { return true; }
                        if (isCallExpression(v) && isPropertyAccessExpression(v.expression) && (v.expression.expression.kind === SyntaxKind.ThisKeyword) && (v.expression.name.text === 'parseToInt') && (v.arguments.length === 1)) {
                            let a0: any = v.arguments[0];
                            while ((a0 !== undefined) && isParenthesizedExpression(a0)) { a0 = a0.expression; }
                            if (this.csharpIsIntegerLiteral(a0)) { return true; }
                            if (isIdentifier(a0) && (this.csharpIntegralOperand(a0)?.kind === 'Int64?') && this.csharpNullGuardAdmitsRead(write, a0)) { return true; }
                            // `x = this.parseToInt (Math.min/max (x, y))` where `y` is non-null preserves x's non-null invariant
                            if (isCallExpression(a0) && isPropertyAccessExpression(a0.expression) && (a0.expression.expression?.getText?.() === 'Math') && [ 'min', 'max' ].includes(a0.expression.name?.text) && (a0.arguments.length === 2)) {
                                return a0.arguments.every((mArg: any) => {
                                    let ma: any = mArg;
                                    while ((ma !== undefined) && isParenthesizedExpression(ma)) { ma = ma.expression; }
                                    if (isIdentifier(ma) && this.csharpSameBinding(ma, symbol)) { return true; }
                                    return this.csharpExprIsNonNullIntegral(a0, ma);
                                });
                            }
                        }
                        return false;
                    };
                    sound = isNonNullWriteVal(value);
                } else if ((target.parent !== undefined) && (isArrayLiteralExpression(target.parent) || isObjectLiteralExpression(target.parent))) {
                    sound = !this.csharpIsWriteTarget(target.parent); // a destructuring write
                }
            }
            n.forEachChild(visit);
        };
        scope.forEachChild(visit);
        return sound;
    }
    // an Int64? identifier read whose binding csharpInt64BindingNeverNull proves (a safeInteger literal default, never rewritten)
    csharpNeverNullInt64Read(node): boolean {
        while (isParenthesizedExpression(node)) { node = node.expression; }
        // a parameter whose printed signature is `Int64?` (an `Int = <literal>` declaration) is that type in the body
        if (!isIdentifier(node) || ((this.csharpIntegralOperand(node)?.kind !== 'Int64?') && (this.csharpPrintedParamType(node) !== 'Int64?'))) { return false; }
        let symbol: any;
        try { symbol = this.getChecker().getSymbolAtLocation(node); } catch (e) { return false; }
        return (symbol !== undefined) && this.csharpInt64BindingNeverNull(symbol);
    }
    // `(a - b) > x` / `x < (a - b)` with x a never-null Int64? read and native integral arithmetic on the other side: subtract throws on a null operand where the lifted operator answe...
    csharpNeverNullArithmeticComparison(node): string | undefined {
        const token = CSHARP_NATIVE_COMPARISON_TOKENS[node.operatorToken.kind];
        if (token === undefined) { return undefined; }
        const greater = (token === '>') || (token === '>=');
        const [ arithmetic, bound ] = greater ? [ node.left, node.right ] : [ node.right, node.left ];
        if (!this.csharpNeverNullInt64Read(bound)) { return undefined; }
        // `(a - b)` over two integral identifiers (not `+`: add(x, null) answers x where the lifted `+` answers null)
        let inner: any = arithmetic;
        while (isParenthesizedExpression(inner)) { inner = inner.expression; }
        const integral = (n) => isIdentifier(n) && (this.csharpArithmeticOperandKind(this.csharpArithmeticOperandType(n)) === 'Int64');
        if (!isBinaryExpression(inner) || (inner.operatorToken.kind !== SyntaxKind.MinusToken) || !integral(inner.left) || !integral(inner.right)) { return undefined; }
        const arithmeticText = `(${this.printNode(inner.left, 0).trim()} - ${this.printNode(inner.right, 0).trim()})`;
        const boundText = `${this.printNode(bound, 0).trim()}.GetValueOrDefault()`;
        return greater ? `${arithmeticText} ${token} ${boundText}` : `${boundText} ${token} ${arithmeticText}`;
    }
    // `a + b` / `a - b` / `a / b` with a never-null Int64? side and an Int64 / int / integer-literal other side: add and subtract box the Int64 result the operator gives, divide the d...
    csharpNeverNullIntegralArithmetic(node, op): string | undefined {
        if ((op !== SyntaxKind.PlusToken) && (op !== SyntaxKind.MinusToken) && (op !== SyntaxKind.SlashToken)) { return undefined; }
        const sides = [ node.left, node.right ];
        const texts = sides.map((side) => {
            if (this.csharpNeverNullInt64Read(side)) { return `${this.printNode(side, 0).trim()}.GetValueOrDefault()`; }
            const o = this.csharpIntegralOperand(side);
            const plain = (o !== undefined) && (o.literal ? (o.literalKind !== undefined) : ((o.kind === 'Int64') || (o.kind === 'int')));
            return plain ? this.printNode(side, 0).trim() : undefined;
        });
        if ((texts[0] === undefined) || (texts[1] === undefined) || !sides.some((side) => this.csharpNeverNullInt64Read(side)) || !this.csharpMinMaxResultIsPlainValue(node)) { return undefined; }
        if (op === SyntaxKind.SlashToken) { return (this.csharpIntegralOperand(node.right)?.zero) ? undefined : `((double)${texts[0]} / ${texts[1]})`; }
        return `(${texts[0]} ${(op === SyntaxKind.PlusToken) ? '+' : '-'} ${texts[1]})`;
    }
    // the null test sits in the same expression as the read (`x == null ? a : f(x)`, `x != null && f(x)`)
    csharpIntegralTestedInExpression(call, symbol): boolean {
        let current: any = call;
        while (current.parent !== undefined) {
            const parent: any = current.parent;
            if ((parent.kind === SyntaxKind.ConditionalExpression) && (parent.condition !== current) && this.csharpTestIsNonNullCheck(parent.condition, symbol, parent.whenTrue === current)) { return true; }
            if ((parent.kind === SyntaxKind.BinaryExpression) && (parent.operatorToken.kind === SyntaxKind.AmpersandAmpersandToken) && (parent.right === current) && this.csharpTestIsNonNullCheck(parent.left, symbol, true)) return true;
            if (isBlock(parent) || isExpressionStatement(parent) || isReturnStatement(parent) || isIfStatement(parent) || (parent.kind === SyntaxKind.VariableDeclarationList) || this.csharpIsFunctionLike(parent)) return false;
            current = parent;
        }
        return false;
    }
    // `x = Math.min/max (x, <int literal>)` (either order) as the right side of a write to x: the self identifier
    csharpSelfMinMaxLiteralWrite(right): any {
        let call: any = right;
        while (isParenthesizedExpression(call)) { call = call.expression; }
        const assign: any = call?.parent;
        const callee: any = isCallExpression(call) ? call.expression : undefined;
        if ((callee === undefined) || !isPropertyAccessExpression(callee) || !isIdentifier(callee.expression) || (callee.expression.text !== 'Math')
            || ((callee.name.text !== 'min') && (callee.name.text !== 'max')) || (call.arguments.length !== 2)) {
            return undefined;
        }
        let target: any = assign;
        while ((target !== undefined) && isParenthesizedExpression(target)) { target = target.parent; }
        if ((target === undefined) || !isBinaryExpression(target) || (target.operatorToken.kind !== SyntaxKind.EqualsToken) || !isIdentifier(target.left)) { return undefined; }
        const [ a, b ] = call.arguments;
        const literal = (n: any) => isNumericLiteral(n) && /^\d{1,9}$/.test(n.text);
        const self = (n: any) => isIdentifier(n) && (n.text === (target.left as any).text);
        if ((self(a) && literal(b)) || (literal(a) && self(b))) { return self(a) ? a : b; }
        return undefined;
    }
    csharpSelfMinMaxWriteIsNative(right): boolean {
        const self = this.csharpSelfMinMaxLiteralWrite(right);
        if (self === undefined) { return false; }
        let symbol: any;
        try { symbol = this.getChecker().getSymbolAtLocation(self); } catch (e) { return false; }
        return (symbol !== undefined) && this.csharpInt64BindingNeverNull(symbol);
    }
    // `x = Math.min/max (a, b)` on an `Int64?` local where every operand (including `x` itself while being resolved) is an integer literal or an `int`/`Int64`/`Int64?` identifier (nullable operands emit `(cond ? (Int64?)Math.Min(...) : null)`)
    csharpGuardedMinMaxWriteIsNative(right): boolean {
        let call: any = right;
        while ((call !== undefined) && isParenthesizedExpression(call)) { call = call.expression; }
        if (!isCallExpression(call) || (call.arguments?.length !== 2) || !isPropertyAccessExpression(call.expression)
            || (call.expression.expression?.getText?.() !== 'Math') || ![ 'min', 'max' ].includes(call.expression.name?.text)) { return false; }
        const assign = right?.parent;
        const lhsSym = (isBinaryExpression(assign) && (assign.operatorToken.kind === SyntaxKind.EqualsToken) && isIdentifier(assign.left))
            ? this.checkerOrUndefined()?.getSymbolAtLocation(assign.left) : undefined;
        let lhsInit: any;
        try { lhsInit = lhsSym?.valueDeclaration?.resolve()?.initializer; } catch (e) { lhsInit = undefined; }
        const lhsNeverNullInit = this.csharpIsIntegerLiteral(lhsInit) || this.csharpParseToIntLiteral(lhsInit);
        return call.arguments.every((arg: any) => {
            let inner: any = arg;
            while ((inner !== undefined) && isParenthesizedExpression(inner)) { inner = inner.expression; }
            if (this.csharpIsIntegerLiteral(inner)) { return true; }
            if ((lhsSym !== undefined) && isIdentifier(inner) && this.csharpSameBinding(inner, lhsSym)) {
                return lhsNeverNullInit || this.csharpRewrittenIntegralGuardAdmitsRead(call, inner, lhsSym);
            }
            const op = this.csharpIntegralMinMaxOperand(arg);
            if (op === undefined) { return false; }
            return (this.csharpIntegralNonNullText(call, op, 'v') !== undefined) || (!op.shifted && (op.kind === 'Int64?') && isIdentifier(op.node));
        });
    }
    // any write to the binding in its function (destructuring targets included) voids a dominance proof
    csharpIntegralBindingIsRewritten(symbol, allowSelfMinMax = false): boolean {
        const declaration: any = symbol.valueDeclaration?.resolve();
        const scope = (declaration === undefined) ? undefined : this.csharpEnclosingFunction(declaration);
        if (scope === undefined) { return true; }
        let written = false;
        const visit = (n: any) => {
            if (written) { return; }
            if (isIdentifier(n) && (n !== declaration.name) && this.csharpSameBinding(n, symbol)) {
                let target: any = n;
                while ((target.parent !== undefined) && (isParenthesizedExpression(target.parent) || isArrayLiteralExpression(target.parent) || isObjectLiteralExpression(target.parent))) { target = target.parent; }
                written = this.csharpIsWriteTarget(target) && !(allowSelfMinMax && isBinaryExpression(target.parent) && (this.csharpSelfMinMaxLiteralWrite(target.parent.right) !== undefined));
            }
            n.forEachChild(visit);
        };
        scope.forEachChild(visit);
        return written;
    }
    csharpParseStringOperand(arg): any {
        let inner = arg;
        while (inner?.kind === SyntaxKind.ParenthesizedExpression) { inner = inner.expression; }
        if ((inner?.kind === SyntaxKind.AsExpression) && (inner.type?.kind === SyntaxKind.StringKeyword)) { inner = inner.expression; }
        while (inner?.kind === SyntaxKind.ParenthesizedExpression) { inner = inner.expression; }
        if (!isIdentifier(inner)) { return undefined; }
        const known = this.csharpPrintedParamType(inner) ?? this.csharpResolvedReadType(inner) ?? this.csharpDeclaredLocalResolverType(inner) ?? this.csharpSourceLocalType(inner);
        return ((known === 'string') || (known === 'string?')) ? inner : undefined;
    }
    csharpParseIntDoubleNullableOperand(arg): any {
        let inner = arg;
        while (inner?.kind === SyntaxKind.ParenthesizedExpression) { inner = inner.expression; }
        if ((inner?.kind !== SyntaxKind.AsExpression) || (inner.type?.kind !== SyntaxKind.AnyKeyword)) { return undefined; }
        inner = inner.expression;
        while (inner?.kind === SyntaxKind.ParenthesizedExpression) { inner = inner.expression; }
        if (!isIdentifier(inner)) { return undefined; }
        const known = this.csharpPrintedParamType(inner) ?? this.csharpResolvedReadType(inner) ?? this.csharpDeclaredLocalResolverType(inner) ?? this.csharpSourceLocalType(inner);
        return (known === 'double?') ? inner : undefined;
    }
    csharpNativeParseCall(node) {
        if (node?.kind !== SyntaxKind.CallExpression || !isIdentifier(node.expression)) { return undefined; }
        const callee = node.expression.text as string;
        if ((callee !== 'parseInt') && (callee !== 'parseFloat')) { return undefined; }
        const args = node.arguments;
        if (args === undefined || args.length !== 1) { return undefined; }
        if (!this.csharpCalleeIsGlobalFunction(node.expression)) {
            return undefined; // a locally declared function of the same name is not the helper
        }
        const literal = (callee === 'parseInt') ? csharpParseIntLiteralArgument(args[0]) : csharpParseFloatLiteralArgument(args[0]);
        if (literal !== undefined) { return literal; }
        const strArg = this.csharpParseStringOperand(args[0]);
        if (strArg !== undefined) {
            const file: any = node.getSourceFile?.();
            if (callee === 'parseInt') {
                const next = (file !== undefined) ? (this.csharpParseIntCounters.get(file) ?? 0) : 0;
                if (file !== undefined) { this.csharpParseIntCounters.set(file, next + 1); }
                return `(Int64.TryParse(${this.printNode(strArg, 0).trim()}, System.Globalization.NumberStyles.Integer, System.Globalization.CultureInfo.InvariantCulture, out Int64 __parsedInt${next}) ? (Int64?)__parsedInt${next} : null)`;
            }
            const next = (file !== undefined) ? (this.csharpParseFloatCounters.get(file) ?? 0) : 0;
            if (file !== undefined) { this.csharpParseFloatCounters.set(file, next + 1); }
            return `(double.TryParse(${this.printNode(strArg, 0).trim()}, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out double __parsedFloat${next}) ? (double?)__parsedFloat${next} : null)`;
        }
        if (callee === 'parseInt') {
            const dblArg = this.csharpParseIntDoubleNullableOperand(args[0]);
            if (dblArg !== undefined) {
                const name = this.printNode(dblArg, 0).trim();
                return `((${name} != null && !double.IsNaN(${name}.Value) && !double.IsInfinity(${name}.Value) && ${name}.Value >= (double)Int64.MinValue && ${name}.Value < 9223372036854775808.0) ? (Int64?)Convert.ToInt64(Math.Floor(${name}.Value)) : null)`;
            }
        }
        return undefined;
    }
    // `multiply(N, M)` over two unsigned numeric literals: two integers box the Int64 product (`NL * ML`, the same value while it is a safe integer); otherwise the helper multiplies t...
    csharpNativeLiteralProduct(left, right): string | undefined {
        if (!isNumericLiteral(left) || !isNumericLiteral(right)) { return undefined; }
        const leftText = left.text;
        const rightText = right.text;
        if (/^\d+$/.test(leftText) && /^\d+$/.test(rightText)) { const product = Number(leftText) * Number(rightText); return Number.isSafeInteger(product) ? `(${leftText}L * ${rightText}L)` : undefined; }
        const decimal = /^\d+(\.\d+)?$/;
        // IsInteger reads the product through Convert.ToDecimal, i.e. rounded to 15 significant digits
        const rounded = Number((Number(leftText) * Number(rightText)).toPrecision(15));
        if (!decimal.test(leftText) || !decimal.test(rightText) || Number.isInteger(rounded)) { return undefined; }
        return `(${leftText} * ${rightText})`;
    }
    // `a % b` prints `mod(a, b)`: the helper takes the double remainder and converts back to Int64. An Int32 dividend with a nonzero integer literal divisor is exact as double, so the...
    csharpNativeModExpression(left, right, leftText) {
        if (left?.kind !== SyntaxKind.Identifier) { return undefined; }
        const divisor = csharpLiteralNumericValue(right);
        if ((divisor === undefined) || !Number.isSafeInteger(divisor) || (divisor === 0)) return undefined;
        const kind = this.csharpExpressionTypeOf(left) ?? this.csharpNumericParamKind(left);
        if (kind === 'int') { return `((Int64)${leftText} % ${divisor}L)`; }
        if (kind === 'double?') { return `(${leftText} % ${divisor})`; }
        return undefined;
    }
    // `-x` prints `prefixUnaryNeg(ref x)`, whose typed overloads negate in place and return the same box (`a = -a; return a;`): a local declared int / Int64 / double binds one, so the...
    csharpNativeNegatedLocal(operand, leftSide) {
        if (operand?.kind !== SyntaxKind.Identifier || CSHARP_NUMERIC_KINDS.indexOf(this.csharpExpressionTypeOf(operand)) < 0) return undefined;
        return `(${leftSide} = -${leftSide})`;
    }
    // the C# type of a dictionary element read is `object`: isEqual compares the boxed element, which `as` + the operator reproduce exactly (any other box reads as null, where isEqual...
    csharpNativeElementLiteralEquality(left, right, leftText: string, rightText: string, isEquality: boolean): string | undefined {
        const elementIsLeft = this.csharpStringKeyedElementAccess(left);
        if (!elementIsLeft && !this.csharpStringKeyedElementAccess(right)) { return undefined; }
        const [element, literal] = elementIsLeft ? [left, right] : [right, left];
        const isBoolLiteral = (literal.kind === SyntaxKind.TrueKeyword) || (literal.kind === SyntaxKind.FalseKeyword);
        const isStringLiteral = isStringLiteralLikeNode(literal);
        if (!isBoolLiteral && !isStringLiteral || this.csharpDictionaryReceiverType(element.expression) === undefined) return undefined;
        const wanted = isBoolLiteral ? CSHARP_SCALAR_ELEMENT_BOOL : CSHARP_SCALAR_ELEMENT_STRING;
        if ((this.csharpScalarElementKinds(element) & wanted) === 0) { return undefined; }
        const token = isEquality ? '==' : '!=';
        if (isStringLiteral && (String(literal.text).trim() !== '') && !isNaN(Number(String(literal.text).trim()))) {
            return undefined; // isEqual's double/decimal branches coerce a numeric string
        }
        const cast = isBoolLiteral ? 'bool?' : 'string';
        const castElement = `(${elementIsLeft ? leftText : rightText} as ${cast})`;
        const otherText = elementIsLeft ? rightText : leftText;
        return elementIsLeft ? `(${castElement} ${token} ${otherText})` : `(${otherText} ${token} ${castElement})`;
    }
    // `isEqual (x, "lit")` -> `x == "lit"` when x's emitted declaration (csharpLocalTypeOf) is a string, and `isEqual (x, null)` -> `x == null` when it is a provable typed reference o...
    csharpLiteralEquality(left, right, leftText: string, rightText: string, isEquality: boolean): string | undefined {
        const leftString = isStringLiteral(left);
        const stringOperand = (leftString !== isStringLiteral(right)) ? (leftString ? right : left) : undefined;
        if ((stringOperand?.kind === SyntaxKind.Identifier) && [ 'string', 'string?' ].includes(this.csharpLocalTypeOf(stringOperand))) { return `${leftText} ${isEquality ? '==' : '!='} ${rightText}`; }
        const leftNull = this.csharpOperandIsNullLiteral(left);
        const nullOperand = (leftNull !== this.csharpOperandIsNullLiteral(right)) ? (leftNull ? right : left) : undefined;
        if ((nullOperand?.kind === SyntaxKind.Identifier) && this.csharpNullComparisonTypeIsProvable(this.csharpNullComparisonTypeOf(nullOperand))) return this.csharpNullComparison(leftNull ? rightText : leftText, isEquality);
        return undefined;
    }
    // [x, d] = this.method()
    csharpArrayDestructuringAssignment(left, right, identation) {
        const arrayBindingPatternElements = left.elements;
        const parsedArrayBindingElements = arrayBindingPatternElements.map((e) => this.printNode(e, 0));
        const syntheticName = parsedArrayBindingElements.join("") + "Variable";
        // when the holder's C# type is known (see csharpDestructuringTempType), declare the holder with it and index it directly: `((IList<object>)holder)[i]` names nothing new
        const holderType = this.csharpDestructuringTempType(right);
        const tupleSlots = this.csharpTupleHolderSlotTypes(holderType, arrayBindingPatternElements.length);
        const tempType = (this.csharpIsTupleHolderType(holderType) && (tupleSlots === undefined)) ? undefined : holderType;
        const tempExpression = this.printNode(right, 0);
        const tempCast = (tempType && this.csharpDestructuringTempNeedsCast(right, tempExpression)) ? `(${tempType})` : '';
        let arrayBindingStatement = tempType ? `${tempType} ${syntheticName} = ${tempCast}${tempExpression};\n` : `var ${syntheticName} = ${tempExpression};\n`;
        const boolSlot = this.csharpBoolOptionSlotWriteIsTyped(left);
        parsedArrayBindingElements.forEach((e, index) => {
            const slotCast = (boolSlot && (index === 0)) ? '(bool)' : '';
            const statement = this.getIden(identation) + ((tupleSlots !== undefined) ? `${e} = ${syntheticName}.Item${index + 1}`
                : (tempType ? `${e} = ${slotCast}${syntheticName}[${index}]` : `${e} = ${slotCast}((IList<object>)${syntheticName})[${index}]`));
            // printStatement adds the last ;
            arrayBindingStatement += statement + ((index < parsedArrayBindingElements.length - 1) ? ";\n" : "");
        });
        return arrayBindingStatement;
    }
    printCustomBinaryExpressionIfAny(node, identation) {
        const left = node.left;
        const right = node.right;
        const op = node.operatorToken.kind;
        if (left.kind === SyntaxKind.TypeOfExpression) { const typeOfExpression = this.handleTypeOfInsideBinaryExpression(node, identation); if (typeOfExpression) { return typeOfExpression; } }
        if (op === SyntaxKind.EqualsToken && left.kind === SyntaxKind.ArrayLiteralExpression) { return this.csharpArrayDestructuringAssignment(left, right, identation); }
        if (op === SyntaxKind.EqualsToken && isObjectLiteralExpression(right) && right.properties.length === 0 && this.csharpCacheMapMember(left) !== undefined) { return `${this.printNode(left, 0)} = new Dictionary<string, ccxt.pro.ArrayCache>() {}`; }
        if (op === SyntaxKind.InKeyword) { return this.csharpNativeInExpression(left, right) ?? `inOp(${this.printNode(right, 0)}, ${this.printNode(left, 0)})`; }
        // only print the operands when this op is actually handled here; otherwise the base printBinaryExpression prints them, and doing it eagerly means every unhandled binary expression...
        if (op === SyntaxKind.PlusEqualsToken || op === SyntaxKind.MinusEqualsToken || op in this.binaryExpressionsWrappers) {
            const nativeComparison = this.csharpNativeNumericComparison(node, identation) ?? this.csharpNeverNullArithmeticComparison(node);
            if (nativeComparison !== undefined) { return nativeComparison; }
            const leftText = this.printNode(left, 0);
            const rightText = this.printNode(right, 0);
            if (op === SyntaxKind.PlusEqualsToken) {
                // `x += v` IS `x = add (x, v)`; on a non-null string left the same concatenation prints natively (add(string, *) never answers null either)
                if (this.csharpNonNullStringOperandType(left) === 'string') { return `${leftText} = (${leftText} + (${rightText}))`; }
                const objectStringAppend = this.csharpObjectStringConcat(left, [ right ]);
                if (objectStringAppend !== undefined) { return `${leftText} = ${objectStringAppend}`; }
                return `${leftText} = add(${leftText}, ${rightText})`;
            }
            if (op === SyntaxKind.MinusEqualsToken) { return `${leftText} = subtract(${leftText}, ${rightText})`; }
            const isEquality = (op === SyntaxKind.EqualsEqualsToken) || (op === SyntaxKind.EqualsEqualsEqualsToken);
            const isDifference = (op === SyntaxKind.ExclamationEqualsToken) || (op === SyntaxKind.ExclamationEqualsEqualsToken);
            if (isEquality || isDifference) {
                // strongest proof first: string-literal and null-literal equality over a hook-typed operand, then the printer's own inlining rules; anything none can name keeps isEqual
                const native = this.csharpLiteralEquality(left, right, leftText, rightText, isEquality)
                    ?? this.printInlineEquality(left, right, leftText, rightText, isEquality)
                    ?? this.csharpPrintedBoolParamEquality(left, right, leftText, rightText, isEquality)
                    ?? this.csharpNativeScalarFieldEquality(left, right, leftText, rightText, isEquality)
                    ?? this.csharpNativeModLiteralEquality(left, right, isEquality)
                    ?? this.csharpNativeArithmeticEquality(left, right, leftText, rightText, isEquality)
                    ?? this.csharpNativeElementLiteralEquality(left, right, leftText, rightText, isEquality)
                    ?? this.csharpNativeNumericCallEquality(left, right, leftText, rightText, isEquality);
                if (native !== undefined) { return native; }
            }
            // `add (x, y)` -> `(x + y)`: the build layer's hook (declarations it retypes after printing), then the printer's own proof (same-class typed returns + literals), then an object/st...
            const spine = (op === SyntaxKind.PlusToken) ? this.csharpPlusSpine(node) : undefined;
            // a chain over a read the build layer types `string?` but leaves to the guarded form keeps the untyped local's add(object, object) value; the native rules below would drop its null
            if (spine !== undefined && isIdentifier(spine.base) && this.csharpGuardedStringConcatLocal(spine.base)) {
                const guardedChain = this.csharpObjectStringConcat(spine.base, spine.rights);
                if (guardedChain !== undefined) { return guardedChain; }
            }
            const nativeOperator = this.csharpNeverNullIntegralArithmetic(node, op) ?? ((op === SyntaxKind.PlusToken)
                ? (this.csharpNativeStringConcat(left, right, leftText, rightText)
                    ?? this.csharpPrinterStringConcat(left, right, leftText, rightText)
                    ?? ((spine === undefined) ? undefined : (this.csharpObjectStringConcat(spine.base, spine.rights) ?? this.csharpTypeofStringParamConcat(spine.base, spine.rights))))
                : (op === SyntaxKind.AsteriskToken) ? (this.csharpNativeLiteralProduct(left, right) ?? this.csharpNativeFloorProduct(node, left, right))
                    : (op === SyntaxKind.PercentToken) ? (this.csharpNativeIntegralMod(node, leftText, rightText) ?? this.csharpNativeModExpression(left, right, leftText))
                        : undefined);
            if (nativeOperator !== undefined) { return nativeOperator; }
            const [open, close] = this.binaryExpressionsWrappers[op];
            return `${open}${leftText}, ${rightText}${close}`;
        }
        return undefined;
    }
    // `Math.floor (a / b) * c` over proven integral operands -> `((Int64)Math.Floor(((double)a / b)) * c)`
    csharpNativeFloorProduct(node, left, right): string | undefined {
        if (!this.csharpMinMaxResultIsPlainValue(node)) { return undefined; }
        let floorCall: any = left;
        while (floorCall !== undefined && isParenthesizedExpression(floorCall)) { floorCall = floorCall.expression; }
        if (!isCallExpression(floorCall) || (floorCall.arguments?.length !== 1)
            || !isPropertyAccessExpression(floorCall.expression) || !isIdentifier(floorCall.expression.expression)
            || (floorCall.expression.expression.text !== 'Math') || (floorCall.expression.name?.text !== 'floor')) { return undefined; }
        let div: any = floorCall.arguments[0];
        while (div !== undefined && isParenthesizedExpression(div)) { div = div.expression; }
        if (!isBinaryExpression(div) || (div.operatorToken.kind !== SyntaxKind.SlashToken)) { return undefined; }
        const num = this.csharpIntegralOperand(div.left);
        const den = this.csharpIntegralOperand(div.right);
        const mul = this.csharpIntegralOperand(right);
        if ((num === undefined) || (den === undefined) || (mul === undefined) || den.zero) { return undefined; }
        const numText = this.csharpIntegralNonNullText(node, num, this.printNode(div.left, 0).trim());
        const denText = this.csharpIntegralNonNullText(node, den, this.printNode(div.right, 0).trim());
        const mulText = this.csharpIntegralNonNullText(node, mul, this.printNode(right, 0).trim());
        if ((numText === undefined) || (denText === undefined) || (mulText === undefined)) { return undefined; }
        return `((Int64)Math.Floor(((double)${numText} / ${denText})) * ${mulText})`;
    }
    printMathFloorCall(node, identation, parsedArg = undefined) { return `(Math.Floor(Double.Parse((${parsedArg}).ToString())))`; }
    printMathRoundCall(node, identation, parsedArg = undefined) { return `Math.Round(Convert.ToDouble(${parsedArg}))`; }
    printMathCeilCall(node, identation, parsedArg = undefined) { return `Math.Ceiling(Convert.ToDouble(${parsedArg}))`; }
    printNumberIsIntegerCall(node: any, identation: any, parsedArg?: any) { return `((${parsedArg} is int) || (${parsedArg} is long) || (${parsedArg} is Int32) || (${parsedArg} is Int64))`; }
    // the emitted C# type of an identifier operand of a null comparison, installed by build/csharp-local-types.js from the PRINTED declaration lines (retyped after printing, so the pr...
    csharpNullComparisonTypeOf(node): string | undefined { return undefined; }
    // `-x` on a local declared `double?` (a safeNumber read) inside a non-null guard on x (`if (x !== undefined)`, `x !== undefined && ...`, early exit). The guard proves the box is a...
    csharpGuardedNullableNegation(node, csharpType: string): boolean {
        if (csharpType !== 'double?' || !isPrefixUnaryExpression(node) || (node.operator !== SyntaxKind.MinusToken) || !isIdentifier(node.operand)) return false;
        return this.csharpNullGuardAdmitsRead(node, node.operand);
    }
    // `-x` on a local the TypeScript declares `int` that prints `Int64?` (a parseToInt read): the lifted negation in place is the typed helper body; a null now stays null as in Go / J...
    csharpDeclaredIntNegation(node, declaration, csharpType: string | undefined): boolean {
        if ((csharpType !== 'Int64?') || (declaration?.type?.getText?.()?.trim() !== 'int')) { return false; }
        return isPrefixUnaryExpression(node) && (node.operator === SyntaxKind.MinusToken) && isIdentifier(node.operand);
    }
    // the C# type the local's printed declaration finally carries; an embedding build layer that retypes `object x = ...` after printing overrides this with its own (final) answer
    csharpFinalDeclaredLocalType(declaration): string | undefined { return this.getCSharpLocalType(declaration); }
    csharpNativeNegatedNullableLocal(node, leftSide: string): string | undefined {
        const operand = node.operand;
        if (!isIdentifier(operand)) { return undefined; }
        // the prefix the declaration printed (`double? x = ...`): the printer's own decision, or the embedding build layer's wrapped one; a declaration list of several bindings prints `ob...
        const declaration: any = this.getChecker().getSymbolAtLocation(operand)?.valueDeclaration?.resolve();
        if (declaration && (declaration.kind === SyntaxKind.Parameter) && [ 'Int64?', 'Int64', 'double' ].includes(this.csharpPrintedParamType(operand) ?? '')) {
            return `(-${leftSide})`;
        }
        if (!declaration || !isVariableDeclaration(declaration) || ((declaration.parent as any)?.declarations?.length !== 1)) { return undefined; }
        const declared = this.csharpFinalDeclaredLocalType(declaration);
        if (!this.csharpGuardedNullableNegation(node, declared) && !this.csharpDeclaredIntNegation(node, declaration, declared)) { return undefined; }
        return `(${leftSide} = -${leftSide})`;
    }
    // ==== string concatenation and string-typed returns ====
    // a `string?` local read as the LEFT of `+` where a non-null proof dominates the read and the right operand prints a string: add(string, object) and add(object, object) agree ther...
    csharpGuardedStringConcatRead(node): boolean {
        let value = node;
        while (value.parent && (value.parent.kind === SyntaxKind.ParenthesizedExpression)) { value = value.parent; }
        const parent = value.parent;
        if (parent?.kind !== SyntaxKind.BinaryExpression || (parent.left !== value) || (parent.operatorToken?.kind !== SyntaxKind.PlusToken) || !this.csharpConcatOperandPrintsString(parent.right, 0, true)) return false;
        return this.csharpNullGuardAdmitsRead(node, node);
    }
    printCustomDefaultValueIfNeeded(node) {
        if (isArrayLiteralExpression(node) || isObjectLiteralExpression(node) || isStringLiteral(node) || isBooleanLiteral(node) || isNumericLiteral(node)) { return this.UNDEFINED_TOKEN; }
        // convert x: number = undefined (invalid) into x = -1 (valid)
        if (node?.text === "undefined" && this.getChecker().getTypeAtLocation(node?.parent)?.flags === TypeFlags.Number) { return this.UNDEFINED_TOKEN; }
        return undefined;
    }
    printFunctionBody(node, identation) {
        const shadows = this.csharpCoreArgShadows(node);
        if (shadows.length === 0) { return this.printFunctionBodyUnshadowed(node, identation); }
        const previous = this.csharpActiveShadows;
        this.csharpActiveShadows = new Map<Node, string>(previous);
        for (const param of shadows) { this.csharpActiveShadows.set(param, param.name.text + 'Var'); }
        let body;
        try { body = this.printFunctionBodyUnshadowed(node, identation); } finally { this.csharpActiveShadows = previous; }
        const open = this.getBlockOpen(identation);
        const lines = shadows.map((param) => `${this.getIden(identation + 1)}object ${param.name.text}Var = ${param.name.text};\n`).join('');
        return body.startsWith(open) ? open + lines + body.slice(open.length) : body;
    }
    printFunctionBodyUnshadowed(node, identation) {
        // a body with parameters prints statement by statement, so the Promise.all plan is made here
        this.csharpPromiseAllPlanBlock(node?.body);
        this.csharpPromiseAllTypedPlanFunction(node);
        // check if there is any default parameter to initialize
        const funcParams = node.parameters;
        const initParams = [];
        if (funcParams.length > 0) {
            const body = node.body.statements;
            const first = body.length > 0 ? body[0] : [];
            const remaining = body.length > 0 ? body.slice(1): [];
            let firstStatement = this.printNode(first, identation + 1);
            const remainingString = remaining.map((statement) => this.printNode(statement, identation + 1)).join("\n");
            funcParams.forEach((param) => {
                const initializer = param.initializer;
                if (initializer) {
                    if (isArrayLiteralExpression(initializer)) { initParams.push(`${this.printNode(param.name, 0)} ??= new List<object>();`); }
                    if (isObjectLiteralExpression(initializer)) { initParams.push(`${this.printNode(param.name, 0)} ??= new Dictionary<string, object>();`); }
                    if (isNumericLiteral(initializer) || isStringLiteral(initializer) || isBooleanLiteral(initializer)) { initParams.push(`${this.printNode(param.name, 0)} ??= ${this.printNode(initializer, 0)};`); }
                }
            });
            if (initParams.length > 0) {
                const defaultInitializers = initParams.map( l => this.getIden(identation+1) + l ).join("\n") + "\n";
                const bodyParts = firstStatement.split("\n");
                const commentPart = bodyParts.filter(line => this.isComment(line));
                const isComment = commentPart.length > 0;
                if (isComment) {
                    const commentPartString = commentPart.map((c) => this.getIden(identation+1) + c.trim()).join("\n");
                    const firstStmNoComment = bodyParts.filter(line => !this.isComment(line)).join("\n");
                    firstStatement = commentPartString + "\n" + defaultInitializers + firstStmNoComment;
                } else {
                    firstStatement = defaultInitializers + firstStatement;
                }
            }
            const blockOpen = this.getBlockOpen(identation);
            const blockClose = this.getBlockClose(identation);
            firstStatement = remainingString.length > 0 ? firstStatement + "\n" : firstStatement;
            return blockOpen + firstStatement + remainingString + blockClose;
        }
        return super.printFunctionBody(node, identation);
    }
    // A non-async method annotated `: string` / `: Str` returns `string?` (one runtime type with `string`; the nullable spelling keeps a caller's null test meaningful, else CS8073). A...
    csharpStringReturnType(node): string | undefined {
        return this.csharpAnnotatedReturnType(node, this.csharpStringReturnTypes, (n) => this.csharpStringReturnType(n), (members) => {
            const others = members.filter((member) => (member.flags & (TypeFlags.Undefined | TypeFlags.Null)) === 0);
            return ((others.length > 0) && others.every((member) => this.isStringType(member.flags))) ? this.STRING_KEYWORD + '?' : undefined;
        }, () => this.isOverrideMethod(node) && (this.csharpStringReturnType(this.getMethodOverride(node)) === undefined));
    }
    // the C# string box a `this.<name>(...)` call hands back: the printer's own table of the hand-written base helpers first (that IS the emitted signature), then a method of the SAME...
    csharpStringCallTyped(node): string | undefined {
        if (node?.kind !== SyntaxKind.CallExpression) { return undefined; }
        let declared;
        try { declared = this.csharpCallReturnType(node); } catch (e) { declared = undefined; }
        if ((declared === 'string') || (declared === 'string?')) { return declared; }
        const expression = node.expression;
        if (expression?.kind !== SyntaxKind.PropertyAccessExpression || expression.expression?.kind !== SyntaxKind.ThisKeyword) { return undefined; }
        if (CSHARP_PRINTED_STRING_HELPERS.has(expression.name?.text) && this.csharpCalleeResolves(node)) { return this.STRING_KEYWORD + '?'; }
        let declaration;
        try { declaration = this.getChecker().getResolvedSignature(node)?.declaration?.resolve(); } catch (e) { return undefined; }
        if ((declaration === undefined) || !isMethodDeclaration(declaration)) { return undefined; }
        const owner = findAncestor(declaration, isClassLikeDeclaration);
        if ((owner === undefined) || (owner !== findAncestor(node, isClassLikeDeclaration))) { return undefined; }
        const printed = this.csharpPrintedReturnType(declaration);
        return ((printed === 'string') || (printed === 'string?')) ? printed : undefined;
    }
    // the type the composed printer writes into a method's signature (the build layer's retype wins over the annotation rule), i.e. the static type of a call to it
    csharpPrintedReturnType(declaration): string | undefined {
        if (this.csharpPrintedReturnTypes.has(declaration)) { return this.csharpPrintedReturnTypes.get(declaration); }
        let printed;
        try { printed = this.printFunctionType(declaration); } catch (e) { printed = undefined; }
        this.csharpPrintedReturnTypes.set(declaration, printed);
        return printed;
    }
    // `add (x, y)` -> `(x + y)` when BOTH operands print a string, so the emitted call would bind add(string, string) / add(string, object) — both compute C# concatenation, nulls incl...
    csharpPrinterStringConcat(left, right, leftText, rightText): string | undefined {
        // a NON-NULL string left takes any right operand: the call would bind add(string, *), which is C# concatenation for every input, boxed or not (`string + object` calls ToString on ...
        if (this.csharpNonNullStringOperandType(left, undefined, true) === 'string') { return `(${leftText} + ${rightText})`; }
        if (!this.csharpConcatOperandPrintsString(left) || !this.csharpConcatOperandPrintsString(right)) { return undefined; }
        return `(${leftText} + ${rightText})`;
    }
    csharpConcatOperandPrintsString(node, depth = 0, allowLocal = false): boolean {
        if ((node === undefined) || (depth > 6)) { return false; }
        switch (node.kind) {
        case SyntaxKind.StringLiteral:
        case SyntaxKind.NoSubstitutionTemplateLiteral: return true;
        case SyntaxKind.Identifier: {
            // a local the classifier declares string/string? binds the same overload the concat does
            if (!allowLocal) { return false; }
            const local = this.csharpLocalTypeOf(node);
            return (local === 'string') || (local === 'string?');
        }
        case SyntaxKind.ParenthesizedExpression:
        case SyntaxKind.NonNullExpression: return this.csharpConcatOperandPrintsString(node.expression, depth + 1, allowLocal);
        case SyntaxKind.AsExpression: {
            const target = this.getChecker().getTypeFromTypeNode(node.type);
            const members = target.isUnionType() ? target.getTypes() : [ target ];
            return members.every((member) => (member.flags & (TypeFlags.Undefined | TypeFlags.Null)) || this.isStringType(member.flags));
        }
        case SyntaxKind.BinaryExpression:
            return (node.operatorToken?.kind === SyntaxKind.PlusToken) && this.csharpConcatOperandPrintsString(node.left, depth + 1, allowLocal) && this.csharpConcatOperandPrintsString(node.right, depth + 1, allowLocal);
        case SyntaxKind.ConditionalExpression: return this.csharpConcatOperandPrintsString(node.whenTrue, depth + 1, allowLocal) && this.csharpConcatOperandPrintsString(node.whenFalse, depth + 1, allowLocal);
        case SyntaxKind.CallExpression: return this.csharpStringCallTyped(node) !== undefined;
        }
        return false;
    }
    // `a + b + c` as its left spine: the base operand and the right operands in order (parentheses stay transparent)
    csharpPlusSpine(node): { base: any, rights: any[] } | undefined {
        const rights: any[] = [];
        let current = node;
        while (current?.kind === SyntaxKind.BinaryExpression && current.operatorToken?.kind === SyntaxKind.PlusToken) {
            rights.unshift(current.right);
            current = current.left;
            while (current?.kind === SyntaxKind.ParenthesizedExpression) { current = current.expression; }
        }
        return rights.length === 0 ? undefined : { base: current, rights };
    }
    // `x + r1 + r2` over a local the checker types string (or string | undefined) whose C# declaration is the untyped `object` box: add(object, object) of a string left is `(string)x ...
    csharpObjectStringConcat(base, rights: any[]): string | undefined {
        let local = base;
        while (local?.kind === SyntaxKind.ParenthesizedExpression) { local = local.expression; }
        if (!isIdentifier(local) || !(this.csharpObjectStringLocal(local) || this.csharpGuardedStringConcatLocal(local))) { return undefined; }
        const texts: string[] = [];
        for (const right of rights) {
            if (this.csharpEvaluationHasEffects(right)) { return undefined; }
            const printed = this.printNode(right, 0);
            texts.push(this.csharpConcatOperandPrintsString(right, 0, true) ? printed : `(string)(object)(${printed})`);
        }
        const name = this.printNode(local, 0);
        return `((object)(${name} == null ? null : ${name} + ${texts.join(' + ')}))`;
    }
    // `x + r1 + r2` over an `object`-typed parameter narrowed by an enclosing `if (typeof x === 'string')`
    csharpTypeofStringParamConcat(base, rights: any[]): string | undefined {
        let ident = base;
        while (ident?.kind === SyntaxKind.ParenthesizedExpression) { ident = ident.expression; }
        if (!isIdentifier(ident)) { return undefined; }
        const decl: any = this.csharpReceiverBinding(ident);
        if (decl?.kind !== SyntaxKind.Parameter) { return undefined; }
        let guarded = false;
        const isTypeofString = (expr: any): boolean => {
            const inner = this.csharpUnparenthesized(expr);
            if (!isBinaryExpression(inner)) { return false; }
            const tok = inner.operatorToken?.kind;
            if (tok === SyntaxKind.AmpersandAmpersandToken) { return isTypeofString(inner.left) || isTypeofString(inner.right); }
            if ((tok !== SyntaxKind.EqualsEqualsEqualsToken) && (tok !== SyntaxKind.EqualsEqualsToken)) { return false; }
            const check = (a: any, b: any) => {
                if (a?.kind !== SyntaxKind.TypeOfExpression) { return false; }
                const target = this.csharpUnparenthesized(a.expression);
                const tDecl: any = isIdentifier(target) ? this.csharpReceiverBinding(target) : undefined;
                return (tDecl !== undefined) && (tDecl.pos === decl.pos) && (tDecl.end === decl.end)
                    && (b?.kind === SyntaxKind.StringLiteral) && (b.text === 'string');
            };
            return check(this.csharpUnparenthesized(inner.left), this.csharpUnparenthesized(inner.right))
                || check(this.csharpUnparenthesized(inner.right), this.csharpUnparenthesized(inner.left));
        };
        for (let child: any = ident, parent: any = ident?.parent; (parent !== undefined) && !isFunctionLike(parent); child = parent, parent = parent.parent) {
            if ((parent.kind === SyntaxKind.IfStatement) && (parent.thenStatement !== undefined)
                && (parent.thenStatement.pos === child.pos) && (parent.thenStatement.end === child.end)
                && isTypeofString(parent.expression)) { guarded = true; break; }
        }
        if (!guarded) { return undefined; }
        const texts: string[] = [];
        for (const right of rights) {
            if (this.csharpEvaluationHasEffects(right)) { return undefined; }
            if (!this.csharpConcatOperandPrintsString(right, 0, true) && !this.csharpIsStringValued(right)) { return undefined; }
            texts.push(this.printNode(right, 0));
        }
        const name = this.printNode(ident, 0);
        return `(((string)${name}) + ${texts.join(' + ')})`;
    }
    // ral-84c8: a read the build layer declares `string?` (a string or null box, exactly what the untyped local held) whose `+` it leaves to this guarded form: the null test plus the ...
    csharpGuardedStringConcatLocal(identifier): boolean { return false; }
    // a single-binding local whose printed declaration is the untyped box and whose initializer and every write store null or a value the printed C# makes a string (a literal, a strin...
    csharpObjectStringLocal(identifier, depth = 0): boolean {
        const declaration: any = this.csharpReceiverBinding(identifier);
        if (declaration?.kind !== SyntaxKind.VariableDeclaration || !this.csharpIsSingleDeclarator(declaration) || declaration.initializer === undefined || depth > 4) { return false; }
        // a declaration whose type is being decided right now (the typing scan prints its uses) is not provable; the printed declaration must be the untyped box, or the build layer's own ...
        if ((this as any).csharpLocalTypeInProgress?.has(declaration) || this.getCSharpLocalType(declaration) !== this.VAR_TOKEN || this.csharpTypeIsStringType(this.csharpDeclaredKeyType(identifier) ?? '')) return false;
        let init = declaration.initializer;
        while (init?.kind === SyntaxKind.ParenthesizedExpression) { init = init.expression; }
        if (isIdentifier(init) && this.csharpReceiverBinding(init)?.kind === SyntaxKind.BindingElement) {
            return false; // a destructured slot is declared string? by the build layer's retype after printing
        }
        const scope = this.csharpEnclosingFunction(declaration);
        if (scope === undefined || !this.csharpIsStringValued(declaration.initializer, depth + 1)) { return false; }
        let ok = true;
        const symbol = this.getChecker().getSymbolAtLocation(identifier);
        const visit = (n) => {
            if (!ok) { return; }
            if (isIdentifier(n) && n.text === identifier.text && n !== declaration.name && n.parent?.kind !== SyntaxKind.PropertyAccessExpression
                && this.getChecker().getSymbolAtLocation(n) === symbol) {
                const parent: any = n.parent;
                if (parent?.kind === SyntaxKind.BinaryExpression && parent.left === n && this.csharpIsAssignmentOperator(parent.operatorToken.kind)) {
                    const op = parent.operatorToken.kind;
                    if (op === SyntaxKind.PlusEqualsToken) {
                        // the append keeps a string or null box
                    } else if (op !== SyntaxKind.EqualsToken || !this.csharpIsStringValued(parent.right, depth + 1)) { ok = false; }
                } else if ((parent?.kind === SyntaxKind.PrefixUnaryExpression || parent?.kind === SyntaxKind.PostfixUnaryExpression)
                    && (parent.operator === SyntaxKind.PlusPlusToken || parent.operator === SyntaxKind.MinusMinusToken)) {
                    ok = false;
                }
            }
            n.forEachChild(visit);
        };
        scope.forEachChild(visit);
        return ok;
    }
    // the printed C# of this expression is null or a string
    csharpIsStringValued(node, depth = 0): boolean {
        let value = node;
        while (value?.kind === SyntaxKind.ParenthesizedExpression) { value = value.expression; }
        if (value === undefined || depth > 6) { return false; }
        if (value.kind === SyntaxKind.NullKeyword || (isIdentifier(value) && value.text === 'undefined')) { return true; }
        if (value.kind === SyntaxKind.ConditionalExpression) { return this.csharpIsStringValued(value.whenTrue, depth + 1) && this.csharpIsStringValued(value.whenFalse, depth + 1); }
        if (isIdentifier(value) && (this.csharpObjectStringLocal(value, depth + 1) || this.csharpTypeIsStringType(this.csharpDeclaredKeyType(value) ?? ''))) { return true; }
        if (value.kind === SyntaxKind.BinaryExpression && value.operatorToken?.kind === SyntaxKind.PlusToken) {
            const spine = this.csharpPlusSpine(value);
            return spine !== undefined && this.csharpIsStringValued(spine.base, depth + 1);
        }
        return this.csharpConcatOperandPrintsString(value, 0, true) || this.csharpCheckedStringOrNull(value);
    }
    // the checker types the expression string / null / undefined only (at least one string): at run time it is a string or null whichever way the printer spells it
    csharpCheckedStringOrNull(node): boolean {
        const checker: any = this.checkerOrUndefined();
        if (checker === undefined) { return false; }
        const type = checker.getTypeAtLocation(node);
        const members = ((type.flags & TypeFlags.Union) !== 0) ? ((type as UnionType).getTypes() ?? []) : [ type ];
        let strings = 0;
        for (const member of members) { if ((member.flags & (TypeFlags.Undefined | TypeFlags.Null)) !== 0) { continue; } if (!this.isStringType(member.flags)) { return false; } strings++; }
        return strings > 0;
    }
    csharpEvaluationHasEffects(node): boolean {
        let found = false;
        const visit = (n) => {
            if (found) { return; }
            if (n.kind === SyntaxKind.AwaitExpression || n.kind === SyntaxKind.FunctionExpression || n.kind === SyntaxKind.ArrowFunction
                || n.kind === SyntaxKind.NewExpression || n.kind === SyntaxKind.YieldExpression || n.kind === SyntaxKind.DeleteExpression
                || (n.kind === SyntaxKind.BinaryExpression && this.csharpIsAssignmentOperator(n.operatorToken.kind))
                || ((n.kind === SyntaxKind.PrefixUnaryExpression || n.kind === SyntaxKind.PostfixUnaryExpression)
                    && (n.operator === SyntaxKind.PlusPlusToken || n.operator === SyntaxKind.MinusMinusToken))) {
                found = true;
                return;
            }
            n.forEachChild(visit);
        };
        visit(node);
        return found;
    }
    printFunctionType(node) {
        const booleanType = this.csharpBooleanReturnType(node);
        if (booleanType !== undefined) { return booleanType; }
        const stringType = this.csharpStringReturnType(node);
        if (stringType !== undefined) { return stringType; }
        const own = super.printFunctionType(node);
        if (own === 'Task<object>') {
            // a typed core (config.csharp.typedCores) prints its own Task<T> through the wrapper
            const box = (this.csharpTypedCoreType(node, node.name?.text) === '') ? (this.csharpCollectionReturnType(node) ?? this.csharpAsyncStringReturnType(node)) : undefined;
            return (box === undefined) ? own : `Task<${box}>`;
        }
        return (own === 'object') ? (this.csharpCollectionReturnType(node) ?? own) : own;
    }
    // `return x;` inside a bool/bool?/string/string? method: the printed expression is still the `object` box the rest of the printer produces, so unbox it through `object`. The nulla...
    printReturnStatement(node, identation) {
        // nearest function-like: a `return` inside an arrow/function expression belongs to that callback, never to the enclosing typed method
        const owner = findAncestor(node.parent, isFunctionLike);
        const booleanType = this.csharpBooleanReturnType(owner);
        if (booleanType === undefined) {
            const stringType = this.csharpStringReturnType(owner) ?? this.csharpAsyncStringReturnType(owner);
            if ((stringType === undefined) || !node.expression || this.csharpReturnValuePrintsType(node.expression, stringType)) { return super.printReturnStatement(node, identation); }
            return this.printUnboxedReturnStatement(node, identation, stringType, '');
        }
        if (!node.expression) { return super.printReturnStatement(node, identation); }
        const forgiving = booleanType.endsWith('?') ? '' : '!';
        return this.printUnboxedReturnStatement(node, identation, booleanType, forgiving);
    }
    // the value already carries the declared string type (a literal, a proven call/concat, a local the classifier declares string/string?): the unbox cast would be an identity conversion
    csharpReturnValuePrintsType(expression, declared: string): boolean {
        if ((expression.kind === SyntaxKind.NullKeyword) || ((expression.kind === SyntaxKind.Identifier) && (expression.text === 'undefined'))) { return true; }
        if (this.csharpConcatOperandPrintsString(expression, 0, true)) { return true; }
        if (expression.kind === SyntaxKind.Identifier) { const local = this.csharpLocalTypeOf(expression); if ((local === 'string') || (local === 'string?') || (local === declared)) { return true; } }
        let printed;
        try {
            printed = this.csharpTypeOfInitializer(expression);
        } catch (e) {
            printed = undefined; // an initializer shape the local-type tables do not model
        }
        return (printed === 'string') || (printed === 'string?');
    }
    printUnboxedReturnStatement(node, identation, declaredType: string, forgiving: string) {
        const leadingComment = this.printLeadingComments(node, identation);
        let trailingComment = this.printTraillingComment(node, identation);
        trailingComment = trailingComment ? " " + trailingComment : trailingComment;
        const value = this.printNode(node.expression, identation).trim();
        return leadingComment + this.getIden(identation) + this.RETURN_TOKEN + ` ((${declaredType})((object)(${value}))${forgiving})` + this.LINE_TERMINATOR + trailingComment;
    }
    printMethodDefinition(node, identation) {
        let name = node.name.text;
        name = this.transformMethodNameIfNeeded(name);
        let returnType = this.printFunctionType(node);
        let modifiers = this.printModifiers(node);
        const defaultAccess = this.METHOD_DEFAULT_ACCESS ? this.METHOD_DEFAULT_ACCESS + " ": "";
        modifiers = modifiers ? modifiers + " " : defaultAccess; // tmp check this
        modifiers = modifiers.indexOf("public") === -1 && modifiers.indexOf("private") === -1 && modifiers.indexOf("protected") === -1 ? defaultAccess + modifiers : modifiers;
        let parsedArgs = undefined;
        // c# only move this elsewhere (csharp transpiler)
        const methodOverride = this.getMethodOverride(node) as any;
        const isOverride = methodOverride !== undefined;
        modifiers = isOverride ? modifiers + "override " : modifiers + "virtual ";
        // infer parent return type
        if (isOverride && (returnType === "object" || returnType === "Task<object>")) { returnType = this.printFunctionType(methodOverride); }
        // ts does not infer parameters types of overriden methods :x , so we need some heuristic here to infer the types
        if (isOverride && node.parameters.length > 0) {
            const first = node.parameters[0];
            const firstType = this.getType(first);
            if (firstType === undefined) {
                // use the override version, check this out later parsedArgs = this.printMethodParameters(methodOverride);
                const currentArgs = node.parameters;
                const parentArgs = methodOverride.parameters;
                parsedArgs = this.csharpCoreArgParams(node, parentArgs.map((param, index) => this.printParameteCustomName(param, this.printNode(currentArgs[index].name, 0)))).join(", ");
            }
        }
        parsedArgs = parsedArgs ? parsedArgs : this.csharpCoreArgParams(node, node.parameters.map((param) => this.printParameter(param))).join(", ");
        if (returnType.startsWith('Task<') && !this.csharpIsStaticMethod(node) && (this.csharpTypedCoreType(node, node.name.text) !== '')) { name = this.csharpPascalName(name); }
        returnType = returnType ? returnType + " " : returnType;
        const methodToken = this.METHOD_TOKEN ? this.METHOD_TOKEN + " " : "";
        const methodDef = this.getIden(identation) + modifiers + returnType + methodToken + name + "(" + parsedArgs + ")";
        return this.printNodeCommentsIfAny(node, identation, methodDef);
    }
    // ==== configured core argument types (config.csharp.coreArgTypes / signatureArgTypes) ====
    // the configured type of each parameter position of a generated instance method, or undefined
    csharpCoreArgRow(node, table: Record<string, Record<number, string>>): Record<number, string> | undefined {
        if (!isMethodDeclaration(node) || !isIdentifier(node.name) || (node.body === undefined) || this.csharpIsStaticMethod(node)) { return undefined; }
        const name = node.name.text;
        return Object.prototype.hasOwnProperty.call(table, name) ? table[name] : undefined;
    }
    csharpIsStaticMethod(node): boolean { return (node.modifiers ?? []).some((m) => m.kind === SyntaxKind.StaticKeyword); }
    // a printed `object <name>...` parameter at a configured position takes the configured type (the default text is kept as printed: `string timeframe = null`, `Int64? since = null`)...
    csharpCoreArgParams(node, printed: string[]): string[] {
        const rows = [ this.csharpCoreArgRow(node, this.csharpCoreArgTypes), this.csharpCoreArgRow(node, this.csharpSignatureArgTypes) ];
        if ((rows[0] === undefined) && (rows[1] === undefined)) { return printed; }
        const shadows = [];
        const out = printed.map((text, index) => {
            const wanted = rows[0]?.[index] ?? rows[1]?.[index];
            if (wanted === undefined) { return text; }
            if (((wanted === 'IList<Int64>') || (wanted === 'IReadOnlyList<object>')) && text.startsWith('IList<object> ')) {
                const param = node.parameters[index];
                if (param !== undefined) {
                    this.csharpParamTypes.set(param, wanted);
                    this.csharpTypedLocals.set(param, wanted);
                }
                return wanted + text.slice('IList<object>'.length);
            }
            if (!text.startsWith('object ')) { return text; }
            const param = node.parameters[index];
            if ((rows[0]?.[index] !== undefined) && (param !== undefined) && this.csharpCoreArgNeedsShadow(node, param, wanted)) {
                shadows.push(param);
            } else if ((param !== undefined) && (this.csharpParamTypes.get(param) === 'object')) {
                this.csharpParamTypes.set(param, wanted); // body reads see the printed type (csharpPrintedParamType)
            }
            return wanted + text.slice('object'.length);
        });
        this.csharpCoreArgShadowParams.set(node, shadows);
        return out;
    }
    csharpCoreArgShadows(node): any[] { return this.csharpCoreArgShadowParams.get(node) ?? []; }
    // a body write keeps an `object <name>Var` slot seeded from the narrowed parameter and every body read of the parameter reads the slot. A literal default counts as a write (the `<...
    csharpCoreArgNeedsShadow(node, param, wanted: string): boolean {
        if (!isIdentifier(param.name)) { return false; }
        const init = param.initializer;
        const literalDefault = (init !== undefined) && (isArrayLiteralExpression(init) || isObjectLiteralExpression(init) || isNumericLiteral(init) || isStringLiteral(init) || isBooleanLiteral(init));
        const writes = this.csharpParamWrites(node, param, wanted);
        if (!literalDefault && (writes.length === 0)) { return false; }
        // a list target with an `[]` default, or a dictionary target with a `{}` default, and no body write keeps the parameter
        if ((wanted === 'IList<object>') && isArrayLiteralExpression(init) && (writes.length === 0)) { return false; }
        return !(/^I?Dictionary<string, object>$/.test(wanted) && isObjectLiteralExpression(init) && (init.properties.length === 0) && (writes.length === 0));
    }
    // the right-hand sides (undefined for ++/--/compound writes) of every write to the parameter in the body
    csharpParamWrites(method, param, wanted = ''): any[] {
        const writes = [];
        const checker: any = this.checkerOrUndefined();
        const isParam = (n) => isIdentifier(n) && (n.text === param.name.text) && ((checker === undefined) || (checker.getSymbolAtLocation(n)?.valueDeclaration?.resolve() === param));
        const visit = (n) => {
            if (isBinaryExpression(n) && CSHARP_ASSIGNMENT_TOKENS.has(n.operatorToken.kind)) {
                let left: any = n.left;
                while (isParenthesizedExpression(left)) { left = left.expression; }
                if (isParam(left)) {
                    writes.push(n.operatorToken.kind === SyntaxKind.EqualsToken ? n.right : undefined);
                } else if ((n.operatorToken.kind === SyntaxKind.EqualsToken) && (left.kind === SyntaxKind.ArrayLiteralExpression)) { if (left.elements.some((e) => isParam(e))) { writes.push(undefined); } }
            } else if ((isPrefixUnaryExpression(n) || isPostfixUnaryExpression(n)) && isParam(n.operand)
                    && [ SyntaxKind.PlusPlusToken, SyntaxKind.MinusMinusToken, SyntaxKind.MinusToken, SyntaxKind.PlusToken ].includes(n.operator)) {
                // non-nullable numeric parameters negate natively (`(-x)`), never through `prefixUnaryNeg(ref x)`
                if ((n.operator === SyntaxKind.MinusToken) && ((wanted === 'double') || (wanted === 'Int64'))) { /* read-only native negation */ } else {
                    // `-x` / `+x` print `prefixUnaryNeg(ref x)` / `prefixUnaryPlus(ref x)`: a ref sink needs the object slot
                    writes.push(undefined);
                }
            }
            n.forEachChild(visit);
        };
        method.body.forEachChild(visit);
        return writes;
    }
    // the shadow slot a read of a shadowed parameter prints, or undefined
    csharpShadowNameOf(node): string | undefined {
        if (!isIdentifier(node)) { return undefined; }
        if (isParameterDeclaration(node.parent) && (node.parent.name === node)) {
            return this.csharpActiveShadows.get(node.parent); // the `<name> ??= <literal>;` prologue
        }
        const parent: any = node.parent;
        if (parent !== undefined && ((isPropertyAccessExpression(parent) && parent.name === node))) { return undefined; }
        for (const [ param, alias ] of this.csharpActiveShadows) {
            if ((param as any).name.text === node.text) { const declaration = this.checkerOrUndefined()?.getSymbolAtLocation(node)?.valueDeclaration?.resolve(); if (declaration === param) { return alias; } }
        }
        return undefined;
    }
    // a `this.<name>(...)` call whose emitted signature is already a string: the printer's own typed returns, or a `string` the hand-written base declares (cs/ccxt/base, resolved call...
    csharpCallReturnsString(node): boolean {
        let call = node;
        while (call?.kind === SyntaxKind.ParenthesizedExpression) { call = call.expression; }
        const callee = call?.expression;
        if ((call?.kind !== SyntaxKind.CallExpression) || (callee?.kind !== SyntaxKind.PropertyAccessExpression) || (callee.expression?.kind !== SyntaxKind.ThisKeyword)) { return false; }
        const file = String(call.getSourceFile?.()?.fileName ?? '').replace(/\\/g, '/');
        if ((file.indexOf('ts/src/') < 0) || (file.indexOf('/test/') >= 0)) { return false; }
        const typed = this.csharpStringCallTyped(call);
        if ((typed === 'string') || (typed === 'string?')) { return true; }
        const declared = this.csharpDeclaredMethodReturn(call, callee.name?.text as string);
        return ((declared === 'string') || (declared === 'string?')) && this.csharpCalleeResolves(call);
    }
    // `JSON.parse (x)`: parseJson is an identity wrapper over JsonHelper.Deserialize((string)x), so a read whose emitted declaration is a C# string (or string?) calls the deserializer...
    printJsonParseCall(node, identation, parsedArg = undefined) {
        const arg = node?.arguments?.[0];
        const guarded = this.csharpStringGuardJsonParseBinding(node);
        if (guarded !== undefined) { return `JsonHelper.Deserialize(${guarded})`; }
        if ((node?.arguments?.length === 1) && isIdentifier(arg)) {
            const declared = this.csharpJsonStringIdentType(arg);
            if ((declared === 'string') || (declared === 'string?')) { return `JsonHelper.Deserialize(${parsedArg})`; }
        }
        if ((node?.arguments?.length === 1) && this.csharpCallReturnsString(node.arguments[0])) { return `JsonHelper.Deserialize((string)${parsedArg})`; }
        return `parseJson(${parsedArg})`;
    }
    printJsonStringifyCall(node, identation, parsedArg = undefined) {
        return `json(${parsedArg})`; // make this customizable
    }
    // `add (x, y)` -> `(x + y)` when the classifier proves the LEFT operand's emitted declaration is a string: add(string, string) / add(string, object) compute exactly C# concatenati...
    csharpNativeStringConcat(left, right, leftText: string, rightText: string): string | undefined { return undefined; }
    // ==== local declarations and their typed reads ====
    // The printed receiver whose C# static type is a known collection: a local this printer declared with a concrete type (csharpTypedLocals), or a hand-written BaseExchange field. un...
    csharpNativeReceiver(node): { text: string, type: string } | undefined {
        if (node?.kind === SyntaxKind.ParenthesizedExpression) { const inner = this.csharpNativeReceiver(node.expression); return inner === undefined ? undefined : { text: `(${inner.text})`, type: inner.type }; }
        if (isIdentifier(node)) {
            const named = this.csharpTypedLocalType(node);
            return (named === undefined || CSHARP_NATIVE_COLLECTION_TYPES.indexOf(named) < 0) ? undefined : { text: this.printNode(node, 0), type: named };
        }
        if (isPropertyAccessExpression(node)) { const member = this.csharpMemberReceiver(node); if (member !== undefined) { return { text: member.text, type: member.type }; } }
        if (isPropertyAccessExpression(node) && node.expression?.kind === SyntaxKind.ThisKeyword) {
            const name = node.name?.text as string;
            if (CSHARP_OBJECT_DICT_FIELDS.indexOf(name) >= 0) {
                if (this.csharpBaseFieldDeclaredDictionary(name)) {
                    return { text: this.printNode(node, 0), type: 'IDictionary<string, object>' }; // declared, so the cast is an identity
                }
                // the field is declared `object`; its box is always a dictionary
                return { text: `((IDictionary<string, object>)${this.printNode(node, 0)})`, type: 'IDictionary<string, object>' };
            }
            return CSHARP_NATIVE_FIELDS[name] === undefined ? undefined : { text: this.printNode(node, 0), type: CSHARP_NATIVE_FIELDS[name] };
        }
        // a call whose printed C# type this printer already names (Object.keys, this.indexBy, x.split, ...) is a collection too
        const callType = this.csharpCallReturnType(node);
        if (callType !== undefined && CSHARP_NATIVE_COLLECTION_TYPES.indexOf(callType) >= 0) {
            const printed = this.printNode(node, 0);
            return { text: printed.startsWith('new ') ? `(${printed})` : printed, type: callType };
        }
        return undefined;
    }
    csharpPromiseAllSlotType(node): string | undefined {
        const declaration = this.getChecker().getSymbolAtLocation(node)?.valueDeclaration?.resolve();
        return (declaration === undefined) ? undefined : this.csharpPromiseAllSlotTypes.get(declaration);
    }
    // the C# type this printer declared for a local read, or undefined
    csharpTypedLocalType(node): string | undefined {
        const declaration = this.getChecker().getSymbolAtLocation(node)?.valueDeclaration?.resolve();
        return declaration === undefined ? undefined : this.csharpTypedLocals.get(declaration);
    }
    // the member that replaces getArrayLength on a declared C# type: Count counts the same elements the helper's IList / ICollection branches count, Length is its string branch. Any o...
    csharpCountMemberOf(csharpType: string): string | undefined {
        if ((csharpType === 'string') || (csharpType === 'string?')) { return 'Length'; }
        return CSHARP_COUNT_TYPES.some((prefix) => csharpType.indexOf(prefix) === 0) ? 'Count' : undefined;
    }
    // `getArrayLength(x)` -> `(x?.Count ?? 0)` for a local whose printed declaration carries a C# collection / string type (printer's declared-local table, then build/csharp-local-typ...
    csharpDeclaredLengthExpression(node): string | undefined {
        // a cast the printer itself printed around the receiver names the type outright, and takes the whole expression as its operand (`(T)x?.Count` would cast the Count), so the printed...
        const printed = this.printNode(node, 0).trim();
        const cast = CSHARP_LENGTH_CAST.exec(printed);
        if (cast !== null) { const castMember = this.csharpCountMemberOf(cast[1]); if (castMember !== undefined) { return `(${isIdentifier(node) ? printed : `(${printed})`}?.${castMember} ?? 0)`; } }
        // `(x as List).length` / `((x)).length`: the printer prints the wrapper as the bare local when it elides the assertion, so the read is still the identifier
        const receiver = this.csharpLengthReceiverIdentifier(node);
        if (receiver === undefined) { return undefined; }
        const named = this.csharpTypedLocalType(receiver) ?? this.csharpPromiseAllSlotType(receiver);
        const csharpType = named !== undefined ? named : (this.csharpExpressionTypeResolver ? this.csharpExpressionTypeResolver(receiver) : undefined) ?? this.csharpLengthReceiverType(receiver);
        const member = csharpType === undefined ? undefined : this.csharpCountMemberOf(csharpType);
        if (member === undefined) { return undefined; }
        // a wrapper the printer does print (a `((string)x)` cast keeps its assertion) is a different receiver: only the printed-as-identifier shape may take the member read
        const receiverText = this.printNode(receiver, 0);
        if (this.printNode(node, 0).trim() !== receiverText.trim()) { return undefined; }
        return `(${receiverText}?.${member} ?? 0)`;
    }
    // the name is rewritten before this read, so the box it holds there is not the one its declaration started with (the scan is a name match, so any earlier write bails)
    csharpNameWrittenBefore(node, name: string): boolean {
        const scope = this.csharpEnclosingFunction(node);
        if (scope === undefined) { return true; }
        let written = false;
        const visit = (n) => {
            if (written || (n.pos >= node.pos)) { return; }
            if ((n.kind === SyntaxKind.Identifier) && (n.text === name)) {
                const parent = n.parent;
                const assignment = (parent?.kind === SyntaxKind.BinaryExpression) && (parent.left === n);
                const increment = ((parent?.kind === SyntaxKind.PostfixUnaryExpression) || (parent?.kind === SyntaxKind.PrefixUnaryExpression))
                    && ((parent.operator === SyntaxKind.PlusPlusToken) || (parent.operator === SyntaxKind.MinusMinusToken));
                if (assignment || increment) { written = true; return; }
            }
            n.forEachChild(visit);
        };
        scope.forEachChild(visit);
        return written;
    }
    // `x.length` -> `x.Count`, same proof for the checker's array operands; strings keep the `((string)x).Length` branch and every unproven operand keeps getArrayLength
    csharpNativeLengthExpression(expression): string | undefined { return this.csharpTypedLengthExpression(expression) ?? this.csharpIsArrayGuardedLength(expression) ?? this.csharpH141C02ConjArrayGuardLength(expression); }
    csharpTypedLengthExpression(expression): string | undefined {
        const h30c05 = this.h30c05BoundListName(expression); if (h30c05 !== undefined) { return `${h30c05}.Count`; }
        const guardName = this.csharpIsArrayGuardName(expression); if (guardName !== undefined) { return `${guardName}.Count`; }
        const cacheLen = this.csharpH141C02CacheOrSideLength(expression); if (cacheLen !== undefined) { return cacheLen; }
        if (csharpListParamDeclaration(this, expression)) {
            // a parameter this printer typed as a list: keep getArrayLength's null -> 0 branch
            const declared = this.csharpDeclaredLengthExpression(expression);
            if (declared !== undefined) { return declared; }
        }
        if (isIdentifier(expression) && this.csharpAnnotatedListReceiverType(expression) !== undefined) {
            return `(${this.printNode(expression, 0)}?.Count ?? 0)`; // getArrayLength's `null -> 0` branch
        }
        if (this.csharpIsArrayType(this.getChecker().getTypeAtLocation(expression))) {
            // a declared list member keeps getArrayLength's `null -> 0` branch
            const member = this.csharpMemberReceiver(expression);
            if (member !== undefined && member.kind === 'list') { return `(${member.text}?.Count ?? 0)`; }
            const receiver = this.csharpNativeReceiver(expression);
            if (receiver !== undefined) { return `${receiver.text}.Count`; }
        }
        return this.csharpDeclaredLengthExpression(expression);
    }
    // the C# type the emitted declaration gives a `.length` receiver, or undefined when this printer names none. Installed by build/csharp-local-types.js; undefined by default, so the...
    csharpLengthReceiverType(expression): string | undefined { return undefined; }
    // A method named in config.csharp.uniqueMethodNames (declared once tree-wide, not async, not an override) whose annotation is a collection and whose every return statement prints ...
    csharpCollectionReturnType(node): string | undefined {
        if (this.csharpUniqueMethods === undefined || node?.kind !== SyntaxKind.MethodDeclaration || !this.csharpUniqueMethods.has(node.name?.text)) { return undefined; }
        const key = this.csharpNodePositionKey(node);
        if (this.csharpCollectionReturnTypes.has(key)) { return this.csharpCollectionReturnTypes.get(key); }
        if (this.csharpCollectionReturnProofs.has(key)) {
            return undefined; // a proof chain that reaches its own declaration
        }
        this.csharpCollectionReturnProofs.add(key);
        let result: string | undefined = undefined;
        try { result = this.csharpProveCollectionReturn(node); } finally { this.csharpCollectionReturnProofs.delete(key); }
        this.csharpCollectionReturnTypes.set(key, result);
        return result;
    }
    csharpProveCollectionReturn(node): string | undefined {
        const checker: any = this.checkerOrUndefined();
        const overridden = (node.modifiers ?? []).some((m) => m.kind === SyntaxKind.OverrideKeyword);
        const asyncMethod = this.isAsyncFunction(node);
        if (checker === undefined || node.body === undefined || node.type === undefined || overridden || (asyncMethod && !this.hasAsyncModifier(node)) || this.getMethodOverride(node) !== undefined) { return undefined; }
        if (checker.getSymbolAtLocation(node.name)?.declarations?.length !== 1) { return undefined; }
        // an async method's box is the Promise's type argument (its Task<T>)
        const declared = checker.getTypeFromTypeNode(node.type);
        const box = this.csharpCollectionBoxOfType(checker, asyncMethod ? this.csharpPromiseArgumentType(checker, declared) : declared);
        let returns = 0;
        let proved = box !== undefined;
        const visit = (n: any) => {
            if (!proved || isFunctionLike(n)) {
                return; // a return inside a callback belongs to that callback
            }
            if (n.kind === SyntaxKind.ReturnStatement) {
                returns++;
                // an async `return [ a, b ]` is a tuple its callers destructure into a C# tuple
                const tuple = asyncMethod && (this.csharpUnwrapAssertion(n.expression)?.kind === SyntaxKind.ArrayLiteralExpression);
                proved = (n.expression !== undefined) && !tuple && this.csharpReturnValueProvesBox(n.expression, box as string);
                return;
            }
            n.forEachChild(visit);
        };
        node.body.forEachChild(visit);
        if (!proved || returns === 0) { return undefined; }
        // every return a Dictionary: answer the concrete type so callers keep Dictionary locals
        const dict = 'Dictionary<string, object>';
        let concrete = box === 'IDictionary<string, object>';
        const visitConcrete = (n: any) => {
            if (!concrete || isFunctionLike(n)) { return; }
            if (n.kind === SyntaxKind.ReturnStatement) { concrete = this.csharpReturnValueProvesBox(n.expression, dict); return; }
            n.forEachChild(visitConcrete);
        };
        node.body.forEachChild(visitConcrete);
        return concrete ? dict : box;
    }
    // T of a declared Promise<T>, else undefined
    csharpPromiseArgumentType(checker, type) { if (type?.getSymbol?.()?.name !== 'Promise') { return undefined; } const args = checker.getTypeArguments(type) ?? []; return (args.length === 1) ? args[0] : undefined; }
    getCSharpLocalType(declaration): string {
        // a declaration whose initializer names a local that is itself being typed right now (a `a = b + x` / `b = a + y` pair) is not provable: answer `var` instead of recursing
        const inProgress = ((this as any).csharpLocalTypeInProgress ??= new Set());
        if (inProgress.has(declaration)) { return this.VAR_TOKEN; }
        inProgress.add(declaration);
        try { return this.csharpResolvedLocalType(declaration); } finally { inProgress.delete(declaration); }
    }
    csharpResolvedLocalType(declaration): string {
        if (this.csharpInt64ForCounter(declaration)) { return 'Int64'; }
        const csharpType = this.csharpTypeOfInitializer(declaration.initializer);
        if (csharpType === undefined) { return this.VAR_TOKEN; }
        // the scan matches AST identifiers, so it needs the source name, not the printed one (`string` is renamed to `str` on the way out)
        const sourceName = declaration.name?.text;
        if (sourceName === undefined) { return this.VAR_TOKEN; }
        const scope = this.csharpEnclosingFunction(declaration);
        const safeAccessor = this.csharpIsSafeAccessorCall(declaration.initializer);
        if (this.csharpTypeNameIsShadowed(scope, csharpType) || !this.csharpLocalIsSafeToType(scope, declaration, sourceName, csharpType, safeAccessor)) { return this.VAR_TOKEN; }
        return csharpType;
    }
    // a later write keeps the named type when it stores a value of that shape: the non-null twin of a nullable scalar (a `Nullable<T>` boxes as `T`), the null literal, or a copy of a ...
    csharpWriteKeepsLocalType(right, csharpType: string): boolean {
        // the family is the nullable scalars: every other declaration keeps the printer's initializer-only rule, so list/dict locals and their null-safety spelling do not move
        if (CSHARP_NULLABLE_WIDENING[csharpType] === undefined) { return this.csharpTypeOfInitializer(right) === csharpType; }
        if ((right?.kind === SyntaxKind.NullKeyword) || ((right?.kind === SyntaxKind.Identifier) && (right.text === 'undefined'))) {
            // a null write belongs to a nullable spelling only: a non-nullable `string` declaration has its own promotion retry (`string?`), and answering true here would print the local as a...
            return csharpType.endsWith('?');
        }
        if ((csharpType === 'Int64?') && (this.csharpSelfMinMaxWriteIsNative(right) || this.csharpGuardedMinMaxWriteIsNative(right))) {
            return true; // `x = Math.min/max (a, b)` over guarded integral operands prints Math.Min/Max: an Int64
        }
        if ((csharpType === 'Int64?') && isBinaryExpression(right) && [ SyntaxKind.PlusToken, SyntaxKind.MinusToken, SyntaxKind.AsteriskToken ].includes(right.operatorToken.kind)
            && (this.csharpIntegralOperand(right.left) !== undefined) && (this.csharpIntegralOperand(right.right) !== undefined)) {
            return true;
        }
        let valueType = this.csharpTypeOfInitializer(right) ?? this.csharpSourceLocalType(right);
        if ((valueType === undefined) && (right?.kind === SyntaxKind.NumericLiteral)) {
            // a C# literal is `int` (or `double` when fractional): both convert implicitly into a nullable scalar and box as that scalar, never as the int box `object x = 5` carries
            valueType = (right.text.indexOf('.') >= 0) ? 'double' : 'int';
        }
        if (valueType === undefined) { return false; }
        if (valueType === csharpType) { return true; }
        const widened = CSHARP_NULLABLE_WIDENING[csharpType];
        return (widened !== undefined) && (widened.indexOf(valueType) >= 0);
    }
    // the printed declaration type of the local a bare identifier reads, when the printer names it
    csharpSourceLocalType(node): string | undefined {
        if (node?.kind !== SyntaxKind.Identifier) { return undefined; }
        const declaration = this.csharpReceiverBinding(node);
        if (declaration?.kind !== SyntaxKind.VariableDeclaration || !this.csharpIsSingleDeclarator(declaration)) { return undefined; }
        const type = this.getCSharpLocalType(declaration);
        return ((type === undefined) || (type === this.VAR_TOKEN)) ? undefined : type;
    }
    printVariableDeclarationList(node,identation) {
        const declaration = node.declarations[0];
        const declare = (type: string, value: string) => this.getIden(identation) + type + ' ' + this.printNode(declaration.name) + ' = ' + value;
        if ((declaration !== undefined) && this.csharpPromiseAllTaskDeclarations.has(declaration)) {
            // this local is an element of a native Task.WhenAll, so it has to hold the concrete Task<T> its call starts: `.Result` then reads the value without a cast
            const parsedPromise = this.printNode(declaration.initializer, identation).trimStart();
            return declare('var', parsedPromise);
        }
        if ((declaration?.initializer !== undefined) && (declaration.name?.kind === SyntaxKind.Identifier)
            && this.csharpPromiseAllTypedAwaits.has(this.csharpPromiseAllKey(declaration.initializer))) {
            // the awaited result prints `new List<...>(await Task.WhenAll (...))`
            const taskType = this.csharpPromiseAllTypedAwaits.get(this.csharpPromiseAllKey(declaration.initializer));
            const resultType = (taskType === 'List<ccxt.MarketInterface>') ? 'List<List<ccxt.MarketInterface>>' : 'List<object>';
            return this.getIden(identation) + resultType + ' ' + this.printNode(declaration.name) + ' = ' + this.printNode(declaration.initializer, identation).trimStart();
        }
        if ((declaration?.initializer !== undefined) && (declaration.name?.kind === SyntaxKind.Identifier)) {
            // a promise list / task local the typed Task.WhenAll plan reads is declared with the Task<T> it holds
            const listType = this.csharpPromiseAllTypedLists.get(this.csharpPromiseAllKey(declaration));
            const localType = this.csharpPromiseAllTypedLocals.get(this.csharpPromiseAllKey(declaration));
            if ((listType !== undefined) || (localType !== undefined)) {
                const taskDeclared = (listType !== undefined)
                    ? ((listType === '__TASK__') ? 'List<Task>' : `List<Task<${listType}>>`)
                    : ((localType === '__TASK__') ? 'Task' : `Task<${localType}>`);
                return this.getIden(identation) + taskDeclared + ' ' + this.printNode(declaration.name) + ' = ' + this.printNode(declaration.initializer, identation).trimStart();
            }
        }
        const whenAllSlots = this.csharpPromiseAllTypedSlotsDeclaration(node, identation);
        if (whenAllSlots !== undefined) { return whenAllSlots; }
        if ((declaration !== undefined) && (node.declarations.length === 1) && this.csharpStringListLocalDecl(declaration)) {
            this.csharpTypedLocals.set(declaration, 'List<string>');
            return declare('List<string>', 'new List<string>() {}');
        }
        if (this.removeVariableDeclarationForFunctionExpression && declaration?.initializer &&  isFunctionExpression(declaration.initializer)) { return this.printNode(declaration.initializer, identation).trimEnd(); }
        // handle array binding : input: const [a,b] = this.method() output: var abVar = this.method; var a = abVar[0]; var b = abVar[1];
        if (declaration?.name.kind === SyntaxKind.ArrayBindingPattern) {
            const arrayBindingPattern = declaration.name;
            const arrayBindingPatternElements = arrayBindingPattern.elements;
            // a skipped slot (`const [ , x ] = ..`) has no name: it binds nothing, later slots keep their index
            const parsedArrayBindingElements = arrayBindingPatternElements.map((e) => (e.name === undefined ? '' : this.printNode(e.name, 0)));
            const syntheticName = parsedArrayBindingElements.join("") + "Variable";
            // typed holder (see csharpDestructuringTempType): same value, read without the re-cast
            const holderType = this.csharpDestructuringTempType(declaration.initializer);
            const tupleSlots = this.csharpTupleHolderSlotTypes(holderType, arrayBindingPatternElements.length);
            const tempType = (this.csharpIsTupleHolderType(holderType) && (tupleSlots === undefined)) ? undefined : holderType;
            const tempExpression = this.printNode(declaration.initializer, 0);
            const tempCast = (tempType && this.csharpDestructuringTempNeedsCast(declaration.initializer, tempExpression)) ? `(${tempType})` : '';
            const tempDeclaration = tempType ? `${tempType} ${syntheticName} = ${tempCast}${tempExpression}` : `var ${syntheticName} = ${tempExpression}`;
            let arrayBindingStatement =  `${this.getIden(identation)}${tempDeclaration};\n`;
            const lastNamed = parsedArrayBindingElements.reduce((last, e, index) => (e === '' ? last : index), -1);
            parsedArrayBindingElements.forEach((e, index) => {
                if (e === '') { return; }
                // a `List<string>` holder (a runtime list of strings) reads each slot as a string
                const slotDeclaration = (tempType === 'List<string>') ? 'string ' : (((index === 0) && this.csharpBoolSlotBinding(arrayBindingPatternElements[0])) ? 'bool ' : 'var ');
                const slotCast = (slotDeclaration === 'bool ') ? '(bool)' : '';
                // a value-tuple holder names each slot's type: the slot is declared with it and read as `.ItemN`
                if (tupleSlots !== undefined) { this.csharpTupleSlotTypes.set(arrayBindingPatternElements[index], tupleSlots[index]); }
                const statement = (tupleSlots !== undefined) ? (this.getIden(identation) + `${tupleSlots[index]} ${e} = ${syntheticName}.Item${index + 1}`)
                    : (this.getIden(identation) + `${slotDeclaration}${e} = ${slotCast}` + (tempType ? `${syntheticName}[${index}]` : `((IList<object>) ${syntheticName})[${index}]`));
                // printStatement adds the last ;
                arrayBindingStatement += statement + ((index < lastNamed) ? ";\n" : "");
            });
            return arrayBindingStatement;
        }
        const isNew = declaration?.initializer && (declaration.initializer.kind === SyntaxKind.NewExpression);
        // handle the let id: Str; case (default undefined initialization)
        if (!declaration.initializer) { return declare('object', this.UNDEFINED_TOKEN); }
        const parsedValue = this.printNode(declaration.initializer, identation).trimStart();
        if (parsedValue === this.UNDEFINED_TOKEN) { return declare('object', parsedValue); }
        const localType = isNew ? 'var' : this.getCSharpLocalType(declaration);
        const declaredType = (localType === this.VAR_TOKEN && node.declarations.length === 1) ? (this.csharpOmitMemberLocalType(declaration) ?? this.csharpMemberAliasLocalType(declaration) ?? localType) : localType;
        const cacheEntryType = (!isNew && declaredType === this.VAR_TOKEN && node.declarations.length === 1) ? this.csharpWsCacheMapEntryLocalType(declaration) : undefined;
        if (cacheEntryType !== undefined) {
            this.csharpTypedLocals.set(declaration, cacheEntryType);
            return this.getIden(identation) + cacheEntryType + " " + this.printNode(declaration.name) + " = " + (this.csharpCacheMapTypedRead(declaration, parsedValue) ? parsedValue : "((" + cacheEntryType + ")" + parsedValue + ")");
        }
        if (!isNew && declaredType === this.VAR_TOKEN && node.declarations.length === 1) {
            const rowType = this.csharpElementRowLocalType(declaration);
            if (rowType !== undefined) { this.csharpTypedLocals.set(declaration, rowType); return declare(rowType, "((" + rowType + ")" + parsedValue + ")"); }
            const tupleType = this.csharpElementTupleLocalType(declaration, parsedValue);
            if (tupleType !== undefined) {
                this.csharpTypedLocals.set(declaration, tupleType);
                return declare(tupleType, "(" + parsedValue + " as " + tupleType + ")"); // a box of another kind reads as null, like getValue
            }
            const annotatedList = this.csharpAnnotatedListLocalType(declaration);
            if (annotatedList !== undefined) {
                this.csharpTypedLocals.set(declaration, annotatedList);
                this.csharpAnnotatedListLocals.add(declaration);
                return declare(annotatedList, "(" + parsedValue + " as " + annotatedList + ")"); // a box of another kind reads as null
            }
        }
        // remember the concrete types this printer declared itself: the printed prefix is final (a host wrapper only rewrites untyped `object <name> = ` declarations), so the local's stat...
        if (!isNew && node.declarations.length === 1 && (CSHARP_NATIVE_COLLECTION_TYPES.indexOf(declaredType) >= 0 || declaredType.indexOf('string') === 0) && !this.csharpLocalHoldsInferredCollection(declaration)) {
            this.csharpTypedLocals.set(declaration, declaredType);
        }
        return declare(declaredType, parsedValue);
    }
    // `const x = this.omit (this.<member>, keys)` on a hand-written member DECLARED a string-keyed object dictionary (Exchange.Options.cs). Both dict-receiver overloads of Exchange.Fu...
    csharpOmitMemberLocalType(declaration): string | undefined {
        if (declaration?.name?.kind !== SyntaxKind.Identifier || ((declaration.parent?.flags & NodeFlags.Const) === 0)) { return undefined; }
        const call = this.csharpUnwrapAssertion(declaration.initializer);
        if (call?.kind !== SyntaxKind.CallExpression || call.arguments?.length !== 2 || !isPropertyAccessExpression(call.expression) || call.expression.expression?.kind !== SyntaxKind.ThisKeyword || call.expression.name?.text !== 'omit') return undefined;
        const member = this.csharpMemberReceiver(this.csharpUnwrapAssertion(call.arguments[0]));
        return (member !== undefined && member.kind === 'dict' && member.declared) ? 'Dictionary<string, object>' : undefined;
    }
    // `const x = this.F[k]` / `const x = this.safeValue (this.F, k)` where the base field F is declared `Dictionary<ArrayCache>` (ts/src/base/Exchange.ts): every entry is an ArrayCach...
    csharpWsCacheMapEntryLocalType(declaration): string | undefined {
        if (declaration?.name?.kind !== SyntaxKind.Identifier || (((declaration.parent?.flags & NodeFlags.Const) === 0) && !this.csharpCacheMapLetLocal(declaration))) { return undefined; }
        const init = this.csharpUnwrapAssertion(declaration.initializer);
        let field: any = undefined;
        if (init?.kind === SyntaxKind.ElementAccessExpression) {
            field = init.expression;
        } else if (init?.kind === SyntaxKind.CallExpression && init.arguments?.length === 2 && isPropertyAccessExpression(init.expression)
            && init.expression.expression?.kind === SyntaxKind.ThisKeyword && init.expression.name?.text === 'safeValue') {
            field = init.arguments[0];
        }
        if (field === undefined || !isPropertyAccessExpression(field) || field.expression?.kind !== SyntaxKind.ThisKeyword) { return undefined; }
        let declared: any;
        try { declared = this.getChecker().getSymbolAtLocation(field.name)?.valueDeclaration?.resolve(); } catch (e) { return undefined; }
        const type: any = declared?.type;
        const ok = declared?.kind === SyntaxKind.PropertyDeclaration
            && /(^|[\\/])ts[\\/]src[\\/]base[\\/]Exchange\.ts$/.test(String(declared.getSourceFile?.()?.fileName ?? '').replace(/\\/g, '/'))
            && type?.kind === SyntaxKind.TypeReference && type.typeName?.text === 'Dictionary' && type.typeArguments?.length === 1
            && type.typeArguments[0].kind === SyntaxKind.TypeReference && type.typeArguments[0].typeName?.text === 'ArrayCache';
        return ok ? 'ccxt.pro.ArrayCache' : undefined;
    }
    // `const x = this.<member>` over a member DECLARED a string-keyed dictionary (Exchange.Options.cs): the const local is never rewritten, so its declaration names the member's own t...
    csharpMemberAliasLocalType(declaration): string | undefined {
        if (declaration?.name?.kind !== SyntaxKind.Identifier || ((declaration.parent?.flags & NodeFlags.Const) === 0)) { return undefined; }
        const init = this.csharpUnwrapAssertion(declaration.initializer);
        if (!isPropertyAccessExpression(init) || init.expression?.kind !== SyntaxKind.ThisKeyword) { return undefined; }
        const member = this.csharpMemberReceiver(init);
        return (member !== undefined && member.kind === 'dict' && member.declared && member.type === 'IDictionary<string, object>') ? member.type : undefined;
    }
    // `const row = list[i]` (non-string key): when every use of the local in its function reads the box as a string-keyed dictionary, the box IS a dictionary and the declaration may n...
    csharpElementRowLocalType(declaration): string | undefined {
        if (declaration.name?.kind !== SyntaxKind.Identifier) { return undefined; }
        let init = declaration.initializer;
        while (init?.kind === SyntaxKind.ParenthesizedExpression) { init = init.expression; }
        if (init?.kind !== SyntaxKind.ElementAccessExpression || this.csharpElementRowKeyIsString(init.argumentExpression)) { return undefined; }
        // `this.<member>[k]` reads (ws caches such as this.orderbooks) belong to the host's member-cache families, which name their own box; only a local list receiver is this rule's
        if (init.expression?.kind === SyntaxKind.PropertyAccessExpression) { return undefined; }
        const name = declaration.name.text;
        if (CSHARP_MARKET_RECEIVER_NAMES.indexOf(name) >= 0) {
            return undefined; // the market-row read arms own these names
        }
        const fileName = (declaration.getSourceFile?.()?.fileName ?? '').replace(/\\/g, '/');
        const sourceOk = (typeof this.csharpElementRowLocalSource === 'function')
            ? this.csharpElementRowLocalSource(fileName)
            : (fileName.includes('ts/src/') && !fileName.includes('ts/src/test/') && !fileName.includes('examples/'));
        if (!sourceOk) { return undefined; }
        const scope = this.csharpEnclosingFunction(declaration);
        const type = 'IDictionary<string, object>';
        if (scope === undefined || this.csharpTypeNameIsShadowed(scope, type)) { return undefined; }
        let bindings = 0;
        let reads = 0;
        let bad = false;
        const visit = (n: any) => {
            if (bad || n === undefined || n !== scope && CSHARP_FUNCTION_SCOPES.indexOf(n.kind) >= 0) return;
            if ((n.kind === SyntaxKind.Parameter || n.kind === SyntaxKind.VariableDeclaration) && this.csharpBindingNames(n.name).indexOf(name) >= 0) { bindings += 1; }
            const memberName = n.parent?.kind === SyntaxKind.PropertyAccessExpression && n.parent.name === n;
            if (n !== declaration.name && !memberName && n.kind === SyntaxKind.Identifier && n.text === name) {
                if (!this.csharpElementRowUseIsDictionaryShaped(n)) { bad = true; return; }
                const parent = n.parent;
                if (parent?.kind === SyntaxKind.ElementAccessExpression && parent.expression === n && this.csharpElementRowKeyIsString(parent.argumentExpression)) { reads += 1; }
            }
            n.forEachChild(visit);
        };
        scope.forEachChild(visit);
        return (bad || bindings !== 1 || reads === 0) ? undefined : type;
    }
    // `const c = list[i]` on a local list whose TS element type is a tuple: the element is a list the printer built (List<object>), so the declaration may name it when every use is a ...
    csharpElementTupleLocalType(declaration, parsedValue: string): string | undefined {
        if (declaration.name?.kind !== SyntaxKind.Identifier || ((declaration.parent?.flags & NodeFlags.Const) === 0)) { return undefined; }
        const init = declaration.initializer;
        if (init?.kind !== SyntaxKind.ElementAccessExpression || !isIdentifier(init.expression) || !isIdentifier(init.argumentExpression)) { return undefined; }
        const receiver = init.expression.text as string;
        const index = init.argumentExpression.text as string;
        if (parsedValue !== `(${receiver} != null && ${index} < ${receiver}.Count ? ${receiver}[${index}] : null)`) {
            return undefined; // only the printer's own guarded read of a declared list
        }
        const checker = this.getChecker();
        const listDeclaration = checker.getSymbolAtLocation(init.expression)?.valueDeclaration?.resolve();
        if (listDeclaration?.kind !== SyntaxKind.VariableDeclaration || this.csharpEnclosingFunction(listDeclaration) !== this.csharpEnclosingFunction(declaration)) { return undefined; }
        let element = checker.getTypeAtLocation(init);
        if (element?.isUnionType?.()) { const arms = element.getTypes().filter((arm) => (arm.flags & (TypeFlags.Undefined | TypeFlags.Null)) === 0); element = (arms.length === 1) ? arms[0] : undefined; }
        if (element === undefined || (element.flags & TypeFlags.Object) === 0 || !checker.isTupleType(element)) { return undefined; }
        const scope = this.csharpEnclosingFunction(declaration);
        const type = 'IList<object>';
        if (scope === undefined || this.csharpTypeNameIsShadowed(scope, type)) { return undefined; }
        const name = declaration.name.text;
        let bindings = 0;
        let reads = 0;
        let bad = false;
        const visit = (n: any) => {
            if (bad || n === undefined || n !== scope && CSHARP_FUNCTION_SCOPES.indexOf(n.kind) >= 0) return;
            if ((n.kind === SyntaxKind.Parameter || n.kind === SyntaxKind.VariableDeclaration) && this.csharpBindingNames(n.name).indexOf(name) >= 0) { bindings += 1; }
            const memberName = n.parent?.kind === SyntaxKind.PropertyAccessExpression && n.parent.name === n;
            if (n !== declaration.name && !memberName && n.kind === SyntaxKind.Identifier && n.text === name) {
                const parent = n.parent;
                if (parent?.kind === SyntaxKind.ElementAccessExpression && parent.expression === n && isNumericLiteral(parent.argumentExpression)
                        && /^\d{1,9}$/.test(parent.argumentExpression.text as string) && this.csharpIsPlainRead(parent)) {
                    reads += 1;
                } else if (parent?.kind !== SyntaxKind.BinaryExpression || [ SyntaxKind.EqualsEqualsEqualsToken, SyntaxKind.ExclamationEqualsEqualsToken ].indexOf(parent.operatorToken?.kind) < 0) { bad = true; return; }
            }
            n.forEachChild(visit);
        };
        scope.forEachChild(visit);
        return (bad || bindings !== 1 || reads === 0) ? undefined : type;
    }
    // `rows[i][k]` read where `rows` is a local of the same function whose TS element type is a tuple (the printer built every element as a list) and `k` is a non-negative int literal...
    csharpTupleElementSlotRead(node): string | undefined {
        const inner: any = node.expression;
        const key: any = node.argumentExpression;
        if (inner?.kind !== SyntaxKind.ElementAccessExpression || !isIdentifier(inner.expression) || !isIdentifier(inner.argumentExpression) || !this.csharpIsPlainRead(node)) { return undefined; }
        let slot: string | undefined = undefined;
        if (isNumericLiteral(key)) {
            slot = key.text as string;
        } else if (isIdentifier(key)) {
            const keyDeclaration: any = this.getChecker().getSymbolAtLocation(key)?.valueDeclaration?.resolve();
            if (keyDeclaration?.kind === SyntaxKind.VariableDeclaration && ((keyDeclaration.parent?.flags & NodeFlags.Const) !== 0) && isNumericLiteral(keyDeclaration.initializer)) {
                slot = this.printNode(key, 0);
                if (!/^\d{1,9}$/.test(keyDeclaration.initializer.text as string)) { return undefined; }
            }
        }
        if (slot === undefined || (isNumericLiteral(key) && !/^\d{1,9}$/.test(slot))) { return undefined; }
        const checker = this.getChecker();
        const listDeclaration = checker.getSymbolAtLocation(inner.expression)?.valueDeclaration?.resolve();
        if (listDeclaration?.kind !== SyntaxKind.VariableDeclaration || this.csharpEnclosingFunction(listDeclaration) !== this.csharpEnclosingFunction(node)) { return undefined; }
        let element = checker.getTypeAtLocation(inner);
        if (element?.isUnionType?.()) { const arms = element.getTypes().filter((arm) => (arm.flags & (TypeFlags.Undefined | TypeFlags.Null)) === 0); element = (arms.length === 1) ? arms[0] : undefined; }
        if (element === undefined || (element.flags & TypeFlags.Object) === 0 || !checker.isTupleType(element)) { return undefined; }
        const receiver = inner.expression.text as string;
        const index = inner.argumentExpression.text as string;
        const printedInner = this.printNode(inner, 0);
        if (printedInner !== `(${receiver} != null && ${index} < ${receiver}.Count ? ${receiver}[${index}] : null)`) {
            return undefined; // only the printer's own guarded read of a declared list
        }
        const scope = this.csharpEnclosingFunction(node);
        if (scope === undefined || this.csharpTypeNameIsShadowed(scope, 'IList<object>')) { return undefined; }
        const name = `${receiver}Slot${node.pos}`;
        return `(${receiver} != null && ${index} < ${receiver}.Count && ${receiver}[${index}] is IList<object> ${name} && ${slot} < ${name}.Count ? ${name}[${slot}] : null)`;
    }
    csharpElementRowKeyIsString(node): boolean { return node !== undefined && (node.kind === SyntaxKind.StringLiteral || node.kind === SyntaxKind.NoSubstitutionTemplateLiteral); }
    csharpBindingNames(name): string[] {
        const names: string[] = [];
        const visit = (n: any) => {
            if (n?.kind === SyntaxKind.Identifier) {
                names.push(n.text);
            } else if (n?.kind === SyntaxKind.ObjectBindingPattern || n?.kind === SyntaxKind.ArrayBindingPattern) { for (const element of n.elements) { visit(element?.name); } }
        };
        visit(name);
        return names;
    }
    csharpElementRowUseIsDictionaryShaped(use): boolean {
        const parent = use.parent;
        if (parent === undefined) { return false; }
        if (parent.kind === SyntaxKind.ElementAccessExpression && parent.expression === use) { return this.csharpElementRowKeyIsString(parent.argumentExpression); }
        if (parent.kind === SyntaxKind.CallExpression && parent.arguments?.[0] === use) {
            const callee = parent.expression;
            // extend casts its first argument to a dictionary (Exchange.Generic.cs Extend), so a dict-typed row is exact
            return callee?.kind === SyntaxKind.PropertyAccessExpression && callee.expression?.kind === SyntaxKind.ThisKeyword
                && (CSHARP_ELEMENT_ROW_READERS.indexOf(callee.name?.text) >= 0 || callee.name?.text === 'extend');
        }
        if (parent.kind === SyntaxKind.BinaryExpression) {
            const op = parent.operatorToken?.kind;
            return op === SyntaxKind.EqualsEqualsEqualsToken || op === SyntaxKind.ExclamationEqualsEqualsToken || op === SyntaxKind.EqualsEqualsToken || op === SyntaxKind.ExclamationEqualsToken;
        }
        return false;
    }
    printAsExpression(node, identation) {
        const type = node.type;
        if (type.kind === SyntaxKind.AnyKeyword) { return `((object)${this.printNode(node.expression, identation)})`; }
        if (type.kind === SyntaxKind.StringKeyword) { return `((string)${this.printNode(node.expression, identation)})`; }
        if (type.kind === SyntaxKind.ArrayType) {
            if (type.elementType.kind === SyntaxKind.AnyKeyword) { return `(IList<object>)(${this.printNode(node.expression, identation)})`; }
            if (type.elementType.kind === SyntaxKind.StringKeyword) {
                // ts 'as string[]' is a compile-time-only assertion with no runtime effect, and C# IList<T> is invariant in BOTH directions: a hard (IList<string>) cast throws on the untyped core...
                return this.printNode(node.expression, identation);
            }
        }
        return this.printNode(node.expression, identation);
    }
    printArrayLiteralExpression(node) {
        const taskType = this.csharpPromiseAllTypedLists.get(this.csharpPromiseAllKey(node));
        const printed = this.csharpPromiseAllPrintList(node);
        // same list text, the element type names the tasks it holds
        if (taskType === undefined) { return printed; }
        const listOpen = (taskType === '__TASK__') ? 'new List<Task>' : ('new List<Task<' + taskType + '>>');
        return listOpen + printed.substring('new List<object>'.length);
    }
    // check this out later
    printArrayIsArrayCall(node, identation, parsedArg = undefined) {
        const h30t01 = this.h30t01IsArrayBinding(node, parsedArg); if (h30t01 !== undefined) return h30t01;
        const h30c05 = this.h30c05BoundListTest(node); if (h30c05 !== undefined) { return h30c05; }
        const listAssign = this.csharpArrayGuardAssignTest(node); if (listAssign !== undefined) { return listAssign; }
        const guardTest = this.csharpIsArrayGuardTest(node, parsedArg); if (guardTest !== undefined) { return guardTest; }
        const guardedLength = this.csharpIsArrayLengthGuard(this.csharpIsArrayGuardingIf(node));
        if (guardedLength !== undefined) { return `(((${parsedArg} is IList<object>) || (${parsedArg} is not null && ${parsedArg}.GetType().IsGenericType && ${parsedArg}.GetType().GetGenericTypeDefinition().IsAssignableFrom(typeof(List<>)))) && ${parsedArg} is System.Collections.IList ${guardedLength})`; }
        const conjGuard = this.csharpH141C02ConjArrayGuardName(node);
        if (conjGuard !== undefined) { return `(((${parsedArg} is IList<object>) || (${parsedArg} is not null && ${parsedArg}.GetType().IsGenericType && ${parsedArg}.GetType().GetGenericTypeDefinition().IsAssignableFrom(typeof(List<>)))) && ${parsedArg} is System.Collections.IList ${conjGuard})`; }
        // a non-name argument (guarded element read, cast) is evaluated once and bound, not printed three times; a null value is not a list (no GetType on null)
        if (!/^[\w.]+$/.test(String(parsedArg).trim())) {
            const v = 'hxArr' + node.pos;
            return `((${parsedArg}) is var ${v} && ((${v} is IList<object>) || (${v} is not null && ${v}.GetType().IsGenericType && ${v}.GetType().GetGenericTypeDefinition().IsAssignableFrom(typeof(List<>)))))`;
        }
        return `((${parsedArg} is IList<object>) || (${parsedArg} is not null && ${parsedArg}.GetType().IsGenericType && ${parsedArg}.GetType().GetGenericTypeDefinition().IsAssignableFrom(typeof(List<>))))`;
    }
    printObjectKeysCall(node, identation, parsedArg = undefined) {
        // `Object.keys(x)` on a receiver the classifier declared a concrete dictionary: the cast only named the box; `.Keys` is the same collection either way
        if ((node?.arguments?.length === 1) && this.csharpReceiverIsDeclaredDictionary(node.arguments[0])) { return `new List<object>(${parsedArg}.Keys)`; }
        const baseView = (node?.arguments?.length === 1) ? this.csharpBaseDictionaryView(node.arguments[0]) : undefined;
        if (baseView !== undefined) {
            return `new List<object>(${baseView}.Keys)`; // the typed view of a hand-written base dictionary
        }
        return `new List<object>(((IDictionary<string,object>)${parsedArg}).Keys)`;
    }
    printObjectValuesCall(node, identation, parsedArg = undefined) {
        if ((node?.arguments?.length === 1) && this.csharpReceiverIsDeclaredDictionary(node.arguments[0])) { return `new List<object>(${parsedArg}.Values)`; }
        return `new List<object>(((IDictionary<string,object>)${parsedArg}).Values)`;
    }
    // the emitted declaration type of an identifier when the embedding classifier declares it a dictionary (ccxt: build/csharp-local-types.js); undefined by default
    csharpDeclaredLocalDictType(node): string | undefined { return undefined; }
    // `this.toArray (d)` on a local the classifier declares a dictionary: the helper's dictionary branch is its value list, and null stays null
    csharpDeclaredDictToArray(node): string | undefined {
        const callee = node?.expression;
        if ((callee?.kind !== SyntaxKind.PropertyAccessExpression) || (callee.expression?.kind !== SyntaxKind.ThisKeyword)
            || (callee.name?.text !== 'toArray') || (node.arguments?.length !== 1) || !isIdentifier(node.arguments[0])
            || ![ 'Dictionary<string, object>', 'IDictionary<string, object>' ].includes(this.csharpDeclaredLocalDictType(node.arguments[0]) as string)) {
            return undefined;
        }
        const name = this.printNode(node.arguments[0], 0).trim();
        return /^\w+$/.test(name) ? `(${name} == null ? null : new List<object>(${name}.Values))` : undefined;
    }
    printArrayPushCall(node, identation, name = undefined, parsedArg = undefined) {
        if (this.csharpPromiseAllTypedListRead(node?.expression?.expression) !== undefined) {
            return `${name}.Add(${parsedArg})`; // the list is a List<Task<T>>, Add binds directly
        }
        const pushReceiver = node?.expression?.expression;
        if (pushReceiver?.kind === SyntaxKind.Identifier) {
            const binding = this.csharpReceiverBinding(pushReceiver);
            if ((binding !== undefined) && ((this.csharpTypedLocals.get(binding) === 'List<string>') || this.csharpStringListLocalDecl(binding))) {
                return `${name}.Add(${parsedArg})`;
            }
        }
        // `x.push (v)` on a receiver whose printed declaration already IS a list needs no cast: (IList<object>)x is an identity conversion and `.Add` binds the same ICollection<object>.Ad...
        if (this.csharpReceiverIsDeclaredList(pushReceiver)) { return `${name}.Add(${parsedArg})`; }
        return  `((IList<object>)${name}).Add(${parsedArg})`;
    }
    // `const xs: string[] = []` inside a `Promise<string[]>` / `string[]` method whose only uses are `xs.push(<string>)` and `return xs`: emit `List<string>` directly
    csharpStringListLocalDecl(declaration): boolean {
        if ((declaration?.kind !== SyntaxKind.VariableDeclaration) || (declaration.name?.kind !== SyntaxKind.Identifier)
            || (((declaration.parent?.flags ?? 0) & NodeFlags.Const) === 0)
            || (declaration.type?.getText?.().replace(/\s+/g, '') !== 'string[]')) { return false; }
        const init = this.csharpUnwrapAssertion(declaration.initializer);
        if (!isArrayLiteralExpression(init) || (init.elements.length !== 0)) { return false; }
        const fn = this.csharpEnclosingFunction(declaration);
        if ((fn?.kind !== SyntaxKind.MethodDeclaration) || (fn.body === undefined) || (fn.name?.kind !== SyntaxKind.Identifier)) { return false; }
        const retType = fn.type?.getText?.().replace(/\s+/g, '');
        if ((retType !== 'Promise<string[]>') && (retType !== 'string[]')) { return false; }
        if ((this.csharpTypedCores !== undefined) && (this.csharpTypedCoreType(fn, fn.name.text) !== 'List<string>')) { return false; }
        const varName = declaration.name.text;
        let sawReturn = false;
        const bad = this.hasNodeWhere(fn.body, (n: any) => {
            if ((n.kind !== SyntaxKind.Identifier) || (n.text !== varName)) { return false; }
            if ((n === declaration.name) || (n.pos === declaration.name.pos && n.end === declaration.name.end)) { return false; }
            const parent = n.parent;
            if ((parent?.kind === SyntaxKind.VariableDeclaration) && (parent.name === n)) { return false; }
            if ((parent?.kind === SyntaxKind.PropertyAccessExpression) && (parent.name === n)) { return false; }
            const bound = this.csharpReceiverBinding(n);
            if ((bound !== undefined) && (bound !== declaration) && (bound.pos !== declaration.pos || bound.end !== declaration.end)) { return false; }
            if ((parent?.kind === SyntaxKind.ReturnStatement) && (parent.expression === n)) {
                sawReturn = true;
                return false;
            }
            if ((parent?.kind === SyntaxKind.PropertyAccessExpression) && (parent.expression === n) && (parent.name?.text === 'push')
                && (parent.parent?.kind === SyntaxKind.CallExpression) && (parent.parent.expression === parent) && (parent.parent.arguments?.length === 1)) {
                const arg = parent.parent.arguments[0];
                if (isStringLiteralLikeNode(arg)) { return false; }
                const exprType = this.csharpExpressionTypeOf(arg) ?? this.csharpSourceLocalType(arg);
                if ((exprType === 'string') || (exprType === 'string?')) { return false; }
                return true;
            }
            return true;
        });
        return !bad && sawReturn;
    }
    // The C# type the emitted declaration gives a local / operand read (`string`, `List<object>`, `Dictionary<string, object>`, ...), or undefined. Installed by build/csharp-local-typ...
    csharpLocalTypeOf(node): string | undefined { return undefined; }
    // The emitted declaration type of a local read the embedding build layer retypes AFTER printing (ccxt: build/csharp-local-types.js): the dict type for the `key in x` rule, undefin...
    csharpDeclaredDictReceiverType(node): string | undefined { return undefined; }
    // is this receiver expression, as printed, a local declared List<object> / IList<object>? Only a bare identifier reads the type hook; a parameter (printed `object`), a member read...
    csharpReceiverIsDeclaredList(receiver): boolean {
        if (receiver?.kind !== SyntaxKind.Identifier) { return false; }
        const type = this.csharpLocalTypeOf(receiver);
        return (type === 'List<object>') || (type === 'IList<object>');
    }
    // ==== element access, call printing and shared typed-read helpers ====
    // The C# declared type of an expression's receiver (`request` in `request["k"] = v`), as the consumer's classifier knows it — ccxt's build/csharp-local-types.js overrides this wit...
    csharpDeclaredReceiverType(node): string | undefined {
        return undefined; // stub to override
    }
    // A receiver whose declared C# type the consumer's classifier names as a concrete dictionary: the `((IDictionary<string,object>)x)` cast around element access is an identity conve...
    csharpReceiverIsDeclaredDictionary(expression): boolean {
        const member = this.csharpMemberReceiver(expression);
        if (member !== undefined && member.kind === 'dict' && member.declared) {
            return true; // the member's own C# declaration is the dictionary: the interface cast is an identity
        }
        if (isPropertyAccessExpression(expression) && expression.expression.kind === SyntaxKind.ThisKeyword
            && CSHARP_DECLARED_DICT_FIELDS.indexOf(expression.name?.text as string) >= 0) {
            return true; // a hand-written member declared IDictionary<string, object>
        }
        const declared = this.csharpDeclaredReceiverType(expression);
        return (declared === 'Dictionary<string, object>') || (declared === 'IDictionary<string, object>') || (declared === 'Dictionary<string, IList<object>>');
    }
    // A dict element WRITE (`request["k"] = v`) on a receiver whose *declared* C# type is already a dictionary needs no `((IDictionary<string,object>)…)` cast: both indexers are the s...
    csharpDictionaryElementWriteTarget(node): string | undefined {
        const parent = node?.parent;
        // `request["k"] += v` keeps the cast: only the plain assignment was audited
        const isWrite = parent?.kind === SyntaxKind.BinaryExpression && parent.operatorToken.kind === SyntaxKind.EqualsToken && parent.left === node;
        if (!isWrite || !this.ELEMENT_ACCESS_WRAPPER_OPEN || !this.ELEMENT_ACCESS_WRAPPER_CLOSE) { return undefined; }
        const { expression, argumentExpression } = node;
        if (!this.csharpReceiverIsDeclaredDictionary(expression)) { return undefined; }
        // the interface cast also carries the string-key proof; only a string key (or a union holding one, the shape the index-signature key type reports) may stay cast-less
        const keyType = this.getChecker().getTypeAtLocation(argumentExpression);
        const members = (keyType.flags === TypeFlags.Union) ? ((keyType as any).getTypes() ?? [keyType]) : [keyType];
        const stringKey = (keyType.flags === TypeFlags.Any) || members.some((t) => this.isStringType(t.flags));
        if (!stringKey) { return undefined; }
        const cast = isStringLiteralLikeNode(argumentExpression) ? '' : '(string)';
        return this.printNode(expression, 0) + '[' + cast + this.printNode(argumentExpression, 0) + ']';
    }
    // eslint-disable-next-line @typescript-eslint/no-empty-function
    printElementAccessExpressionExceptionIfAny(node) {
        // C# never takes the base class's exception path for element access
        return undefined;
    }
    // reads print getValue(recv, key), which yields null for a missing key; a C# indexer throws instead, so the native form is only emitted where the source guarantees the key is ther...
    printElementAccessExpression(node, identation) {
        const viewSeed = this.csharpMemberViewSeed(node); // a const local seeded from a declared typed view
        if (viewSeed !== undefined) { return viewSeed; }
        const declaredMember = this.csharpDeclaredDictMemberElementRead(node); // declared dictionary member read
        if (declaredMember !== undefined) { return declaredMember; }
        const viewRead = this.csharpMemberViewRead(node);
        if (viewRead !== undefined) { return viewRead; }
        const native = this.csharpNativeElementAccess(node);
        if (native !== undefined) { return native; }
        const dictWrite = this.csharpDictionaryElementWriteTarget(node);
        if (dictWrite !== undefined) { return dictWrite; }
        const typedRead = this.printTypedDictElementAccessIfAny(node);
        if (typedRead !== undefined) { return typedRead; }
        if (this.csharpElementAccessReceiverIsList(node)) {
            const type = this.getChecker().getTypeAtLocation(node.argumentExpression);
            const isUnion = ((type.flags & TypeFlags.Union) !== 0) && Array.isArray((type as any).getTypes());
            // the base printer's own key dispatch, plus the union spelling the worker handles: a string (or type-less) key is a dictionary element, never a list index, and keeps the IDictiona...
            const isStringOrUnknownKey = this.isStringType(type.flags) || (type.flags === TypeFlags.Any) || (isUnion && (type as any).getTypes().some((t) => this.isStringType(t.flags)));
            if (!isStringOrUnknownKey) { return `${this.printNode(node.expression, 0)}[Convert.ToInt32(${this.printNode(node.argumentExpression, 0)})]`; }
        }
        if (this.csharpIsPlainIndexWrite(node) && (this.csharpDeclaredLocalType(node.expression) === 'ccxt.pro.ArrayCache')) {
            const type = this.getChecker().getTypeAtLocation(node.argumentExpression);
            if ((type.flags & (TypeFlags.NumberLike)) !== 0 && (type.flags & TypeFlags.Union) === 0) {
                // an ArrayCache IS an IList<object>: its index write goes through that interface
                return `((IList<object>)${this.printNode(node.expression, 0)})[Convert.ToInt32(${this.printNode(node.argumentExpression, 0)})]`;
            }
        }
        const listRead = this.csharpListIndexRead(node);
        if (listRead !== undefined) { return listRead; }
        const keyRead = (this.ELEMENT_ACCESS_WRAPPER_OPEN && !this.printElementAccessExpressionExceptionIfAny(node)) ? this.csharpIdentifierKeyRead(node.expression, node.argumentExpression) : undefined;
        if (keyRead !== undefined) {
            return keyRead; // identifier-key read on a declared collection
        }
        const dictListRead = this.csharpDeclaredDictListElementRead(node);
        if (dictListRead !== undefined) {
            return dictListRead;
        }
        const callKeyRead = (this.ELEMENT_ACCESS_WRAPPER_OPEN && !this.printElementAccessExpressionExceptionIfAny(node)) ? this.csharpDeclaredDictCallKeyRead(node.expression, node.argumentExpression) : undefined;
        if (callKeyRead !== undefined) {
            return callKeyRead;
        }
        const baseField = this.csharpBaseFieldElementRead(node); // after every earlier typed rule
        if (baseField !== undefined) { return baseField; }
        const baseViewRead = (this.ELEMENT_ACCESS_WRAPPER_OPEN && keyRead === undefined && this.printElementAccessExpressionExceptionIfAny(node) === undefined)
            ? this.csharpBaseDictionaryViewRead(node.expression, node.argumentExpression) : undefined;
        if (baseViewRead !== undefined) { return baseViewRead; }
        return super.printElementAccessExpression(node, identation);
    }
    csharpNativeElementAccess(node): string | undefined {
        if (!this.ELEMENT_ACCESS_WRAPPER_OPEN || !this.ELEMENT_ACCESS_WRAPPER_CLOSE) { return undefined; }
        const exception: any = this.printElementAccessExpressionExceptionIfAny(node);
        if (exception) {
            return undefined; // the exception printing wins over the native form
        }
        const { expression, argumentExpression } = node;
        const parent = node.parent;
        const isWrite = parent?.kind === SyntaxKind.BinaryExpression && (parent.operatorToken.kind === SyntaxKind.EqualsToken || parent.operatorToken.kind === SyntaxKind.PlusEqualsToken) && parent.left === node;
        if (isWrite) {
            return undefined; // writes are native already, they are printed with the cast
        }
        const sectionRead = this.csharpMemberSectionRead(expression, argumentExpression);
        if (sectionRead !== undefined) { return sectionRead; }
        const inBound = this.csharpInOpBoundRead(node); if (inBound !== undefined) { return inBound; }
        const int64Read = this.csharpInt64ListLiteralRead(expression, argumentExpression);
        if (int64Read !== undefined) { return int64Read; }
        const h30c05 = this.h30c05BoundListLoopRead(expression, argumentExpression); if (h30c05 !== undefined) { return h30c05; }
        const guardRead = this.csharpIsArrayGuardRead(node); if (guardRead !== undefined) { return guardRead; }
        const tupleSlot = this.csharpTupleElementSlotRead(node); if (tupleSlot !== undefined) { return tupleSlot; }
        const isStringKey = isStringLiteralLikeNode(argumentExpression);
        const isNumberKey = isNumericLiteral(argumentExpression);
        if (!isStringKey && !isNumberKey) {
            return this.csharpLoopIndexListRead(expression, argumentExpression) // counter proven in range by its loop
                ?? this.csharpDeclaredStringIdentifierIndexRead(node, expression, argumentExpression);
        }
        const key = (argumentExpression as any).text;
        const builtFromLiteral = this.csharpLiteralDeclaresKey(node, expression, key, isNumberKey);
        const guarded = !builtFromLiteral && this.csharpKeyPresenceGuarded(node, expression, key);
        if (!builtFromLiteral && !guarded) {
            return this.csharpNativeDeclaredDictionaryRead(expression, argumentExpression)
                ?? this.csharpDeclaredLocalResolverRowRead(expression, argumentExpression)
                ?? this.csharpDeclaredCollectionRead(node, expression, argumentExpression, isStringKey, isNumberKey)
                ?? this.csharpDeclaredStringIndexRead(node, expression, argumentExpression, isNumberKey)
                ?? this.csharpProvenDictionaryRead(node, expression, argumentExpression, isStringKey)
                ?? this.csharpMissingKeyFieldRead(expression, argumentExpression, isStringKey)
                ?? this.csharpBaseDictionaryViewRead(expression, argumentExpression);
        }
        const receiver = this.printNode(expression, 0);
        const printedKey = this.printNode(argumentExpression, 0);
        if (isNumberKey) { return `((${this.ARRAY_KEYWORD})${receiver})[${printedKey}]`; }
        // a receiver the classifier already declared a concrete dictionary keeps its own indexer: the interface cast named the box, never a conversion
        if (this.csharpReceiverIsDeclaredDictionary(expression)) { return `${receiver}[${printedKey}]`; }
        return `((IDictionary<string,object>)${receiver})[${printedKey}]`;
    }
    // `getValue (market, "lit")` / `getValue (currency, "lit")` on a row local the declared table proves is a C# dictionary: the native form tests the key, so a missing key still read...
    csharpIsMarketRowKeyRead(expression, argumentExpression): boolean {
        return isIdentifier(expression) && isStringLiteralLikeNode(argumentExpression) && CSHARP_MARKET_RECEIVER_NAMES.indexOf(expression.text as string) >= 0;
    }
    csharpNativeDeclaredDictionaryRead(expression, argumentExpression): string | undefined {
        if (!this.csharpIsMarketRowKeyRead(expression, argumentExpression) || this.csharpDeclaredDictionaryType(expression) === undefined) return undefined;
        const receiver = this.printNode(expression, 0);
        const printedKey = this.printNode(argumentExpression, 0);
        return this.csharpGuardedRead('', receiver, printedKey);
    }
    // the C# dictionary type the declared table names for a local read, or undefined: the printer's own table, then the build layer's read proof (the row a market/currency builder ret...
    csharpDeclaredDictionaryType(node): string | undefined {
        if (node?.kind !== SyntaxKind.Identifier) { return undefined; }
        const named = this.csharpTypedLocalType(node) ?? this.csharpExpressionTypeOf(node);
        if (named === undefined || CSHARP_NATIVE_DICTIONARY_TYPES.indexOf(named) < 0) { return undefined; }
        return named;
    }
    // the type the embedding build layer recorded for the declaration behind a read (csharpDeclaredLocalTypeResolver): the declarations it retyped itself, i.e. the parameters and loca...
    csharpDeclaredLocalResolverType(node): string | undefined {
        if (typeof this.csharpDeclaredLocalTypeResolver !== 'function') { return undefined; }
        const checker: any = this.checkerOrUndefined();
        if (checker === undefined) { return undefined; }
        const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration?.resolve();
        if (declaration === undefined) { return undefined; }
        const recorded = this.csharpDeclaredLocalTypeResolver(declaration);
        return (typeof recorded === 'string') ? recorded : undefined;
    }
    // the same read for a receiver only the build layer's declared-local resolver names (a parameter the build layer retyped): its box may still be null, so the read carries the helpe...
    csharpDeclaredLocalResolverRowRead(expression, argumentExpression): string | undefined {
        if (!this.csharpIsMarketRowKeyRead(expression, argumentExpression)) { return undefined; }
        const recorded = this.csharpDeclaredLocalResolverType(expression);
        if (recorded === undefined || CSHARP_NATIVE_DICTIONARY_TYPES.indexOf(recorded) < 0) { return undefined; }
        const receiver = this.printNode(expression, 0);
        const printedKey = this.printNode(argumentExpression, 0);
        return this.csharpGuardedRead(`${receiver} != null && `, receiver, printedKey);
    }
    // A literal-key read on a local whose C# declaration is already a collection: no cast needed, but the indexer throws where GetValue answers null, so the native form carries the he...
    csharpDeclaredCollectionRead(node, expression, argumentExpression, isStringKey, isNumberKey): string | undefined {
        if (!isIdentifier(expression) || CSHARP_MARKET_RECEIVER_NAMES.indexOf(expression.text as string) >= 0) return undefined;
        const csharpType = this.csharpDeclaredCollectionType(expression);
        if (csharpType === undefined || this.csharpEnclosingFunction(node) === undefined || !isIdentifier(expression)) return undefined;
        const receiver = this.printNode(expression, 0);
        if (csharpType.indexOf('Dictionary<') >= 0 && !csharpType.startsWith('List<')) {
            if (!isStringKey) {
                return undefined; // the helper reads a dictionary key as a string, a literal index has no native twin
            }
            const printedKey = this.printNode(argumentExpression, 0);
            return this.csharpGuardedRead(`${receiver} != null && `, receiver, printedKey);
        }
        if (isNumberKey) {
            const index = Number((argumentExpression as any).text);
            if (!Number.isInteger(index) || (index < 0)) {
                return undefined; // the helper throws on a negative index too, but never prints one itself
            }
            const fallback = ((csharpType === 'IList<Int64>') || (csharpType === 'List<Int64>')) ? '(Int64?)null' : 'null';
            return `(${receiver} != null && ${index} < ${receiver}.Count ? ${receiver}[${index}] : ${fallback})`;
        }
        return undefined;
    }
    // A literal-index read on a local whose emitted C# declaration is a `string` / `string?` (the type csharpStringReceiverType names, build-layer retypes included): the string indexe...
    csharpDeclaredStringIndexRead(node, expression, argumentExpression, isNumberKey): string | undefined {
        if (!isNumberKey || !isIdentifier(expression) || !this.csharpIsPlainRead(node)) { return undefined; }
        const declared = this.csharpStringReceiverType(expression);
        if (declared !== 'string' && declared !== 'string?') { return undefined; }
        const index = Number((argumentExpression as any).text);
        if (!Number.isInteger(index) || (index < 0)) {
            return undefined; // a negative or fractional literal never binds the indexer the helper reads
        }
        const receiver = this.printNode(expression, 0);
        return `(${receiver} != null && ${index} < ${receiver}.Length ? ${receiver}[${index}].ToString () : null)`;
    }
    // `s[i]` on a declared `string`/`string?` local with an `int`-declared index: GetValue's string branch is `str[Convert.ToInt32(key)].ToString()` behind its null test, with no boun...
    csharpDeclaredStringIdentifierIndexRead(node, expression, argumentExpression): string | undefined {
        if (!isIdentifier(expression) || !isIdentifier(argumentExpression) || !this.csharpIsPlainRead(node)) { return undefined; }
        const declared = this.csharpStringReceiverType(expression);
        const keyType = this.csharpDeclaredKeyType(argumentExpression);
        if ((declared !== 'string' && declared !== 'string?') || (keyType !== 'int' && keyType !== 'Int64?')) { return undefined; }
        const receiver = this.printNode(expression, 0);
        const key = this.printNode(argumentExpression, 0);
        if (keyType === 'Int64?') {
            // the helper's null-key test and its Convert.ToInt32 (which throws past int range)
            return `(${receiver} != null && ${key} != null ? ${receiver}[Convert.ToInt32(${key}.Value)].ToString () : null)`;
        }
        return `(${receiver} != null ? ${receiver}[${key}].ToString () : null)`;
    }
    // The C# collection type a local read was DECLARED with: printed by this printer, or recorded by embedding build layer for a declaration it retyped (csharpDeclaredLocalTypeResolve...
    csharpDeclaredCollectionType(expression): string | undefined {
        const named = this.csharpTypedLocalType(expression);
        if (named !== undefined && CSHARP_NATIVE_COLLECTION_TYPES.indexOf(named) >= 0) { return named; }
        const decl: any = this.csharpReceiverBinding(expression);
        if ((decl?.kind === SyntaxKind.VariableDeclaration) && (decl.initializer !== undefined)) {
            const taskType = this.csharpPromiseAllTypedAwaits.get(this.csharpPromiseAllKey(decl.initializer));
            if (taskType !== undefined) { return (taskType === 'List<ccxt.MarketInterface>') ? 'List<List<ccxt.MarketInterface>>' : 'List<object>'; }
        }
        if (this.csharpDeclaredLocalTypeResolver === undefined) { return undefined; }
        const declaration = this.getChecker().getSymbolAtLocation(expression)?.valueDeclaration?.resolve();
        if (declaration === undefined) { return undefined; }
        const recorded = this.csharpDeclaredLocalTypeResolver(declaration);
        return (recorded !== undefined && CSHARP_NATIVE_COLLECTION_TYPES.indexOf(recorded) >= 0) ? recorded : undefined;
    }
    // A literal-key read on a local still declared `object` but whose box the build layer's value-type oracle (build/csharp-local-types.js) proves a dictionary: the cast makes the rea...
    csharpProvenDictionaryRead(node, expression, argumentExpression, isStringKey): string | undefined {
        if (!isStringKey || !isIdentifier(expression) || CSHARP_MARKET_RECEIVER_NAMES.indexOf(expression.text as string) >= 0) return undefined;
        if (this.csharpTypedLocalType(expression) !== undefined) {
            return undefined; // the declaration this printer wrote names its own type (see above)
        }
        const proven = this.csharpExpressionTypeOf(expression);
        if (proven === undefined || CSHARP_NATIVE_DICTIONARY_TYPES.indexOf(proven) < 0) {
            return undefined; // only a proven dictionary box has the members the read binds
        }
        const func = this.csharpEnclosingFunction(node);
        if (func === undefined || this.csharpReceiverIsRewritten(func, expression)) {
            return undefined; // a reassigned receiver may hold another box at this read
        }
        const local = this.printNode(expression, 0);
        const receiver = `((IDictionary<string, object>)${local})`;
        const printedKey = this.printNode(argumentExpression, 0);
        return this.csharpGuardedRead(`${local} != null && `, receiver, printedKey);
    }
    // the read sits in a branch that a `key in recv` guard admitted: same then-branch as the guard, the else-branch of a negated guard, or after an early-exiting `if (!(key in recv))`
    csharpKeyPresenceGuarded(node, expression, key): boolean {
        const func = this.csharpEnclosingFunction(node);
        if (func === undefined) { return false; }
        const guards = this.csharpInGuardsOf(func).get(expression.getText() + GUARD_KEY_SEPARATOR + key);
        if (guards === undefined || !this.csharpReceiverIsDictionaryLike(expression, key)) { return false; }
        if (this.csharpReceiverIsRewritten(func, expression)) {
            return false; // a reassigned receiver is not the object the guard inspected
        }
        if (this.csharpHasKeyRemoval(func, expression, key)) {
            return false; // delete could have removed the guarded key
        }
        return guards.some((guard) => this.csharpGuardAdmitsRead(guard, node));
    }
    csharpGuardAdmitsRead(guard, read): boolean {
        const negated = this.csharpGuardIsNegated(guard);
        let statement: any = guard;
        while (statement !== undefined && statement.parent !== undefined) {
            const parent: any = statement.parent;
            if (isIfStatement(parent) && this.csharpContains(parent.expression, guard)) {
                if (!negated && this.csharpContains(parent.thenStatement, read) || negated && parent.elseStatement !== undefined && this.csharpContains(parent.elseStatement, read)) return true;
                // `if (!(key in recv)) { return/throw/continue; }` then the read after it
                return Boolean(negated && this.csharpAlwaysExits(parent.thenStatement) && read.getStart() >= parent.getEnd() && this.csharpContains(parent.parent, read));
            }
            if (isWhileStatement(parent) && this.csharpContains(parent.expression, guard)) { return !negated && this.csharpContains(parent.statement, read); }
            statement = parent;
        }
        return false;
    }
    // `key in recv` guards in the function body, indexed by receiver text + key; nested functions are skipped, their guards cannot dominate a read of the outer function
    csharpInGuardsOf(func): Map<string, any[]> {
        const cached = this.csharpGuardIndex.get(func);
        if (cached !== undefined) { return cached; }
        const index: Map<string, any[]> = new Map();
        const collect = (n: any) => {
            if (n !== func && isFunctionLike(n)) { return; }
            if (isBinaryExpression(n) && n.operatorToken.kind === SyntaxKind.InKeyword) {
                const keyNode: any = n.left;
                if (isStringLiteralLikeNode(keyNode) || isNumericLiteral(keyNode)) {
                    const id = n.right.getText() + GUARD_KEY_SEPARATOR + keyNode.text;
                    const list = index.get(id);
                    if (list === undefined) { index.set(id, [ n ]); } else { list.push(n); }
                }
            }
            n.forEachChild(collect);
        };
        collect(func);
        this.csharpGuardIndex.set(func, index);
        return index;
    }
    // the read's receiver is a local whose only initializer is a literal that declares the key, and the local is not reassigned or deleted from afterwards
    csharpLiteralDeclaresKey(node, expression, key, isNumberKey): boolean {
        if (!isIdentifier(expression)) { return false; }
        const symbol: any = this.getChecker().getSymbolAtLocation(expression);
        const declarations: any = (symbol?.declarations ?? []).map((d) => d.resolve());
        if (declarations.length !== 1 || !isVariableDeclaration(declarations[0])) { return false; }
        const declaration: any = declarations[0];
        if (declaration.initializer === undefined || declaration.getStart() >= node.getStart()) { return false; }
        const initializer = declaration.initializer;
        let declares = false;
        if (isNumberKey && isArrayLiteralExpression(initializer)) {
            const spread = initializer.elements.some((element: any) => isSpreadElement(element));
            declares = !spread && Number(key) < initializer.elements.length;
        } else if (!isNumberKey && isObjectLiteralExpression(initializer)) { declares = this.csharpObjectLiteralDeclaresKey(initializer, key); }
        if (!declares) { return false; }
        const func = this.csharpEnclosingFunction(node);
        return func !== undefined && !this.csharpReceiverIsRewritten(func, expression);
    }
    csharpObjectLiteralDeclaresKey(literal, key): boolean {
        for (const property of literal.properties) {
            if (isSpreadAssignment(property)) {
                return false; // spread keys cannot be enumerated
            }
            const name: any = (property as any).name;
            if (name !== undefined && (isIdentifier(name) || isStringLiteralLikeNode(name) || isNumericLiteral(name)) && name.text === key) { return true; }
        }
        return false;
    }
    // the receiver must be a dictionary at runtime for the IDictionary cast to hold; `any` receivers are rejected because the checker cannot tell what the read reaches
    csharpReceiverIsDictionaryLike(expression, key): boolean {
        const type: any = this.getChecker().getTypeAtLocation(expression);
        if (type.flags === TypeFlags.Any || type.flags === TypeFlags.Unknown) { return false; }
        const checker = this.getChecker();
        return checker.getIndexInfoOfType(type, IndexKind.String) !== undefined || checker.getPropertyOfType(type, key) !== undefined;
    }
    // any assignment to the receiver (or to a same-named binding) in the function makes the object the read evaluates unprovable, so the read falls back to the helper
    csharpReceiverIsRewritten(func, expression): boolean {
        const text = expression.getText();
        const name = isIdentifier(expression) ? text : text.split(/[.[]/)[1];
        if (name === undefined) { return true; }
        let rewritten = false;
        const walk = (n: any) => {
            if (rewritten) { return; }
            if (isIdentifier(n) && n.text === name) {
                const parent: any = n.parent;
                rewritten = (isBinaryExpression(parent) && parent.left === n) || ((isPrefixUnaryExpression(parent) || isPostfixUnaryExpression(parent)) && parent.operand === n) || isDeleteExpression(parent);
            }
            n.forEachChild(walk);
        };
        walk(func);
        return rewritten;
    }
    csharpHasKeyRemoval(func, expression, key): boolean {
        const text = expression.getText();
        let removed = false;
        const walk = (n: any) => {
            if (removed) { return; }
            if (isDeleteExpression(n) && isElementAccessExpression(n.expression) && n.expression.expression.getText() === text && n.expression.argumentExpression.getText().replace(/['"]/g, '') === key.replace(/['"]/g, '')) removed = true;
            n.forEachChild(walk);
        };
        walk(func);
        return removed;
    }
    csharpGuardIsNegated(guard): boolean {
        let node: any = guard;
        while (node.parent !== undefined && isParenthesizedExpression(node.parent)) { node = node.parent; }
        return node.parent !== undefined && isPrefixUnaryExpression(node.parent) && node.parent.operator === SyntaxKind.ExclamationToken;
    }
    csharpAlwaysExits(statement): boolean {
        if (statement === undefined) { return false; }
        const exits = (n: any) => isReturnStatement(n) || isThrowStatement(n) || isContinueStatement(n) || isBreakStatement(n);
        if (exits(statement)) { return true; }
        if (isBlock(statement) && statement.statements.length > 0) { return exits(statement.statements[statement.statements.length - 1]); }
        return false;
    }
    // `((List<object>)x)[i] = v` needs no cast when the PRINTED declaration is `List<object>` (identity conversion; not IList<object>, a checked downcast). Type comes via the `csharpL...
    csharpElementAccessReceiverIsList(node) { return this.csharpIsPlainIndexWrite(node) && (this.csharpLocalTypeOf(node.expression) === 'List<object>'); }
    // `x[i] = v` with an identifier receiver
    csharpIsPlainIndexWrite(node): boolean {
        const parent = node?.parent;
        return (node?.kind === SyntaxKind.ElementAccessExpression) && (node.expression?.kind === SyntaxKind.Identifier)
            && (parent?.kind === SyntaxKind.BinaryExpression) && (parent.operatorToken?.kind === SyntaxKind.EqualsToken) && (parent.left === node);
    }
    // an index WRITE (`x["k"] = v`) needs no `((IDictionary<string,object>)x)` cast when the receiver's printed C# declaration already IS a dictionary. The ccxt classifier (build/csha...
    csharpDictionaryIndexWriteNeedsNoCast(node): boolean | undefined { return undefined; }
    // the consumer's classifier may prove the declared C# type of an element-access receiver (`Dictionary<string, object>` / `IDictionary<string, object>`); consumer-installed, so an ...
    csharpElementAccessTypedReceiver(node): string | undefined { return undefined; }
    // `recv[key]` read with a consumer-proven string-keyed dict receiver and a literal key: the typed twin GetValue(IDictionary<string, object>, string) runs the same dictionary read ...
    printTypedDictElementAccessIfAny(node) {
        if (this.csharpElementAccessTypedReceiver(node) === undefined) { return undefined; }
        const { expression, argumentExpression } = node;
        if (!isStringLiteralLikeNode(argumentExpression)) {
            return undefined; // the twin's key parameter is `string`; any other key keeps the object overload
        }
        if (this.csharpIsSetOrAddTarget(node)) {
            return undefined; // a write prints the dictionary element assignment, not this read
        }
        return 'GetValue(' + this.printNode(expression, 0) + ', ' + this.printNode(argumentExpression, 0) + ')';
    }
    printOutOfOrderCallExpressionIfAny(node, identation) {
        if (node.expression.kind === SyntaxKind.PropertyAccessExpression) {
            const expressionText = node.expression.getText().trim();
            const args = node.arguments;
            if (args.length === 1) {
                const parsedArg = this.printNode(args[0], 0);
                switch (expressionText) {
                case "Math.abs": return `Math.Abs(Convert.ToDouble(${parsedArg}))`;
                }
            } else if (args.length === 2)
            {
                const parsedArg1 = this.printNode(args[0], 0);
                const parsedArg2 = this.printNode(args[1], 0);
                switch (expressionText) {
                case "Math.min": return this.csharpNativeMathMinMax(node, 'Min', parsedArg1, parsedArg2) ?? `mathMin(${parsedArg1}, ${parsedArg2})`;
                case "Math.max": return this.csharpNativeMathMinMax(node, 'Max', parsedArg1, parsedArg2) ?? `mathMax(${parsedArg1}, ${parsedArg2})`;
                case "Math.pow": return `Math.Pow(Convert.ToDouble(${parsedArg1}), Convert.ToDouble(${parsedArg2}))`;
                }
            }
            const leftSide = node.expression?.expression;
            const leftSideText = leftSide ? this.printNode(leftSide, 0) : undefined;
            // wrap unknown property this.X calls
            if (leftSideText === this.THIS_TOKEN || leftSide.getFullText().indexOf("(this as any)") > -1) { // double check this
                const res = this.printWrappedUnknownThisProperty(node);
                if (res) { return res; }
            }
        }
        // handle dynamic calls, this[method](A) or exchange[b] (c) using reflection
        if (node.expression.kind === SyntaxKind.ElementAccessExpression) { return this.printDynamicCall(node, identation); }
        return undefined;
    }
    // `parseInt(...)` / `parseFloat(...)` print the runtime helper call; the folds below replace it with the exact box the helper returns, everything else falls through to the printer
    printCallExpression(node, identation) {
        const feeTier = csharpFeeTierLiteral(node);
        if (feeTier !== undefined) { return feeTier; }
        const cacheMapRead = this.csharpCacheMapSafeValue(node); // safeValue on a declared cache dictionary
        if (cacheMapRead !== undefined) { return cacheMapRead; }
        const dictValues = this.csharpDeclaredDictToArray(node); // toArray of a declared dictionary
        if (dictValues !== undefined) { return dictValues; }
        const h143ToArray = this.csharpH143C04ToArray(node); // exchange.toArray(dict) / this.toArray(List<object>)
        if (h143ToArray !== undefined) { return h143ToArray; }
        const listFilter = this.csharpUnindexedFilterToArray(node, identation); // toArray of a list-returning filterByArray
        if (listFilter !== undefined) { return listFilter; }
        const indexedFilter = this.csharpGuardedIndexedFilterToArray(node); // toArray of a guarded indexed filterByArray
        if (indexedFilter !== undefined) { return indexedFilter; }
        const declaredMember = this.csharpDeclaredDictMemberCall(node); // declared dictionary member call
        if (declaredMember !== undefined) { return declaredMember; }
        const nativeParse = this.csharpNativeParseCall(node);
        if (nativeParse !== undefined) { return nativeParse; }
        // the source spelling `this.parseJson (<string expr>)` is the same wrapper as `JSON.parse`
        const callee = node?.expression;
        const nativeJson = this.csharpNativeParseJsonCall(node);
        if (nativeJson !== undefined) { return nativeJson; }
        const futureSettle = this.csharpFutureSettleCall(node);
        if (futureSettle !== undefined) { return futureSettle; }
        const printed = super.printCallExpression(node, identation);
        const pascal = this.csharpInt64TaskCallName(node);
        if (pascal !== undefined) {
            const camel = `this.${callee.name.text}(`;
            const at = printed.indexOf(camel);
            if (at !== -1 && printed.slice(0, at).trim() === '') { return printed.slice(0, at) + `this.${pascal}(` + printed.slice(at + camel.length); }
        }
        const receiver = this.csharpTypedCoreCallReceiver(node);
        if (receiver !== undefined) {
            const camel = `${receiver}.${callee.name.text}(`;
            const at = printed.indexOf(camel);
            if (at !== -1 && printed.slice(0, at).trim() === '') { return printed.slice(0, at) + `${receiver}.${this.csharpPascalName(callee.name.text)}(` + printed.slice(at + camel.length); }
        }
        return printed;
    }
    // ==== typed cores (config.csharp.typedCores) ====
    csharpPascalName(name: string): string { return name.charAt(0).toUpperCase() + name.slice(1); }
    // which typed-core table answers for this node: the prediction tier prints ts/src/prediction/ and the PredictionExchange base; the ws and main tests bind the regular tier
    csharpTypedCoreTier(node): { prediction: boolean, venues: string[] } | undefined {
        if (this.csharpTypedCores === undefined) { return undefined; }
        const fileName = String(node?.getSourceFile?.()?.fileName ?? '').replace(/\\/g, '/');
        if (!fileName.includes('ts/src/') || /\/test\//.test(fileName) || fileName.includes('examples/')) { return undefined; }
        const prediction = fileName.includes('ts/src/prediction/') || /ts\/src\/base\/PredictionExchange[^/]*\.ts$/.test(fileName);
        return { prediction, venues: this.csharpTypedCoreVenues(node) };
    }
    // the class the node is printed in and its ancestors, by class name (bequant -> hitbtc -> ...)
    csharpTypedCoreVenues(node): string[] {
        const venues: string[] = [];
        let owner: any = findAncestor(node, (n) => isClassDeclaration(n));
        const checker: any = this.checkerOrUndefined();
        const seen = new Set<any>();
        while ((owner !== undefined) && !seen.has(owner)) {
            seen.add(owner);
            const name = owner.name?.text;
            if ((name === undefined) || (name === 'Exchange') || (name === 'PredictionExchange')) { break; }
            if (!venues.includes(name)) { venues.push(name); }
            const parent = getAllSuperTypeNodes(owner)[0];
            if ((parent === undefined) || (checker === undefined)) { break; }
            try { owner = checker.getTypeAtLocation(parent)?.getSymbol()?.valueDeclaration?.resolve(); } catch (e) { owner = undefined; }
        }
        return venues;
    }
    // the typed C# return of a core printed at `node`, or '' (the method keeps `Task<object>`)
    csharpTypedCoreType(node, name: string): string { const tier = this.csharpTypedCoreTier(node); if (tier === undefined) { return ''; } return this.csharpTypedCoreTypeIn(name, tier.prediction, tier.venues); }
    csharpTypedCoreTypeIn(name: string, prediction: boolean, venues: string[]): string {
        const tables = this.csharpTypedCores;
        if (tables === undefined) { return ''; }
        const has = (table, key) => (table !== undefined) && Object.prototype.hasOwnProperty.call(table, key);
        for (const venue of venues) { if (has(tables.venue, venue) && has(tables.venue[venue], name)) { return tables.venue[venue][name]; } }
        if (has(tables.snapshot, name)) { const snapshot = tables.snapshot[name]; return (prediction && (snapshot.predictionType !== undefined)) ? snapshot.predictionType : snapshot.type; }
        if (prediction && has(tables.prediction, name)) { return tables.prediction[name]; }
        return has(tables.base, name) ? tables.base[name] : '';
    }
    // the printed receiver of a typed-core call that prints the PascalCase name: `this` / `base` in exchange sources, `exchange` in the ws and main tests; undefined for every other call
    csharpTypedCoreCallReceiver(node): string | undefined {
        const callee: any = node?.expression;
        if ((this.csharpTypedCores === undefined) || (callee === undefined) || !isPropertyAccessExpression(callee) || !isIdentifier(callee.name)) { return undefined; }
        const fileName = String(node.getSourceFile?.()?.fileName ?? '').replace(/\\/g, '/');
        const receiver: any = callee.expression;
        let printed: string | undefined = undefined;
        const inMemory = !fileName.includes('ts/src/') && (this.csharpTypedCoreInMemoryReceiver !== undefined);
        if (fileName.includes('ts/src/pro/test/Exchange/') || inMemory) {
            const wanted = inMemory ? this.csharpTypedCoreInMemoryReceiver : 'exchange';
            printed = (isIdentifier(receiver) && (receiver.text === wanted)) ? wanted : undefined;
            if (printed === undefined) { return undefined; }
            return (this.csharpTypedCoreTypeIn(callee.name.text, false, []) !== '') ? printed : undefined;
        }
        if (/\/test\//.test(fileName) || fileName.includes('examples/')) { return undefined; }
        if (receiver.kind === SyntaxKind.ThisKeyword) { printed = 'this'; } else if (receiver.kind === SyntaxKind.SuperKeyword) { printed = 'base'; }
        return ((printed !== undefined) && (this.csharpTypedCoreType(node, callee.name.text) !== '')) ? printed : undefined;
    }
    // ws `future.resolve (x)` / `future.reject (e)` statements: the local is the ws runtime's Future (cs/ccxt/ws/Future.cs: void resolve(object) / reject(object)), whose C# declaratio...
    csharpFutureSettleCall(node): string | undefined {
        const callee = node?.expression;
        if (!isPropertyAccessExpression(callee) || !isIdentifier(callee.expression) || (callee.expression.text !== 'future') || (node.parent?.kind !== SyntaxKind.ExpressionStatement)) { return undefined; }
        const method = callee.name?.text;
        if ((method !== 'resolve') && (method !== 'reject')) { return undefined; }
        const fileName = String(node.getSourceFile?.()?.fileName ?? '').replace(/\\/g, '/');
        if (fileName.includes('ts/src/') && !fileName.includes('ts/src/pro/') && !fileName.includes('ts/src/prediction/')) { return undefined; }
        const argc = node.arguments?.length ?? 0;
        if (argc > 1 || ((method === 'reject') && (argc !== 1))) { return undefined; }
        const args = (node.arguments ?? []).map((arg) => this.printNode(arg, 0).trim()).join(', ');
        return (method === 'resolve') ? `(future as Future).resolve(${args})` : `((Future)future).reject(${args})`;
    }
    // `this.<name> (...)` resolving to an async method whose checker return type is `Promise<int>` / `Promise<Int>`: its C# signature is the typed core `Task<Int64> <Name>(...)` (the ...
    csharpInt64TaskCallName(node): string | undefined {
        const callee = node?.expression;
        if (!this.csharpPascalInt64TaskCalls || (callee?.kind !== SyntaxKind.PropertyAccessExpression) || (callee.expression?.kind !== SyntaxKind.ThisKeyword) || (node.parent?.kind !== SyntaxKind.AwaitExpression)) return undefined;
        const checker: any = this.checkerOrUndefined();
        if (checker === undefined) { return undefined; }
        try {
            const signature = checker.getResolvedSignature(node);
            const declaration = signature?.declaration?.resolve();
            if (!isMethodDeclaration(declaration) || !this.isAsyncFunction(declaration) || (declaration.name as any)?.text !== callee.name.text) { return undefined; }
            const returned = checker.getReturnTypeOfSignature(signature);
            if (this.getTypeFromRawType(returned) !== this.PROMISE_TYPE_KEYWORD) { return undefined; }
            const inner = checker.getTypeArguments(returned)?.[0];
            // `type int = number` keeps no alias symbol on the checker type: read the annotation's name
            const annotated = (declaration.type as any)?.typeArguments?.[0];
            const alias = (annotated?.kind === SyntaxKind.TypeReference) ? annotated.typeName?.text : inner?.getAliasSymbol?.()?.escapedName;
            const numeric = (inner !== undefined) && (((inner.flags & TypeFlags.Number) !== 0)
                || (((inner.flags & TypeFlags.Union) !== 0) && (inner as UnionType).getTypes().some((t) => (t.flags & TypeFlags.Number) !== 0)));
            if (!numeric || ((alias !== 'Int') && (alias !== 'int'))) { return undefined; }
        } catch (e) { return undefined; }
        const name = callee.name.text as string;
        return name.charAt(0).toUpperCase() + name.slice(1);
    }
    // the printed key of ContainsKey must itself be a C# string: a literal, a local this printer declared `string`, a call it types as string, or its own `((string)x)` cast
    csharpNativeStringKey(key): string | undefined {
        if (key?.kind === SyntaxKind.ParenthesizedExpression) { return this.csharpNativeStringKey(key.expression); }
        if (isStringLiteralLikeNode(key)) { return this.printNode(key, 0); }
        if (isIdentifier(key)) {
            const named = this.csharpTypedLocalType(key);
            // a non-nullable string local is the printed proof ContainsKey needs (`string?` still needs the checker's string, or a null key would throw where inOp says false)
            if (named === 'string') { return this.printNode(key, 0); }
            if ((named === undefined) || (named.indexOf('string') !== 0)) { return undefined; }
            return this.isStringType(this.getChecker().getTypeAtLocation(key).flags) ? this.printNode(key, 0) : undefined;
        }
        if (this.csharpCallReturnType(key) === 'string') {
            // the callee's C# signature is a plain string; the checker proof is the phase-1 gate
            return this.isStringType(this.getChecker().getTypeAtLocation(key).flags) ? this.printNode(key, 0) : undefined;
        }
        const printed = this.printNode(key, 0);
        if (!printed.startsWith('((string)')) { return undefined; }
        // the cast is the printer's own string view of the value: only a checker-proven string operand may have it (a non-string box would throw where the helper says false)
        return this.isStringType(this.getChecker().getTypeAtLocation(key).flags) ? printed : undefined;
    }
    // the checker's view of an `in` / `.length` operand: a dictionary carries a string index signature, an array is the Array reference type. `any` proves nothing
    csharpIsDictionaryType(type): boolean { if (type === undefined || this.isAnyType(type.flags)) { return false; } return this.getChecker().getIndexTypeOfType(type, IndexKind.String) !== undefined; }
    csharpIsArrayType(type): boolean { if (type === undefined || this.isAnyType(type.flags)) { return false; } return type?.getSymbol()?.escapedName === 'Array'; }
    // a union of dictionary members and nullish ones (what a `Dict | undefined` signature widens to): a C# reference that happens to be null is a nullish arm, not a scalar one. Any ot...
    csharpNullableDictionaryType(type): boolean {
        if (type === undefined || ((type.flags & TypeFlags.Union) === 0)) { return false; }
        let dictionaries = 0;
        for (const member of (type as UnionType).getTypes() ?? []) {
            if ((member.flags & (TypeFlags.Undefined | TypeFlags.Null)) !== 0) { continue; }
            if (!this.csharpIsDictionaryType(member)) { return false; }
            dictionaries++;
        }
        return dictionaries > 0;
    }
    // a dictionary whose values are `any` — the shape the transpiled C# boxes as Dictionary<string, object>. A `Dictionary<Future>` / `Dictionary<Currency>` keeps the helper: the C# c...
    csharpIsAnyValuedDictionaryType(type): boolean {
        if (!this.csharpIsDictionaryType(type)) { return false; }
        const value = this.getChecker().getIndexTypeOfType(type, IndexKind.String);
        return (value !== undefined) && this.isAnyType(value.flags);
    }
    // The C# dictionary a ContainsKey receiver reads through, or undefined: printer tables, then the build layer's declared-type table, then an `object` parameter proven a dictionary ...
    csharpNativeDictionaryReceiver(obj): { text: string, nullTest?: string } | undefined {
        const checker = this.getChecker();
        const type = checker.getTypeAtLocation(obj);
        const nullable = this.csharpNullableDictionaryType(type);
        const receiver = this.csharpNativeReceiver(obj);
        if (receiver !== undefined) {
            // only a dictionary C# type carries ContainsKey (IList<object> / List<Dictionary<...>> keep the helper)
            if (receiver.type.indexOf('Dictionary<') < 0 || receiver.type.startsWith('List<')) { return undefined; }
            const member = this.csharpMemberReceiver(obj);
            if (member !== undefined && member.nullTest !== undefined) { return { text: receiver.text, nullTest: member.nullTest }; }
            return nullable ? { text: receiver.text, nullTest: receiver.text } : { text: receiver.text };
        }
        // the embedding build layer's declared-type table names the type the local's own declaration carries, so it needs neither the checker proof nor a cast
        const declared = this.csharpExpressionTypeOf(obj);
        if (declared !== undefined) { return (declared.indexOf('Dictionary<') >= 0 && !declared.startsWith('List<')) ? { text: this.printNode(obj, 0) } : undefined; }
        // an `object` box: only a parameter of this function (a local may box the hand-written base's own instantiation — `client.futures` is IDictionary<string, Future> — and the printer...
        if (!isIdentifier(obj) || (this.csharpTypedLocalType(obj) !== undefined)) { return undefined; }
        const name = obj.text as string;
        if (this.csharpNameWrittenBefore(obj, name)) { return undefined; }
        const declaration = checker.getSymbolAtLocation(obj)?.valueDeclaration?.resolve();
        if (declaration?.kind !== SyntaxKind.Parameter) {
            return undefined; // a local may box a hand-written instantiation the printer cannot name
        }
        const printed = this.printNode(obj, 0);
        const text = `((IDictionary<string, object>)${printed})`;
        // the params bag: the printer's own `??= new Dictionary<string, object>()` line made the box a dictionary whatever the caller passed, so no checker proof is needed (and no null te...
        if ((declaration as ParameterDeclaration).initializer?.kind === SyntaxKind.ObjectLiteralExpression) { return { text }; }
        if ((!this.csharpIsDictionaryType(type) && !nullable) || !this.csharpIsAnyValuedDictionaryType(type)) { return undefined; }
        return { text, nullTest: printed };
    }
    // `key in obj` -> `obj.ContainsKey(key)`, only when both the printed key and the printed operand are already C# string / dictionary values. Every other shape keeps the inOp helper
    csharpNativeInExpression(key, obj): string | undefined {
        const baseFieldIn = this.csharpBaseFieldInExpression(key, obj); // a declared base field keeps the helper's key null test
        if (baseFieldIn !== undefined) { return baseFieldIn; }
        const viewIn = this.csharpBaseDictionaryViewIn(key, obj);
        if (viewIn !== undefined) {
            return viewIn; // the typed view of a hand-written base dictionary carries the helper's null tests
        }
        const printedKey = this.csharpNativeStringKey(key);
        if (printedKey === undefined) { return this.csharpDeclaredDictInExpression(key, obj) ?? this.csharpMemberInExpression(key, obj) ?? this.csharpJsonBoxInExpression(key, obj); }
        const receiver = this.csharpNativeDictionaryReceiver(obj);
        if (receiver !== undefined) { const call = `${receiver.text}.ContainsKey(${printedKey})`; return (receiver.nullTest === undefined) ? call : `(${receiver.nullTest} != null && ${call})`; }
        // a receiver the embedding build layer retypes AFTER printing: the checker may see `any` on it, so no table above names it (see csharpDeclaredDictInExpression)
        return this.csharpDeclaredDictInExpression(key, obj) ?? this.csharpDictOrNullInExpression(key, obj) ?? this.csharpJsonBoxInExpression(key, obj);
    }
    // `key in x` on a box the request / response pipeline only fills with parsed JSON (a string-keyed dictionary, a list, a scalar or null): the dictionary test plus ContainsKey.
    // Every other kind answers false, as `in` does on a non-object; a null identifier key answers false like the helper
    csharpJsonBoxInExpression(key, obj): string | undefined {
        const source: string = String(obj.getSourceFile?.()?.fileName ?? '').replace(/\\/g, '/');
        if (!source.includes('ts/src/') || source.includes('ts/src/test/') || source.includes('examples/')) { return undefined; }
        let printedKey: string | undefined;
        if (isStringLiteralLikeNode(key)) {
            printedKey = this.printNode(key, 0);
        } else if (isIdentifier(key)) {
            printedKey = this.csharpNativeStringKey(key) ?? this.csharpDeclaredStringKey(key);
        }
        // a string the checker proves but no printed declaration names is read through its own type test
        const tested = (printedKey === undefined) && isIdentifier(key) && this.isStringType(this.getChecker().getTypeAtLocation(key).flags);
        if (((printedKey === undefined) && !tested) || !this.csharpIsJsonBox(obj, isStringLiteralLikeNode(key))) { return undefined; }
        const file: any = obj.getSourceFile?.();
        const next = (this.csharpInOpDictCounters.get(file) ?? 0);
        this.csharpInOpDictCounters.set(file, next + 1);
        const head = `(${this.printNode(obj, 0)} is IDictionary<string, object> inOpDict${next} && `;
        if (printedKey !== undefined && isIdentifier(key)) { this.csharpInOpDictBindings.set(key.parent, `inOpDict${next}[${printedKey}]`); }
        if (printedKey === undefined) {
            const bound = this.csharpMemberKeyVariable(key);
            return `${head}${this.printNode(key, 0)} is string ${bound} && inOpDict${next}.ContainsKey(${bound}))`;
        }
        const keyTest = isIdentifier(key) ? `${printedKey} != null && ` : '';
        return `${head}${keyTest}inOpDict${next}.ContainsKey(${printedKey}))`;
    }
    csharpIsJsonBox(obj, literalKey: boolean): boolean {
        if (isElementAccessExpression(obj)) { return this.csharpLiteralRowsLocal(obj.expression); }
        if (!isIdentifier(obj)) { return false; }
        const declaration: any = this.checkerOrUndefined()?.getSymbolAtLocation(obj)?.valueDeclaration?.resolve();
        const method: any = this.csharpEnclosingFunction(obj);
        if ((declaration === undefined) || (method?.body === undefined) || (this.csharpEnclosingFunction(declaration) !== method)) { return false; }
        if (isVariableDeclaration(declaration)) {
            // a local with a name key is left to the host's declared-dictionary rules
            if (!literalKey) { return false; }
            this.csharpJsonBoxProof = true;
            try { return this.csharpDictOrNullValue(obj, 0); } finally { this.csharpJsonBoxProof = false; }
        }
        if (!isParameterDeclaration(declaration) || (this.csharpPrintedParamType(obj) !== undefined) || (this.csharpParamWrites(method, declaration).length !== 0)) { return false; }
        const name: string = (method.name as any)?.text ?? '';
        const index = Array.from(method.parameters ?? []).findIndex((p: any) => p.name?.text === (declaration.name as any)?.text);
        if (CSHARP_JSON_BOX_PARAMS[name] === index) { return true; }
        // a parser's subject is the response it parses
        return (index === 0) && /^parse[A-Z]/.test(name) && this.isAnyType(this.getChecker().getTypeAtLocation(obj).flags);
    }
    // a `const x: Dict = {}` local whose every `x[k] = v` in the function stores an object literal: each element is a dictionary this function built
    csharpLiteralRowsLocal(node): boolean {
        if (!isIdentifier(node)) { return false; }
        const declaration: any = this.checkerOrUndefined()?.getSymbolAtLocation(node)?.valueDeclaration?.resolve();
        const method: any = this.csharpEnclosingFunction(node);
        if ((declaration === undefined) || !isVariableDeclaration(declaration) || (method?.body === undefined) || (this.csharpEnclosingFunction(declaration) !== method)) { return false; }
        if (((declaration.parent.flags & NodeFlags.Const) === 0) || (declaration.initializer === undefined) || !isObjectLiteralExpression(declaration.initializer)
            || (declaration.initializer.properties.length !== 0)) {
            return false;
        }
        let rows = 0;
        let other = false;
        const visit = (n) => {
            if (isBinaryExpression(n) && CSHARP_ASSIGNMENT_TOKENS.has(n.operatorToken.kind) && isElementAccessExpression(n.left) && isIdentifier(n.left.expression)
                && (n.left.expression.text === node.text)) {
                if ((n.operatorToken.kind === SyntaxKind.EqualsToken) && isObjectLiteralExpression(n.right)) { rows++; } else { other = true; }
            } else if (isIdentifier(n) && (n.text === node.text) && (n !== declaration.name)) {
                // the local never leaves the function: it is only indexed, tested with `in` or listed
                const parent: any = n.parent;
                const indexed = isElementAccessExpression(parent) && (parent.expression === n);
                const tested = isBinaryExpression(parent) && (parent.operatorToken.kind === SyntaxKind.InKeyword) && (parent.right === n);
                const listed = isCallExpression(parent) && isPropertyAccessExpression(parent.expression) && isIdentifier(parent.expression.expression)
                    && (parent.expression.expression.text === 'Object') && ((parent.expression.name.text === 'values') || (parent.expression.name.text === 'keys'));
                if (!indexed && !tested && !listed) { other = true; }
            }
            n.forEachChild(visit);
        };
        method.body.forEachChild(visit);
        return !other && (rows > 0);
    }
    // `"k" in x` on an `object` local every write of which is a params bag, a declared dictionary, `this.omit (<such>, ...)`, a ternary of two such values or slot 1 of a base handlePa...
    csharpDictOrNullInExpression(key, obj): string | undefined {
        const source: string = String(obj.getSourceFile?.()?.fileName ?? '').replace(/\\/g, '/');
        if (!isStringLiteralLikeNode(key) || !isIdentifier(obj) || !source.includes('ts/src/') || source.includes('ts/src/test/') || source.includes('examples/')) { return undefined; }
        const declaration: any = this.checkerOrUndefined()?.getSymbolAtLocation(obj)?.valueDeclaration?.resolve();
        if ((declaration === undefined) || !isVariableDeclaration(declaration) || (!this.csharpDictOrNullValue(obj, 0) && !this.csharpIsDictionaryNarrowed(obj, declaration))) { return undefined; }
        const file: any = obj.getSourceFile?.();
        const next = (this.csharpInOpDictCounters.get(file) ?? 0);
        this.csharpInOpDictCounters.set(file, next + 1);
        return `(${this.printNode(obj, 0)} is IDictionary<string, object> inOpDict${next} && inOpDict${next}.ContainsKey(${this.printNode(key, 0)}))`;
    }
    // `obj` sits in the then-branch of `if (this.isDictionary (obj) [&& ...])` and nothing in that branch writes it: the box is a dictionary there, so the type test plus ContainsKey i...
    csharpIsDictionaryNarrowed(obj, declaration): boolean {
        const isGuard = (c) => isCallExpression(c) && isPropertyAccessExpression(c.expression) && (c.expression.expression.kind === SyntaxKind.ThisKeyword)
            && (c.expression.name.text === 'isDictionary') && (c.arguments.length === 1) && isIdentifier(c.arguments[0])
            && (this.checkerOrUndefined()?.getSymbolAtLocation(c.arguments[0])?.valueDeclaration?.resolve() === declaration);
        const guarded = (c) => {
            while (isParenthesizedExpression(c)) { c = c.expression; }
            return isGuard(c) || (isBinaryExpression(c) && (c.operatorToken.kind === SyntaxKind.AmpersandAmpersandToken) && (guarded(c.left) || guarded(c.right)));
        };
        for (let n: any = obj; (n !== undefined) && !isFunctionLike(n); n = n.parent) {
            const branch = n.parent;
            if ((branch !== undefined) && isIfStatement(branch) && (branch.thenStatement === n) && guarded(branch.expression)) {
                const holder: any = { body: n };
                return this.csharpParamWrites(holder, declaration).length === 0;
            }
        }
        return false;
    }
    csharpDictOrNullValue(node, depth: number): boolean {
        while ((node !== undefined) && (isParenthesizedExpression(node) || isAsExpression(node))) { node = node.expression; }
        if ((node === undefined) || (depth > 6)) { return false; }
        if (isObjectLiteralExpression(node)) { return true; }
        if (isConditionalExpression(node)) { return this.csharpDictOrNullValue(node.whenTrue, depth + 1) && this.csharpDictOrNullValue(node.whenFalse, depth + 1); }
        if (isCallExpression(node) && isPropertyAccessExpression(node.expression) && (node.expression.expression.kind === SyntaxKind.ThisKeyword)
            && (node.expression.name.text === 'omit') && (node.arguments.length >= 1)) {
            return this.csharpDictOrNullValue(node.arguments[0], depth + 1);
        }
        if (isElementAccessExpression(node)) { return this.csharpDictOrNullTupleSlot(node, depth); }
        if (!isIdentifier(node)) { return false; }
        const declared = this.csharpDeclaredReadType(node) ?? this.csharpDeclaredLocalResolverType(node) ?? this.csharpPrintedParamType(node);
        if ((declared === 'Dictionary<string, object>') || (declared === 'IDictionary<string, object>')) { return true; }
        const declaration: any = this.checkerOrUndefined()?.getSymbolAtLocation(node)?.valueDeclaration?.resolve();
        if (declaration === undefined) { return false; }
        const method: any = this.csharpEnclosingFunction(node);
        if ((method === undefined) || (this.csharpEnclosingFunction(declaration) !== method)) { return false; }
        const writes = this.csharpParamWrites(method, declaration);
        if (isParameterDeclaration(declaration)) {
            // a `params = {}` bag nothing writes; the request pipeline (sign / fetch2 / ...) forwards other boxes
            const name = (method.name as any)?.text ?? '';
            return (writes.length === 0) && (declaration.initializer !== undefined) && isObjectLiteralExpression(declaration.initializer)
                && (this.csharpJsonBoxProof || ([ 'sign', 'request', 'fetch2', 'calculateRateLimiterCost', 'handleErrors' ].indexOf(name) < 0));
        }
        if (!isVariableDeclaration(declaration) || !this.csharpIsSingleDeclarator(declaration) || (declaration.initializer === undefined)) { return false; }
        return [ declaration.initializer, ...writes ].every((value) => this.csharpDictOrNullValue(value, depth + 1));
    }
    // `tuple[1]` of `const tuple = this.handleParamString (<bag>, ...)` (handleParam* / handleOptionAndParams*, not overridden by the venue class): the base helpers return the bag or ...
    csharpDictOrNullTupleSlot(node, depth: number): boolean {
        if (!isIdentifier(node.expression) || !isNumericLiteral(node.argumentExpression) || (node.argumentExpression.text !== '1')) { return false; }
        const tuple: any = this.checkerOrUndefined()?.getSymbolAtLocation(node.expression)?.valueDeclaration?.resolve();
        if ((tuple === undefined) || !isVariableDeclaration(tuple) || ((tuple.parent.flags & NodeFlags.Const) === 0)) { return false; }
        const init: any = tuple.initializer;
        if ((init === undefined) || !isCallExpression(init) || !isPropertyAccessExpression(init.expression) || (init.expression.expression.kind !== SyntaxKind.ThisKeyword)
            || !/^(?:handleParam(?:String|Integer|Bool)2?|handleOptionAndParams2?)$/.test(init.expression.name.text) || (init.arguments.length < 1)) {
            return false;
        }
        const name = init.expression.name.text;
        const owner: any = findAncestor(node, (n) => isClassDeclaration(n));
        if ((owner !== undefined) && owner.members.some((m) => isMethodDeclaration(m) && ((m.name as any)?.text === name))) { return false; }
        return this.csharpDictOrNullValue(init.arguments[0], depth + 1);
    }
    // `key in this.<member>` / `key in client.<member>` where the member's declared C# type is a string-keyed dictionary that may hold null (an interface-typed or initializer-less dec...
    csharpMemberInExpression(key, obj): string | undefined {
        const member = this.csharpMemberReceiver(obj);
        if (member === undefined || member.kind !== 'dict' || member.nullTest === undefined || !isIdentifier(key)) return undefined;
        const keyKind = this.csharpMemberKeyKind(key);
        const printedKey = this.printNode(key, 0);
        if (keyKind === 'string' || keyKind === 'string?') { return `(${member.nullTest} != null && ${printedKey} != null && ${member.text}.ContainsKey(${printedKey}))`; }
        if (keyKind === 'object' || keyKind === 'param') {
            const bound = this.csharpMemberKeyVariable(key);
            return `(${member.nullTest} != null && ${printedKey} is string ${bound} && ${member.text}.ContainsKey(${bound}))`;
        }
        return undefined;
    }
    // how an identifier key reaches a dictionary member: 'string' when its printed C# declaration is a string; 'object' when the declaration is `object` (inOp answers false for a non-...
    csharpMemberKeyKind(key): 'string' | 'string?' | 'object' | 'param' | undefined {
        const keyType = this.csharpDeclaredKeyType(key) ?? this.csharpDeclaredLocalResolverType(key);
        if (keyType === 'string' || keyType === 'string?') {
            return keyType; // both are tested: a `string` local may still hold null at run time, and ContainsKey(null) throws
        }
        if (keyType === 'object') { return 'object'; }
        if (keyType !== undefined) { return undefined; }
        const binding: any = this.csharpReceiverBinding(key);
        if (binding?.kind !== SyntaxKind.Parameter || binding.initializer !== undefined) { return undefined; }
        const type = this.getChecker().getTypeAtLocation(key);
        const members = ((type.flags & TypeFlags.Union) !== 0) ? ((type as UnionType).getTypes() ?? []) : [ type ];
        let strings = 0;
        for (const member of members) { if ((member.flags & (TypeFlags.Undefined | TypeFlags.Null)) !== 0) { continue; } if (!this.isStringType(member.flags)) { return undefined; } strings++; }
        return strings > 0 ? 'param' : undefined;
    }
    // the pattern variable that binds an `object` key proven a string by its type test: the file's next `inOpKey<N>` (the numbering the host's own membership rules continue from)
    csharpMemberKeyVariable(key): string { const file: any = key.getSourceFile?.(); const next = (this.csharpMemberKeyCounters.get(file) ?? 0); this.csharpMemberKeyCounters.set(file, next + 1); return `inOpKey${next}`; }
    // `key in obj` on a local whose EMITTED declaration is a dictionary the printer cannot name itself (build/csharp-local-types.js retypes it, answers csharpDeclaredDictReceiverType)...
    csharpDeclaredDictInExpression(key, obj): string | undefined {
        if (obj?.kind !== SyntaxKind.Identifier) { return undefined; }
        const declared = this.csharpDeclaredDictReceiverType(obj);
        if ((declared === undefined) || (declared.indexOf('Dictionary<') < 0) || declared.startsWith('List<')) { return undefined; }
        const printedKey = this.csharpNativeStringKey(key) ?? this.csharpDeclaredStringKey(key);
        if (printedKey === undefined) { return undefined; }
        const receiver = this.printNode(obj, 0);
        // an identifier key may hold null, where a bare ContainsKey throws ArgumentNullException: the helper's own null guard is emitted back. Undefined by default, so an untyped run is b...
        if (isIdentifier(key)) { return `((${printedKey} != null) && (${receiver}?.ContainsKey(${printedKey}) == true))`; }
        return undefined;
    }
    // the key of the rule above, when the printer's own tables name no string for it but the embedding build layer's record does (the same hook the isEqual twin reads)
    csharpDeclaredStringKey(key): string | undefined {
        if (key?.kind !== SyntaxKind.Identifier) { return undefined; }
        const type = this.csharpLocalTypeOf(key);
        return ((type === 'string') || (type === 'string?')) ? this.printNode(key, 0) : undefined;
    }
    // `x["k"]` — the element read of a dictionary key this printer prints as getValue(x, "k")
    csharpStringKeyedElementAccess(node): boolean { return (node?.kind === SyntaxKind.ElementAccessExpression) && isStringLiteralLikeNode(node.argumentExpression); }
    // the declared C# type of a dictionary receiver: a local the embedding build layer retypes (csharpExpressionTypeResolver) or a hand-written BaseExchange field; undefined keeps the...
    csharpDictionaryReceiverType(node): string | undefined {
        const native = this.csharpNativeReceiver(node);
        const declared = (native !== undefined) ? native.type : this.csharpExpressionTypeOf(node);
        if ((declared === undefined) || (declared.indexOf('Dictionary<') < 0) || declared.startsWith('List<')) { return undefined; }
        return declared;
    }
    // the scalar branches isEqual can compare an element with: every member of the element's TypeScript type must be a boolean, a string or undefined, or the helper stays
    csharpScalarElementKinds(node): number {
        try {
            const type = this.getChecker().getTypeAtLocation(node);
            const members = ((type.flags & TypeFlags.Union) !== 0) ? ((type as any).getTypes() ?? []) : [ type ];
            let kinds = 0;
            for (const member of members) {
                const flags = member.flags;
                if (flags & (TypeFlags.Boolean | TypeFlags.BooleanLiteral)) {
                    kinds |= CSHARP_SCALAR_ELEMENT_BOOL;
                } else if (flags & (TypeFlags.String | TypeFlags.StringLiteral | TypeFlags.TemplateLiteral)) { kinds |= CSHARP_SCALAR_ELEMENT_STRING; } else if (!(flags & TypeFlags.Undefined)) { return 0; }
            }
            return kinds;
        } catch (e) {
            return 0; // in-memory program without a checker
        }
    }
    // `null` and the `undefined` identifier both print as the C# null literal
    csharpOperandIsNullLiteral(node): boolean { return (node?.kind === SyntaxKind.NullKeyword) || ((node?.kind === SyntaxKind.Identifier) && (node.text === 'undefined')); }
    // the C# type of a whole-call / whole-property initializer, keyed on the AST so the printer's cast wrappers (`((string)x).ToUpper()`) do not hide the callee
    csharpCallReturnType(initializer): string | undefined {
        if (initializer?.kind === SyntaxKind.PropertyAccessExpression) {
            // `x.length` prints `((string)x).Length` or `getArrayLength(x)`, both int
            return (initializer.name?.text === 'length') ? 'int' : undefined;
        }
        if (initializer?.kind !== SyntaxKind.CallExpression) { return undefined; }
        const expression = initializer.expression;
        if (expression?.kind !== SyntaxKind.PropertyAccessExpression) { return undefined; }
        const methodName = expression.name?.text as string;
        const target = expression.expression;
        // `s.slice (..)` on a checker-proven string binds the hand-written `string slice(object, object, object)`
        if ((methodName === 'slice') && this.csharpIndexOfReceiverIsCheckedString(target)) { return 'string?'; }
        if (target?.kind === SyntaxKind.ThisKeyword) {
            // the table names the C# signature of the same-name base helper, which the printed call only binds when the printer resolves the callee. An unresolvable one (`this.proxyUrlCallbac...
            if (!this.csharpCalleeResolves(initializer)) { return undefined; }
            // `this.omit(this.<member declared a dictionary>, key)` binds a dictionary-receiver overload of the hand-written base, which answers a fresh Dictionary<string, object> on every path
            if ((methodName === 'omit') && (initializer.arguments?.length === 2) && this.csharpBaseFieldIsDeclaredDictionary(initializer.arguments[0])) { return 'Dictionary<string, object>'; }
            return CSHARP_THIS_RETURN_TYPES[methodName] ?? this.csharpInferredCallReturnType(initializer);
        }
        if (target?.kind === SyntaxKind.Identifier) { return CSHARP_STATIC_RETURN_TYPES[(target.text as string) + '.' + methodName] ?? CSHARP_METHOD_RETURN_TYPES[methodName]; }
        return CSHARP_METHOD_RETURN_TYPES[methodName];
    }
    // `this.parseToInt (x)` with x printed as a non-null int / Int64 / double binds the typed twin `Int64 parseToInt(Int64|double)` (Exchange.Number.cs), which never answers null
    csharpParseToIntBindsTypedTwin(call): boolean {
        let arg: any = call.arguments?.length === 1 ? call.arguments[0] : undefined;
        while ((arg !== undefined) && isParenthesizedExpression(arg)) { arg = arg.expression; }
        if ((arg === undefined) || !this.csharpOperandIsPlainNumber(arg)) { return false; }
        if (isNumericLiteral(arg)) { return /^\d{1,15}(\.\d+)?$/.test(arg.text); }
        const kind = this.csharpExpressionTypeOf(arg) ?? this.csharpDeclaredLocalValueType(arg);
        return [ 'int', 'Int64', 'long', 'double' ].indexOf(kind as string) >= 0;
    }
    // the concrete C# type the initializer already produces, or undefined when the printer cannot name it (this.safeString, getValue, add, parseInt, ... return object)
    csharpTypeOfInitializer(initializer): string | undefined {
        if (this.csharpMemberViewSeed(initializer) !== undefined) { return 'IDictionary<string, object>'; }
        switch (initializer?.kind) {
        case SyntaxKind.StringLiteral:
        case SyntaxKind.NoSubstitutionTemplateLiteral: return 'string';
        case SyntaxKind.TrueKeyword:
        case SyntaxKind.FalseKeyword: return 'bool';
        case SyntaxKind.PrefixUnaryExpression:
            // `!x` prints `!isTrue(x)`
            return (initializer.operator === SyntaxKind.ExclamationToken) ? 'bool' : undefined;
        case SyntaxKind.ParenthesizedExpression: return this.csharpTypeOfInitializer(initializer.expression);
        case SyntaxKind.AwaitExpression: {
            // `await this.<async method>(...)`: the Task<T> an inferred collection return printed
            const call = initializer.expression;
            const awaitedThisCall = (call?.kind === SyntaxKind.CallExpression) && (call.expression?.kind === SyntaxKind.PropertyAccessExpression)
                && (call.expression.expression?.kind === SyntaxKind.ThisKeyword) && this.csharpCalleeResolves(call);
            return awaitedThisCall ? this.csharpInferredCallReturnType(call, true) : undefined;
        }
        case SyntaxKind.PropertyAccessExpression: {
            const copied = (initializer.expression?.kind === SyntaxKind.ThisKeyword) && CSHARP_DECLARED_DICT_COPY_FIELDS.indexOf(initializer.name?.text as string) >= 0
                ? this.csharpMemberReceiver(initializer) : undefined;
            if (copied !== undefined && copied.kind === 'dict' && copied.declared && copied.type === 'IDictionary<string, object>') { return copied.type; }
            break;
        }
        case SyntaxKind.ConditionalExpression: {
            // `cond ? 'a' : 'b'` prints the same C# conditional, whose static type is the type both arms share: a non-null string when neither arm can answer null
            const arms = [ initializer.whenTrue, initializer.whenFalse ];
            return arms.every((arm) => this.csharpNonNullStringOperandType(arm) === 'string') ? 'string' : undefined;
        }
        case SyntaxKind.BinaryExpression: {
            const op = initializer.operatorToken.kind;
            // `a || b` prints `isTrue(a) || isTrue(b)`; the comparison wrappers and `in` all return bool
            switch (op) {
            case SyntaxKind.BarBarToken:
            case SyntaxKind.AmpersandAmpersandToken:
            case SyntaxKind.EqualsEqualsToken:
            case SyntaxKind.EqualsEqualsEqualsToken:
            case SyntaxKind.ExclamationEqualsToken:
            case SyntaxKind.ExclamationEqualsEqualsToken:
            case SyntaxKind.GreaterThanToken:
            case SyntaxKind.GreaterThanEqualsToken:
            case SyntaxKind.LessThanToken:
            case SyntaxKind.LessThanEqualsToken:
            case SyntaxKind.InKeyword: return 'bool';
            }
            if (op === SyntaxKind.PlusToken) {
                const strType = this.csharpPlusChainNonNullStringType(initializer);
                if (strType !== undefined) { return strType; }
                const printed = this.printNode(initializer, 0);
                if (!CSHARP_HELPER_ARITHMETIC_OPENERS.some((opener) => csharpStripOuterParens(printed).startsWith(opener))) {
                    const printedLeft = this.printNode(initializer.left, 0).trim();
                    const printedRight = this.printNode(initializer.right, 0).trim();
                    const unwrapped = (n, side) => {
                        const t = this.csharpArithmeticOperandType(n) ?? this.csharpPrintedParamType(n);
                        if ((t === 'int') || (t === 'Int64')) { return true; }
                        return (t === 'Int64?') && this.csharpNeverNullInt64Read(n) && (printed.includes(side + '.GetValueOrDefault()') || printed.includes(side + '.Value'));
                    };
                    if (unwrapped(initializer.left, printedLeft) && unwrapped(initializer.right, printedRight)) {
                        return 'Int64';
                    }
                }
                return undefined;
            }
            return undefined;
        }
        case SyntaxKind.ElementAccessExpression: {
            const recv = initializer.expression;
            const arg = initializer.argumentExpression;
            const recvType = isIdentifier(recv) ? (this.csharpTypedLocalType(recv) ?? this.csharpExpressionTypeOf(recv)) : undefined;
            if ((recvType === 'IList<Int64>') && isIdentifier(arg) && this.csharpIndexIsLoopBounded(initializer, recv, arg, true)) {
                return 'Int64';
            }
            return undefined;
        }
        }
        if ((initializer?.kind === SyntaxKind.CallExpression) && isIdentifier(initializer.expression)
            && (initializer.arguments?.length === 1) && this.csharpCalleeIsGlobalFunction(initializer.expression)) {
            const parseName = initializer.expression.text as string;
            if ((parseName === 'parseInt') && ((this.csharpParseStringOperand(initializer.arguments[0]) !== undefined) || (this.csharpParseIntDoubleNullableOperand(initializer.arguments[0]) !== undefined))) {
                return 'Int64?';
            }
            if ((parseName === 'parseFloat') && (this.csharpParseStringOperand(initializer.arguments[0]) !== undefined)) {
                return 'double?';
            }
        }
        return this.csharpCallReturnType(initializer) ?? (this.csharpBoolCallTyped(initializer) ? 'bool' : undefined);
    }
    // the class `cls` is `owner` or inherits from it: an inherited member prints the one C# signature the owner declares, so a method declared once tree-wide answers the same type to ...
    csharpClassIsOrExtends(cls, owner): boolean {
        const wanted = this.csharpNodePositionKey(owner);
        let current = cls;
        for (let depth = 0; (current !== undefined) && (depth < 16); depth++) {
            if (this.csharpNodePositionKey(current) === wanted) { return true; }
            const parent = getAllSuperTypeNodes(current)[0];
            current = (parent === undefined) ? undefined : this.getChecker().getTypeAtLocation(parent)?.getSymbol()?.valueDeclaration?.resolve();
        }
        return false;
    }
    // arrays / tuples / numeric-index types are lists, structure and Dict types dictionaries; else undefined
    csharpCollectionBoxOfType(checker, type): string | undefined {
        if (type === undefined || (type.flags & (TypeFlags.Any | TypeFlags.Unknown | TypeFlags.Never)) !== 0) { return undefined; }
        if (type.isUnionType()) {
            const arms = type.getTypes().filter((arm) => (arm.flags & (TypeFlags.Undefined | TypeFlags.Null)) === 0);
            const boxes = new Set<string | undefined>(arms.map((arm) => this.csharpCollectionBoxOfType(checker, arm)));
            return (arms.length > 0 && boxes.size === 1) ? [ ...boxes ][0] : undefined;
        }
        if ((type.flags & TypeFlags.Object) === 0) { return undefined; }
        if (checker.isArrayType(type) || checker.isTupleType(type) || type.getNumberIndexType?.() !== undefined) { return 'List<object>'; }
        return 'IDictionary<string, object>';
    }
    // the printed return value already has the static type `box`: array literal, `box` local, `box` call
    csharpReturnValueProvesBox(expression, box: string): boolean {
        let node = expression;
        while ((node.kind === SyntaxKind.ParenthesizedExpression) || (node.kind === SyntaxKind.NonNullExpression)
            || ((node.kind === SyntaxKind.AsExpression) && (node.type.kind === SyntaxKind.TypeReference
                || (node.type.kind === SyntaxKind.ArrayType && ![ SyntaxKind.AnyKeyword, SyntaxKind.StringKeyword ].includes(node.type.elementType.kind))))) {
            node = node.expression;
        }
        switch (node.kind) {
        case SyntaxKind.ArrayLiteralExpression: return box === 'List<object>';
        case SyntaxKind.ObjectLiteralExpression:
            // an object literal prints `new Dictionary<string, object>() {..}`
            return (box === 'IDictionary<string, object>') || (box === 'Dictionary<string, object>');
        case SyntaxKind.Identifier: {
            // a Dictionary local is already an IDictionary (implicit reference conversion)
            const type = this.csharpResolvedReadType(node) ?? this.csharpDeclaredLocalValueType(node);
            return (type === box) || ((box === 'IDictionary<string, object>') && (type === 'Dictionary<string, object>'));
        }
        case SyntaxKind.CallExpression:
        case SyntaxKind.AwaitExpression: {
            const type = this.csharpTypeOfInitializer(node) ?? ((node.kind === SyntaxKind.AwaitExpression) ? this.csharpImplicitApiTaskType(this.csharpUnwrapAssertion(node.expression)) : undefined);
            return (type === box) || ((box === 'IDictionary<string, object>') && (type === 'Dictionary<string, object>'));
        }
        }
        return false;
    }
    csharpIsInferredCollectionCall(value, awaited = false): boolean {
        const call = this.csharpUnwrapAssertion(value);
        if (call?.kind === SyntaxKind.AwaitExpression) { return this.csharpIsInferredCollectionCall(call.expression, true); }
        return (call?.kind === SyntaxKind.CallExpression) && (call.expression?.kind === SyntaxKind.PropertyAccessExpression)
            && (call.expression.expression?.kind === SyntaxKind.ThisKeyword) && (this.csharpInferredCallReturnType(call, awaited) !== undefined);
    }
    // the local is initialised or reassigned from an inferred collection call
    csharpLocalHoldsInferredCollection(declaration): boolean {
        if (this.csharpUniqueMethods === undefined) { return false; }
        return this.csharpIsInferredCollectionCall(declaration.initializer) || this.hasNodeWhere(this.csharpEnclosingFunction(declaration), (n: any) =>
            (n.kind === SyntaxKind.BinaryExpression) && (n.operatorToken.kind === SyntaxKind.EqualsToken) && (n.left.kind === SyntaxKind.Identifier)
            && (n.left.text === declaration.name?.text) && this.csharpIsInferredCollectionCall(n.right));
    }
    // `this.<name>(...)` binding a csharpCollectionReturnType method of this class or an ancestor
    csharpInferredCallReturnType(call, awaited = false): string | undefined {
        const name = call.expression.name?.text;
        const checker: any = this.checkerOrUndefined();
        if (checker === undefined || this.csharpUniqueMethods?.has(name) !== true) { return undefined; }
        let declaration;
        try { declaration = checker.getResolvedSignature(call)?.declaration?.resolve(); } catch (e) { return undefined; }
        const owner = isMethodDeclaration(declaration) ? findAncestor(declaration, isClassLikeDeclaration) : undefined;
        if (owner === undefined || declaration.name?.text !== name || !this.csharpClassIsOrExtends(findAncestor(call, isClassLikeDeclaration), owner)) { return undefined; }
        // an async method's call is its Task: only the awaited value carries the box
        if (this.isAsyncFunction(declaration) !== awaited) { return undefined; }
        if (awaited && this.csharpTypedCoreType(declaration, name) !== '') {
            return undefined; // a typed core prints its own Task<T>
        }
        return this.csharpCollectionReturnType(declaration) ?? this.csharpAsyncStringReturnType(declaration);
    }
    // An async uniquely named, non-override method declared `Promise<string>` / `Promise<Str>` whose every return the checker types string / undefined (never any) returns `Task<string...
    csharpAsyncStringReturnType(node): string | undefined {
        if (node?.kind !== SyntaxKind.MethodDeclaration || !this.isAsyncFunction(node) || !this.hasAsyncModifier(node) || node.body === undefined || node.type === undefined
            || this.csharpUniqueMethods?.has(node.name?.text) !== true || this.isOverrideMethod(node) || this.getMethodOverride(node) !== undefined) {
            return undefined;
        }
        const cache = ((this as any).csharpAsyncStringReturnTypes ??= new WeakMap<Node, string | undefined>());
        if (cache.has(node)) { return cache.get(node); }
        cache.set(node, undefined); // a proof that reaches its own declaration fails
        const checker: any = this.checkerOrUndefined();
        const arg = (checker === undefined) ? undefined : this.csharpPromiseArgumentType(checker, checker.getTypeFromTypeNode(node.type));
        const members = (arg === undefined) ? [] : (arg.isUnionType() ? arg.getTypes() : [ arg ]);
        const strings = members.filter((m) => (m.flags & (TypeFlags.Undefined | TypeFlags.Null)) === 0);
        let proved = (strings.length > 0) && strings.every((m) => this.isStringType(m.flags));
        let returns = 0;
        const visit = (n: any) => {
            if (!proved || isFunctionLike(n)) { return; }
            if (n.kind === SyntaxKind.ReturnStatement) { returns++; proved = (n.expression !== undefined) && this.csharpCheckerTypeIsStringOrNull(checker, n.expression); return; }
            n.forEachChild(visit);
        };
        node.body.forEachChild(visit);
        const result = (proved && returns > 0) ? this.STRING_KEYWORD + '?' : undefined;
        cache.set(node, result);
        return result;
    }
    // the checker type of `expression` is string members plus optional undefined / null, and not any
    csharpCheckerTypeIsStringOrNull(checker, expression): boolean {
        const type = checker.getTypeAtLocation(expression);
        const members = type.isUnionType() ? type.getTypes() : [ type ];
        return members.every((m) => ((m.flags & (TypeFlags.Undefined | TypeFlags.Null)) !== 0) || this.isStringType(m.flags));
    }
    csharpTypeNameIsShadowed(scope, csharpType: string): boolean {
        const names = csharpType.match(/[A-Za-z_]\w*/g) ?? [];
        const relevant = names.filter((n) => CSHARP_TYPE_NAMES.indexOf(n) >= 0);
        if (relevant.length === 0 || scope === undefined) { return false; }
        return this.hasNodeWhere(scope, (n: any) => {
            const isBinding = (n.kind === SyntaxKind.Parameter) || (n.kind === SyntaxKind.VariableDeclaration);
            if (isBinding && (n.name?.kind === SyntaxKind.Identifier)) { const printed = this.printNode(n.name, 0); if (relevant.indexOf(printed) >= 0) { return true; } }
            return false;
        });
    }
    // reject the refinement when something downstream needs the local to stay `object`: `x.push(v)` prints `((IList<object>)x).Add(v)` on a value that must be boxed, a later assignmen...
    csharpLocalIsSafeToType(scope, declaration, varName: string, csharpType: string, safeAccessor = false): boolean {
        if (scope === undefined) { return false; }
        return !this.hasNodeWhere(scope, (n: any) => {
            if ((n.kind === SyntaxKind.Identifier) && (n.text === varName) && (n !== declaration.name)) {
                const parent = n.parent;
                if (parent?.kind === SyntaxKind.VariableDeclaration && parent.name === n) {
                    return; // a sibling block-scoped declaration; it gets its own type
                }
                if ((parent?.kind === SyntaxKind.PostfixUnaryExpression) || (parent?.kind === SyntaxKind.PrefixUnaryExpression)) {
                    const op = parent.operator;
                    if ((op === SyntaxKind.PlusPlusToken) || (op === SyntaxKind.MinusMinusToken)) { return true; }
                    // prefixUnaryNeg/Plus(ref x) has int / Int64 / double twins only: a nullable or reference local would not bind any overload
                    if (safeAccessor && (op !== SyntaxKind.ExclamationToken) && (csharpType !== 'int') && (csharpType !== 'Int64') && (csharpType !== 'double') && !this.csharpGuardedNullableNegation(parent, csharpType)) return true;
                }
                if (parent?.kind === SyntaxKind.SpreadElement) { return true; }
                if (parent?.kind === SyntaxKind.ArrayLiteralExpression
                && parent.parent?.kind === SyntaxKind.BinaryExpression
                && parent.parent.left === parent
                && parent.parent.operatorToken.kind === SyntaxKind.EqualsToken
                && ((csharpType !== 'bool') || (this.csharpBoolOptionSlotTarget(parent) !== n))) {
                    return true;
                }
                if (parent?.kind === SyntaxKind.PropertyAccessExpression && parent.expression === n) {
                    const method = parent.name?.text;
                    // these print as `((IList<object>)x).Add(...)` / `x = (x as IList<object>)...`
                    if ((method === 'push') || (method === 'reverse') || (method === 'sort')) { return true; }
                    // the remaining list methods print an `((IList<object>)x)` cast too; only a safe* list local can carry one
                    if (safeAccessor && !this.csharpTypeIsList(csharpType) && ((method === 'join') || (method === 'shift') || (method === 'pop'))) { return true; }
                }
                if (safeAccessor) {
                // `const [a, b] = x` prints a `((IList<object>)x)[0]` read
                    if (parent?.kind === SyntaxKind.VariableDeclaration && parent.name?.kind === SyntaxKind.ArrayBindingPattern && !this.csharpTypeIsList(csharpType)) { return true; }
                    // `throw new ExchangeError (x)` wraps the argument in a hard `(string)` cast, which only compiles from `object` or a string; `delete obj[x]` prints `.Remove((string)x)`, the same ...
                    if (!this.csharpTypeIsStringType(csharpType) && (this.csharpIsClassThrowArgument(n) || this.csharpIsDeleteKey(n))) { return true; }
                }
                if (parent?.kind === SyntaxKind.BinaryExpression && parent.left === n) {
                    const op = parent.operatorToken.kind;
                    if (op === SyntaxKind.EqualsToken) {
                        // a non-null string local written by its own `+` chain keeps that string (`add(string, *)` is concatenation and never answers null)
                        const chainIsString = (csharpType === 'string') && (this.csharpPlusChainNonNullStringType(parent.right, declaration) === 'string');
                        if (!chainIsString && !this.csharpWriteKeepsLocalType(parent.right, csharpType)) { return true; }
                    } else if ((op >= SyntaxKind.FirstCompoundAssignment) && (op <= SyntaxKind.LastCompoundAssignment)) {
                        // `x += v` prints `x = add (x, v)`: on a non-null string local that is the same concatenation; every other type would rebind a boxed `add`
                        if (!((csharpType === 'string') && (op === SyntaxKind.PlusEqualsToken))) { return true; }
                    }
                }
                // a `string?` local as the LEFT operand of `+` prints add(<x>, ...) and the nullable-to-`string` conversion rebinds the overload, so a null left would stop answering null. Only a ...
                if (safeAccessor && (csharpType === 'string?') && this.csharpIsLeftPlusOperand(n) && !this.csharpGuardedStringConcatRead(n)) { return true; }
            }
            return false;
        });
    }
    // a `((string)x)` wrapper is redundant as soon as the receiver's static C# type is already string: the cast names the box the value is in, it never changes the value
    // `limit: Int = 100` on a method whose `limit` position the build layer narrows to `Int64?`: the body prints a `limit ??= 100;` prologue, so the build layer's post-print pass keep...
    csharpShadowedNumericParamType(node): string | undefined {
        if (!isIdentifier(node) || ((node.text !== 'limit') && (node.text !== 'since'))) { return undefined; }
        const declaration: any = this.csharpParameterDeclaration(node);
        if (declaration === undefined) { return undefined; }
        const cached = this.csharpShadowedParamTypes.get(declaration);
        if (cached !== undefined) { return (cached === '') ? undefined : cached; }
        const type = this.csharpShadowedNumericParamProof(declaration) ?? '';
        this.csharpShadowedParamTypes.set(declaration, type);
        return (type === '') ? undefined : type;
    }
    csharpShadowedNumericParamProof(declaration): string | undefined {
        const owner: any = declaration.parent;
        const init: any = declaration.initializer;
        if (!isMethodDeclaration(owner) || (owner.body === undefined) || (init?.kind !== SyntaxKind.NumericLiteral) || !/^\d{1,10}$/.test(init.text) || (Number(init.text) > 2147483647)) { return undefined; }
        const position = owner.parameters.indexOf(declaration);
        const ownerName: string = (owner.name as any)?.text;
        const table = Object.prototype.hasOwnProperty.call(this.csharpNumericArgTypes, ownerName) ? this.csharpNumericArgTypes[ownerName] : undefined;
        if ((position < 0) || (table?.[position] !== 'Int64?')) { return undefined; }
        const checker: any = this.checkerOrUndefined();
        if (checker === undefined) { return undefined; }
        let ok = true;
        const visit = (n: any) => {
            if (!ok) { return; }
            if (isIdentifier(n) && (n.text === declaration.name.text) && (n !== declaration.name)
                && (checker.getSymbolAtLocation(n)?.valueDeclaration?.resolve() === declaration) && !this.csharpShadowedParamUseIsIdentity(n)) {
                ok = false;
                return;
            }
            n.forEachChild(visit);
        };
        visit(owner.body);
        return ok ? 'Int64?' : undefined;
    }
    csharpShadowedParamUseIsIdentity(read): boolean {
        let current: any = read;
        while (current.parent?.kind === SyntaxKind.ParenthesizedExpression) { current = current.parent; }
        const parent: any = current.parent;
        if ((parent?.kind === SyntaxKind.BinaryExpression) && (CSHARP_NATIVE_COMPARISON_TOKENS[parent.operatorToken.kind] !== undefined) && (read.text === 'since')) {
            return true; // an ordered comparison reads the shadow's value (Int64? beside Int64? or a literal)
        }
        if (parent?.kind === SyntaxKind.BinaryExpression) {
            const op = parent.operatorToken.kind;
            if (CSHARP_EQUALITY_TOKENS.indexOf(op) < 0) { return false; }
            // `limit == null)` is the printed shape the shadow pass reads; a null on the left prints another one
            const other: any = parent.right;
            return (parent.left === current) && ((other?.kind === SyntaxKind.NullKeyword) || ((other?.kind === SyntaxKind.Identifier) && ((other as any).text === 'undefined')));
        }
        if (parent?.kind !== SyntaxKind.CallExpression || (parent.arguments?.indexOf(current) ?? -1) < 0) { return false; }
        const callee: any = parent.expression;
        if (!isPropertyAccessExpression(callee)) { return false; }
        if ((callee.expression?.kind === SyntaxKind.Identifier) && ((callee.expression as any).text === 'Math') && ((callee.name?.text === 'min') || (callee.name?.text === 'max'))) {
            const other: any = (parent.arguments.length === 2) ? parent.arguments[(parent.arguments[0] === current) ? 1 : 0] : undefined;
            if (isIdentifier(other) && (other.text !== read.text) && (this.csharpArithmeticOperandType(other) === 'int') && this.csharpOperandIsPlainNumber(other)) {
                return true; // a declared int local beside the shadow: the min/max rule reads the shadow's value
            }
            return (other?.kind === SyntaxKind.NumericLiteral) && /^\d{1,9}$/.test(other.text);
        }
        return (callee.expression?.kind === SyntaxKind.ThisKeyword) && this.csharpShadowCallees.has(callee.name?.text as string);
    }
    // `this.safeString2 (...)`: the printed call binds the concrete C# signature of the same-name base helper (see CSHARP_THIS_RETURN_TYPES). Used to gate the extra sinks.
    csharpIsSafeAccessorCall(initializer): boolean {
        if (initializer?.kind !== SyntaxKind.CallExpression) { return false; }
        const expression = initializer.expression;
        if (expression?.kind !== SyntaxKind.PropertyAccessExpression || expression.expression?.kind !== SyntaxKind.ThisKeyword) { return false; }
        return CSHARP_SAFE_ACCESSOR_NAMES.indexOf(expression.name?.text as string) >= 0;
    }
    csharpTypeIsList(csharpType: string): boolean { return (csharpType === 'List<object>') || (csharpType === 'IList<object>'); }
    csharpTypeIsStringType(csharpType: string): boolean { return (csharpType === 'string') || (csharpType === 'string?'); }
    // `throw new ExchangeError (x)`: the printer wraps the argument in a hard `(string)`
    csharpIsClassThrowArgument(node): boolean {
        let current = node;
        while (current.parent) {
            const parent = current.parent;
            if ((parent.kind === SyntaxKind.ParenthesizedExpression) || (parent.kind === SyntaxKind.AsExpression)) { current = parent; continue; }
            if ((parent.kind === SyntaxKind.NewExpression) && (parent.arguments?.indexOf(current) >= 0)) { current = parent; continue; }
            return parent.kind === SyntaxKind.ThrowStatement;
        }
        return false;
    }
    // `delete obj[x]` prints `.Remove((string)x)`
    csharpIsDeleteKey(node): boolean {
        let value = node;
        while (value.parent && ((value.parent.kind === SyntaxKind.ParenthesizedExpression) || (value.parent.kind === SyntaxKind.AsExpression))) { value = value.parent; }
        const access = value.parent;
        return access?.kind === SyntaxKind.ElementAccessExpression && access.argumentExpression === value && access.parent?.kind === SyntaxKind.DeleteExpression;
    }
    // `(x) + y` / `x + y` prints `add(x, y)`: the parentheses keep x's static type
    csharpIsLeftPlusOperand(node): boolean {
        let value = node;
        while (value.parent && (value.parent.kind === SyntaxKind.ParenthesizedExpression)) { value = value.parent; }
        const parent = value.parent;
        if (parent?.kind !== SyntaxKind.BinaryExpression || parent.left !== value) { return false; }
        const op = parent.operatorToken.kind;
        return (op === SyntaxKind.PlusToken) || (op === SyntaxKind.PlusEqualsToken);
    }
    // slot 0 of `this.handleOptionAndParams (params, method, '<bool option>', <bool default>)` is a non-null bool: the helper hands back the params value or the default. `target` is t...
    csharpBoolOptionSlotCall(call, target?): boolean {
        const callee = call?.expression;
        if ((call?.kind !== SyntaxKind.CallExpression) || (call.questionDotToken !== undefined) || (callee?.kind !== SyntaxKind.PropertyAccessExpression) || (callee.expression?.kind !== SyntaxKind.ThisKeyword)) return false;
        const optionNames = (callee.name?.text === 'handleOptionAndParams') ? 1 : ((callee.name?.text === 'handleOptionAndParams2') ? 2 : 0);
        const args = call.arguments;
        if ((optionNames === 0) || (args?.length !== optionNames + 3) || !this.csharpCalleeResolves(call)) { return false; }
        for (let i = 0; i < optionNames; i++) { if (!isStringLiteral(args[2 + i]) || (CSHARP_BOOL_OPTION_KEYS.indexOf(args[2 + i].text) < 0)) { return false; } }
        return this.csharpBoolOptionDefault(args[args.length - 1], target);
    }
    // a bool literal, a method parameter defaulted to one (non-null after its `??=` prologue) that is never rewritten, or the destructuring target's own local declared with a bool lit...
    csharpBoolOptionDefault(node, target): boolean {
        const value = this.csharpUnparenthesized(node);
        const isBoolLiteral = (n) => (n?.kind === SyntaxKind.TrueKeyword) || (n?.kind === SyntaxKind.FalseKeyword);
        if (isBoolLiteral(value)) { return true; }
        const binding: any = this.csharpReceiverBinding(value);
        if (binding?.kind === SyntaxKind.Parameter) {
            return (binding.parent?.kind === SyntaxKind.MethodDeclaration) && (binding.name?.kind === SyntaxKind.Identifier)
                && (binding.dotDotDotToken === undefined) && isBoolLiteral(binding.initializer) && !this.csharpParameterWrittenAnywhere(value);
        }
        return (target !== undefined) && (binding?.kind === SyntaxKind.VariableDeclaration) && (binding === this.csharpReceiverBinding(target)) && isBoolLiteral(binding.initializer);
    }
    // `[ x, p ] = this.handleOptionAndParams (...)`: the slot-0 identifier when that call is a bool option read and `x` is a local declared with a bool literal, else undefined
    csharpBoolOptionSlotTarget(pattern) {
        const assignment = pattern?.parent;
        if ((pattern?.kind !== SyntaxKind.ArrayLiteralExpression) || (assignment?.kind !== SyntaxKind.BinaryExpression) || (assignment.left !== pattern) || (assignment.operatorToken.kind !== SyntaxKind.EqualsToken)) return undefined;
        const target = pattern.elements?.[0];
        const declaration: any = this.csharpReceiverBinding(target);
        if ((declaration?.kind !== SyntaxKind.VariableDeclaration) || (declaration.name?.kind !== SyntaxKind.Identifier)
            || !this.csharpIsSingleDeclarator(declaration)
            || ((declaration.initializer?.kind !== SyntaxKind.TrueKeyword) && (declaration.initializer?.kind !== SyntaxKind.FalseKeyword))) {
            return undefined;
        }
        return this.csharpBoolOptionSlotCall(this.csharpUnparenthesized(assignment.right), target) ? target : undefined;
    }
    // the assignment destructuring writes a bool slot into a local this printer declares `bool`
    csharpBoolOptionSlotWriteIsTyped(pattern): boolean {
        const target = this.csharpBoolOptionSlotTarget(pattern);
        return (target !== undefined) && (this.getCSharpLocalType(this.csharpReceiverBinding(target)) === 'bool');
    }
    // the binding a bare identifier resolves to (a local, a parameter, ...) or undefined for every other receiver shape (`this.x`, a call result, a destructured target)
    csharpReceiverBinding(receiver) {
        if (receiver?.kind !== SyntaxKind.Identifier) { return undefined; }
        const symbol = (this.getChecker() as Checker).getSymbolAtLocation(receiver);
        return symbol?.valueDeclaration?.resolve();
    }
    transformPropertyAcessExpressionIfNeeded(node) {
        const expression = node.expression;
        const leftSide = this.printNode(expression, 0);
        const rightSide = node.name.text;
        let rawExpression = undefined;
        switch(rightSide) {
        case 'length':
                const type = (this.getChecker() as Checker).getTypeAtLocation(expression); // eslint-disable-line
            this.warnIfAnyType(node, type.flags, leftSide, "length");
            rawExpression = this.isStringType(type.flags) ? `${this.csharpStringMethodReceiver(node, leftSide)}.Length` : (this.csharpNativeLengthExpression(expression) ?? `${this.ARRAY_LENGTH_WRAPPER_OPEN}${leftSide}${this.ARRAY_LENGTH_WRAPPER_CLOSE}`);
            break;
        }
        return rawExpression;
    }
    printDeleteExpression(node, identation) {
        const receiver = node.expression.expression;
        const object = this.printNode (receiver, 0);
        const key = this.printNode (node.expression.argumentExpression, 0);
        // same identity as the element write: `Remove` on the declared dictionary is the interface method the cast would bind to
        if (this.csharpReceiverIsDeclaredDictionary(receiver)) { return `${object}.Remove((string)${key})`; }
        return `((IDictionary<string,object>)${object}).Remove((string)${key})`;
    }
    printNewExpression(node, identation) {
        let expression = node.expression?.text;
        expression = expression ? expression : this.printNode(node.expression);
        // JS's built-in `Error` maps to C#'s `Exception` (C# has no `Error` type in the BCL)
        if (expression === 'Error') { expression = 'Exception'; }
        const args = node.arguments.map(n => this.printNode(n, identation)).join(", ");
        const newToken = this.NEW_TOKEN ? this.NEW_TOKEN + " " : "";
        return newToken + expression + this.LEFT_PARENTHESIS + args + this.RIGHT_PARENTHESIS;
    }
    printThrowStatement(node, identation) {
        if (node.expression.kind === SyntaxKind.Identifier) { return this.getIden(identation) + this.THROW_TOKEN + ' ' + this.printNode(node.expression, 0) + this.LINE_TERMINATOR; }
        if (node.expression.kind === SyntaxKind.NewExpression) {
            const expression = node.expression;
            // handle throw new Error (Message) and throw new x[a] (message)
            const argumentsExp = expression?.arguments ?? [];
            const parsedArg = argumentsExp.map(n => this.printNode(n, 0)).join(",") ?? '';
            const newExpression =  this.printNode(expression.expression, 0);
            if (expression.expression.kind === SyntaxKind.Identifier) {
                // handle throw new X
                const id = expression.expression;
                // JS's built-in `Error` maps to C#'s `Exception` (C# has no `Error` type in the BCL)
                const idName = id.text === 'Error' ? 'Exception' : id.text;
                const symbol = this.getChecker().getSymbolAtLocation(expression.expression);
                if (symbol) {
                    const declarations = (this.getChecker().getDeclaredTypeOfSymbol(symbol).getSymbol()?.declarations ?? []).map((d) => d.resolve());
                    const isClassDeclaration = declarations.find(l => l.kind === SyntaxKind.InterfaceDeclaration ||  l.kind === SyntaxKind.ClassDeclaration);
                    if (isClassDeclaration){
                        return this.getIden(identation) + `${this.THROW_TOKEN} ${this.NEW_TOKEN} ${idName} ((string)${parsedArg}) ${this.LINE_TERMINATOR}`;
                    } else {
                        const msgArg = parsedArg ? `, (string)${parsedArg}` : '';
                        return this.getIden(identation) + `${this.THROW_TOKEN} (Exception)Activator.CreateInstance((Type)${idName}${msgArg})${this.LINE_TERMINATOR}`;
                    }
                }
                return this.getIden(identation) + `${this.THROW_TOKEN} ${this.NEW_TOKEN} ${idName === id.text ? newExpression : idName} (${parsedArg}) ${this.LINE_TERMINATOR}`;
            } else if (expression.expression.kind === SyntaxKind.ElementAccessExpression) {
                const msgArg = parsedArg ? `, (string)${parsedArg}` : '';
                return this.getIden(identation) + `${this.THROW_TOKEN} (Exception)Activator.CreateInstance((Type)${newExpression}${msgArg})${this.LINE_TERMINATOR}`;
            }
            return super.printThrowStatement(node, identation);
        }
    }
    // `x[i]` / `m[k]` with an identifier key on a declared collection or a base dict field. The emission carries GetValue's own null/missing-key/past-the-end tests; a negative index t...
    csharpIdentifierKeyRead(expression, argumentExpression): string | undefined {
        if (!isIdentifier(argumentExpression) || !this.csharpIsPlainRead(argumentExpression.parent)) { return undefined; }
        let receiver: string | undefined;
        let csharpType: string | undefined;
        const member = this.csharpMemberReceiver(expression);
        if (member !== undefined && member.routed === true && member.kind === 'dict' && (expression as any).name?.text !== 'orderbooks') {
            // an owner-routed ws cache: its property is the IDictionary the accessors hand out, so the helper's own tests read it natively (orderbooks stays: the ws transpile maps its reads t...
            const routedKey = this.csharpMemberKeyKind(argumentExpression);
            if (routedKey === undefined) { return undefined; }
            const routedPrinted = this.printNode(argumentExpression, 0);
            const routedSpelling = (routedKey === 'string' || routedKey === 'string?') ? routedPrinted : `(string)${routedPrinted}`;
            return this.csharpGuardedRead(`${member.text} != null && ${routedPrinted} != null && `, member.text, routedSpelling);
        }
        if (member !== undefined && member.routed !== true) {
            const keyType = this.csharpDeclaredKeyType(argumentExpression);
            const keyKind = (member.kind === 'dict') ? this.csharpMemberKeyKind(argumentExpression) : undefined;
            const printedKey = this.printNode(argumentExpression, 0);
            const test = `${member.nullTest ?? member.text} != null && `;
            if (member.kind === 'list') {
                if (keyType !== 'int') {
                    return undefined; // Int64/object indices do not bind the List indexer
                }
                return `(${test}${printedKey} < ${member.text}.Count ? ${member.text}[${printedKey}] : null)`;
            }
            if (keyKind === 'string' || keyKind === 'string?') { return this.csharpGuardedRead(`${test}${printedKey} != null && `, member.text, printedKey); }
            // GetValue casts the key to string: a non-string box throws there too
            if (keyKind === 'object' || keyKind === 'param') { return this.csharpGuardedRead(`${test}${printedKey} != null && `, member.text, `(string)${printedKey}`); }
            return undefined;
        }
        if (!isIdentifier(expression) || CSHARP_MARKET_RECEIVER_NAMES.indexOf(expression.text as string) >= 0) { return undefined; }
        csharpType = this.csharpDeclaredCollectionType(expression);
        if (csharpType === undefined) { const printed = this.csharpPrintedLocalTypeOf(expression); csharpType = (CSHARP_NATIVE_COLLECTION_TYPES.indexOf(printed) >= 0) ? printed : undefined; }
        if (csharpType === undefined) { csharpType = this.csharpAnnotatedListReceiverType(expression); }
        if (csharpType === undefined || this.csharpEnclosingFunction(expression) === undefined) { return undefined; }
        // eslint-disable-next-line prefer-const
        receiver = this.printNode(expression, 0);
        const printedKey = this.printNode(argumentExpression, 0);
        const keyType = this.csharpDeclaredKeyType(argumentExpression);
        if (csharpType.indexOf('Dictionary<') >= 0 && !csharpType.startsWith('List<')) {
            if (keyType === 'object' && this.csharpObjectKeyCastable(argumentExpression)) {
                // an `object` key takes the helper's own `(string)key` cast
                return this.csharpGuardedRead(`${receiver} != null && ${printedKey} != null && `, receiver, `(string)${printedKey}`);
            }
            if (keyType !== 'string' && keyType !== 'string?') { return undefined; }
            return this.csharpGuardedRead(`${receiver} != null && ${printedKey} != null && `, receiver, printedKey);
        }
        if (keyType !== 'int') {
            return undefined; // Int64/object indices do not bind the List indexer
        }
        const fallback = ((csharpType === 'IList<Int64>') || (csharpType === 'List<Int64>')) ? '(Int64?)null' : 'null';
        return `(${receiver} != null && ${printedKey} < ${receiver}.Count ? ${receiver}[${printedKey}] : ${fallback})`;
    }
    // an `object` key identifier whose `(string)` cast cannot hide a later retype: a parameter the body writes (or defaults) gets a shadow local the embedding build layer retypes afte...
    csharpObjectKeyCastable(key): boolean {
        const binding: any = this.csharpReceiverBinding(key);
        return !((binding?.kind === SyntaxKind.Parameter) && ((binding.initializer !== undefined) || this.csharpParameterWrittenAnywhere(key)));
    }
    // a read that is no write target: not the left of any assignment, not ++/--, not delete
    csharpIsPlainRead(node): boolean {
        const parent: any = node?.parent;
        if (parent?.kind === SyntaxKind.BinaryExpression && parent.left === node && this.csharpIsAssignmentOperator(parent.operatorToken.kind)) { return false; }
        return !isDeleteExpression(parent) && !isPrefixUnaryExpression(parent) && !isPostfixUnaryExpression(parent);
    }
    // the C# type the key identifier's emitted declaration carries: the printer's own table, then the build layer's declared-local hook (which retypes for-counters and string locals)
    csharpDeclaredKeyType(key): string | undefined {
        const typed = this.csharpTypedLocalType(key);
        if (typed !== undefined) { return typed; }
        const printed = this.csharpPrintedLocalTypeOf(key);
        if (printed !== undefined) { return printed; }
        return this.csharpLocalTypeOf(key);
    }
    // `xs[N]` on a local whose emitted declaration is `List<Int64>`: an `Int64?` conditional carrying GetValue's null-receiver and past-the-end answers (a negative literal is never pr...
    csharpInt64ListLiteralRead(expression, argumentExpression): string | undefined {
        if (!isIdentifier(expression) || !isNumericLiteral(argumentExpression) || !/^\d{1,9}$/.test(argumentExpression.text as string)
                || !this.csharpIsPlainRead(expression.parent) || this.csharpPrintedLocalTypeOf(expression) !== 'List<Int64>') {
            return undefined;
        }
        const receiver = this.printNode(expression, 0);
        const index = argumentExpression.text;
        return `(${receiver} != null && ${index} < ${receiver}.Count ? ${receiver}[${index}] : (Int64?)null)`;
    }
    // `if (Array.isArray (x)) { return this.parseTickersList (x, ..) }`: the test binds `x is IList<object> xAsList` and the call passes that binding instead of toArray (x is a parame...
    h30t01GuardedIf(listName: Node, call: any): any {
        let walk: any = call;
        while (walk !== undefined && walk.parent !== undefined) {
            const parent: any = walk.parent;
            if (isIfStatement(parent) && parent.thenStatement === walk) {
                let test: any = parent.expression;
                while (isParenthesizedExpression(test)) { test = test.expression; }
                if (isCallExpression(test) && test.getText().replace(/\s+/g, '').startsWith('Array.isArray(') && test.arguments.length === 1 && isIdentifier(test.arguments[0]) && test.arguments[0].text === (listName as any).text) return parent;
                return undefined;
            }
            if (isFunctionLike(parent)) { return undefined; }
            walk = parent;
        }
        return undefined;
    }
    h30t01BindingCall(ifStatement: any): any {
        let test: any = ifStatement.expression;
        while (isParenthesizedExpression(test)) { test = test.expression; }
        const name = test.arguments[0].text;
        let found: any = undefined;
        let written = false;
        const visit = (n: any) => {
            if (isBinaryExpression(n) && n.operatorToken.kind >= SyntaxKind.FirstAssignment && n.operatorToken.kind <= SyntaxKind.LastAssignment && isIdentifier(n.left) && n.left.text === name) { written = true; }
            if ((isPrefixUnaryExpression(n) || isPostfixUnaryExpression(n)) && isIdentifier(n.operand) && n.operand.text === name) { written = true; }
            if (isFunctionLike(n)) { written = written || n.getText().includes(name); return; }
            if (isCallExpression(n) && isPropertyAccessExpression(n.expression) && isIdentifier(n.expression.name)
                    && ((n.expression.expression.kind === SyntaxKind.ThisKeyword && H30_T01_BOUND_LIST_CALLEES.includes(n.expression.name.text))
                        || (isIdentifier(n.expression.expression) && n.expression.name.text === 'storeArray'))
                    && n.arguments.length > 0 && isIdentifier(n.arguments[0]) && n.arguments[0].text === name) {
                found = n;
            }
            n.forEachChild(visit);
        };
        visit(ifStatement.thenStatement);
        return (written || found === undefined) ? undefined : found;
    }
    h30t01BindingName(name: string): string { return name + 'AsList'; }
    h30t01BoundListArg(call: any, argument: any): string | undefined {
        if (!isIdentifier(argument) || call.arguments[0] !== argument) { return undefined; }
        const ifStatement = this.h30t01GuardedIf(argument, call);
        if (ifStatement === undefined || this.h30t01BindingCall(ifStatement) !== call) { return undefined; }
        const printed = this.printNode(argument, 0).trim();
        return /^\w+$/.test(printed) ? this.h30t01BindingName(printed) : undefined;
    }
    h30t01IsArrayBinding(node: any, parsedArg: any): string | undefined {
        const printed = String(parsedArg ?? '').trim();
        let top: any = node;
        while (isParenthesizedExpression(top.parent)) { top = top.parent; }
        const ifStatement: any = top.parent;
        if (!/^\w+$/.test(printed) || !isIfStatement(ifStatement) || ifStatement.expression !== top || node.arguments?.length !== 1 || !isIdentifier(node.arguments[0])) return undefined;
        if (this.h30t01BindingCall(ifStatement) === undefined) { return undefined; }
        return `(${printed} is IList<object> ${this.h30t01BindingName(printed)})`;
    }
    // `if (Array.isArray (x))` on a const `x = this.safeValue (R, 'k'[, {}|[]])` read from decoded JSON (R an awaited implicit-API response, or the frame parameter of a ws handle* met...
    h30c05BoundListTest(call): string | undefined {
        const arg = call?.arguments?.length === 1 ? this.csharpUnparenthesized(call.arguments[0]) : undefined;
        const ifStatement = this.h30c05GuardingIf(call);
        if (!isIdentifier(arg) || ifStatement === undefined || !this.h30c05JsonValueLocal(arg)) { return undefined; }
        return `(${arg.text} is IList<object> ${this.h30c05Name(ifStatement)})`;
    }
    // the if statement whose whole condition is this Array.isArray call
    h30c05GuardingIf(call): any {
        let node: any = call;
        while (node.parent !== undefined && isParenthesizedExpression(node.parent)) { node = node.parent; }
        const parent: any = node.parent;
        return (parent !== undefined && isIfStatement(parent) && parent.expression === node) ? parent : undefined;
    }
    // keyed by the if node: C# scopes a pattern variable of an if condition to the enclosing block
    h30c05Name(ifStatement): string { return 'hxList' + ifStatement.pos; }
    // the bound name for a read of `x` inside the then-branch of its own bound type test, no closure in between
    h30c05BoundListName(expression): string | undefined {
        const x = this.csharpUnparenthesized(expression);
        if (!isIdentifier(x) || !this.h30c05JsonValueLocal(x)) { return undefined; }
        const declaration = this.csharpReceiverBinding(x);
        let node: any = x;
        while (node.parent !== undefined) {
            const parent: any = node.parent;
            if (isFunctionLike(parent)) { return undefined; }
            if (isIfStatement(parent) && parent.thenStatement === node) {
                const test = this.csharpUnparenthesized(parent.expression);
                if (isCallExpression(test) && test.expression?.getText() === 'Array.isArray' && test.arguments.length === 1) {
                    const arg = this.csharpUnparenthesized(test.arguments[0]);
                    if (isIdentifier(arg) && this.csharpIsSameDeclaration(arg, declaration)) { return this.h30c05Name(parent); }
                }
            }
            node = parent;
        }
        return undefined;
    }
    // `x[i]` in the bound branch with `i` the int counter of `for (let i = 0; i < x.length; i++)` and x intact there
    h30c05BoundListLoopRead(expression, argumentExpression): string | undefined {
        if (!isIdentifier(argumentExpression) || this.csharpExpressionTypeOf(argumentExpression) !== 'int') { return undefined; }
        const name = this.h30c05BoundListName(expression);
        const loop = name === undefined ? undefined : this.csharpCounterRangeLoop(argumentExpression, expression);
        if (loop === undefined || !this.csharpCounterUnwrittenIn(loop.statement, argumentExpression) || !this.csharpReceiverIntactIn(loop.statement, expression)) { return undefined; }
        return `${name}[${this.printNode(argumentExpression, 0)}]`;
    }
    // a single-declarator const `x = this.safeValue (R, 'k')` / `(R, 'k', {})` / `(R, 'k', [])` with R decoded JSON
    h30c05JsonValueLocal(x): boolean {
        const declaration: any = this.csharpReceiverBinding(x);
        if (declaration?.kind !== SyntaxKind.VariableDeclaration || ((declaration.parent?.flags & NodeFlags.Const) === 0) || !this.csharpIsSingleDeclarator(declaration)) { return false; }
        const init: any = declaration.initializer;
        if (!isCallExpression(init) || init.expression?.getText() !== 'this.safeValue' || init.arguments.length < 2 || init.arguments.length > 3) { return false; }
        const [ receiver, key, fallback ] = init.arguments;
        if (!isStringLiteral(key) || !isIdentifier(receiver)) { return false; }
        const emptyFallback = (fallback === undefined) || (isObjectLiteralExpression(fallback) && fallback.properties.length === 0) || (isArrayLiteralExpression(fallback) && fallback.elements.length === 0);
        if (!emptyFallback) { return false; }
        return this.h30c05JsonOrigin(receiver);
    }
    // R is decoded JSON: a local whose every write is `await this.<implicit endpoint> (...)`, or the `message` frame parameter of a ws `handle*` method (the client hands it the deseri...
    h30c05JsonOrigin(receiver): boolean {
        const declaration: any = this.csharpReceiverBinding(receiver);
        const scope: any = declaration === undefined ? undefined : findAncestor(declaration, (n) => isFunctionLike(n));
        if (scope === undefined) { return false; }
        if (isParameterDeclaration(declaration)) {
            const method: any = declaration.parent;
            const name = method?.name?.getText?.() ?? '';
            const params = method?.parameters ?? [];
            return isMethodDeclaration(method) && /^handle[A-Z]/.test(name) && params.length >= 2 && params[1] === declaration
                && params[0].name?.getText() === 'client' && declaration.name?.getText() === 'message'
                && this.h30c05WritesAll(scope, declaration, () => false);
        }
        if (declaration.kind !== SyntaxKind.VariableDeclaration || !this.csharpIsSingleDeclarator(declaration)) { return false; }
        const isEndpoint = (value) => { const v = this.csharpUnparenthesized(value); return v?.kind === SyntaxKind.AwaitExpression && this.csharpImplicitApiTaskType(v.expression) !== undefined; };
        if (declaration.initializer !== undefined && !isEndpoint(declaration.initializer)) { return false; }
        let writes = declaration.initializer === undefined ? 0 : 1;
        const ok = this.h30c05WritesAll(scope, declaration, (value) => { writes++; return isEndpoint(value); });
        return ok && writes > 0 && this.h30c05AssignedBeforeUse(scope, declaration);
    }
    // every write to the declaration in scope is a plain `=` whose right side passes `accept`
    h30c05WritesAll(scope, declaration, accept): boolean {
        let ok = true;
        this.csharpWalkIdentifiers(scope, (identifier: any) => {
            if (!ok || identifier === declaration.name || !this.csharpIsSameDeclaration(identifier, declaration)) { return; }
            const parent: any = identifier.parent;
            if (isBinaryExpression(parent) && parent.left === identifier && CSHARP_ASSIGNMENT_OPERATOR_KINDS.indexOf(parent.operatorToken.kind) >= 0) {
                ok = parent.operatorToken.kind === SyntaxKind.EqualsToken && accept(parent.right);
            } else if (((isPrefixUnaryExpression(parent) || isPostfixUnaryExpression(parent)) && parent.operand === identifier) || isDeleteExpression(parent)) { ok = false; }
        });
        return ok;
    }
    // an uninitialized `let R` is read only after an if / else chain whose every arm assigns it (no undefined read)
    h30c05AssignedBeforeUse(scope, declaration): boolean {
        if (declaration.initializer !== undefined) { return true; }
        const statement: any = declaration.parent?.parent;
        const block: any = statement?.parent;
        const statements: any[] = block?.statements ?? [];
        const at = statements.indexOf(statement);
        const armsAssign = (s): boolean => {
            if (s === undefined) { return false; }
            if (isIfStatement(s)) { return armsAssign(s.thenStatement) && armsAssign(s.elseStatement); }
            const body: any[] = isBlock(s) ? (s as any).statements : [ s ];
            return body.some((b) => isExpressionStatement(b) && isBinaryExpression(b.expression) && isIdentifier(b.expression.left) && this.csharpIsSameDeclaration(b.expression.left, declaration));
        };
        for (let i = at + 1; i < statements.length; i++) {
            const s = statements[i];
            let mentions = false;
            this.csharpWalkIdentifiers(s, (id: any) => { mentions = mentions || this.csharpIsSameDeclaration(id, declaration); });
            if (!mentions) { continue; }
            return armsAssign(s);
        }
        return false;
    }
    // `a + b` / `a - b` over two non-null integer operands (a for counter, an integer literal) that prints the native operator: a venue-private number slot fed only by such sums print...
    csharpNonNullIntegerSumArgument(argument): string | undefined {
        const node = this.csharpUnparenthesized(argument);
        const op = node?.operatorToken?.kind;
        if ((node?.kind !== SyntaxKind.BinaryExpression) || ((op !== SyntaxKind.PlusToken) && (op !== SyntaxKind.MinusToken))) { return undefined; }
        const nonNull = (n) => [ 'Int64', 'long', 'int' ].indexOf(this.csharpArithmeticOperandType(n) as string) >= 0;
        if (!nonNull(node.left) || !nonNull(node.right)) { return undefined; }
        // the printed sum must be the native operator, never add(..) / subtract(..) boxing an object
        return (this.csharpPrintedArithmeticKind(node, this.printNode(node, 0)) === undefined) ? undefined : 'Int64';
    }
    // ==== `if (Array.isArray (x)) { .. x[i] .. }`: the test also binds x as the non-generic IList every C# list implements, and the branch reads elements through that binding ====
    csharpIsArrayGuards = new WeakMap<any, { name: string, declaration: any }>();
    // an int index the source spells: a small non-negative literal, or the counter of a `for (let i = <literal >= 0>; ..)`
    csharpIsArrayGuardIndex(index): boolean {
        if (isNumericLiteral(index)) { return /^\d{1,9}$/.test((index as any).text); }
        if (!isIdentifier(index)) { return false; }
        const declaration: any = this.csharpReceiverBinding(index);
        const list: any = declaration?.parent;
        const init: any = declaration?.initializer;
        return declaration?.kind === SyntaxKind.VariableDeclaration && list?.kind === SyntaxKind.VariableDeclarationList && isForStatement(list.parent) && list.parent.initializer === list
            && init !== undefined && isNumericLiteral(init) && /^\d{1,9}$/.test((init as any).text);
    }
    // the plain element reads of x inside `range` that no closure separates from it
    csharpIsArrayGuardReads(range, declaration): any[] {
        const reads: any[] = [];
        this.csharpWalkIdentifiers(range, (identifier: any) => {
            const access: any = identifier.parent;
            if (!isElementAccessExpression(access) || access.expression !== identifier || !this.csharpIsSameDeclaration(identifier, declaration)) { return; }
            if (this.csharpIsWriteTarget(access) || !this.csharpIsArrayGuardIndex(access.argumentExpression) || this.csharpExpressionTypeOf(access.argumentExpression) !== 'int') { return; }
            if (findAncestor(access, (n) => n === range || isFunctionLike(n)) !== range) { return; }
            reads.push(access);
        });
        return reads;
    }
    // x keeps its value through the branch: no write inside it, and no closure of the method writes it
    csharpIsArrayGuardStable(ifStatement, declaration): boolean {
        const scope: any = findAncestor(ifStatement, (n) => isFunctionLike(n));
        if (scope === undefined) { return false; }
        let stable = true;
        this.csharpWalkIdentifiers(scope, (identifier: any) => {
            if (!stable || !this.csharpIsSameDeclaration(identifier, declaration) || !this.csharpIsWriteTarget(identifier)) { return; }
            const inBranch = this.csharpContains(ifStatement.thenStatement, identifier) && !this.csharpIsArrayGuardFinalWrite(ifStatement, identifier, declaration);
            const inClosure = findAncestor(identifier, (n) => n === scope || isFunctionLike(n)) !== scope;
            if (inBranch || inClosure) { stable = false; }
        });
        return stable;
    }
    // `x = <value>;` as a statement of the branch's own block with no mention of x after it: every read of the branch has run by then (no loop of the branch holds the write)
    csharpIsArrayGuardFinalWrite(ifStatement, identifier, declaration): boolean {
        const assignment: any = identifier.parent;
        const statement: any = assignment?.parent;
        if (!isBinaryExpression(assignment) || assignment.left !== identifier || assignment.operatorToken.kind !== SyntaxKind.EqualsToken) { return false; }
        if (!isExpressionStatement(statement) || !isBlock(ifStatement.thenStatement) || statement.parent !== ifStatement.thenStatement) { return false; }
        let last = true;
        this.csharpWalkIdentifiers(ifStatement.thenStatement, (other: any) => {
            if (other !== identifier && other.getStart() >= statement.getStart() && this.csharpIsSameDeclaration(other, declaration)) { last = false; }
        });
        return last;
    }
    csharpIsArrayGuardTest(call, parsedArg): string | undefined {
        const printed = String(parsedArg ?? '').trim();
        const arg = call?.arguments?.length === 1 ? this.csharpUnparenthesized(call.arguments[0]) : undefined;
        const ifStatement = this.h30c05GuardingIf(call);
        if (!/^\w+$/.test(printed) || !isIdentifier(arg) || ifStatement === undefined) { return undefined; }
        const declaration: any = this.csharpReceiverBinding(arg);
        if (declaration?.kind !== SyntaxKind.VariableDeclaration && declaration?.kind !== SyntaxKind.Parameter) { return undefined; }
        // a receiver this printer already declared with a concrete type keeps its own native reads
        const known = this.csharpPrintedParamType(arg) ?? this.csharpDeclaredLocalType(arg) ?? this.csharpDeclaredLocalResolverType(arg);
        if (known !== undefined && known !== 'object') { return undefined; }
        if (this.csharpIsArrayGuardReads(ifStatement.thenStatement, declaration).length === 0 || !this.csharpIsArrayGuardStable(ifStatement, declaration)) { return undefined; }
        const name = this.h30c05Name(ifStatement);
        this.csharpIsArrayGuards.set(ifStatement, { name, declaration });
        // the list test itself is unchanged: the binding only names the value it accepted
        return `(${printed} is System.Collections.IList ${name} && ((${printed} is IList<object>) || (${printed}.GetType().IsGenericType && ${printed}.GetType().GetGenericTypeDefinition().IsAssignableFrom(typeof(List<>)))))`;
    }
    // the bound name for a read of x inside the then-branch of its own bound test
    csharpIsArrayGuardName(expression): string | undefined {
        const x = this.csharpUnparenthesized(expression);
        if (!isIdentifier(x)) { return undefined; }
        let node: any = x;
        while (node.parent !== undefined) {
            const parent: any = node.parent;
            if (isFunctionLike(parent)) { return undefined; }
            if (isIfStatement(parent) && parent.thenStatement === node) {
                const guard = this.csharpIsArrayGuards.get(parent);
                if (guard !== undefined && this.csharpIsSameDeclaration(x, guard.declaration)) { return guard.name; }
            }
            node = parent;
        }
        return undefined;
    }
    // `x[i]` in the bound branch: the bare indexer under the counted loop that proves the range, else getValue's past-the-end null answer spelled on the binding
    csharpIsArrayGuardRead(node): string | undefined {
        const { expression, argumentExpression } = node;
        if (!this.csharpIsArrayGuardIndex(argumentExpression) || this.csharpExpressionTypeOf(argumentExpression) !== 'int') { return undefined; }
        const name = this.csharpIsArrayGuardName(expression) ?? this.csharpFlagGuardElementName(node);
        if (name === undefined) { return undefined; }
        const index = this.printNode(argumentExpression, 0);
        const loop = isIdentifier(argumentExpression) ? this.csharpCounterRangeLoop(argumentExpression, expression) : undefined;
        if (loop !== undefined && this.csharpCounterUnwrittenIn(loop.statement, argumentExpression) && this.csharpReceiverIntactIn(loop.statement, expression)) { return `${name}[${index}]`; }
        return `(${index} < ${name}.Count ? ${name}[${index}] : null)`;
    }
    csharpFlagGuardPrinting = false;
    // the if statement whose whole condition is this Array.isArray call or its negation
    csharpIsArrayGuardingIf(call): any {
        let node: any = call;
        while (node.parent !== undefined && (isParenthesizedExpression(node.parent) || (isPrefixUnaryExpression(node.parent) && node.parent.operator === SyntaxKind.ExclamationToken))) { node = node.parent; }
        const parent: any = node.parent;
        return (parent !== undefined && isIfStatement(parent) && parent.expression === node) ? parent : undefined;
    }
    // the tested name of `if (Array.isArray (x))` (negated: false) or `if (!Array.isArray (x)) { ..; return / throw }` (negated: true)
    csharpIsArrayGuardShape(ifStatement): any {
        if (ifStatement === undefined || !isIfStatement(ifStatement)) { return undefined; }
        let test: any = this.csharpUnparenthesized(ifStatement.expression);
        const negated = isPrefixUnaryExpression(test) && test.operator === SyntaxKind.ExclamationToken;
        if (negated) { test = this.csharpUnparenthesized((test as any).operand); }
        let flag: string | undefined = undefined;
        if (!negated && isIdentifier(test)) {
            // `const isList = Array.isArray (x); .. if (isList)`: the flag is the test's answer while neither name is rebound
            const flagDeclaration: any = this.csharpReceiverBinding(test);
            const scope: any = flagDeclaration === undefined ? undefined : findAncestor(flagDeclaration, (n) => isFunctionLike(n));
            if (scope === undefined || flagDeclaration.kind !== SyntaxKind.VariableDeclaration || ((flagDeclaration.parent?.flags & NodeFlags.Const) === 0) || flagDeclaration.initializer === undefined) { return undefined; }
            const init: any = this.csharpUnparenthesized(flagDeclaration.initializer);
            const tested: any = (isCallExpression(init) && init.arguments.length === 1) ? this.csharpReceiverBinding(this.csharpUnparenthesized(init.arguments[0])) : undefined;
            if (tested === undefined || !this.h30c05WritesAll(scope, tested, () => false)) { return undefined; }
            flag = this.printNode(test, 0).trim();
            test = init;
        }
        if (!isCallExpression(test) || test.expression?.getText() !== 'Array.isArray' || test.arguments.length !== 1) { return undefined; }
        const arg: any = this.csharpUnparenthesized(test.arguments[0]);
        if (!isIdentifier(arg)) { return undefined; }
        if (negated) {
            const then: any = ifStatement.thenStatement;
            const last: any = isBlock(then) ? then.statements[then.statements.length - 1] : then;
            if (last === undefined || !(isReturnStatement(last) || isThrowStatement(last)) || ifStatement.elseStatement !== undefined || !isBlock(ifStatement.parent)) { return undefined; }
        }
        return { test, arg, negated, flag };
    }
    // `x.length` under an Array.isArray test of a local or parameter that is not rebound there: the test binds the list it proved once; the binding's name is returned when a `.length` read it guards has no typed form of its own
    csharpIsArrayLengthGuard(ifStatement): string | undefined {
        const shape = this.csharpIsArrayGuardShape(ifStatement);
        if (shape === undefined) { return undefined; }
        const printed = this.printNode(shape.arg, 0).trim();
        if (!/^\w+$/.test(printed)) { return undefined; }
        if (!shape.negated && shape.flag === undefined && (this.h30t01IsArrayBinding(shape.test, printed) !== undefined || this.h30c05BoundListTest(shape.test) !== undefined)) { return undefined; }
        const declaration: any = this.csharpReceiverBinding(shape.arg);
        if (declaration === undefined || (declaration.kind !== SyntaxKind.VariableDeclaration && !isParameterDeclaration(declaration))) { return undefined; }
        // a `this.safeValue (R, 'k')` local is the bound-list rule's shape: its verdict (bound list or helper) stands
        const init: any = declaration.initializer;
        if (declaration.kind === SyntaxKind.VariableDeclaration && init !== undefined && isCallExpression(init) && init.expression?.getText() === 'this.safeValue' && init.arguments.length >= 2 && isStringLiteral(init.arguments[1])) { return undefined; }
        const regions: any[] = [];
        if (shape.negated) {
            const statements = ifStatement.parent.statements;
            for (let i = statements.indexOf(ifStatement) + 1; i < statements.length; i++) { regions.push(statements[i]); }
        } else {
            regions.push(ifStatement.thenStatement);
        }
        let written = false;
        let reads = 0;
        let lastRead = -1;
        let rebindAt: number | undefined = undefined;
        for (const region of regions) {
            this.csharpWalkIdentifiers(region, (identifier: any) => {
                if (written || !this.csharpIsSameDeclaration(identifier, declaration)) { return; }
                if (this.csharpIsWriteTarget(identifier)) {
                    // a plain rebind standing as a statement of the guarded block itself leaves the reads before it on the tested list
                    const statement: any = identifier.parent?.parent;
                    const trailing = !shape.negated && isBinaryExpression(identifier.parent) && identifier.parent.operatorToken.kind === SyntaxKind.EqualsToken
                        && statement !== undefined && isExpressionStatement(statement) && statement.parent === region && isBlock(region);
                    if (!trailing || rebindAt !== undefined) { written = true; return; }
                    rebindAt = statement.pos;
                    return;
                }
                if (this.csharpIsArrayGuardedLengthRead(identifier, ifStatement, shape.negated)) {
                    lastRead = Math.max(lastRead, identifier.pos);
                    if (this.csharpTypedLengthExpression(identifier) === undefined) { reads++; }
                } else if (shape.flag !== undefined && this.csharpFlagGuardedElementRead(identifier, ifStatement)) {
                    lastRead = Math.max(lastRead, identifier.pos);
                    reads++;
                }
            });
        }
        if (rebindAt !== undefined && lastRead > rebindAt) { written = true; }
        return (written || reads === 0) ? undefined : 'hxLen' + ifStatement.pos;
    }
    // `x.length` in the region the test guards (then-branch, or the statements after an exiting negated test), through no closure
    csharpIsArrayGuardedLengthRead(identifier, ifStatement, negated: boolean): boolean {
        let top: any = identifier;
        while (top.parent !== undefined && isParenthesizedExpression(top.parent)) { top = top.parent; }
        const access: any = top.parent;
        if (access === undefined || !isPropertyAccessExpression(access) || access.expression !== top || access.name?.text !== 'length') { return false; }
        let node: any = access;
        while (node.parent !== undefined && !isFunctionLike(node.parent)) {
            if (!negated && node.parent === ifStatement) { return ifStatement.thenStatement === node; }
            if (negated && node.parent === ifStatement.parent) { return node.pos > ifStatement.pos; }
            node = node.parent;
        }
        return false;
    }
    // the member read on the binding of an enclosing (or preceding exiting) Array.isArray test of this `.length` receiver
    csharpIsArrayGuardedLength(expression): string | undefined {
        const x: any = this.csharpUnparenthesized(expression);
        if (!isIdentifier(x)) { return undefined; }
        const declaration = this.csharpReceiverBinding(x);
        if (declaration === undefined) { return undefined; }
        let node: any = x;
        while (node.parent !== undefined && !isFunctionLike(node.parent)) {
            const parent: any = node.parent;
            const candidates: any[] = [];
            if (isIfStatement(parent) && parent.thenStatement === node) { candidates.push(parent); }
            if (isBlock(parent)) { for (const statement of parent.statements) { if (statement === node) { break; } if (isIfStatement(statement)) { candidates.push(statement); } } }
            for (const candidate of candidates) {
                const shape = this.csharpIsArrayGuardShape(candidate);
                if (shape === undefined || (shape.negated !== (candidate !== parent)) || !this.csharpIsSameDeclaration(shape.arg, declaration)) { continue; }
                if (!this.csharpIsArrayGuardedLengthRead(x, candidate, shape.negated)) { continue; }
                const name = this.csharpIsArrayLengthGuard(candidate);
                if (name !== undefined) { return `${name}.Count`; }
            }
            node = parent;
        }
        return undefined;
    }
    // the if statements whose flag test printed its list binding
    csharpFlagGuardBound = new WeakSet<any>();
    // `x[i]` with an int index, read (never written) straight in the then-branch of a flag test, on a receiver no declaration types
    csharpFlagGuardedElementRead(identifier, ifStatement): boolean {
        const access: any = identifier.parent;
        if (access === undefined || !isElementAccessExpression(access) || access.expression !== identifier || this.csharpIsWriteTarget(access)) { return false; }
        if (!this.csharpIsArrayGuardIndex(access.argumentExpression) || this.csharpExpressionTypeOf(access.argumentExpression) !== 'int') { return false; }
        const known = this.csharpPrintedParamType(identifier) ?? this.csharpDeclaredLocalType(identifier) ?? this.csharpDeclaredLocalResolverType(identifier);
        if (known !== undefined && known !== 'object') { return false; }
        return findAncestor(access, (n) => n === ifStatement.thenStatement || isFunctionLike(n)) === ifStatement.thenStatement;
    }
    // the list binding of the enclosing flag test whose condition already printed it
    csharpFlagGuardElementName(access): string | undefined {
        const receiver: any = access.expression;
        if (!isIdentifier(receiver)) { return undefined; }
        let node: any = access;
        while (node.parent !== undefined && !isFunctionLike(node.parent)) {
            const parent: any = node.parent;
            if (isIfStatement(parent) && parent.thenStatement === node && this.csharpFlagGuardBound.has(parent)) {
                const shape = this.csharpIsArrayGuardShape(parent);
                const tested: any = (shape?.flag === undefined) ? undefined : this.csharpReceiverBinding(shape.arg);
                if (tested !== undefined && this.csharpIsSameDeclaration(receiver, tested) && this.csharpFlagGuardedElementRead(receiver, parent)) { return this.csharpIsArrayLengthGuard(parent); }
            }
            node = parent;
        }
        return undefined;
    }
    // `key in R` test -> the read `<binding>[<key>]` its printed type test proved
    csharpInOpDictBindings = new WeakMap<any, string>();
    // `R[key]` in the then-branch of `if (key in R)`: the dictionary the test bound, at the key it found there
    csharpInOpBoundRead(node): string | undefined {
        const { expression, argumentExpression } = node;
        if (!isIdentifier(argumentExpression)) { return undefined; }
        const keyBinding: any = this.csharpReceiverBinding(argumentExpression);
        if (keyBinding === undefined) { return undefined; }
        let child: any = node;
        while (child.parent !== undefined && !isFunctionLike(child.parent)) {
            const parent: any = child.parent;
            if (isIfStatement(parent) && parent.thenStatement === child) {
                const test: any = this.csharpUnparenthesized(parent.expression);
                const bound = (test !== undefined && isBinaryExpression(test)) ? this.csharpInOpDictBindings.get(test) : undefined;
                if (bound !== undefined && isIdentifier(test.left) && this.csharpIsSameDeclaration(test.left, keyBinding)
                    && this.csharpUnparenthesized(test.right).getText() === expression.getText() && this.csharpInOpBoundStable(parent.thenStatement, test, node)) {
                    return bound;
                }
            }
            child = parent;
        }
        return undefined;
    }
    // nothing in the branch writes a name of the test, and the tested receiver is only ever read at the tested key
    // (for the read `node`, a plain store into the tested slot that starts after it, outside any loop of the branch, is allowed)
    csharpInOpBoundStable(branch, test, node: any = undefined): boolean {
        const right: any = this.csharpUnparenthesized(test.right);
        let root: any = right;
        while (root !== undefined && isElementAccessExpression(root)) { root = root.expression; }
        if (root === undefined || !isIdentifier(root)) { return false; }
        const rootBinding: any = this.csharpReceiverBinding(root);
        const keyBinding: any = this.csharpReceiverBinding(test.left);
        if (rootBinding === undefined || keyBinding === undefined) { return false; }
        const names: any[] = [];
        this.csharpWalkIdentifiers(test, (identifier: any) => { const binding = this.csharpReceiverBinding(identifier); if (binding !== undefined) { names.push(binding); } });
        const text = right.getText();
        let stable = true;
        this.csharpWalkIdentifiers(branch, (identifier: any) => {
            if (!stable) { return; }
            if (this.csharpIsWriteTarget(identifier) && names.some((binding) => this.csharpIsSameDeclaration(identifier, binding))) { stable = false; return; }
            if (!this.csharpIsSameDeclaration(identifier, rootBinding)) { return; }
            let current: any = identifier;
            while (current.getText() !== text && current.parent !== undefined && isElementAccessExpression(current.parent) && current.parent.expression === current) { current = current.parent; }
            const read: any = current.parent;
            stable = current.getText() === text && read !== undefined && isElementAccessExpression(read) && read.expression === current && isIdentifier(read.argumentExpression)
                && this.csharpIsSameDeclaration(read.argumentExpression, keyBinding) && (!this.csharpIsWriteTarget(read) || this.csharpInOpLaterSlotStore(branch, read, node));
        });
        return stable;
    }
    // `R[key] = v;` as its own statement, starting after the read `node` ends and under no loop of the branch: the read cannot run after it
    csharpInOpLaterSlotStore(branch, slot, node): boolean {
        const store: any = slot.parent;
        if (node === undefined || store === undefined || !isBinaryExpression(store) || store.left !== slot || store.operatorToken.kind !== SyntaxKind.EqualsToken) { return false; }
        if (store.parent === undefined || !isExpressionStatement(store.parent) || node.end > slot.pos) { return false; }
        let current: any = store.parent;
        while (current !== undefined && current !== branch) {
            if (isFunctionLike(current) || [ SyntaxKind.ForStatement, SyntaxKind.ForInStatement, SyntaxKind.ForOfStatement, SyntaxKind.WhileStatement, SyntaxKind.DoStatement ].indexOf(current.kind) >= 0) { return false; }
            current = current.parent;
        }
        return current === branch;
    }
    // the string type the build layer prints for a destructured slot (`const [ type, rest ] = this.handleMarketTypeAndParams (..)`), when it names one
    csharpDestructuredStringSlotType(node): string | undefined { return undefined; }
    // `x as any` handed to a list parameter, where the local `x` is declared List<object> / IList<object>: the assertion is TS-only, so the bare local is the argument
    csharpAnyAssertedListLocal(argument, identation): string | undefined {
        if (!isAsExpression(argument) || (argument.type.kind !== SyntaxKind.AnyKeyword)) { return undefined; }
        const operand = this.csharpUnparenthesized(argument.expression);
        if (!isIdentifier(operand) || !isVariableDeclaration(this.csharpReceiverBinding(operand) as any)) { return undefined; }
        const declared = this.csharpExpressionTypeOf(operand);
        return ((declared === 'List<object>') || (declared === 'IList<object>')) ? this.printNode(operand, identation).trim() : undefined;
    }
    csharpAnnotatedListLocals = new WeakSet<Node>();
    // the printed list type of a read of such a local
    csharpAnnotatedListReceiverType(node): string | undefined {
        const declaration = this.getChecker().getSymbolAtLocation(node)?.valueDeclaration?.resolve();
        return (declaration !== undefined && this.csharpAnnotatedListLocals.has(declaration)) ? this.csharpTypedLocals.get(declaration) : undefined;
    }
    // `const x: List = <awaited this-call | element read>`, or an unannotated keyed read the checker types as an array, that the printer would leave `object` and the body reads only as `x[i]` / `x.length`: the declaration names that list
    csharpAnnotatedListLocalType(declaration): string | undefined {
        if (declaration.name?.kind !== SyntaxKind.Identifier || ((declaration.parent?.flags & NodeFlags.Const) === 0)) { return undefined; }
        const annotation: any = declaration.type;
        const annotated = annotation?.kind === SyntaxKind.TypeReference && annotation.typeName?.text === 'List' && (annotation.typeArguments?.length ?? 0) === 0;
        let init: any = declaration.initializer;
        while (init?.kind === SyntaxKind.ParenthesizedExpression || (init?.kind === SyntaxKind.AsExpression && init.type?.kind === SyntaxKind.TypeReference)) { init = init.expression; }
        const awaitedThisCall = init?.kind === SyntaxKind.AwaitExpression && isCallExpression(init.expression) && isPropertyAccessExpression(init.expression.expression)
            && init.expression.expression.expression?.kind === SyntaxKind.ThisKeyword;
        if (annotated) {
            if (!awaitedThisCall && init?.kind !== SyntaxKind.ElementAccessExpression) { return undefined; }
        } else {
            // no annotation: a keyed read of a local whose declared value type is an array (`Dictionary<Dict[]>` row, an interface's list field)
            if (annotation !== undefined || init !== declaration.initializer || init?.kind !== SyntaxKind.ElementAccessExpression || !isIdentifier(init.expression)) { return undefined; }
            const checker: any = this.getChecker();
            // the keyed local is itself the result of a `this.` call in this function, so its lists are the object lists generated code builds
            const owner: any = checker.getSymbolAtLocation(init.expression)?.valueDeclaration?.resolve();
            const ownerInit: any = owner?.kind === SyntaxKind.VariableDeclaration ? owner.initializer : undefined;
            if (ownerInit === undefined || !isCallExpression(ownerInit) || !isPropertyAccessExpression(ownerInit.expression) || ownerInit.expression.expression?.kind !== SyntaxKind.ThisKeyword
                || this.csharpEnclosingFunction(owner) !== this.csharpEnclosingFunction(declaration)) { return undefined; }
            let valueType: any = checker.getTypeAtLocation(init);
            if (valueType?.isUnionType?.()) { const arms = valueType.getTypes().filter((arm) => (arm.flags & (TypeFlags.Undefined | TypeFlags.Null)) === 0); valueType = (arms.length === 1) ? arms[0] : undefined; }
            if (valueType === undefined || (valueType.flags & (TypeFlags.Any | TypeFlags.Unknown)) !== 0 || !checker.isArrayType(valueType)) { return undefined; }
        }
        const fileName = String(declaration.getSourceFile?.()?.fileName ?? '').replace(/\\/g, '/');
        if (!fileName.includes('ts/src/') || fileName.includes('ts/src/test/') || fileName.includes('examples/')) { return undefined; }
        const scope = this.csharpEnclosingFunction(declaration);
        const type = 'IList<object>';
        if (scope === undefined || this.csharpTypeNameIsShadowed(scope, type)) { return undefined; }
        const name = declaration.name.text;
        let bindings = 0;
        let reads = 0;
        let bad = false;
        const visit = (n: any) => {
            if (bad || n === undefined) { return; }
            if ((n.kind === SyntaxKind.Parameter || n.kind === SyntaxKind.VariableDeclaration) && this.csharpBindingNames(n.name).indexOf(name) >= 0) { bindings += 1; }
            const parent = n.parent;
            const memberName = parent?.kind === SyntaxKind.PropertyAccessExpression && parent.name === n;
            if (n !== declaration.name && !memberName && n.kind === SyntaxKind.Identifier && n.text === name) {
                const indexRead = parent?.kind === SyntaxKind.ElementAccessExpression && parent.expression === n && this.csharpIsPlainRead(parent)
                    && (isIdentifier(parent.argumentExpression) || (isNumericLiteral(parent.argumentExpression) && /^\d{1,9}$/.test(parent.argumentExpression.text as string)));
                const lengthRead = parent?.kind === SyntaxKind.PropertyAccessExpression && parent.expression === n && parent.name?.text === 'length' && this.csharpIsPlainRead(parent);
                // the hand-written sortBy takes `object` and returns a new list
                const sorted = isCallExpression(parent) && parent.arguments[0] === n && isPropertyAccessExpression(parent.expression) && parent.expression.expression?.kind === SyntaxKind.ThisKeyword && parent.expression.name?.text === 'sortBy';
                if (!indexRead && !lengthRead && !sorted) { bad = true; return; }
                if (sorted) { return; }
                reads += 1;
            }
            n.forEachChild(visit);
        };
        scope.forEachChild(visit);
        return (bad || bindings !== 1 || reads === 0) ? undefined : type;
    }
    // a holder type spelled as a C# value tuple `(A, B, ..)`
    csharpIsTupleHolderType(type: string | undefined): boolean { return (type !== undefined) && type.startsWith('(') && type.endsWith(')'); }
    // the element types of a value-tuple holder covering `count` destructured slots, or undefined (another holder type, named elements, fewer elements than slots)
    csharpTupleHolderSlotTypes(type: string | undefined, count: number): string[] | undefined {
        if ((type === undefined) || !this.csharpIsTupleHolderType(type)) { return undefined; }
        const parts: string[] = [];
        let depth = 0;
        let last = 1;
        for (let i = 1; i < type.length - 1; i++) {
            const ch = type[i];
            if ((ch === '<') || (ch === '(')) { depth++; } else if ((ch === '>') || (ch === ')')) { depth--; } else if ((ch === ',') && (depth === 0)) { parts.push(type.substring(last, i).trim()); last = i + 1; }
        }
        parts.push(type.substring(last, type.length - 1).trim());
        const plain = parts.every((part) => /^[\w.<>?, ()[\]]+$/.test(part) && !/[\w>?\])] \w+$/.test(part));
        return (plain && (parts.length >= 2) && (count >= 1) && (count <= parts.length)) ? parts : undefined;
    }
    // `xs[i][k]` where xs is a Dict[] list (IList<object>/List<object>), i is a bounded loop counter, and k is a string key
    csharpDeclaredDictListElementRead(node): string | undefined {
        if (!this.ELEMENT_ACCESS_WRAPPER_OPEN || this.printElementAccessExpressionExceptionIfAny(node) || !this.csharpIsPlainRead(node)) { return undefined; }
        const rowRead = this.csharpUnparenthesized(node.expression);
        if (!isElementAccessExpression(rowRead) || !isIdentifier(rowRead.expression)) { return undefined; }
        const binding: any = this.csharpReceiverBinding(rowRead.expression);
        if (binding === undefined || !isVariableDeclaration(binding) || binding.type?.getText?.() !== 'Dict[]') { return undefined; }
        const listType = this.csharpDeclaredCollectionType(rowRead.expression) ?? this.csharpPrintedLocalTypeOf(rowRead.expression);
        if (listType !== 'IList<object>' && listType !== 'List<object>') { return undefined; }
        const rowExpr = this.csharpLoopIndexListRead(rowRead.expression, rowRead.argumentExpression);
        if (rowExpr === undefined) { return undefined; }
        const key = node.argumentExpression;
        const keyText = this.printNode(key, 0);
        const file: any = node.getSourceFile?.();
        if (isStringLiteralLikeNode(key)) {
            const next = this.csharpInOpDictCounters.get(file) ?? 0;
            this.csharpInOpDictCounters.set(file, next + 1);
            return `(${rowExpr} is IDictionary<string, object> rowDict${next} && rowDict${next}.ContainsKey(${keyText}) ? rowDict${next}[${keyText}] : null)`;
        }
        if (!isIdentifier(key)) { return undefined; }
        const keyType = this.csharpDeclaredKeyType(key) ?? this.csharpDeclaredLocalResolverType(key) ?? this.csharpParameterOperandType(key);
        if (keyType !== 'string' && keyType !== 'string?') { return undefined; }
        const next = this.csharpInOpDictCounters.get(file) ?? 0;
        this.csharpInOpDictCounters.set(file, next + 1);
        return `(${rowExpr} is IDictionary<string, object> rowDict${next} && ${keyText} != null && rowDict${next}.ContainsKey(${keyText}) ? rowDict${next}[${keyText}] : null)`;
    }
    // `dict[call()]` on a declared dictionary with a string-returning call key (evaluated once via pattern binding)
    csharpDeclaredDictCallKeyRead(expression, argumentExpression): string | undefined {
        if (!isIdentifier(expression) || !isCallExpression(argumentExpression) || !this.csharpIsPlainRead(argumentExpression.parent)) { return undefined; }
        if (CSHARP_MARKET_RECEIVER_NAMES.indexOf(expression.text as string) >= 0 || this.csharpEnclosingFunction(expression) === undefined) { return undefined; }
        let csharpType = this.csharpDeclaredCollectionType(expression);
        if (csharpType === undefined) { const printed = this.csharpPrintedLocalTypeOf(expression); csharpType = (CSHARP_NATIVE_COLLECTION_TYPES.indexOf(printed) >= 0) ? printed : undefined; }
        if (csharpType === undefined || csharpType.indexOf('Dictionary<') < 0 || csharpType.startsWith('List<')) { return undefined; }
        const callType = this.csharpCallReturnType(argumentExpression) ?? this.csharpExpressionTypeOf(argumentExpression);
        const checkedString = this.csharpCalleeResolves(argumentExpression) && this.isStringType(this.getChecker().getTypeAtLocation(argumentExpression).flags);
        if (callType !== 'string' && callType !== 'string?' && !checkedString) { return undefined; }
        const receiver = this.printNode(expression, 0);
        const printedKey = this.printNode(argumentExpression, 0);
        const file: any = expression.getSourceFile?.();
        const next = this.csharpInOpDictCounters.get(file) ?? 0;
        this.csharpInOpDictCounters.set(file, next + 1);
        return `(${receiver} != null && ${printedKey} is string dictKey${next} && ${receiver}.ContainsKey(dictKey${next}) ? ${receiver}[dictKey${next}] : null)`;
    }
    // `return this.toArray (this.filterByArray (a, k, v, false))`: the `false` literal makes filterByArray hand back its list (never the index dictionary), which toArray
    // returns as the same reference, so the call prints alone where the return slot takes `object` (an object method, or an async core its typed-list helper wraps)
    csharpUnindexedFilterToArray(node, identation): string | undefined {
        const callee = node?.expression;
        if ((callee?.kind !== SyntaxKind.PropertyAccessExpression) || (callee.expression?.kind !== SyntaxKind.ThisKeyword)
            || (callee.name?.text !== 'toArray') || (node.arguments?.length !== 1)) {
            return undefined;
        }
        // a type assertion or parentheses around the call print nothing
        let slot = node.parent;
        while ((slot?.kind === SyntaxKind.AsExpression) || (slot?.kind === SyntaxKind.ParenthesizedExpression)) { slot = slot.parent; }
        if (slot?.kind !== SyntaxKind.ReturnStatement) { return undefined; }
        const inner = node.arguments[0];
        const innerCallee = inner?.expression;
        if ((inner?.kind !== SyntaxKind.CallExpression) || (innerCallee?.kind !== SyntaxKind.PropertyAccessExpression) || (innerCallee.expression?.kind !== SyntaxKind.ThisKeyword)
            || (innerCallee.name?.text !== 'filterByArray') || (inner.arguments?.length !== 4) || (inner.arguments[3].kind !== SyntaxKind.FalseKeyword)) {
            return undefined;
        }
        const owner = findAncestor(slot, isFunctionLike);
        if ((owner === undefined) || (owner.kind !== SyntaxKind.MethodDeclaration)) { return undefined; }
        const returns = this.csharpPrintedReturnType(owner);
        if ((returns === undefined) || !/^(?:object|Task<object>|Task<List<(?!object>)[\w.]+>>)$/.test(returns)) { return undefined; }
        return this.printNode(inner, identation).trim();
    }
    // `this.<member>` the hand-written base declares a string-keyed dictionary of ws caches: its printed text
    csharpCacheMapMember(node): string | undefined {
        if (!isPropertyAccessExpression(node) || node.expression?.kind !== SyntaxKind.ThisKeyword) { return undefined; }
        if (this.csharpDeclaredBaseFieldType(node.name?.text as string) === CSHARP_CACHE_MAP_DECLARATION) { return this.printNode(node, 0); }
        const member = this.csharpMemberReceiver(node);
        return (member !== undefined && member.type === CSHARP_CACHE_MAP_DECLARATION) ? member.text : undefined;
    }
    // `this.safeValue (this.<cache map>, key)` with a string key: the dictionary's own read behind the helper's null and missing-key tests
    csharpCacheMapSafeValue(node): string | undefined {
        if (node?.kind !== SyntaxKind.CallExpression || node.arguments?.length !== 2) { return undefined; }
        const callee = node.expression;
        if (!isPropertyAccessExpression(callee) || callee.expression?.kind !== SyntaxKind.ThisKeyword || callee.name?.text !== 'safeValue') { return undefined; }
        const key = node.arguments[1];
        const member = isIdentifier(key) ? this.csharpCacheMapMember(node.arguments[0]) : undefined;
        if (member === undefined) { return undefined; }
        const kind = this.csharpMemberKeyKind(key);
        if (kind !== 'string' && kind !== 'string?') { return undefined; }
        const printedKey = this.printNode(key, 0);
        return this.csharpGuardedRead(`${member} != null && ${printedKey} != null && `, member, printedKey);
    }
    // the declaration's initializer printed as the typed read of a declared cache dictionary, so its value already is the cache class
    csharpCacheMapTypedRead(declaration, parsedValue: string): boolean {
        const init = this.csharpUnwrapAssertion(declaration?.initializer);
        const field = (init?.kind === SyntaxKind.ElementAccessExpression) ? init.expression : ((init?.kind === SyntaxKind.CallExpression) ? init.arguments?.[0] : undefined);
        const member = (field === undefined) ? undefined : this.csharpCacheMapMember(field);
        return (member !== undefined) && parsedValue.startsWith(`(${member} != null && `) && parsedValue.endsWith(' : null)') && (parsedValue.indexOf(`) ? ${member}[`) >= 0);
    }
    // `let x = <read of a declared cache dictionary>` whose every later write stores a new ArrayCache-family object
    csharpCacheMapLetLocal(declaration): boolean {
        const init = this.csharpUnwrapAssertion(declaration?.initializer);
        const field = (init?.kind === SyntaxKind.ElementAccessExpression) ? init.expression : ((init?.kind === SyntaxKind.CallExpression) ? init.arguments?.[0] : undefined);
        const scope: any = findAncestor(declaration, (n) => isFunctionLike(n));
        if (field === undefined || scope === undefined || this.csharpCacheMapMember(field) === undefined) { return false; }
        const name = declaration.name.text;
        let ok = true;
        const visit = (n) => {
            if (!ok) { return; }
            if (isBinaryExpression(n) && this.csharpIsAssignmentOperator(n.operatorToken.kind) && isIdentifier(n.left) && n.left.text === name) {
                const right: any = n.right;
                if (n.operatorToken.kind !== SyntaxKind.EqualsToken || right.kind !== SyntaxKind.NewExpression || !isIdentifier(right.expression) || CSHARP_ARRAY_CACHE_FAMILY.indexOf(String(right.expression.text)) < 0) { ok = false; }
            }
            n.forEachChild(visit);
        };
        scope.forEachChild(visit);
        return ok;
    }
    // ---- H105-C02: native C# toArray / collection-list lowering ----
    // convert a declared dictionary or reference-element List<T> to List<object> at an IList<object> call site without toArray
    csharpTypedCollectionToListArg(argument, text: string): { text: string, tight: boolean } | undefined {
        const operand = this.csharpUnwrapAssertion(argument);
        if (!isIdentifier(operand) || !/^\w+$/.test(text)) { return undefined; }
        const declared = this.csharpExpressionTypeOf(operand) ?? this.csharpDeclaredLocalDictType(operand);
        if ((declared === 'Dictionary<string, object>') || (declared === 'IDictionary<string, object>')) {
            return { text: `(${text} == null ? null : new List<object>(${text}.Values))`, tight: false };
        }
        if ((declared === 'List<Dictionary<string, object>>') || (declared === 'List<string>')) {
            return { text: `(${text} == null ? null : new List<object>(${text}))`, tight: false };
        }
        return undefined;
    }
    // `if (Array.isArray (x)) { target = x; }` on an untyped `x` and list-typed `target`: bind `x is IList<object> hxList<pos>`
    csharpArrayGuardAssignIf(call): { ifStmt: any, argName: string } | undefined {
        if ((call?.kind !== SyntaxKind.CallExpression) || (call.arguments?.length !== 1)) { return undefined; }
        const callee = call.expression;
        if (!isPropertyAccessExpression(callee) || !isIdentifier(callee.expression) || (callee.expression.text !== 'Array') || (callee.name?.text !== 'isArray')) { return undefined; }
        const arg = this.csharpUnparenthesized(call.arguments[0]);
        if (!isIdentifier(arg)) { return undefined; }
        const argType = this.csharpExpressionTypeOf(arg);
        if ((argType !== undefined) && (argType !== 'Dictionary<string, object>') && (argType !== 'IDictionary<string, object>')) { return undefined; }
        let top: any = call;
        while (isParenthesizedExpression(top.parent)) { top = top.parent; }
        const ifStmt: any = top.parent;
        if (!isIfStatement(ifStmt) || (ifStmt.expression !== top) || (ifStmt.thenStatement?.kind !== SyntaxKind.Block) || (ifStmt.thenStatement.statements?.length !== 1)) { return undefined; }
        const stmt = ifStmt.thenStatement.statements[0];
        if ((stmt?.kind !== SyntaxKind.ExpressionStatement) || (stmt.expression?.kind !== SyntaxKind.BinaryExpression) || (stmt.expression.operatorToken?.kind !== SyntaxKind.EqualsToken)) { return undefined; }
        const left = stmt.expression.left;
        const right = stmt.expression.right;
        if (!isIdentifier(left) || !isIdentifier(right) || (right.text !== arg.text) || (left.text === arg.text)) { return undefined; }
        const leftType = this.csharpExpressionTypeOf(left);
        const leftDecl: any = this.csharpReceiverBinding(left);
        const leftInit = (leftDecl?.kind === SyntaxKind.VariableDeclaration) ? this.csharpUnwrapAssertion(leftDecl.initializer) : undefined;
        const emptyArrayInit = isArrayLiteralExpression(leftInit) && (leftInit.elements.length === 0);
        if ((leftType !== 'IList<object>') && !((leftType === undefined) && emptyArrayInit)) { return undefined; }
        return { ifStmt, argName: arg.text };
    }
    csharpArrayGuardAssignTest(call): string | undefined {
        const info = this.csharpArrayGuardAssignIf(call);
        return (info === undefined) ? undefined : `(${info.argName} is IList<object> hxList${info.ifStmt.pos})`;
    }
    csharpArrayGuardAssignedListName(node): string | undefined {
        if (!isIdentifier(node) || (node.parent?.kind !== SyntaxKind.BinaryExpression) || (node.parent.operatorToken?.kind !== SyntaxKind.EqualsToken) || (node.parent.right !== node)) { return undefined; }
        const stmt = node.parent.parent;
        const block = stmt?.parent;
        const ifStmt = block?.parent;
        if ((stmt?.kind !== SyntaxKind.ExpressionStatement) || (block?.kind !== SyntaxKind.Block) || (block.statements?.length !== 1) || !isIfStatement(ifStmt) || (ifStmt.thenStatement !== block)) { return undefined; }
        const test = this.csharpUnparenthesized(ifStmt.expression);
        const info = this.csharpArrayGuardAssignIf(test);
        return ((info !== undefined) && (info.argName === node.text)) ? `hxList${info.ifStmt.pos}` : undefined;
    }
    // `Array.isArray (x) ? x : <list>` -> `(x is IList<object> hxList<pos>) ? hxList<pos> : <list>`
    csharpArrayGuardTernary(node): string | undefined {
        const test = this.csharpUnparenthesized(node?.condition);
        if ((test?.kind !== SyntaxKind.CallExpression) || (test.arguments?.length !== 1)) { return undefined; }
        const callee = test.expression;
        if (!isPropertyAccessExpression(callee) || !isIdentifier(callee.expression) || (callee.expression.text !== 'Array') || (callee.name?.text !== 'isArray')) { return undefined; }
        const arg = this.csharpUnparenthesized(test.arguments[0]);
        const whenTrue = this.csharpUnparenthesized(node.whenTrue);
        if (!isIdentifier(arg) || !isIdentifier(whenTrue) || (arg.text !== whenTrue.text)) { return undefined; }
        const argType = this.csharpExpressionTypeOf(arg);
        if ((argType !== undefined) && (argType !== 'Dictionary<string, object>') && (argType !== 'IDictionary<string, object>')) { return undefined; }
        const whenFalse = this.csharpUnparenthesized(node.whenFalse);
        const falseType = this.csharpExpressionTypeOf(whenFalse) ?? this.csharpCallReturnType(whenFalse);
        const isSafeListCall = isCallExpression(whenFalse) && isPropertyAccessExpression(whenFalse.expression)
            && (whenFalse.expression.expression?.kind === SyntaxKind.ThisKeyword) && (whenFalse.expression.name?.text === 'safeList');
        if (!isArrayLiteralExpression(whenFalse) && (falseType !== 'List<object>') && (falseType !== 'IList<object>') && !isSafeListCall) { return undefined; }
        const name = this.printNode(arg, 0).trim();
        const binding = `hxList${node.pos}`;
        return `(${name} is IList<object> ${binding}) ? ${binding} : ${this.printNode(node.whenFalse, 0)}`;
    }
    // `cond ? this.sort (xs) : listArg` -> box List<string> arm via `new List<object>(...)` so the conditional unifies to IList<object>
    csharpSortListTernary(node): string | undefined {
        const isSortCall = (n) => {
            const u = this.csharpUnparenthesized(n);
            return isCallExpression(u) && (u.arguments?.length === 1) && isPropertyAccessExpression(u.expression)
                && (u.expression.expression?.kind === SyntaxKind.ThisKeyword) && (u.expression.name?.text === 'sort');
        };
        const isObjectListIdent = (n) => {
            const u = this.csharpUnparenthesized(n);
            if (!isIdentifier(u)) { return false; }
            const t = this.csharpPrintedParamType(u) ?? this.csharpExpressionTypeOf(u);
            return (t === 'IList<object>') || (t === 'IList<object>?') || (t === 'List<object>');
        };
        const sortTrue = isSortCall(node?.whenTrue) && isObjectListIdent(node?.whenFalse);
        const sortFalse = !sortTrue && isSortCall(node?.whenFalse) && isObjectListIdent(node?.whenTrue);
        if (!sortTrue && !sortFalse) { return undefined; }
        const condition = this.printTernaryCondition(node.condition);
        const whenTrue = sortTrue ? `new List<object>(${this.printNode(node.whenTrue, 0).trim()})` : this.printNode(node.whenTrue, 0);
        const whenFalse = sortFalse ? `new List<object>(${this.printNode(node.whenFalse, 0).trim()})` : this.printNode(node.whenFalse, 0);
        return condition + ' ? ' + whenTrue + ' : ' + whenFalse;
    }
    // `typeof x === 'string'` on a local statically declared `List<object>` is constant false in C# (disjoint sealed class)
    csharpDeadListStringTypeOfTest(condition): boolean {
        const test = this.csharpUnparenthesized(condition);
        if ((test?.kind !== SyntaxKind.BinaryExpression) || (test.left?.kind !== SyntaxKind.TypeOfExpression)) { return false; }
        const op = test.operatorToken?.kind;
        if ((op !== SyntaxKind.EqualsEqualsEqualsToken) && (op !== SyntaxKind.EqualsEqualsToken)) { return false; }
        if (!isStringLiteralLikeNode(test.right) || (test.right.text !== 'string')) { return false; }
        const operand = this.csharpUnparenthesized(test.left.expression);
        return isIdentifier(operand) && (this.csharpExpressionTypeOf(operand) === 'List<object>');
    }
    // inside `if (flag)`, `this.toArray (this.filterByArray (list, key, undefined, flag))` lowers to `new List<object>(this.indexBy(list, key).Values)`
    csharpGuardedIndexedFilterToArray(node): string | undefined {
        const callee = node?.expression;
        if ((callee?.kind !== SyntaxKind.PropertyAccessExpression) || (callee.expression?.kind !== SyntaxKind.ThisKeyword)
            || (callee.name?.text !== 'toArray') || (node.arguments?.length !== 1)) { return undefined; }
        const inner = this.csharpUnparenthesized(node.arguments[0]);
        const innerCallee = inner?.expression;
        if ((inner?.kind !== SyntaxKind.CallExpression) || (innerCallee?.kind !== SyntaxKind.PropertyAccessExpression)
            || (innerCallee.expression?.kind !== SyntaxKind.ThisKeyword) || (innerCallee.name?.text !== 'filterByArray') || (inner.arguments?.length !== 4)) { return undefined; }
        const listArg = this.csharpUnparenthesized(inner.arguments[0]);
        const valuesArg = this.csharpUnparenthesized(inner.arguments[2]);
        const flagArg = this.csharpUnparenthesized(inner.arguments[3]);
        const listType = isIdentifier(listArg) ? (this.csharpExpressionTypeOf(listArg) ?? this.csharpPrintedParamType(listArg)) : undefined;
        const isNullValues = (valuesArg?.kind === SyntaxKind.NullKeyword) || (isIdentifier(valuesArg) && (valuesArg.text === 'undefined'));
        if (!((listType === 'IList<object>') || (listType === 'List<object>')) || !isNullValues || !isIdentifier(flagArg)) { return undefined; }
        let walk: any = node;
        let guarded = false;
        while ((walk !== undefined) && (walk.parent !== undefined)) {
            const parent: any = walk.parent;
            if (isFunctionLike(parent)) { break; }
            if (isIfStatement(parent) && (parent.thenStatement === walk)) {
                const cond = this.csharpUnparenthesized(parent.expression);
                if (isIdentifier(cond) && (cond.text === flagArg.text)) { guarded = true; break; }
            }
            walk = parent;
        }
        if (!guarded) { return undefined; }
        return `new List<object>(this.indexBy(${this.printNode(listArg, 0).trim()}, ${this.printNode(inner.arguments[1], 0).trim()}).Values)`;
    }
    // ---- H131-C02: typed dict-list Promise.all and IReadOnlyList<object> call-site lowering ----
    // convert a declared dictionary to List<object> at an IReadOnlyList<object> call site; typed reference-element lists pass bare via covariance
    h131c02TypedDictToReadOnlyListArg(argument, text: string): { text: string, tight: boolean } | undefined {
        const operand = this.csharpUnwrapAssertion(argument);
        if (!isIdentifier(operand) || !/^\w+$/.test(text)) { return undefined; }
        const declared = this.csharpExpressionTypeOf(operand) ?? this.csharpDeclaredLocalDictType(operand);
        if ((declared === 'Dictionary<string, object>') || (declared === 'IDictionary<string, object>')) {
            return { text: `(${text} == null ? null : new List<object>(${text}.Values))`, tight: false };
        }
        return undefined;
    }
    // `const r = await Promise.all([this.dictCoreA(), this.dictCoreB()])` immediately unpacked by `a = this.safeList(r, 0, [])` / `b = this.safeList(r, 1, [])` with no other uses of r
    h131c02PromiseAllSafeListTargets(statements, index: number, declaration, elements): string[] | undefined {
        if ((declaration?.name?.kind !== SyntaxKind.Identifier) || (index + elements.length >= statements.length)) { return undefined; }
        for (const element of elements) {
            const callee = (element?.kind === SyntaxKind.CallExpression) ? element.expression : undefined;
            if ((callee?.kind !== SyntaxKind.PropertyAccessExpression) || (callee.expression?.kind !== SyntaxKind.ThisKeyword) || !isIdentifier(callee.name)) { return undefined; }
            if (this.csharpTypedCoreType(element, callee.name.text) !== 'List<Dictionary<string, object>>') { return undefined; }
        }
        const holderName = declaration.name.text;
        const targets: string[] = [];
        const consumed: any[] = [];
        for (let k = 0; k < elements.length; k++) {
            const stmt = statements[index + 1 + k];
            if (stmt?.kind !== SyntaxKind.ExpressionStatement) { return undefined; }
            const expr = stmt.expression;
            if ((expr?.kind !== SyntaxKind.BinaryExpression) || (expr.operatorToken?.kind !== SyntaxKind.EqualsToken) || !isIdentifier(expr.left)) { return undefined; }
            const rhs = expr.right;
            const rhsCallee = (rhs?.kind === SyntaxKind.CallExpression) ? rhs.expression : undefined;
            if ((rhsCallee?.kind !== SyntaxKind.PropertyAccessExpression) || (rhsCallee.expression?.kind !== SyntaxKind.ThisKeyword) || (rhsCallee.name?.text !== 'safeList') || (rhs.arguments?.length !== 3)) { return undefined; }
            const [ recv, idxArg, defArg ] = rhs.arguments;
            if (!isIdentifier(recv) || (recv.text !== holderName) || !isNumericLiteral(idxArg) || (Number(idxArg.text) !== k) || !isArrayLiteralExpression(defArg) || (defArg.elements.length !== 0)) { return undefined; }
            targets.push(this.printNode(expr.left, 0).trim());
            consumed.push(stmt);
        }
        const fn = this.csharpEnclosingFunction(statements[index]);
        if ((fn === undefined) || (this.csharpPromiseAllMentions(fn, declaration) !== elements.length)) { return undefined; }
        for (const stmt of consumed) { this.csharpPromiseAllSkippedStatements.add(stmt); }
        return targets;
    }
    // ---- H131-C05: native C# JsonHelper.Deserialize lowering ----
    csharpJsonStringIdentType(arg): string | undefined {
        if (!isIdentifier(arg)) { return undefined; }
        const arithmetic = this.csharpArithmeticOperandType(arg);
        if (arithmetic !== undefined) { return arithmetic; }
        const printedParam = this.csharpPrintedParamType(arg);
        if (printedParam !== undefined) { return printedParam; }
        const typedLocal = this.csharpTypedLocalType(arg);
        if (typedLocal !== undefined) { return typedLocal; }
        const binding = this.csharpReceiverBinding(arg);
        return (binding === undefined) ? undefined : this.csharpTupleSlotTypes.get(binding);
    }
    // native C# string-returning expressions (no cast needed when passed to JsonHelper.Deserialize)
    csharpStringMethodReturnsString(expr, printed: string): boolean {
        const call = this.csharpUnparenthesized(expr);
        if (!isCallExpression(call) || !isPropertyAccessExpression(call.expression)) { return false; }
        const method = call.expression.name?.text;
        if ((method === 'trim') || (method === 'trimStart') || (method === 'trimEnd') || (method === 'toLowerCase') || (method === 'toUpperCase')) {
            return (call.arguments?.length ?? 0) === 0;
        }
        if ((method === 'slice') && (call.arguments?.length >= 1) && (call.arguments?.length <= 2)) {
            const recv = this.csharpUnparenthesized(call.expression.expression);
            const recvType = this.csharpJsonStringIdentType(recv);
            return ((recvType === 'string') || (recvType === 'string?')) && !printed.startsWith('slice(') && (printed.indexOf('.Substring(') >= 0);
        }
        return false;
    }
    // enclosing `if (... && typeof x === 'string')` where every conjunct up to the if-condition is `&&`
    csharpEnclosingTypeOfStringIf(typeOfBinary): { ifStmt: any, argName: string } | undefined {
        if ((typeOfBinary?.kind !== SyntaxKind.BinaryExpression) || (typeOfBinary.left?.kind !== SyntaxKind.TypeOfExpression)) { return undefined; }
        const op = typeOfBinary.operatorToken?.kind;
        if ((op !== SyntaxKind.EqualsEqualsEqualsToken) && (op !== SyntaxKind.EqualsEqualsToken)) { return undefined; }
        if (!isStringLiteralLikeNode(typeOfBinary.right) || (typeOfBinary.right.text !== 'string')) { return undefined; }
        const operand = this.csharpUnparenthesized(typeOfBinary.left.expression);
        if (!isIdentifier(operand)) { return undefined; }
        let cur: any = typeOfBinary;
        while (cur?.parent !== undefined) {
            const parent: any = cur.parent;
            if (isParenthesizedExpression(parent)) { cur = parent; continue; }
            if (isBinaryExpression(parent) && (parent.operatorToken.kind === SyntaxKind.AmpersandAmpersandToken)) { cur = parent; continue; }
            if (isIfStatement(parent) && (parent.expression === cur)) { return { ifStmt: parent, argName: operand.text }; }
            return undefined;
        }
        return undefined;
    }
    // true when `if (... && typeof x === 'string')` has a JSON.parse(x) or fixStringifiedJsonMembers+parseJson body
    csharpStringGuardParseBinding(typeOfBinary): boolean {
        const info = this.csharpEnclosingTypeOfStringIf(typeOfBinary);
        if (info === undefined) { return false; }
        return this.csharpStringGuardMatchesJsonParse(info.ifStmt, info.argName) || this.csharpStringGuardMatchesFixAndParse(info.ifStmt, info.argName);
    }
    csharpStringGuardMatchesJsonParse(ifStmt, argName: string): boolean {
        const block = ifStmt?.thenStatement;
        if ((block?.kind !== SyntaxKind.Block) || (block.statements?.length !== 1)) { return false; }
        const stmt = block.statements[0];
        if ((stmt?.kind !== SyntaxKind.ExpressionStatement) || !isBinaryExpression(stmt.expression) || (stmt.expression.operatorToken?.kind !== SyntaxKind.EqualsToken)) { return false; }
        const left = stmt.expression.left;
        const right = this.csharpUnparenthesized(stmt.expression.right);
        if (!isIdentifier(left) || (left.text !== argName) || !isCallExpression(right) || (right.arguments?.length !== 1)) { return false; }
        const callee = right.expression;
        const arg = this.csharpUnparenthesized(right.arguments[0]);
        return isPropertyAccessExpression(callee) && isIdentifier(callee.expression) && (callee.expression.text === 'JSON')
            && (callee.name?.text === 'parse') && isIdentifier(arg) && (arg.text === argName);
    }
    csharpStringGuardMatchesFixAndParse(ifStmt, argName: string): boolean {
        const block = ifStmt?.thenStatement;
        if ((block?.kind !== SyntaxKind.Block) || (block.statements?.length !== 3)) { return false; }
        const [ s0, s1, s2 ] = block.statements;
        if ((s0?.kind !== SyntaxKind.ExpressionStatement) || !isBinaryExpression(s0.expression) || (s0.expression.operatorToken?.kind !== SyntaxKind.EqualsToken)) { return false; }
        const r0 = this.csharpUnparenthesized(s0.expression.right);
        if (!isIdentifier(s0.expression.left) || (s0.expression.left.text !== argName) || !isCallExpression(r0) || (r0.arguments?.length !== 1)
            || !isPropertyAccessExpression(r0.expression) || (r0.expression.expression?.kind !== SyntaxKind.ThisKeyword)
            || (r0.expression.name?.text !== 'fixStringifiedJsonMembers')) { return false; }
        const a0 = this.csharpUnparenthesized(r0.arguments[0]);
        if (!isIdentifier(a0) || (a0.text !== argName)) { return false; }
        if ((s1?.kind !== SyntaxKind.VariableStatement) || (s1.declarationList?.declarations?.length !== 1)) { return false; }
        const decl = s1.declarationList.declarations[0];
        const r1 = this.csharpUnparenthesized(decl?.initializer);
        if (!isIdentifier(decl?.name) || !isCallExpression(r1) || (r1.arguments?.length !== 1)
            || !isPropertyAccessExpression(r1.expression) || (r1.expression.expression?.kind !== SyntaxKind.ThisKeyword)
            || (r1.expression.name?.text !== 'parseJson')) { return false; }
        const a1 = this.csharpUnparenthesized(r1.arguments[0]);
        if (!isIdentifier(a1) || (a1.text !== argName)) { return false; }
        if ((s2?.kind !== SyntaxKind.ExpressionStatement) || !isBinaryExpression(s2.expression) || (s2.expression.operatorToken?.kind !== SyntaxKind.EqualsToken)) { return false; }
        return isIdentifier(s2.expression.left) && (s2.expression.left.text === argName) && isIdentifier(s2.expression.right) && (s2.expression.right.text === decl.name.text);
    }
    csharpFindTypeOfStringGuard(expr, argName: string): any {
        const u = this.csharpUnparenthesized(expr);
        if (!isBinaryExpression(u)) { return undefined; }
        if (u.operatorToken.kind === SyntaxKind.AmpersandAmpersandToken) {
            return this.csharpFindTypeOfStringGuard(u.right, argName) ?? this.csharpFindTypeOfStringGuard(u.left, argName);
        }
        if ((u.left?.kind === SyntaxKind.TypeOfExpression)
            && ((u.operatorToken.kind === SyntaxKind.EqualsEqualsEqualsToken) || (u.operatorToken.kind === SyntaxKind.EqualsEqualsToken))
            && isStringLiteralLikeNode(u.right) && (u.right.text === 'string')) {
            const op = this.csharpUnparenthesized(u.left.expression);
            if (isIdentifier(op) && (op.text === argName)) { return u; }
        }
        return undefined;
    }
    csharpStringGuardJsonParseBinding(call): string | undefined {
        const assign = call?.parent;
        if (!isBinaryExpression(assign) || (assign.operatorToken.kind !== SyntaxKind.EqualsToken) || (assign.right !== call) || !isIdentifier(assign.left)) { return undefined; }
        const stmt = assign.parent;
        const block = stmt?.parent;
        const ifStmt = block?.parent;
        if (!isIfStatement(ifStmt) || (ifStmt.thenStatement !== block) || !this.csharpStringGuardMatchesJsonParse(ifStmt, assign.left.text)) { return undefined; }
        const guard = this.csharpFindTypeOfStringGuard(ifStmt.expression, assign.left.text);
        return (guard === undefined) ? undefined : `hxStr${guard.pos}`;
    }
    csharpStringGuardFixIdentName(node): string | undefined {
        if (!isIdentifier(node)) { return undefined; }
        const parent: any = node.parent;
        let s0: any = undefined;
        if (isBinaryExpression(parent) && (parent.operatorToken.kind === SyntaxKind.EqualsToken) && (parent.left === node)) {
            s0 = parent.parent;
        } else if (isCallExpression(parent) && (parent.arguments?.length === 1) && (parent.arguments[0] === node) && isBinaryExpression(parent.parent)) {
            s0 = parent.parent.parent;
        }
        const block = s0?.parent;
        const ifStmt = block?.parent;
        if ((s0?.kind !== SyntaxKind.ExpressionStatement) || (block?.kind !== SyntaxKind.Block) || (block.statements[0] !== s0)
            || !isIfStatement(ifStmt) || (ifStmt.thenStatement !== block) || !this.csharpStringGuardMatchesFixAndParse(ifStmt, node.text)) { return undefined; }
        const guard = this.csharpFindTypeOfStringGuard(ifStmt.expression, node.text);
        return (guard === undefined) ? undefined : `hxStr${guard.pos}`;
    }
    csharpNativeParseJsonCall(node): string | undefined {
        const callee = node?.expression;
        if ((callee?.kind !== SyntaxKind.PropertyAccessExpression) || (callee.expression?.kind !== SyntaxKind.ThisKeyword)
            || (callee.name?.text !== 'parseJson') || (node.arguments?.length !== 1)) { return undefined; }
        const arg = this.csharpUnparenthesized(node.arguments[0]);
        if (isIdentifier(arg)) {
            const decl = node.parent;
            const s1 = decl?.parent?.parent;
            const block = s1?.parent;
            const ifStmt = block?.parent;
            if ((s1?.kind === SyntaxKind.VariableStatement) && (block?.kind === SyntaxKind.Block) && (block.statements[1] === s1)
                && isIfStatement(ifStmt) && (ifStmt.thenStatement === block) && this.csharpStringGuardMatchesFixAndParse(ifStmt, arg.text)) {
                const guard = this.csharpFindTypeOfStringGuard(ifStmt.expression, arg.text);
                if (guard !== undefined) { return `JsonHelper.Deserialize(hxStr${guard.pos})`; }
            }
            const declared = this.csharpJsonStringIdentType(arg);
            if ((declared === 'string') || (declared === 'string?')) { return `JsonHelper.Deserialize(${this.printNode(arg, 0).trim()})`; }
        }
        const printedArg = this.printNode(arg, 0).trim();
        if (this.csharpStringMethodReturnsString(arg, printedArg)) {
            return `JsonHelper.Deserialize(${printedArg})`;
        }
        if (this.csharpCallReturnsString(node.arguments[0]) && this.csharpCalleeResolves(node)) {
            return `JsonHelper.Deserialize((string)${this.printNode(node.arguments[0], 0).trim()})`;
        }
        return undefined;
    }
    // ---- H141-C02: ArrayCache/OrderBook-side `.Count` and multi-conjunct `Array.isArray` length guards ----
    csharpH141C02NewClassName(ident): string | undefined {
        const decl: any = this.csharpReceiverBinding(ident);
        if (decl?.kind !== SyntaxKind.VariableDeclaration || decl.initializer === undefined) { return undefined; }
        const init: any = this.csharpUnparenthesized(decl.initializer);
        if (init?.kind !== SyntaxKind.NewExpression || !isIdentifier(init.expression)) { return undefined; }
        const scope: any = this.csharpEnclosingFunction(decl);
        if (scope === undefined || !this.h30c05WritesAll(scope, decl, () => false)) { return undefined; }
        return init.expression.text;
    }
    csharpH141C02CacheOrSideLength(expression): string | undefined {
        const target: any = this.csharpUnparenthesized(expression);
        if (isIdentifier(target)) {
            const cls = this.csharpH141C02NewClassName(target);
            if (cls !== undefined && CSHARP_H141C02_CACHE_CLASSES.indexOf(cls) >= 0) {
                return `${this.printNode(target, 0).trim()}.Count`;
            }
            return undefined;
        }
        if (isElementAccessExpression(target) && isIdentifier(target.expression) && isStringLiteralLikeNode(target.argumentExpression)) {
            const side = target.argumentExpression.text;
            if (side !== 'bids' && side !== 'asks') { return undefined; }
            const cls = this.csharpH141C02NewClassName(target.expression);
            if (cls !== undefined && CSHARP_H141C02_ORDERBOOK_CLASSES.indexOf(cls) >= 0) {
                return `${this.printNode(target.expression, 0).trim()}.${side}.Count`;
            }
        }
        return undefined;
    }
    csharpH141C02ConjGuardIf(call): any {
        let node: any = call;
        let sawAnd = false;
        while (node.parent !== undefined) {
            const parent: any = node.parent;
            if (isParenthesizedExpression(parent)) { node = parent; continue; }
            if (isBinaryExpression(parent) && parent.operatorToken.kind === SyntaxKind.AmpersandAmpersandToken) {
                sawAnd = true;
                node = parent;
                continue;
            }
            if (sawAnd && isIfStatement(parent) && parent.expression === node) { return parent; }
            return undefined;
        }
        return undefined;
    }
    csharpH141C02ConjArrayGuardName(call): string | undefined {
        if (!isCallExpression(call) || call.expression?.getText() !== 'Array.isArray' || call.arguments.length !== 1) { return undefined; }
        const ifStmt = this.csharpH141C02ConjGuardIf(call);
        if (ifStmt === undefined) { return undefined; }
        const arg: any = this.csharpUnparenthesized(call.arguments[0]);
        if (!isIdentifier(arg)) { return undefined; }
        const decl: any = this.csharpReceiverBinding(arg);
        if (decl === undefined || (decl.kind !== SyntaxKind.VariableDeclaration && !isParameterDeclaration(decl))) { return undefined; }
        let written = false;
        let reads = 0;
        this.csharpWalkIdentifiers(ifStmt.thenStatement, (id: any) => {
            if (written || !this.csharpIsSameDeclaration(id, decl)) { return; }
            if (this.csharpIsWriteTarget(id)) { written = true; return; }
            const p: any = id.parent;
            if (p !== undefined && isPropertyAccessExpression(p) && p.expression === id && p.name?.text === 'length' && this.csharpTypedLengthExpression(id) === undefined) {
                reads++;
            }
        });
        return (!written && reads > 0) ? `hxLen${call.pos}` : undefined;
    }
    csharpH141C02ConjArrayGuardLength(expression): string | undefined {
        const x: any = this.csharpUnparenthesized(expression);
        if (!isIdentifier(x)) { return undefined; }
        let node: any = x;
        while (node.parent !== undefined && !isFunctionLike(node.parent)) {
            const parent: any = node.parent;
            if (isIfStatement(parent) && parent.thenStatement === node) {
                const found = this.csharpH141C02FindConjArrayCall(parent.expression, x);
                if (found !== undefined) {
                    const name = this.csharpH141C02ConjArrayGuardName(found);
                    if (name !== undefined) { return `${name}.Count`; }
                }
            }
            node = parent;
        }
        return undefined;
    }
    csharpH141C02FindConjArrayCall(expr, targetIdent): any {
        const cur: any = this.csharpUnparenthesized(expr);
        if (cur === undefined) { return undefined; }
        if (isBinaryExpression(cur) && cur.operatorToken.kind === SyntaxKind.AmpersandAmpersandToken) {
            return this.csharpH141C02FindConjArrayCall(cur.left, targetIdent) ?? this.csharpH141C02FindConjArrayCall(cur.right, targetIdent);
        }
        if (isCallExpression(cur) && cur.expression?.getText() === 'Array.isArray' && cur.arguments.length === 1) {
            const arg: any = this.csharpUnparenthesized(cur.arguments[0]);
            if (isIdentifier(arg) && this.csharpIsSameDeclaration(arg, this.csharpReceiverBinding(targetIdent))) { return cur; }
        }
        return undefined;
    }
    // ---- H143-C04: native toArray lowering for exchange-receiver dicts, this.markets, and concrete List<object> ----
    // Lower `exchange.toArray(d)` on a declared dict, `this.toArray(this.markets)`, and `this.toArray(xs)` on a declared non-cache List<object>.
    csharpH143C04ToArray(node): string | undefined {
        const callee = node?.expression;
        if ((callee?.kind !== SyntaxKind.PropertyAccessExpression) || (callee.name?.text !== 'toArray') || (node.arguments?.length !== 1)) {
            return undefined;
        }
        const arg = this.csharpUnparenthesized(node.arguments[0]);
        if ((callee.expression?.kind === SyntaxKind.ThisKeyword) && isPropertyAccessExpression(arg)
                && (arg.expression?.kind === SyntaxKind.ThisKeyword) && (arg.name?.text === 'markets')) {
            return '(this.markets == null ? null : new List<object>(this.markets.Values))';
        }
        if (!isIdentifier(arg)) { return undefined; }
        const name = this.printNode(arg, 0).trim();
        if (!/^\w+$/.test(name)) { return undefined; }
        if (isIdentifier(callee.expression) && (callee.expression.text === 'exchange')) {
            const dictType = this.csharpDeclaredLocalDictType(arg);
            if ((dictType === 'Dictionary<string, object>') || (dictType === 'IDictionary<string, object>')) {
                return `(${name} == null ? null : new List<object>(${name}.Values))`;
            }
        }
        if (callee.expression?.kind === SyntaxKind.ThisKeyword) {
            const listType = this.csharpExpressionTypeOf(arg);
            if (listType === 'List<object>') {
                return name;
            }
        }
        return undefined;
    }
}
// the hand-written declaration of a per-key ws cache member (Exchange.Options.cs), and the classes that derive from ArrayCache
const CSHARP_CACHE_MAP_DECLARATION = 'IDictionary<string, ccxt.pro.ArrayCache>';
const CSHARP_ARRAY_CACHE_FAMILY = [ 'ArrayCache', 'ArrayCacheBySymbolById', 'ArrayCacheBySymbolBySide', 'ArrayCacheByOutcomeById' ];
const CSHARP_H141C02_CACHE_CLASSES = [ 'ArrayCache', 'ArrayCacheByTimestamp', 'ArrayCacheBySymbolById', 'ArrayCacheBySymbolBySide', 'ArrayCacheByOutcomeById' ];
const CSHARP_H141C02_ORDERBOOK_CLASSES = [ 'OrderBook', 'IndexedOrderBook', 'CountedOrderBook' ];
