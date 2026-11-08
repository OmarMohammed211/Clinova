import { readFileSync } from 'node:fs';
import { validateWorkflow } from './generator.mjs';

try {
  const workflow = JSON.parse(readFileSync(new URL('../clinova-workflow.json', import.meta.url), 'utf8'));
  const failures = validateWorkflow(workflow);
  console.log('workflow-security-validation', failures.length ? 'FAIL' : 'PASS');
  for (const check of failures) console.log(check);
  process.exitCode = failures.length ? 1 : 0;
} catch { console.error('workflow-validation-unavailable'); process.exitCode = 1; }
