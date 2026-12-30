// Preset and bundle-patch audit. Under a normal Node runtime that cannot read
// app.asar, loader-level checks are reported as SKIP; run with DSH's Electron
// Node (ELECTRON_RUN_AS_NODE=1) for the full check.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgDir = path.resolve(here, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
const results = [];
const check = (name, ok, detail = '') => results.push([name, ok === 'skip' ? 'SKIP' : ok ? 'PASS' : 'FAIL', String(detail).slice(0, 180)]);

const exeAnchor = path.join(path.dirname(process.execPath), 'resources', 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh');
const anchor = [process.env.DSH_INSTALL_DIR || '', exeAnchor].find((candidate) => {
  try { return candidate && fs.existsSync(path.join(candidate, 'package.json')); } catch { return false; }
}) || '';

check('manifest-name', manifest.name === '@dsm93721/dsh-taihe', manifest.name);
check('manifest-bundle-patch', manifest.dsh?.bundle?.patch === './cordis.patch.yml', manifest.dsh?.bundle?.patch);
check('manifest-engines-dsh', typeof manifest.engines?.dsh === 'string' && manifest.engines.dsh.includes('0.4.0-rc.2'), manifest.engines?.dsh);
check('zero-custom-dependencies', !manifest.dependencies && !manifest.optionalDependencies && !manifest.peerDependencies, 'no dependencies/optionalDependencies/peerDependencies');

// Static source audit: the entire runtime must import only node builtins or files inside this package.
const libRoot = path.join(pkgDir, 'lib');
const sourceFiles = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(?:mjs|js)$/.test(entry.name)) sourceFiles.push(full);
  }
};
walk(libRoot);
const badImports = [];
for (const file of sourceFiles) {
  const text = fs.readFileSync(file, 'utf8');
  for (const match of text.matchAll(/(?:^|\n)\s*import\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g)) {
    const spec = match[1];
    if (!spec.startsWith('node:') && !spec.startsWith('.')) badImports.push(`${path.relative(pkgDir, file)} -> ${spec}`);
  }
}
check('runtime-imports-self-contained', badImports.length === 0, badImports.join('; ') || `${sourceFiles.length} runtime files`);
check('no-legacy-package-imports', !sourceFiles.some((file) => /@dsm93721\/dsh-(?:superop|xiu|zhiguan|ruxing|nyaya|beitmidrash|din|logos|bahai|mathcompress)|dsh-miya-field/.test(fs.readFileSync(file, 'utf8'))), 'no old bundle specifier in lib');

