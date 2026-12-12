const fs = require('fs');
const path = require('path');

const {
  createFlatRuleOperations,
  createInstallTargetAdapter,
  createManagedOperation,
  createManagedScaffoldOperation,
  normalizeRelativePath,
} = require('./helpers');
const { buildAntigravityHooksConfig } = require('../antigravity-hooks');
const { buildAntigravityMcpConfig, planAntigravityMemoryRuntime } = require('../antigravity-mcp');
const { buildAntigravityPluginManifest } = require('../antigravity-plugin');
const { getHookProfile } = require('../hook-flags');

const SUPPORTED_SOURCE_PREFIXES = [
  'rules',
  'commands',
  'agents',
  'skills',
  'hooks',
  'scripts/hooks',
  'scripts/lib',
  'mcp-configs',
  '.mcp.json',
];

function supportsAntigravitySourcePath(sourceRelativePath) {
  const normalizedPath = normalizeRelativePath(sourceRelativePath);
  if (normalizedPath.split('/').includes('..')) return false;
  return SUPPORTED_SOURCE_PREFIXES.some(prefix => (
    normalizedPath === prefix || normalizedPath.startsWith(`${prefix}/`)
  ));
}

function collectCanonicalSkillNames(modules, repoRoot) {
  const canonicalSkillNames = new Set();
  for (const module of modules) {
    const paths = Array.isArray(module.paths) ? module.paths : [];
    for (const p of paths) {
      const norm = normalizeRelativePath(p);
      if (norm === 'skills' || norm.startsWith('skills/')) {
        if (norm === 'skills') {
          if (repoRoot) {
            const skillsDir = path.join(repoRoot, 'skills');
            if (fs.existsSync(skillsDir) && fs.statSync(skillsDir).isDirectory()) {
              for (const entry of fs.readdirSync(skillsDir, { withFileTypes: true })) {
                if (entry.isDirectory()) {
                  canonicalSkillNames.add(entry.name);
                }
              }
            }
          }
        } else {
          const parts = norm.split('/');
          if (parts[1]) {
            canonicalSkillNames.add(parts[1]);
          }
        }
      }
    }
  }
  return canonicalSkillNames;
}

function createAntigravityCommandOperations({
  moduleId,
  repoRoot,
  sourceRelativePath,
  destinationSkillsDir,
  canonicalSkillNames,
}) {
  const normalizedSourcePath = normalizeRelativePath(sourceRelativePath);
  const sourcePath = path.join(repoRoot || '', normalizedSourcePath);

  if (normalizedSourcePath !== 'commands' && normalizedSourcePath.startsWith('commands/')) {
    const fileName = path.basename(normalizedSourcePath);
    if (fileName.endsWith('.md')) {
      const commandName = path.basename(fileName, '.md');
      if (canonicalSkillNames.has(commandName)) {
        return [];
      }
      return [
        createManagedOperation({
          moduleId,
          sourceRelativePath: normalizedSourcePath,
          destinationPath: path.join(destinationSkillsDir, commandName, 'SKILL.md'),
          strategy: 'preserve-relative-path',
          contentTransform: 'antigravity-command-frontmatter',
        }),
      ];
    }
    return [];
  }

  if (normalizedSourcePath === 'commands') {
    if (!repoRoot || !fs.existsSync(sourcePath) || !fs.statSync(sourcePath).isDirectory()) {
      return [];
    }

    const entries = fs.readdirSync(sourcePath, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name));
    const operations = [];

    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.md')) {
        const commandName = path.basename(entry.name, '.md');
        if (canonicalSkillNames.has(commandName)) {
          continue;
        }
        operations.push(
          createManagedOperation({
            moduleId,
            sourceRelativePath: path.join(normalizedSourcePath, entry.name),
            destinationPath: path.join(destinationSkillsDir, commandName, 'SKILL.md'),
            strategy: 'preserve-relative-path',
            contentTransform: 'antigravity-command-frontmatter',
          })
        );
      }
    }

    return operations;
  }

  return [];
}

// Rule packs live one level down (rules/common/, rules/python/, ...). The
// top-level rules/README.md is installer documentation and stays inert.
function isRulePackMarkdown(sourceRelativePath) {
  const segments = normalizeRelativePath(sourceRelativePath).split('/');
  return segments[0] === 'rules'
    && segments.length >= 3
    && /\.md$/i.test(segments[segments.length - 1]);
}

function withAntigravityRuleTrigger(operation) {
  return isRulePackMarkdown(operation.sourceRelativePath)
    ? { ...operation, contentTransform: 'antigravity-rule-frontmatter' }
    : operation;
}

