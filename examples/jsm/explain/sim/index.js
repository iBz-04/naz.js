/**
 * naz.js/explain/sim — simulations behind explanation figures.
 *
 * GPU: FluidGrid (incompressible 2D flow), FlowMarkers (streak lines).
 * CPU flow: AirfoilFlow (viscous flow round a wing on a wing-fitted grid).
 * Flow made visible: fluidArrows, fluidProfile, gridField, Streaks, grass and leaves in the wind.
 * CPU: ParticleGas (hard spheres), NBody (orbits), SPH (self-gravitating fluid),
 * Chain and ModalString (vibration), Diffusion1D, BoundaryLayer.
 * Structures: FrameSolver (plane frames), WheelFrame (spoked wheels), elastica (a buckled rod).
 * Vehicles: Ride (a bicycle speeding up and braking), Lateral (leaning and steering), tyres.
 * Electricity: Circuit (transient circuits), Charges and Currents (electric and magnetic fields), field lines.
 * Audio: AudioEngine.
 *
 * @module explain/sim
 */

export { ComputePass, PingPong, GLSL_COMMON, createTarget, floatTargetType, readTarget } from './GPUCompute.js';
export { FluidGrid } from './FluidGrid.js';
export { FlowMarkers } from './FlowMarkers.js';
export { AirfoilFlow } from './AirfoilFlow.js';
export { ROCKET, OCEAN, glslColormap, glslPressureMap, colormap, colormapBytes, colorBar } from './colormaps.js';
export { fluidArrows, fluidProfile } from './fluidOverlays.js';
export { gridField } from './gridField.js';
export { wingView } from './wingView.js';
export { Streaks } from './Streaks.js';
export { WIND_GLSL, WIND_TURN, windAt, createGrass, createLeaves, drawWind, drawLeafTrails } from './meadow.js';
export { ParticleGas, sortByDepth } from './ParticleGas.js';
export { createParticlePoints } from './ParticlePoints.js';
export { BarnesHut } from './BarnesHut.js';
export { NBody } from './NBody.js';
export { SPH, sunflower } from './SPH.js';
export { TrailBuffer } from './TrailBuffer.js';
export { Chain, ModalString, lennardJones, lennardJonesPotential } from './springs.js';
export { Diffusion1D, BoundaryLayer, laminarProfile, lawOfTheWall, turbulentProfile, thomas } from './fields1d.js';
export { FrameSolver } from './FrameSolver.js';
export { WheelFrame, WHEEL, lacing, rimSection, polygonMoments, spokeStiffness, balancedTensions, hubTwist } from './WheelFrame.js';
export { CLINCHER, squashedCasing, casingAt, squashAt, tyreSink, tyrePatchArea } from './Tyre.js';
export { elastica } from './elastica.js';
export { Ride, tyreGrip } from './Ride.js';
export { Lateral, bicycleMatrices, standsAlone, steadyBand, recordRide, sampleRide, RIDE_RATE } from './Lateral.js';
export { Circuit } from './Circuit.js';
export { Charges, Currents, traceFieldLine, seedRing, seedLine, MU0, EPSILON0 } from './fields.js';
export { AudioEngine, Voice, Propagation, getAudio } from './audio.js';
