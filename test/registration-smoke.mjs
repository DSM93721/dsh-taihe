// Lightweight registration smoke: no host, no model, no network.
import assert from 'node:assert/strict';
import { apply, inject, name, sessionFileStem } from '../lib/index.js';
import { OP_NAMES } from '../lib/engine.js';
import { VERIFY_OPS } from '../lib/verify/index.mjs';

const registered = [];
const sections = [];
const ctx = {
  tools: {
    register(definition) {
      registered.push(definition);
      return () => {
        const index = registered.indexOf(definition);
        if (index >= 0) registered.splice(index, 1);
      };
    },
  },
  systemPrompt: {
    section(section) {
      sections.push(section);
      return () => {
        const index = sections.indexOf(section);
        if (index >= 0) sections.splice(index, 1);
      };
    },
  },
};

const dispose = apply(ctx, {});
assert.equal(name, 'tool-taihe');
assert.deepEqual([...inject].sort(), ['systemPrompt', 'tools', 'workingDirectory']);
assert.equal(registered.length, 3);
assert.deepEqual(registered.map((entry) => entry.name).sort(), ['taihe', 'taihe_check', 'taihe_gist']);
assert.equal(sections.length, 1);
assert.equal(sections[0].name, 'taihe:default-system');
assert.equal(sections[0].order, 73);
assert.equal(sections[0].interpolate, false);
assert.match(sections[0].text, /八纲/);
assert.match(sections[0].text, /自报/);
assert.match(sections[0].text, /不是宗教权威/);
assert.match(sections[0].text, /\.dsh\/taihe/);
assert.equal(sections[0].complete, undefined);
assert.ok(sessionFileStem('session-abc').includes('session-abc'));
assert.equal(sessionFileStem('同一个').length > 20, true);

for (const definition of registered) {
  assert.equal(definition.host, 'bound');
  assert.equal(definition.parameters.type, 'object');
  assert.equal(definition.parameters.additionalProperties, false);
  assert.equal(definition.output.schema.type, 'object');
  assert.equal(definition.output.schema.properties.text.type, 'string');
  assert.equal(typeof definition.execute, 'function');
  assert.equal(typeof definition.output.render, 'function');
}
assert.equal(registered.find((entry) => entry.name === 'taihe').parameters.properties.op.enum.length, OP_NAMES.length);
assert.equal(registered.find((entry) => entry.name === 'taihe_check').parameters.properties.op.enum.length, VERIFY_OPS.length);

const map = await registered.find((entry) => entry.name === 'taihe').execute({ op: 'map' }, {});
assert.equal(map.ok, true);
assert.match(map.text, /太和 \/ Taihe/);
const check = await registered.find((entry) => entry.name === 'taihe_check').execute({ op: 'math:eval', args: { expr: '2+2' } }, {});
assert.equal(check.ok, true);
assert.equal(check.v.value, '4');
const gist = await registered.find((entry) => entry.name === 'taihe_gist').execute({ text: '必须保留这条规则。谢谢。', question: '规则', budget: 40 }, {});
assert.equal(gist.ok, true);
assert.match(gist.gist, /必须保留这条规则/);
const statusNoSession = await registered.find((entry) => entry.name === 'taihe').execute({ op: 'status', args: {} }, {});
assert.equal(statusNoSession.ok, false);
assert.equal(statusNoSession.error, 'TAIHE_NO_SESSION');

dispose();
assert.equal(registered.length, 0);
assert.equal(sections.length, 0);
dispose();
console.log('registration-smoke PASS: 3 tools, 1 default section, map/check/gist/no-session behavior');
