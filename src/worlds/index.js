import { ThresholdWorld } from './ThresholdWorld.js';
import { ChamberWorld } from './ChamberWorld.js';
import { NewYorkWorld } from './nyc/NewYorkWorld.js';
import { CoffeeShopWorld } from './coffeeshop/CoffeeShopWorld.js';
import { CoffeeWorld } from './coffee/CoffeeWorld.js';

/**
 * The list of every world type. To add a new kind of world:
 *   1. create src/worlds/MyWorld.js extending BaseWorld
 *   2. register it here with a short type name
 *   3. point a Portal at { type: 'my-world', seed: ... }
 */
export function registerWorlds(manager) {
  manager.register('nyc', NewYorkWorld);
  manager.register('coffeeshop', CoffeeShopWorld);
  manager.register('coffee', CoffeeWorld);
  manager.register('threshold', ThresholdWorld);
  manager.register('chamber', ChamberWorld);
}

/** The world you start in. */
export const START_WORLD = { type: 'nyc', seed: 1, params: { name: 'New York' } };

/**
 * Handy while developing: open http://localhost:5173/?world=coffeeshop to
 * start directly in another world (any registered type works).
 */
export function startWorldFromURL() {
  const type = new URLSearchParams(window.location.search).get('world');
  return type ? { type, seed: 1, params: {} } : START_WORLD;
}
