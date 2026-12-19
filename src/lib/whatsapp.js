import { formatMoney } from './format.js';

/** Build a WhatsApp-friendly plain-text summary of a group. */
export function buildWhatsAppSummary(group) {
  const cur = group.currency || '₹';
  const lines = [];
  lines.push(`*SplitFair – ${group.name}* ${group.emoji || ''}`.trim());
  if (group.description) lines.push(`_${group.description}_`);
  lines.push(
    `Total spent: ${formatMoney(group.totals.totalCents, cur)} · ${group.totals.billCount} bill${group.totals.billCount === 1 ? '' : 's'} · ${group.members.length} people`,
  );
  lines.push('');

  lines.push('*Who paid vs. who owes*');
  for (const b of group.balances) {
    const tag = b.id === group.ownerMemberId ? ' (you)' : '';
    if (b.netCents > 0) {
      lines.push(`• ${b.name}${tag}: gets back ${formatMoney(b.netCents, cur)}`);
    } else if (b.netCents < 0) {
      lines.push(`• ${b.name}${tag}: owes ${formatMoney(-b.netCents, cur)}`);
    } else {
      lines.push(`• ${b.name}${tag}: settled up (owes nothing)`);
    }
  }
  lines.push('');

  if (group.plan.length === 0) {
    lines.push('✅ Everyone is settled up – no transfers needed.');
  } else {
    lines.push(`*Settle in ${group.plan.length} transfer${group.plan.length === 1 ? '' : 's'}*`);
    group.plan.forEach((t, i) => {
      lines.push(`${i + 1}. ${t.fromName} → ${t.toName}: ${formatMoney(t.amountCents, cur)}`);
    });
  }

  if (group.settlements.length > 0) {
    lines.push('');
    lines.push('*Already settled*');
    const nameOf = new Map(group.members.map((m) => [m.id, m.name]));
    for (const s of group.settlements) {
      const from = nameOf.get(s.fromMemberId) || 'Member';
      const to = nameOf.get(s.toMemberId) || 'Member';
      lines.push(`• ${from} → ${to}: ${formatMoney(s.amountCents, cur)}${s.note ? ` (${s.note})` : ''}`);
    }
  }

  lines.push('');
  lines.push('_Split by who consumed what · calculated with SplitFair_');
  return lines.join('\n');
}

export function whatsappShareLink(text) {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to legacy copy */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