module.exports = createInstallTargetAdapter({
  id: 'antigravity-project',
  target: 'antigravity',
  kind: 'project',
  rootSegments: ['.agents'],
  installStatePathSegments: ['ecc-install-state.json'],
  nativeRootRelativePath: '.agents',
  supportsModule(module) {
    const paths = Array.isArray(module && module.paths) ? module.paths : [];
    return paths.length > 0;
  },
  planOperations(input, adapter) {
    const modules = Array.isArray(input.modules)
      ? input.modules
      : (input.module ? [input.module] : []);
    const {
      repoRoot,
      projectRoot,
      homeDir,
    } = input;
    const planningInput = {
      repoRoot,
      projectRoot,
      homeDir,
    };
    const targetRoot = adapter.resolveRoot(planningInput);
    const canonicalSkillNames = collectCanonicalSkillNames(modules, repoRoot);

    return modules.flatMap(module => {
      const paths = Array.isArray(module.paths) ? module.paths : [];
      const operations = paths
        .filter(supportsAntigravitySourcePath)
        .flatMap(sourceRelativePath => {
          const normalizedSourcePath = normalizeRelativePath(sourceRelativePath);

          if (
            normalizedSourcePath === 'rules'
            || normalizedSourcePath.startsWith('rules/')
          ) {
            return createFlatRuleOperations({
              moduleId: module.id,
              repoRoot,
              sourceRelativePath: normalizedSourcePath,
              destinationDir: path.join(targetRoot, 'rules'),
            }).map(withAntigravityRuleTrigger);
          }

          if (
            normalizedSourcePath === 'commands'
            || normalizedSourcePath.startsWith('commands/')
          ) {
            return createAntigravityCommandOperations({
              moduleId: module.id,
              repoRoot,
              sourceRelativePath: normalizedSourcePath,
              destinationSkillsDir: path.join(targetRoot, 'skills'),
              canonicalSkillNames,
            });
          }

          if (
            normalizedSourcePath === 'agents'
            || normalizedSourcePath.startsWith('agents/')
          ) {
            const agentRelativePath = normalizedSourcePath === 'agents'
              ? ''
              : normalizedSourcePath.slice('agents/'.length);
            return [
              createManagedOperation({
                moduleId: module.id,
                sourceRelativePath: normalizedSourcePath,
                destinationPath: path.join(targetRoot, 'agents', agentRelativePath),
                strategy: 'preserve-relative-path',
                contentTransform: 'antigravity-agent-frontmatter',
              }),
            ];
          }

          if (
            normalizedSourcePath === 'skills'
            || normalizedSourcePath.startsWith('skills/')
          ) {
            const skillRelativePath = normalizedSourcePath === 'skills'
              ? ''
              : normalizedSourcePath.slice('skills/'.length);
            return [
              createManagedScaffoldOperation(
                module.id,
                normalizedSourcePath,
                path.join(targetRoot, 'skills', skillRelativePath),
                'preserve-relative-path'
              ),
            ];
          }

          if (
            module.id === 'hooks-runtime'
            && normalizedSourcePath === 'hooks'
          ) {
            const profile = getHookProfile(input.env);
            return [
              createManagedScaffoldOperation(module.id, 'package.json', path.join(targetRoot, 'package.json'), 'preserve-relative-path'),
              createManagedOperation({
                kind: 'merge-json',
                moduleId: module.id,
                sourceRelativePath: 'hooks/hooks.json',
                destinationPath: path.join(targetRoot, 'hooks.json'),
                strategy: 'merge-json',
                ownership: 'managed',
                scaffoldOnly: false,
                mergePayload: buildAntigravityHooksConfig({
                  profile,
                  bridgeScript: path.join(targetRoot, 'scripts', 'hooks', 'antigravity-hook-bridge.js'),
                }),
              }),
              createManagedOperation({
                kind: 'merge-json',
                moduleId: module.id,
                sourceRelativePath: 'hooks/hooks.json',
                destinationPath: path.join(targetRoot, 'ecc', 'setup.json'),
                strategy: 'merge-json',
                ownership: 'managed',
                scaffoldOnly: false,
                mergePayload: { hooks: { enabled: true, profile } },
              }),
            ];
          }

          if (
            module.id === 'platform-configs'
            && (normalizedSourcePath === 'mcp-configs' || normalizedSourcePath === '.mcp.json')
          ) {
            const antigravityMcp = buildAntigravityMcpConfig({
              memoryScript: path.join(targetRoot, 'scripts', 'memory-mcp.mjs'),
            });

            const operations = [
              createManagedOperation({
                kind: 'merge-json',
                moduleId: module.id,
                sourceRelativePath: '.mcp.json',
                destinationPath: path.join(targetRoot, 'mcp_config.json'),
                strategy: 'merge-json',
                ownership: 'managed',
                scaffoldOnly: false,
                mergePayload: antigravityMcp,
              }),
              createManagedOperation({
                kind: 'merge-json',
                moduleId: module.id,
                sourceRelativePath: 'plugin.json',
                destinationPath: path.join(targetRoot, 'plugins', 'ecc', 'plugin.json'),
                strategy: 'merge-json',
                ownership: 'managed',
                scaffoldOnly: false,
                mergePayload: buildAntigravityPluginManifest(),
              }),
            ];

            if (repoRoot && fs.existsSync(path.join(repoRoot, 'scripts', 'memory-mcp.mjs'))) {
              operations.push(...planAntigravityMemoryRuntime(module.id, repoRoot, targetRoot));
            }

            return operations;
          }

          if (normalizedSourcePath === 'scripts/hooks' || normalizedSourcePath === 'scripts/lib') {
            return [adapter.createScaffoldOperation(module.id, normalizedSourcePath, planningInput)];
          }

          return [];
        });
      return module.id === 'hooks-runtime' ? [...operations,
        createManagedScaffoldOperation(module.id, 'scripts/antigravity/hook-bridge.js',
          path.join(targetRoot, 'scripts', 'antigravity', 'hook-bridge.js'), 'preserve-relative-path'),
      ] : operations;
    });
  },
});
