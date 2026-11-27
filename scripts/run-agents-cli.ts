/**
 * Run one edit through the Mozaik ripple from the terminal and print the event stream.
 *   npm run ripple                          → acceptance edits in deterministic replay
 *   npm run ripple -- --live                → same with a live model (needs ANTHROPIC_API_KEY)
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { runRipple, liveAvailable } from '../src/agents/ripple';
import { caseById, cloneTerms } from '../src/engine';
import { ROLE } from '../src/agents/types';

const live = process.argv.includes('--live');
if (live && !liveAvailable().ok) { console.error(liveAvailable().reason); process.exit(1); }
const base = caseById('deposit-before').terms;
const runs = [
  { name: 'commissioning-14', label: 'Commissioning lead → 14 days', next: { ...cloneTerms(base), commissioningLeadDays: 14 } },
  { name: 'deposit-after', label: 'Deposit settles after supplier payment', next: { ...cloneTerms(base), depositPosition: 'after' as const } },
];
mkdirSync('replays', { recursive: true });
for (const r of runs) {
  console.log(`\n== ${r.label}`);
  const res = await runRipple({ prevTerms: base, nextTerms: r.next, rev: 2, label: r.label, mode: live ? 'live' : 'replay', replayLatencyMs: 0, paceMs: 0, onMessage: (m) => {
    const who = 'agent' in m ? ROLE[m.agent as keyof typeof ROLE].name : '';
    if (m.type === 'accepted') console.log(`  accepted  ${who.padEnd(14)} ${m.objectId}.${m.field}: ${m.from} → ${m.to}  [${m.evidenceId}]`);
    if (m.type === 'finding') console.log(`  finding   ${who.padEnd(14)} @${m.anchor}  "${m.text}"`);
    if (m.type === 'handoff') console.log(`  handoff   ${ROLE[m.from.agent].name} @${m.from.anchor} → ${ROLE[m.to.agent].name} @${m.to.anchor}`);
    if (m.type === 'proposal') console.log(`  proposal  ${who.padEnd(14)} ${m.text} (${m.outcome})`);
    if (m.type === 'checked') console.log(`  checked   ${who.padEnd(14)} ${m.text}`);
    if (m.type === 'settled') console.log(`  settled   ${m.headline}  [acted: ${m.acted.join(', ')}; idle: ${m.idle.join(', ')}]`);
  } });
  writeFileSync(`replays/${live ? 'live' : 'replay'}-${r.name}.json`, JSON.stringify(res.messages, null, 2));
}
