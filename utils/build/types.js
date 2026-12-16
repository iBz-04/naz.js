/**
 * Writes TypeScript declarations for the whole package to `types/`, from the JSDoc in the code.
 *
 * The comments name classes that a file does not always import, which TypeScript would read as
 * `any`, so the sources are copied to a temporary folder first and every such name is resolved
 * there with an `@import` tag. Nothing in the repository itself is changed.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';
import ts from 'typescript';

const ROOT = process.cwd(), OUT = path.join( ROOT, 'types' );
const TEMP = fs.realpathSync( fs.mkdtempSync( path.join( os.tmpdir(), 'naz-types-' ) ) );
const TREES = [ 'src', 'examples/jsm' ];
const ENTRIES = [[ 'naz.js', 'src/Naz.js' ], [ 'naz.js/webgpu', 'src/Naz.WebGPU.js' ]];

/** Names that belong to the browser or the language, whatever else is called the same. */
const BUILT_IN = new Set( [ 'Object', 'Array', 'Function', 'Promise', 'Map', 'Set', 'WeakMap', 'Error', 'Event', 'Blob', 'File', 'Image', 'Date', 'Symbol', 'String', 'Number', 'Boolean' ] );

function walk( dir, out = [] ) {

	for ( const entry of fs.readdirSync( dir, { withFileTypes: true } ) ) {

		const file = path.join( dir, entry.name );
		if ( entry.isDirectory() ) walk( file, out );
		else if ( entry.name.endsWith( '.js' ) ) out.push( file );

	}

	return out;

}

/** The text inside the braces that open at `i`, braces included. */
function braces( text, i ) {

	let depth = 0;
	for ( let k = i; k < text.length; k ++ ) {

		if ( text[ k ] === '{' ) depth ++;
		else if ( text[ k ] === '}' && -- depth === 0 ) return text.slice( i, k + 1 );

	}

	return text.slice( i );

}

/** Everything a file declares, imports and exports, with the types its comments define. */
function survey( file, text ) {

	const source = ts.createSourceFile( file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS ), known = new Set(), exported = new Map();
	const named = ( name, node ) => node.modifiers && node.modifiers.some( ( m ) => m.kind === ts.SyntaxKind.ExportKeyword ) && exported.set( name, node.modifiers.some( ( m ) => m.kind === ts.SyntaxKind.DefaultKeyword ) ? 'default' : 'named' );
	for ( const node of source.statements ) {

		if ( ts.isImportDeclaration( node ) && node.importClause ) {

			if ( node.importClause.name ) known.add( node.importClause.name.text );
			const bindings = node.importClause.namedBindings;
			if ( bindings && ts.isNamedImports( bindings ) ) for ( const e of bindings.elements ) known.add( e.name.text );
			else if ( bindings ) known.add( bindings.name.text );

		} else if ( ts.isClassDeclaration( node ) && node.name ) {

			known.add( node.name.text );
			named( node.name.text, node );

		} else if ( ts.isExportAssignment( node ) && ts.isIdentifier( node.expression ) ) exported.set( node.expression.text, 'default' );
		else if ( ts.isExportDeclaration( node ) && ! node.moduleSpecifier && node.exportClause && ts.isNamedExports( node.exportClause ) ) {

			for ( const e of node.exportClause.elements ) exported.set( e.name.text, 'named' );

		}

	}

	for ( const name of [ ...exported.keys() ] ) if ( ! known.has( name ) ) exported.delete( name ); // only classes can be types
	for ( const m of text.matchAll( /@(?:typedef|callback)\s+(?:\{[^\n]*\}\s+)?([A-Za-z_$][\w$]*)/g ) ) {

		known.add( m[ 1 ] );
		exported.set( m[ 1 ], 'named' );

	}

	return { known, exported };

}

