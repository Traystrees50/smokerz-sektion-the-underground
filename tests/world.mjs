import assert from 'node:assert/strict';
// World materials create canvas textures at import time.
globalThis.document = {
  createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => {} }) })
};
const { DISTRICTS, heightAt } = await import('../frontend/js/world.js');

for (const district of DISTRICTS) {
  for (let i = 0; i < 32; i++) {
    const a = i / 32 * Math.PI * 2;
    const x = district.x + Math.cos(a) * district.r;
    const z = district.z + Math.sin(a) * district.r;
    const before = heightAt(x - Math.cos(a) * 0.01, z - Math.sin(a) * 0.01);
    const after = heightAt(x + Math.cos(a) * 0.01, z + Math.sin(a) * 0.01);
    assert.ok(Math.abs(before - after) < 0.1, district.id + ' terrain edge is continuous');
  }
}
console.log('world terrain checks passed');
