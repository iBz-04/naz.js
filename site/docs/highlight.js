// Colours the code samples on the documentation pages, for JavaScript and for HTML.

const JS = new RegExp( [
	/(\/\/[^\n]*|\/\*[\s\S]*?\*\/)/.source, // 1 comment
	/(`(?:\\[\s\S]|[^`\\])*`|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*")/.source, // 2 string
	/\b(\d+(?:\.\d+)?(?:e[-+]?\d+)?)\b/.source, // 3 number
	/\b(import|from|export|const|let|var|new|return|if|else|for|of|in|while|function|class|extends|this|true|false|null|undefined|await|async)\b/.source, // 4 keyword
	/\b([A-Z][A-Za-z0-9_]*)\b/.source, // 5 class or constant
	/([A-Za-z_$][\w$]*)(?=\s*\()/.source // 6 call
].join( '|' ), 'g' );

const HTML = new RegExp( [
	/(<!--[\s\S]*?-->)/.source, // 1 comment
	/("(?:\\.|[^"\\])*")/.source, // 2 string
	/(<\/?[A-Za-z][\w-]*|\/?>)/.source, // 3 tag
	/([A-Za-z-]+)(?==)/.source // 4 attribute
].join( '|' ), 'g' );

const escape = ( s ) => s.replace( /&/g, '&amp;' ).replace( /</g, '&lt;' ).replace( />/g, '&gt;' );

function highlight( source, rules, classes ) {

	let out = '', last = 0;
	for ( const m of source.matchAll( rules ) ) {

		out += escape( source.slice( last, m.index ) );
		const group = m.findIndex( ( g, i ) => i > 0 && g !== undefined );
		out += `<span class="${ classes[ group ] }">${ escape( m[ 0 ] ) }</span>`;
		last = m.index + m[ 0 ].length;

	}

	return out + escape( source.slice( last ) );

}

for ( const code of document.querySelectorAll( 'article pre code' ) ) {

	const source = code.textContent;
	code.innerHTML = source.trimStart().startsWith( '<' )
		? highlight( source, HTML, [ '', 'tok-comment', 'tok-string', 'tok-tag', 'tok-attr' ] )
		: highlight( source, JS, [ '', 'tok-comment', 'tok-string', 'tok-number', 'tok-keyword', 'tok-class', 'tok-call' ] );

}