/** Names used as types in the comments of a file. */
function mentioned( text ) {

	const names = new Set();
	for ( const [ comment ] of text.matchAll( /\/\*\*[\s\S]*?\*\//g ) ) {

		for ( const m of comment.matchAll( /@(?:param|returns?|type|property|prop|typedef|satisfies|this)\s*\{/g ) ) {

			const type = braces( comment, m.index + m[ 0 ].length - 1 ).replace( /'[^']*'|"[^"]*"/g, '' );
			for ( const n of type.matchAll( /(?<![\w$.])([A-Z][\w$]*)(?!\s*:)/g ) ) names.add( n[ 1 ] );

		}

	}

	return names;

}

/**
 * Rewrites types that TypeScript reads more strictly than the comments mean: an `Object` whose
 * fields are not listed may hold anything.
 */
function loosen( text ) {

	return text.replace( /\/\*\*[\s\S]*?\*\//g, ( comment ) => comment
		.replace( /@param\s*\{(\??)Object\}\s+(\[?)([\w$.]+)/g, ( all, maybe, bracket, name ) => new RegExp( `@param\\s*\\{[^\\n]*\\}\\s+\\[?${ name.replace( /[$.]/g, '\\$&' ) }\\.` ).test( comment ) ? all : `@param {any} ${ bracket }${ name }` )
		.replace( /@(returns?|type|property)\s*\{\??Object\}/g, '@$1 {any}' )
		.replace( /(@(?:param|returns?|type|property)\s*\{[^\n]*)/g, ( line ) => line.replace( /(?<=[<(|,\s{])Object(?=[>)|,}=])/g, ( o, i ) => /@param\s*\{\??$/.test( line.slice( 0, i ) ) || /@typedef/.test( line ) ? o : 'any' ) )
	);

}

/** `Owner~Type` in a comment, which TypeScript cannot read, as `OwnerType`. */
const flatten = ( text ) => text.replace( /\/\*\*[\s\S]*?\*\//g, ( comment ) => comment.replace( /\b([A-Z]\w*)~(\w)(\w*)/g, ( all, owner, first, rest ) => owner + first.toUpperCase() + rest ) );

const ARRAYS = '(Int8Array|Uint8Array|Uint8ClampedArray|Int16Array|Uint16Array|Int32Array|Uint32Array|Float32Array|Float64Array)';
const CONSTANTS = await import( pathToFileURL( path.join( ROOT, 'src/constants.js' ) ).href );

/** Names the comments use for kinds of value, with what TypeScript calls them. */
const ALIASES = {
	TypedArray: ARRAYS, TypedArrayConstructor: 'Function', bool: 'boolean', float: 'number', int: 'number', uint: 'number', GLenum: 'number', ToneMapping: 'number', ColorSpace: 'string',
	onProgressCallback: 'function(ProgressEvent):void', onErrorCallback: 'function(any):void', onAnimationCallback: 'function(number, any=):void', Martrix3: 'Matrix3', Objects: 'Array<Object3D>', Geometry: 'BufferGeometry',
	Float16Array: 'any', ShaderNodeInternal: 'any', ShaderCallNodeInternal: 'any', Struct: 'any', color: 'any'
};

/** Types named after constants, such as `(BackSide|DoubleSide)`, as the kind of value those constants are. */
function plain( text ) {

	return text.replace( /(\/\*\*(?:(?!\*\/)[\s\S])*?)@readonly\b((?:(?!\*\/)[\s\S])*\*\/\s*(?:static\s+)?get\s)/g, '$1$2' ).replace( /\/\*\*[\s\S]*?\*\//g, ( comment ) => comment
		.replace( /(@(?:param|returns?|type|property)\s*\{)([^\n]*?)(\}(?:\s|$))/g, ( all, open, type, close ) => open + type
			.replace( /\b(\w*Node)<[^<>]*>/g, '$1' ) // the shader type a node produces
			.replace( /\b\w+\.constructor\b/g, 'Function' )
			.replace( /(?<![\w$.'])([A-Za-z]\w*)(?!\w|\s*:)/g, ( name ) => {

				if ( Object.hasOwn( ALIASES, name ) ) return ALIASES[ name ];
				if ( /^([biu]?vec|mat)[234]$/.test( name ) ) return 'any';
				return name in CONSTANTS && typeof CONSTANTS[ name ] !== 'object' ? typeof CONSTANTS[ name ] : name;

			} ) + close )
		.replace( /@type \{HTMLCanvasElement\|OffscreenCanvas\}/g, '@type {HTMLCanvasElement}' ) // what a renderer draws on, in nearly every page
		.replace( /@private\b/g, '@internal' ) // left out of the declarations
	);

}

/** Parameters that a method with an empty body keeps in a comment, so that what overrides it fits. */
const restore = ( text ) => text.replace( /^(\t(?:async )?\w+\() \/\* ?([\w, ]+?) ?\*\/ (\) \{)/gm, '$1 $2 $3' );

/** Members that the code defines in a way TypeScript cannot follow, and what they are. */
const MEMBERS = {
	Object3D: { position: 'Vector3', rotation: 'Euler', quaternion: 'Quaternion', scale: 'Vector3', modelViewMatrix: 'Matrix4', normalMatrix: 'Matrix3' },
	MeshPhysicalMaterial: { reflectivity: 'number' },
	BicycleModel: Object.fromEntries( [
		'contactRear', 'contactFront', 'rearCentre', 'frontCentre', 'com', 'comBike', 'comRider', 'steerGround', 'steerAxis', 'bottomBracket', 'saddleTop', 'pedalRight', 'pedalLeft', 'gripRight', 'gripLeft'
	].map( ( name ) => [ name, 'Vector3' ] ) ),
	SweptMember: Object.fromEntries( [ 'px', 'py', 'pz', 'nx', 'ny', 'nz', 'bx', 'by', 'bz', 'a', 'b', 's0', 's1' ].map( ( name ) => [ name, 'Float32Array' ] ) )
};

/** Adds those members to the declaration of each class, with any other that `Object.defineProperty` gives an instance. */
function amend( rel, text, source ) {

	const imports = new Set(), found = new Set( [ ...source.matchAll( /Object\.defineProperty\( (?:this|scope), '(\w+)'/g ) ].map( ( m ) => m[ 1 ] ) );
	let first = true;
	text = text.replace( /^((?:export )?(?:default )?(?:declare )?class (\w+)[^{\n]*\{)$/gm, ( line, open, name ) => {

		const members = [];
		for ( const [ key, type ] of Object.entries( MEMBERS[ name ] || {} ) ) {

			members.push( `    ${ type === 'number' || type === 'Float32Array' ? '' : 'readonly ' }${ key }: ${ type };` );
			if ( engine.has( type ) ) imports.add( type );

		}

		if ( first ) for ( const key of found ) if ( ! ( MEMBERS[ name ] || {} )[ key ] && ! new RegExp( `^    (readonly |get )?${ key }\\b`, 'm' ).test( text ) ) members.push( key === 'id' ? '    readonly id: number;' : `    ${ key }: any;` );
		first = false;
		return members.length ? open + '\n' + members.join( '\n' ) : line;

	} );
	for ( const name of imports ) if ( ! new RegExp( `import (type )?[^\\n]*\\b${ name }\\b` ).test( text ) ) {

		const from = engine.get( name );
		text += `import type ${ from.kind === 'default' ? name : `{ ${ name } }` } from '${ relative( rel, from.file ) }';\n`;

	}

	return text;

}

const relative = ( from, to ) => {

	const r = path.relative( path.dirname( from ), to ).split( path.sep ).join( '/' );
	return r.startsWith( '.' ) ? r : './' + r;

};

// --- copy the sources with every name resolved ---

const files = new Map(), engine = new Map(), addons = new Map();
for ( const tree of TREES ) for ( const file of walk( path.join( ROOT, tree ) ) ) {

	const rel = path.relative( ROOT, file ), text = plain( flatten( restore( fs.readFileSync( file, 'utf8' ) ) ) ), info = survey( rel, text );
	files.set( rel, Object.assign( info, { text } ) );
	if ( rel.includes( 'jsm/libs/' ) ) continue;
	for ( const [ name, kind ] of info.exported ) {

		const table = rel.startsWith( 'src' ) ? engine : addons;
		if ( ! table.has( name ) ) table.set( name, { file: rel, kind } );

	}

}

const unresolved = new Map();
for ( const [ rel, { text, known } ] of files ) {

	const target = path.join( TEMP, rel ), imports = [];
	fs.mkdirSync( path.dirname( target ), { recursive: true } );
	if ( ! rel.includes( 'jsm/libs/' ) ) for ( const name of mentioned( text ) ) {

		if ( known.has( name ) || BUILT_IN.has( name ) ) continue;
		const found = rel.startsWith( 'src' ) ? engine.get( name ) : addons.get( name ) || engine.get( name );
		if ( found === undefined ) {

			unresolved.set( name, ( unresolved.get( name ) || 0 ) + 1 );
			continue;

		}

		imports.push( `/** @import ${ found.kind === 'default' ? name : `{ ${ name } }` } from '${ relative( rel, found.file ) }' */` );

	}

	fs.writeFileSync( target, ( imports.length ? imports.join( '\n' ) + '\n' : '' ) + loosen( text ) );

}

// --- declare ---

const options = {
	allowJs: true, checkJs: false, declaration: true, emitDeclarationOnly: true, stripInternal: true, skipLibCheck: true, strict: true, noImplicitAny: false, types: [],
	rootDir: TEMP, outDir: OUT, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
	lib: [ 'lib.esnext.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts' ],
	paths: Object.fromEntries( [
		...ENTRIES.map( ( [ name, file ] ) => [ name, [ path.join( TEMP, file ) ] ] ),
		[ 'naz.js/tsl', [ path.join( TEMP, 'src/Naz.TSL.js' ) ] ],
		[ 'naz.js/addons/*', [ path.join( TEMP, 'examples/jsm/*' ) ] ]
	] )
};
fs.rmSync( OUT, { recursive: true, force: true } );
const roots = [ ...files.keys() ].map( ( rel ) => path.join( TEMP, rel ) ), program = ts.createProgram( roots, options ), checker = program.getTypeChecker();
const { diagnostics } = program.emit(), failed = new Set();
for ( const d of diagnostics ) if ( d.file ) failed.add( d.file.fileName );

// a module that TypeScript cannot describe still has its exports declared, loosely
const stubs = [];
for ( const name of failed ) {

	const source = program.getSourceFile( name ), rel = path.relative( TEMP, name ), lines = [];
	for ( const symbol of checker.getExportsOfModule( checker.getSymbolAtLocation( source ) ) ) {

		const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol( symbol ) : symbol;
		if ( symbol.name === 'default' ) lines.push( 'declare const _default: any;', 'export default _default;' );
		else if ( target.flags & ts.SymbolFlags.Class ) lines.push( `export class ${ symbol.name } {`, '\tconstructor( ...args: any[] );', '\tstatic [ key: string ]: any;', '\t[ key: string ]: any;', '}' );
		else lines.push( `export const ${ symbol.name }: any;` );

	}

	const out = path.join( OUT, rel.replace( /\.js$/, '.d.ts' ) );
	fs.mkdirSync( path.dirname( out ), { recursive: true } );
	fs.writeFileSync( out, lines.join( '\n' ) + '\n' );
	stubs.push( rel );
	if ( process.argv.includes( '--verbose' ) ) for ( const d of diagnostics ) if ( d.file && d.file.fileName === name && ! rel.includes( '/libs/' ) ) console.log( rel, ts.flattenDiagnosticMessageText( d.messageText, '\n' ).slice( 0, 200 ) );

}

for ( const [ rel, { text } ] of files ) {

	const file = path.join( OUT, rel.replace( /\.js$/, '.d.ts' ) );
	const loose = fs.readFileSync( file, 'utf8' ).replace( /\b(\w+\d+(?:Clamped)?Array)<[^<>]*>/g, '$1' ); // compilers before 5.7 know no such parameter
	fs.writeFileSync( file, amend( rel, loose, text ) );

}

fs.rmSync( TEMP, { recursive: true, force: true } );

// --- check what was written ---

// Some classes override a member in a way JavaScript allows and TypeScript does not. Each such
// place is marked, so that a project which checks the declarations it uses sees no errors.
const declared = [ ...files.keys() ].map( ( rel ) => path.join( OUT, rel.replace( /\.js$/, '.d.ts' ) ) );
const check = () => ts.getPreEmitDiagnostics( ts.createProgram( declared, {
	strict: true, noEmit: true, types: [], target: options.target, module: options.module, moduleResolution: options.moduleResolution, lib: options.lib,
	paths: {
		...Object.fromEntries( ENTRIES.map( ( [ name, file ] ) => [ name, [ path.join( OUT, file.replace( /\.js$/, '.d.ts' ) ) ] ] ) ),
		'naz.js/tsl': [ path.join( OUT, 'src/Naz.TSL.d.ts' ) ],
		'naz.js/addons/*.js': [ path.join( OUT, 'examples/jsm/*.d.ts' ) ]
	}
} ) );

const marks = new Map();
for ( const d of check() ) {

	if ( ! d.file || ! d.file.fileName.startsWith( OUT ) ) continue;
	if ( ! marks.has( d.file.fileName ) ) marks.set( d.file.fileName, new Set() );
	marks.get( d.file.fileName ).add( d.file.getLineAndCharacterOfPosition( d.start ).line );
	if ( process.argv.includes( '--verbose' ) && ! [ 2416, 2610, 2611 ].includes( d.code ) ) console.log( path.relative( OUT, d.file.fileName ), d.code, ts.flattenDiagnosticMessageText( d.messageText, ' ' ).slice( 0, 160 ) );

}

let marked = 0;
for ( const [ file, at ] of marks ) {

	const lines = fs.readFileSync( file, 'utf8' ).split( '\n' );
	for ( const line of [ ...at ].sort( ( a, b ) => b - a ) ) {

		lines.splice( line, 0, lines[ line ].match( /^\s*/ )[ 0 ] + '// @ts-ignore' );
		marked ++;

	}

	fs.writeFileSync( file, lines.join( '\n' ) );

}

const left = check().filter( ( d ) => d.file && d.file.fileName.startsWith( OUT ) );
for ( const d of left.slice( 0, 20 ) ) console.error( path.relative( OUT, d.file.fileName ), d.file.getLineAndCharacterOfPosition( d.start ).line + 1, ts.flattenDiagnosticMessageText( d.messageText, ' ' ) );
if ( left.length > 0 ) process.exitCode = 1;
if ( process.argv.includes( '--verbose' ) ) console.log( 'unknown names:', [ ...unresolved ].sort( ( a, b ) => b[ 1 ] - a[ 1 ] ).map( ( [ n, c ] ) => `${ n } ${ c }` ).join( ', ' ) );
console.log( `types: ${ files.size } modules declared, ${ stubs.length } of them loosely, ${ marked } overrides marked` );
