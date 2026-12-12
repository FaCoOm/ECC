/**
 * Focused tests for scripts/lib/install/antigravity-agent.js
 */

'use strict';

const assert = require('assert');
const { adaptAntigravityAgent } = require('../../scripts/lib/install/antigravity-agent');

function test(name, fn) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    return true;
  } catch (error) {
    console.log(`  ✗ ${name}`);
    console.log(`    Error: ${error.message}`);
    return false;
  }
}

function runTests() {
  console.log('\n=== Testing Antigravity agent adaptation & Hydrogen effort routing ===\n');

  let passed = 0;
  let failed = 0;

  if (test('routes Claude sonnet to gemini-4-hydrogen-high', () => {
    const raw = '---\nname: planner\nmodel: sonnet\ntools: [Read, Write]\n---\n# Planner';
    const adapted = adaptAntigravityAgent(raw, 'planner.md');
    assert.ok(adapted.includes('model: gemini-4-hydrogen-high'), 'Expected gemini-4-hydrogen-high');
    assert.ok(!adapted.includes('model: sonnet'));
    assert.ok(!adapted.includes('model: flash'));
  })) passed++; else failed++;

  if (test('routes Claude opus and legacy pro to gemini-4-hydrogen-high', () => {
    const rawOpus = '---\nname: architect\nmodel: opus\ntools: [Read, Grep]\n---\n# Architect';
    const adaptedOpus = adaptAntigravityAgent(rawOpus, 'architect.md');
    assert.ok(adaptedOpus.includes('model: gemini-4-hydrogen-high'), 'Expected gemini-4-hydrogen-high');
    assert.ok(!adaptedOpus.includes('model: opus'));

    const rawPro = '---\nname: reviewer\nmodel: pro\ntools: [Read, Bash]\n---\n# Reviewer';
    const adaptedPro = adaptAntigravityAgent(rawPro, 'reviewer.md');
    assert.ok(adaptedPro.includes('model: gemini-4-hydrogen-high'), 'Expected pro to map to gemini-4-hydrogen-high');
  })) passed++; else failed++;

  if (test('routes Claude haiku to low and legacy flash to medium', () => {
    const rawHaiku = '---\nname: quick-fix\nmodel: haiku\ntools: [Read]\n---\n# Quick Fix';
    const adaptedHaiku = adaptAntigravityAgent(rawHaiku, 'quick-fix.md');
    assert.ok(adaptedHaiku.includes('model: gemini-4-hydrogen-low'), 'Expected gemini-4-hydrogen-low');

    const rawFlash = '---\nname: fast-helper\nmodel: flash\ntools: [Read]\n---\n# Fast Helper';
    const adaptedFlash = adaptAntigravityAgent(rawFlash, 'fast-helper.md');
    assert.ok(adaptedFlash.includes('model: gemini-4-hydrogen-medium'), 'Expected flash to map to gemini-4-hydrogen-medium');
  })) passed++; else failed++;

  if (test('defaults missing or unknown model to gemini-4-hydrogen-high', () => {
    const rawMissing = '---\nname: no-model\ntools: [Read]\n---\n# Body';
    assert.ok(adaptAntigravityAgent(rawMissing, 'no-model.md').includes('model: gemini-4-hydrogen-high'));

    const rawUnknown = '---\nname: other-model\nmodel: claude-3-7-sonnet\ntools: [Read]\n---\n# Body';
    assert.ok(adaptAntigravityAgent(rawUnknown, 'other-model.md').includes('model: gemini-4-hydrogen-high'));
  })) passed++; else failed++;

  if (test('supports explicit Hydrogen effort overrides and strips effort frontmatter', () => {
    const raw = '---\nname: deep-audit\nmodel: sonnet\neffort: xhigh\ntools: [Read]\n---\n# Audit';
    const adapted = adaptAntigravityAgent(raw, 'deep-audit.md');
    assert.ok(adapted.includes('model: gemini-4-hydrogen-xhigh'), 'Expected xhigh Hydrogen model');
    assert.ok(!adapted.includes('effort:'), 'Expected effort key to be stripped for agy compatibility');

    const maxOpt = adaptAntigravityAgent(raw, 'deep-audit.md', { effort: 'max' });
    assert.ok(maxOpt.includes('model: gemini-4-hydrogen-xhigh'));

    const priorEffort = process.env.ANTIGRAVITY_EFFORT;
    try {
      process.env.ANTIGRAVITY_EFFORT = 'high';
      const envAdapted = adaptAntigravityAgent('---\nname: sec\nmodel: sonnet\n---\n# Sec', 'sec.md');
      assert.ok(envAdapted.includes('model: gemini-4-hydrogen-high'));
    } finally {
      if (priorEffort === undefined) delete process.env.ANTIGRAVITY_EFFORT;
      else process.env.ANTIGRAVITY_EFFORT = priorEffort;
    }

    assert.throws(
      () => adaptAntigravityAgent('---\nname: bad\neffort: turbo\n---\n# Bad', 'bad.md'),
      /unsupported Hydrogen effort/
    );
  })) passed++; else failed++;

  if (test('is idempotent when re-adapting already-normalized Antigravity CLI tools', () => {
    const raw = '---\nname: code-reviewer\nmodel: gemini-4-hydrogen-medium\ntools:\n  - read_file\n  - grep_search\n  - run_command\n---\n# Reviewer';
    const adapted = adaptAntigravityAgent(raw, 'code-reviewer.md', { runtime: 'cli', effort: 'high' });
    assert.ok(adapted.includes('model: gemini-4-hydrogen-high'));
    assert.ok(adapted.includes('- read_file'));
    assert.ok(adapted.includes('- grep_search'));
    assert.ok(adapted.includes('- run_command'));
  })) passed++; else failed++;

  if (test('strips color and maps tools accurately', () => {
    const raw = '---\nname: tdd-guide\nmodel: sonnet\ncolor: blue\ntools: [Read, Write, Edit, Bash]\n---\n# TDD';
    const adapted = adaptAntigravityAgent(raw, 'tdd-guide.md');
    assert.ok(!adapted.includes('color:'));
    assert.ok(adapted.includes('- view_file'));
    assert.ok(adapted.includes('- write_to_file'));
    assert.ok(adapted.includes('- replace_file_content'));
    assert.ok(adapted.includes('- run_command'));
    assert.ok(adapted.includes('model: gemini-4-hydrogen-high'));
  })) passed++; else failed++;

  console.log(`\nResults: Passed: ${passed}, Failed: ${failed}`);
  process.exit(failed > 0 ? 1 : 0);
}

runTests();
