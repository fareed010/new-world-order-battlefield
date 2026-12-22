/**
 * How each nation builds: the finishes and roof forms of its base, for the 3D renderer only. Nothing in the
 * simulation reads this. Every country must have an entry, or this file does not compile.
 */

import type { COUNTRIES } from './countries';

/** Building materials the renderer has photographs of. */
export type FinishMaterial = 'concrete' | 'panel' | 'corrugated' | 'brick' | 'plaster' | 'planks' | 'gravel' | 'paint' | 'tile';

export interface Finish {
  readonly material: FinishMaterial;
  /** Average colour. */
  readonly tint: string;
}

/** What is put on flat roofs. */
export type RoofForm = 'monitor' | 'gable' | 'sawtooth' | 'hip' | 'verandah' | 'sweep' | 'pagoda' | 'dome' | 'chimneys';
/** The tower that marks a base from afar. */
export type Landmark = 'waterTower' | 'bunkerTower' | 'gateTower' | 'windpump' | 'clockTower' | 'fireTower' | 'bowlTower' | 'spire' | 'windcatcher';

export interface Architecture {
  /** Metal-clad halls. */
  readonly cladding: Finish;
  /** Offices and quarters. */
  readonly walls: Finish;
  readonly roof: Finish;
  /** Gutters, ridges and frames. */
  readonly trim: Finish;
  /** Tents, stores and field works. */
  readonly field: string;
  /** Yard slabs. */
  readonly ground: string;
  readonly roofForm: RoofForm;
  readonly landmark: Landmark;
}

export const ARCHITECTURE: Readonly<Record<keyof typeof COUNTRIES, Architecture>> = {
  usa: {
    cladding: { material: 'corrugated', tint: '#b9b3a2' },
    walls: { material: 'panel', tint: '#c2baa4' },
    roof: { material: 'corrugated', tint: '#8f9698' },
    trim: { material: 'paint', tint: '#e2e0d8' },
    field: '#8d7a55',
    ground: '#a8a398',
    roofForm: 'monitor',
    landmark: 'waterTower',
  },
  germany: {
    cladding: { material: 'brick', tint: '#6a4a40' },
    walls: { material: 'plaster', tint: '#b4b5b2' },
    roof: { material: 'panel', tint: '#4b5054' },
    trim: { material: 'paint', tint: '#2e3336' },
    field: '#4f5647',
    ground: '#8f9190',
    roofForm: 'sawtooth',
    landmark: 'bunkerTower',
  },
  china: {
    cladding: { material: 'brick', tint: '#7c7f7e' },
    walls: { material: 'plaster', tint: '#d3cab6' },
    roof: { material: 'tile', tint: '#3f6350' },
    trim: { material: 'paint', tint: '#8e2a1d' },
    field: '#5c6a42',
    ground: '#9b9a94',
    roofForm: 'sweep',
    landmark: 'gateTower',
  },
  australia: {
    cladding: { material: 'corrugated', tint: '#d0c39d' },
    walls: { material: 'planks', tint: '#d6cdb4' },
    roof: { material: 'corrugated', tint: '#8c4630' },
    trim: { material: 'paint', tint: '#e4dcc6' },
    field: '#8f7446',
    ground: '#a58569',
    roofForm: 'verandah',
    landmark: 'windpump',
  },
  united_kingdom: {
    cladding: { material: 'brick', tint: '#744637' },
    walls: { material: 'brick', tint: '#7f5142' },
    roof: { material: 'tile', tint: '#4a5058' },
    trim: { material: 'paint', tint: '#d8d5ca' },
    field: '#56593d',
    ground: '#8d8f8c',
    roofForm: 'chimneys',
    landmark: 'clockTower',
  },
  japan: {
    cladding: { material: 'planks', tint: '#4d443c' },
    walls: { material: 'plaster', tint: '#e2e0d8' },
    roof: { material: 'tile', tint: '#3d444b' },
    trim: { material: 'planks', tint: '#5a4030' },
    field: '#59604a',
    ground: '#a3a39e',
    roofForm: 'pagoda',
    landmark: 'fireTower',
  },
  brazil: {
    cladding: { material: 'plaster', tint: '#dcc790' },
    walls: { material: 'plaster', tint: '#e6e2d4' },
    roof: { material: 'tile', tint: '#96543a' },
    trim: { material: 'paint', tint: '#f0ede2' },
    field: '#4c6339',
    ground: '#a4907c',
    roofForm: 'hip',
    landmark: 'bowlTower',
  },
  russia: {
    cladding: { material: 'panel', tint: '#8f9390' },
    walls: { material: 'panel', tint: '#b8b4a4' },
    roof: { material: 'corrugated', tint: '#3f5c4c' },
    trim: { material: 'concrete', tint: '#8b8a84' },
    field: '#4c5540',
    ground: '#858885',
    roofForm: 'gable',
    landmark: 'spire',
  },
  iran: {
    cladding: { material: 'brick', tint: '#bd9a68' },
    walls: { material: 'plaster', tint: '#cdb088' },
    roof: { material: 'plaster', tint: '#c2a377' },
    trim: { material: 'tile', tint: '#1f7f8c' },
    field: '#9a8050',
    ground: '#b39d7b',
    roofForm: 'dome',
    landmark: 'windcatcher',
  },
};

export const ARCHITECTURE_IDS = Object.keys(ARCHITECTURE) as readonly (keyof typeof ARCHITECTURE)[];
