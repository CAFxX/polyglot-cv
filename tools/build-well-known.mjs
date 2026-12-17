// For a deployment at the ROOT of a domain you control: writes the discovery documents that must live under
// /.well-known/ (they are domain-anchored, so they cannot be shipped pre-made).
//   .well-known/agent-skills/index.json   Agent Skills discovery (draft RFC v0.2.0), with the SKILL.md sha256 digest
//   .well-known/agent-skills/polyglot-cv/SKILL.md (+ references/, assets/)
//   .well-known/ai-catalog.json           AI Catalog (specVersion, host, entries) for the skill; what ARD scanners look for
//   .well-known/ard.json                   the same entry in the earlier ARD proposal shape (v0.91), kept for compatibility
// Usage: node tools/build-well-known.mjs <domain>   e.g.  node tools/build-well-known.mjs cv.example.org
import { readFileSync, writeFileSync, mkdirSync, cpSync } from 'node:fs';
import { createHash } from 'node:crypto';
const domain = process.argv[2];
if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) { console.error('usage: node tools/build-well-known.mjs <domain>'); process.exit(1); }
const root = new URL('../', import.meta.url), wk = new URL('.well-known/', root);
const skill = readFileSync(new URL('skills/polyglot-cv/SKILL.md', root));
mkdirSync(new URL('agent-skills/', wk), { recursive: true });
cpSync(new URL('skills/polyglot-cv/', root), new URL('agent-skills/polyglot-cv/', wk), { recursive: true });
const description = /description:\s*(.+)/.exec(skill.toString())[1].trim();
writeFileSync(new URL('agent-skills/index.json', wk), JSON.stringify({
  $schema: 'https://schemas.agentskills.io/discovery/0.2.0/schema.json',
  skills: [{ name: 'polyglot-cv', type: 'skill-md', description, url: `https://${domain}/.well-known/agent-skills/polyglot-cv/SKILL.md`, digest: 'sha256:' + createHash('sha256').update(skill).digest('hex') }],
}, null, 2) + '\n');
const entry = {
  identifier: `urn:air:${domain}:skill/polyglot-cv`, displayName: 'Polyglot CV', type: 'application/agent-skills+md',
  url: `https://${domain}/.well-known/agent-skills/polyglot-cv/SKILL.md`, description,
  representativeQueries: ['Convert my resume to Europass XML', 'Make a Japanese 履歴書 from my CV', 'Create a US federal resume for USAJOBS', 'Turn my LinkedIn export into a PDF resume', 'Export my CV as JSON Resume and HR Open'],
};
writeFileSync(new URL('ard.json', wk), JSON.stringify({ entries: [entry] }, null, 2) + '\n');
writeFileSync(new URL('ai-catalog.json', wk), JSON.stringify({
  specVersion: '1.0',
  host: { displayName: 'Polyglot CV', identifier: domain, documentationUrl: `https://${domain}/llms.txt` },
  entries: [entry],
}, null, 2) + '\n');
console.log('wrote .well-known/ for', domain, '— also add <link rel="ai-catalog" href="/.well-known/ai-catalog.json"> to index.html');
