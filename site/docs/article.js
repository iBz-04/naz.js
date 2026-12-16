/**
 * Lays out an article from its chapter modules. Each module exports `figures`, a list of
 * `{ id, title, text, controls, build }`: the page gets a heading and a contents entry per
 * chapter, and for every figure a title, its text, the figure and one element per control,
 * which are handed to `build( container, ...controls )`.
 *
 * @param {string} folder - Where the chapter modules are, relative to the page.
 * @param {Array<Array<string>>} chapters - [ module name, chapter title ] in reading order.
 * @return {Promise<Object<string, Figure>>} The figures by id, also kept on `window.figures`.
 */
export async function article( folder, chapters ) {

	const host = document.getElementById( 'figures' ), contents = document.getElementById( 'contents' );
	const only = new URLSearchParams( location.search ).get( 'only' ); // ?only=id,id shows just those figures
	const figures = window.figures = {};
	for ( const [ name, title ] of chapters ) {

		let module;
		try {

			module = await import( new URL( `${ folder }${ name }.js`, location.href ).href );

		} catch ( error ) {

			console.error( name, error );
			continue;

		}

		const entries = module.figures.filter( ( entry ) => ! only || only.split( ',' ).includes( entry.id ) );
		if ( entries.length === 0 ) continue;
		const heading = document.createElement( 'h2' );
		heading.id = name;
		heading.textContent = title;
		host.appendChild( heading );
		const item = document.createElement( 'li' ), link = document.createElement( 'a' );
		link.href = `#${ name }`;
		link.textContent = title;
		item.appendChild( link );
		contents.appendChild( item );
		for ( const entry of entries ) {

			const section = document.createElement( 'section' );
			section.innerHTML = `<h3 id="${ entry.id }-title"></h3><p></p><figure class="example"><div id="${ entry.id }"></div></figure>`;
			section.querySelector( 'h3' ).textContent = entry.title;
			section.querySelector( 'p' ).innerHTML = entry.text;
			const figure = section.querySelector( 'figure' );
			const slots = ( entry.controls || [] ).map( ( kind, i ) => {

				const el = document.createElement( 'div' );
				el.id = `${ entry.id }_${ kind === 'segmented' ? 'seg' : 'sl' }${ i }`;
				figure.appendChild( el );
				return el;

			} );
			host.appendChild( section );
			try {

				figures[ entry.id ] = entry.build( section.querySelector( `#${ CSS.escape( entry.id ) }` ), ...slots );

			} catch ( error ) {

				console.error( entry.id, error );

			}

		}

	}

	return figures;

}
