/**
 * naz.js/explain/sim — simulations behind explanation figures.
 *
 * GPU: FluidGrid (incompressible 2D flow), FlowMarkers (streak lines).
 * CPU flow: AirfoilFlow (viscous flow round a wing on a wing-fitted grid).
 * CPU: ParticleGas (hard spheres), NBody (orbits), SPH (self-gravitating fluid),
 * Chain and ModalString (vibration), Diffusion1D, BoundaryLayer.
 * Audio: AudioEngine.
 *
 * @module explain/sim
 */

export { ComputePass, PingPong, GLSL_COMMON, createTarget, floatTargetType, readTarget } from './GPUCompute.js';
export { FluidGrid } from './FluidGrid.js';
export { FlowMarkers } from './FlowMarkers.js';
export { AirfoilFlow } from './AirfoilFlow.js';
export { ROCKET, OCEAN, glslColormap, glslPressureMap, colormap } from './colormaps.js';
export { ParticleGas, sortByDepth } from './ParticleGas.js';
export { createParticlePoints } from './ParticlePoints.js';
export { BarnesHut } from './BarnesHut.js';
export { NBody } from './NBody.js';
export { SPH, sunflower } from './SPH.js';
export { TrailBuffer } from './TrailBuffer.js';
export { Chain, ModalString, lennardJones, lennardJonesPotential } from './springs.js';
export { Diffusion1D, BoundaryLayer, thomas } from './fields1d.js';
export { AudioEngine, Voice, Propagation, getAudio } from './audio.js';
