import { rm, mkdir, writeFile } from 'node:fs/promises';

await rm( './build', { recursive: true, force: true } );

await mkdir( './build' );

const contents = {
    'naz.core.js': `export * from '../src/Naz.Core.js';`,
    'naz.module.js': `export * from '../src/Naz.js';`,
    'naz.nodes.js': `export * from '../src/Naz.Nodes.js';`,
    'naz.tsl.js': `export * from '../src/Naz.TSL.js';`,
    'naz.webgpu.js': `export * from '../src/Naz.WebGPU.js';`,
}

await Promise.all( Object.entries( contents ).map( ( [ filename, content ] ) => 
    writeFile( `./build/${ filename }`, '// dev build\n' + content + '\n' )
) );
