/**
 * naz.js/explain — building blocks for interactive technical explanations.
 *
 * Many figures per page share one WebGL context (Stage); each Figure paints on demand,
 * runs only while visible, and composites 3D renders under a 2D overlay.
 *
 * @module explain
 */

export { Stage, getStage } from './Stage.js';
export { Figure } from './Figure.js';
export { Slider, SegmentedControl, iconButton, setIcon } from './controls.js';
export { ArcBall, Orbit, Handle } from './interaction.js';
export * as overlay from './overlay.js';
export { palette, withAlpha, shade, mix, label, arrow, arrowPath, circle, line, polyline, coil, plot, drawHandle, feather, project, place, font, labelSize } from './overlay.js';
export { tone, faded, write, numeral, reading, tablet, forceArrow, vectorArrow, turnArrow, turnArrow3, massMark, dimension, sprite, Projection } from './diagram.js';
export { HeadlightMaterial, inkEdges, silhouette, inkedMesh, inkedInstances, recolor, tint } from './materials.js';
export { Section } from './section.js';
export { GasVolume, Spray } from './volume.js';
export * as parts from './parts.js';
export * as sculpt from './sculpt.js';
export * as lettering from './lettering.js';
export * as electronics from './electronics.js';
export * as sockets from './sockets.js';
export { BoardModel, BOARD_COLORS } from './board.js';
export * as circuit from './circuit.js';
export { SweptMember, roundSection, boxSection, divergingScale, linearColor } from './SweptMember.js';
export { SweptRing, stationsNear } from './SweptRing.js';
export { createWheel, tyreSpec, tyreOutline, tubeOutline, TUBE_POINTS, SPOKE_THREAD, LOCKNUT, spokeGeometry, nippleGeometry, valveGeometry, hubEndGeometry, axleEndGeometry, ballsGeometry, layAlong, sprocketGeometry, freehubGeometry } from './wheel.js';
export { EngineModel, ENGINE, STROKES, breathe, pistonMotion, pressureCycle, atCycle, cylinderTorque, engineCycle } from './engine.js';
export { BicycleModel, BICYCLE, bicycleLayout, bicycleBodies, chainRun, trail, wheelGeometry, sweep, twoBone } from './bicycle.js';
export { EngravingMaterial, engraved } from './engraving.js';
export { gearOutline, PRESSURE_ANGLE } from './shapes.js';
export * from './math.js';