if (!anchor) {
  check('loader-anchor', 'skip', 'app.asar is not readable by this Node runtime; use ELECTRON_RUN_AS_NODE=1');
} else {
  const req = createRequire(path.join(anchor, 'package.json'));
  let yaml;
  try {
    yaml = req('js-yaml');
    check('loader-anchor', true, anchor);
    check('js-yaml', true, req('js-yaml/package.json').version);
  } catch (error) {
    check('loader-anchor', false, String(error?.message || error));
  }
  if (yaml) {
    const JsType = new yaml.Type('tag:yaml.org,2002:js', { kind: 'scalar', construct: (source) => ({ __jsExpr: source }) });
    const SCHEMA = yaml.DEFAULT_SCHEMA.extend({ explicit: [JsType] });
    const patch = yaml.load(fs.readFileSync(path.join(pkgDir, 'cordis.patch.yml'), 'utf8'), { schema: SCHEMA });
    check('patch-yaml-array', Array.isArray(patch), Array.isArray(patch) ? `${patch.length} entries` : 'not an array');
    const inserted = patch.flatMap((entry) => (Array.isArray(entry.insert) ? entry.insert : []));
    const rows = Object.fromEntries(inserted.map((row) => [row.id, row]));
    const registry = patch.find((entry) => entry.id === 'agent-preset-registry');
    check('registry-default-taihe', registry?.name === '@deepseek-ai/dsh-agent-preset-registry' && registry?.config?.default === 'taihe', JSON.stringify(registry?.config || null));
    check('rows-inserted', inserted.length === 2 && rows['tool-taihe'] && rows['preset-taihe'], inserted.map((row) => row.id).join(', '));
    check('tool-row-local', rows['tool-taihe']?.name === './lib/index.js' && rows['preset-taihe']?.name === '@deepseek-ai/dsh-agent-preset', `${rows['tool-taihe']?.name} / ${rows['preset-taihe']?.name}`);
    const cfg = rows['preset-taihe']?.config || {};
    check('preset-meta', cfg.id === 'taihe' && cfg.name === '太和' && typeof cfg.description === 'string' && cfg.description.length > 20 && cfg.order === 6, `${cfg.id}/${cfg.name}/order=${cfg.order}`);
    const flat = [];
    const flatten = (list) => {
      for (const row of list || []) {
        flat.push(row);
        if (Array.isArray(row.config)) flatten(row.config);
      }
    };
    flatten(cfg.plugins);
    const byId = Object.fromEntries(flat.map((row) => [row.id, row]));
    const requiredIds = [
      'persona', 'progress-updates', 'agent-instructions', 'time-context', 'tool-bash', 'tool-pwsh',
      'tool-fs', 'tool-fs-search', 'tool-session-query', 'tool-jobs', 'command-goal',
      'planning', 'plan-mode', 'tool-taihe-flow', 'compaction', 'compaction-basic', 'command-compact', 'tool-result-pruner',
      'tool-subagent-control', 'tool-subagent', 'tool-subagent-fork', 'tool-ask-user', 'tool-todo',
      'tool-web', 'tool-cordis', 'skill-filesystem', 'tool-skill', 'present', 'tool-plugin-manager', 'tool-plugin-market',
    ];
    const missingIds = requiredIds.filter((id) => !byId[id]);
    check('preset-core-rows', missingIds.length === 0, missingIds.join(', ') || `${flat.length} rows`);
    check('persona-text', typeof byId.persona?.config?.prefix === 'string' && /总持代理/.test(byId.persona.config.prefix) && byId.persona.config.prefix.length > 600, `${byId.persona?.config?.prefix?.length || 0} chars`);
    check('fs-search-config', byId['tool-fs-search']?.config?.sampleOverCapGlobResults === false, JSON.stringify(byId['tool-fs-search']?.config));
    check('todo-config', byId['tool-todo']?.config?.allowParallelInProgress === true, JSON.stringify(byId['tool-todo']?.config));
    check('plan-section', typeof byId['plan-mode']?.config?.section === 'string' && byId['plan-mode'].config.section.length > 200, `${byId['plan-mode']?.config?.section?.length || 0} chars`);
    check('flow-authority-row', byId['tool-taihe-flow']?.name === '@dsm93721/dsh-taihe/flow'
      && byId['tool-taihe-flow']?.config?.maxActiveSchedulesPerSession === 5
      && byId['tool-taihe-flow']?.config?.goalBlockedAfterRounds === 3
      && manifest.exports?.['./flow'] === './lib/flow.js', `${byId['tool-taihe-flow']?.name} / ${byId['tool-taihe-flow']?.config?.maxActiveSchedulesPerSession} / ${byId['tool-taihe-flow']?.config?.goalBlockedAfterRounds}`);
    check('flow-replaces-model-tools', !byId['tool-goal'] && !byId['tool-schedule'] && Boolean(byId['command-goal']), `tool-goal=${Boolean(byId['tool-goal'])}, tool-schedule=${Boolean(byId['tool-schedule'])}, command-goal=${Boolean(byId['command-goal'])}`);
    check('flow-user-supremacy-persona', /用户始终高于\s*lead/.test(byId.persona?.config?.prefix || '') && /subagent 没有这项权力/.test(byId.persona?.config?.prefix || ''), 'lead authority and user supremacy present');
    check('compaction-config', byId['compaction']?.isolate?.compaction === true && byId['compaction']?.isolate?.toolResultPruner === true && byId['tool-result-pruner']?.config?.thresholdChars === 8192 && byId['tool-result-pruner']?.config?.headChars === 4096 && byId['tool-result-pruner']?.config?.tailChars === 1024, JSON.stringify(byId['tool-result-pruner']?.config));
    const compactionPolicy = byId['compaction-basic']?.config || {};
    check('compaction-policy-config', compactionPolicy.auto === true && compactionPolicy.thresholdRatio === 0.35 && compactionPolicy.headroomTokens === 32768 && compactionPolicy.retainTail === true && compactionPolicy.retainTokens === 32768, JSON.stringify(compactionPolicy));
    check('session-query-row', byId['tool-session-query']?.name === '@deepseek-ai/dsh-tool-session-query', byId['tool-session-query']?.name || 'missing');
    check('persona-context-recall', /session_event_read/.test(byId.persona?.config?.prefix || '') && /不凭摘要补写细节/.test(byId.persona?.config?.prefix || ''), 'context/retrieval guidance present');
    check('subagent-config', byId['tool-subagent']?.config?.provider === 'spawn' && byId['tool-subagent']?.config?.toolName === 'subagent' && byId['tool-subagent-fork']?.config?.provider === 'fork' && byId['tool-subagent-fork']?.config?.toolName === 'subagent_fork', `${byId['tool-subagent']?.config?.provider}/${byId['tool-subagent-fork']?.config?.provider}`);
    check('web-config', byId['tool-web']?.config?.fetch === true, JSON.stringify(byId['tool-web']?.config));
    check('skill-config', byId['skill-filesystem'] && byId['tool-skill'] && Array.isArray(byId['tool-skill']?.config?.excludedSkills) && !byId['tool-skill'].config.excludedSkills.includes('dsh-doc'), JSON.stringify(byId['tool-skill']?.config?.excludedSkills));

    // Every referenced non-local, non-group package must be shipped in the DSH installation.
    const nmDir = path.resolve(anchor, '..', '..');
    const unresolved = [];
    for (const row of flat) {
      const name = row.name;
      if (!name || name === 'cordis:group' || String(name).startsWith('.')) continue;
      const parts = String(name).split('/');
      const pkg = parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0];
      if (pkg === manifest.name) continue;
      const dir = path.join(nmDir, ...pkg.split('/'));
      if (!fs.existsSync(path.join(dir, 'package.json'))) unresolved.push(name);
    }
    check('preset-packages-shipped', unresolved.length === 0, unresolved.join(', ') || 'all resolve in DSH install');

    // Evaluate !!js expressions with the loader-like function.
    const evalExpr = (expr, extra = {}) => {
      const ctx = {
        get(key) {
          if (key === 'profileContext') return { installAnchor: path.join(anchor, 'package.json') };
          return undefined;
        },
        ...extra,
      };
      return Function('ctx', 'expr', `with (ctx) { return eval(expr); }`)(ctx, expr);
    };
    const exprErrors = [];
    for (const row of flat) {
      if (row.disabled && typeof row.disabled === 'object' && row.disabled.__jsExpr) {
        try { evalExpr(row.disabled.__jsExpr); } catch (error) { exprErrors.push(`${row.id}: ${error.message}`); }
      }
      if (row.id === 'skill-filesystem' && byId['skill-filesystem']?.config?.customSkillDirs?.__jsExpr) {
        try {
          const value = Function('ctx', 'baseUrl', 'expr', `with (ctx) { return eval(expr); }`)(
            { get: (key) => key === 'profileContext' ? { installAnchor: path.join(anchor, 'package.json') } : undefined },
            new URL(`file:///${path.join(pkgDir, 'cordis.patch.yml').replace(/\\/g, '/')}`).href,
            byId['skill-filesystem'].config.customSkillDirs.__jsExpr,
          );
          if (!Array.isArray(value)) exprErrors.push('skill-filesystem customSkillDirs did not evaluate to an array');
          else check('skill-custom-dirs-eval', true, `${value.length} dirs`);
        } catch (error) {
          exprErrors.push(`skill-filesystem customSkillDirs: ${error.message}`);
        }
      }
    }
    check('js-expressions-evaluate', exprErrors.length === 0, exprErrors.join('; ') || 'ok');
    const requiredOnWindows = byId['tool-pwsh']?.disabled?.__jsExpr && byId['tool-bash']?.disabled?.__jsExpr;
    if (requiredOnWindows) {
      const pwshDisabled = evalExpr(byId['tool-pwsh'].disabled.__jsExpr);
      const bashDisabled = evalExpr(byId['tool-bash'].disabled.__jsExpr);
      check('platform-shell-rows', pwshDisabled === (process.platform !== 'win32') && bashDisabled === (process.platform === 'win32'), `pwshDisabled=${pwshDisabled} bashDisabled=${bashDisabled} platform=${process.platform}`);
    }
    const managerDisabled = evalExpr(byId['tool-plugin-manager'].disabled.__jsExpr);
    check('plugin-manager-condition', managerDisabled === false, `disabled=${managerDisabled} with profileContext`);
  }
}

for (const [name, status, detail] of results) console.log(`${status} ${name}${detail ? ` — ${detail}` : ''}`);
const failed = results.filter((entry) => entry[1] === 'FAIL');
const skipped = results.filter((entry) => entry[1] === 'SKIP');
console.log(`preset-check: ${results.length - failed.length - skipped.length} passed, ${failed.length} failed, ${skipped.length} skipped`);
if (failed.length) process.exitCode = 1;
